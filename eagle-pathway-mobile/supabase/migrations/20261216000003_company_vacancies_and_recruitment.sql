-- Migration 3: Company Vacancies, Multi-Hire Truth on tutor_job_applications, Publication Epochs, Privacy RPCs & Security Fixes
-- Reconciled against live production schema:
--   - Drops legacy permissive policy "Job posts viewable by all authenticated users" (USING true).
--   - Recreates tutor_job_posts_status_check to add 'paused'.
--   - Preserves parent job_post_fee (999 ETB/post) and tutor application rules 100%.

BEGIN;

-- 1. Close legacy unrestricted SELECT policy & extend tutor_job_posts schema
DROP POLICY IF EXISTS "Job posts viewable by all authenticated users" ON public.tutor_job_posts;

ALTER TABLE public.tutor_job_posts DROP CONSTRAINT IF EXISTS tutor_job_posts_status_check;
ALTER TABLE public.tutor_job_posts
  ADD CONSTRAINT tutor_job_posts_status_check
  CHECK (status = ANY (ARRAY['submitted'::text, 'verified'::text, 'open'::text, 'paused'::text, 'hired'::text, 'closed'::text]));

ALTER TABLE public.tutor_job_posts
  ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES public.companies(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS poster_type TEXT NOT NULL DEFAULT 'parent',
  ADD COLUMN IF NOT EXISTS vacancy_title TEXT,
  ADD COLUMN IF NOT EXISTS employment_type TEXT,
  ADD COLUMN IF NOT EXISTS positions_count INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS application_deadline TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS publication_epoch INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.tutor_job_posts DROP CONSTRAINT IF EXISTS tutor_job_posts_poster_type_check;
ALTER TABLE public.tutor_job_posts
  ADD CONSTRAINT tutor_job_posts_poster_type_check
  CHECK (poster_type = ANY (ARRAY['parent'::text, 'company'::text, 'admin'::text]));

ALTER TABLE public.tutor_job_posts DROP CONSTRAINT IF EXISTS tutor_job_posts_employment_type_check;
ALTER TABLE public.tutor_job_posts
  ADD CONSTRAINT tutor_job_posts_employment_type_check
  CHECK (employment_type IS NULL OR employment_type = ANY (ARRAY['part_time'::text, 'full_time'::text, 'contract'::text, 'per_session'::text]));

ALTER TABLE public.tutor_job_posts DROP CONSTRAINT IF EXISTS tutor_job_posts_positions_count_check;
ALTER TABLE public.tutor_job_posts
  ADD CONSTRAINT tutor_job_posts_positions_count_check
  CHECK (positions_count >= 1 AND positions_count <= 50);

CREATE INDEX IF NOT EXISTS idx_tutor_job_posts_company_status
  ON public.tutor_job_posts (company_id, status, created_at DESC)
  WHERE company_id IS NOT NULL;

-- 2. Publication-Event Notification Idempotency Table (replaces single-use boolean notification_sent for alerts)
CREATE TABLE IF NOT EXISTS public.tutor_job_publication_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_post_id UUID NOT NULL REFERENCES public.tutor_job_posts(id) ON DELETE CASCADE,
  publication_epoch INTEGER NOT NULL,
  dispatched_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  tutor_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_tutor_job_publication_epoch UNIQUE (job_post_id, publication_epoch)
);

ALTER TABLE public.tutor_job_publication_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "publication_events_admin_select" ON public.tutor_job_publication_events;
CREATE POLICY "publication_events_admin_select"
  ON public.tutor_job_publication_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- 3. Guard public.tutor_job_posts (Parent vs Company vs Admin) with Concurrent positions_count >= hired_count Protection
CREATE OR REPLACE FUNCTION public.guard_tutor_job_post_submission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_internal_sync BOOLEAN := (
    COALESCE(current_setting('app.job_payment_sync', true), '') = 'on'
    AND (pg_trigger_depth() > 0 OR COALESCE(current_setting('app.company_hire_rpc', true), '') = 'on')
  );
  v_is_admin_or_service BOOLEAN := (
    COALESCE(auth.role(), '') = 'service_role'
    OR (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
    OR public.is_admin()
  );
  v_can_direct_publish BOOLEAN := FALSE;
  v_hired_count INTEGER := 0;
BEGIN
  IF v_internal_sync THEN
    RETURN NEW;
  END IF;

  -- Enforce positions_count >= hired_count cleanly on every update including admin updates
  IF TG_OP = 'UPDATE' AND NEW.positions_count IS DISTINCT FROM OLD.positions_count THEN
    SELECT COUNT(*)::INTEGER
    INTO v_hired_count
    FROM public.tutor_job_applications
    WHERE job_post_id = NEW.id AND status = 'hired';

    IF NEW.positions_count < v_hired_count THEN
      RAISE EXCEPTION 'Positions count (%) cannot be less than already hired tutors (%).', NEW.positions_count, v_hired_count
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Track publication epochs strictly on initial open OR legitimate reopen from closed/hired (not paused -> open)
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'open' THEN
      NEW.publication_epoch := GREATEST(COALESCE(NEW.publication_epoch, 0), 1);
    ELSE
      NEW.publication_epoch := COALESCE(NEW.publication_epoch, 0);
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'open' AND (
      OLD.status IN ('submitted', 'verified', 'hired', 'closed')
      OR (OLD.status = 'paused' AND COALESCE(OLD.publication_epoch, 0) = 0)
    ) THEN
      NEW.publication_epoch := COALESCE(OLD.publication_epoch, 0) + 1;
    ELSE
      NEW.publication_epoch := COALESCE(OLD.publication_epoch, 0);
    END IF;
  END IF;

  IF v_is_admin_or_service THEN
    RETURN NEW;
  END IF;

  -- Authenticated non-admin callers
  IF COALESCE(auth.role(), '') = 'authenticated' THEN
    -- Company Vacancy Path
    IF NEW.poster_type = 'company' OR NEW.company_id IS NOT NULL THEN
      IF NOT public.is_company_active(auth.uid()) THEN
        RAISE EXCEPTION 'Only verified and 999 ETB-paid active companies may publish or manage vacancies.'
          USING ERRCODE = '42501';
      END IF;

      SELECT c.can_direct_publish
      INTO v_can_direct_publish
      FROM public.companies c
      WHERE c.id = NEW.company_id AND c.user_id = auth.uid();

      IF NOT FOUND THEN
        RAISE EXCEPTION 'You can only post or manage vacancies for your own verified company profile.'
          USING ERRCODE = '42501';
      END IF;

      IF TG_OP = 'INSERT' THEN
        NEW.posted_by := auth.uid();
        NEW.poster_type := 'company';
        NEW.payment_status := 'paid';
        NEW.posting_fee_amount := 0;
        NEW.payment_id := NULL;
        NEW.paid_at := COALESCE(NEW.paid_at, NOW());

        IF COALESCE(v_can_direct_publish, FALSE) THEN
          IF NEW.status NOT IN ('open', 'paused') THEN
            NEW.status := 'open';
          END IF;
          IF NEW.status = 'open' THEN
            NEW.publication_epoch := 1;
            NEW.verified_at := NOW();
          END IF;
        ELSE
          NEW.status := 'submitted';
          NEW.publication_epoch := 0;
          NEW.verified_at := NULL;
        END IF;
      ELSIF TG_OP = 'UPDATE' THEN
        NEW.posted_by := OLD.posted_by;
        NEW.company_id := OLD.company_id;
        NEW.poster_type := OLD.poster_type;
        NEW.payment_status := OLD.payment_status;
        NEW.posting_fee_amount := OLD.posting_fee_amount;
        NEW.paid_at := OLD.paid_at;
        NEW.payment_id := OLD.payment_id;
        NEW.verified_at := OLD.verified_at;
        NEW.hired_tutor_id := OLD.hired_tutor_id;

        IF OLD.status IN ('submitted', 'verified') AND NEW.status = 'open' AND NOT COALESCE(v_can_direct_publish, FALSE) THEN
          RAISE EXCEPTION 'Company vacancies require administrator approval before going live.'
            USING ERRCODE = '42501';
        END IF;

        IF NEW.status NOT IN ('submitted', 'open', 'paused', 'hired', 'closed') THEN
          NEW.status := OLD.status;
        END IF;

        IF NEW.status = 'open' AND OLD.status IN ('hired', 'closed') THEN
          SELECT COUNT(*)::INTEGER
          INTO v_hired_count
          FROM public.tutor_job_applications
          WHERE job_post_id = NEW.id AND status = 'hired';

          IF NEW.positions_count <= v_hired_count THEN
            RAISE EXCEPTION 'Increase positions_count above hired tutors (%) before re-opening this vacancy.', v_hired_count
              USING ERRCODE = '22023';
          END IF;
          NEW.publication_epoch := COALESCE(OLD.publication_epoch, 0) + 1;
        END IF;
      END IF;

      RETURN NEW;
    END IF;

    -- Parent Request Path (100% preserved)
    IF TG_OP = 'INSERT' THEN
      NEW.posted_by := auth.uid();
      NEW.poster_type := 'parent';
      NEW.company_id := NULL;
      NEW.status := 'submitted';
      NEW.payment_status := 'unpaid';
      NEW.posting_fee_amount := 999;
      NEW.paid_at := NULL;
      NEW.payment_id := NULL;
      NEW.verified_at := NULL;
      NEW.publication_epoch := 0;
    ELSIF TG_OP = 'UPDATE' THEN
      NEW.posted_by := OLD.posted_by;
      NEW.company_id := OLD.company_id;
      NEW.poster_type := OLD.poster_type;
      NEW.status := OLD.status;
      NEW.payment_status := OLD.payment_status;
      NEW.posting_fee_amount := OLD.posting_fee_amount;
      NEW.paid_at := OLD.paid_at;
      NEW.payment_id := OLD.payment_id;
      NEW.verified_at := OLD.verified_at;
      NEW.publication_epoch := OLD.publication_epoch;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 4. Tighten tutor_job_posts SELECT RLS so inactive/suspended/refunded company vacancies disappear immediately
DROP POLICY IF EXISTS "tutor_job_posts_select_policy" ON public.tutor_job_posts;
CREATE POLICY "tutor_job_posts_select_policy"
  ON public.tutor_job_posts
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR auth.uid() = posted_by
    OR (
      status = 'open'
      AND (poster_type <> 'company' OR public.is_company_active(posted_by))
      AND (
        EXISTS (
          SELECT 1 FROM public.users u
          WHERE u.id = auth.uid() AND (u.role = 'tutor'::public.user_role OR u.active_role = 'tutor')
        )
        OR EXISTS (
          SELECT 1 FROM public.tutors t
          WHERE t.user_id = auth.uid() AND t.is_verified = TRUE
        )
      )
    )
  );

-- 5. Update Public Share RPC to include safe company branding & multi-position counts
DROP FUNCTION IF EXISTS public.get_public_tutor_job(UUID);

CREATE OR REPLACE FUNCTION public.get_public_tutor_job(p_job_id UUID)
RETURNS TABLE (
  id UUID,
  place TEXT,
  grade TEXT,
  mode TEXT,
  subjects TEXT[],
  session_hours NUMERIC,
  days_per_week INTEGER,
  start_time TEXT,
  hourly_rate NUMERIC,
  gender_preference TEXT,
  notes TEXT,
  status TEXT,
  created_at TIMESTAMPTZ,
  hired_status_label TEXT,
  poster_type TEXT,
  vacancy_title TEXT,
  employment_type TEXT,
  positions_count INTEGER,
  hired_count INTEGER,
  company_name TEXT,
  organization_type TEXT,
  company_logo_url TEXT,
  company_verified BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    j.id,
    j.place,
    j.grade,
    j.mode,
    j.subjects,
    j.session_hours,
    j.days_per_week,
    j.start_time,
    j.hourly_rate,
    j.gender_preference,
    j.notes,
    j.status,
    j.created_at,
    CASE
      WHEN j.status = 'hired' THEN 'Position Filled — Tutor Hired'
      WHEN j.status = 'closed' THEN 'Position Closed'
      ELSE 'Open for Verified Tutors'
    END AS hired_status_label,
    j.poster_type,
    j.vacancy_title,
    j.employment_type,
    j.positions_count,
    (SELECT COUNT(*)::INTEGER FROM public.tutor_job_applications a WHERE a.job_post_id = j.id AND a.status = 'hired') AS hired_count,
    c.company_name,
    c.organization_type,
    c.logo_url AS company_logo_url,
    (c.id IS NOT NULL AND c.is_verified AND c.listing_payment_status = 'paid' AND c.verification_status = 'approved') AS company_verified
  FROM public.tutor_job_posts j
  LEFT JOIN public.companies c ON c.id = j.company_id
  WHERE j.id = p_job_id
    AND j.status IN ('open', 'hired', 'closed')
    AND (j.poster_type <> 'company' OR public.is_company_active(j.posted_by))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_tutor_job(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_tutor_job(UUID) TO anon, authenticated, service_role;

-- 6. Strict Tenant Isolation on public.tutor_job_applications & Guard Update for Company Recruitment RPCs
DROP POLICY IF EXISTS "Applicants can view own job applications" ON public.tutor_job_applications;
DROP POLICY IF EXISTS "tutor_job_apps_select_policy" ON public.tutor_job_applications;
CREATE POLICY "tutor_job_apps_select_policy"
  ON public.tutor_job_applications
  FOR SELECT
  TO authenticated
  USING (
    applicant_id = auth.uid()
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.tutor_job_posts j
      WHERE j.id = job_post_id
        AND j.posted_by = auth.uid()
        AND j.poster_type = 'company'
    )
  );

CREATE OR REPLACE FUNCTION public.guard_tutor_job_application_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_allow_company_rpc BOOLEAN := (
    COALESCE(current_setting('app.company_recruitment_sync', true), '') = 'on'
    AND public.is_company_active(auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.tutor_job_posts j
      WHERE j.id = NEW.job_post_id
        AND j.posted_by = auth.uid()
        AND j.poster_type = 'company'
    )
  );
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
     OR public.is_admin()
     OR v_allow_company_rpc THEN
    RETURN NEW;
  END IF;

  IF COALESCE(auth.role(), '') = 'authenticated' THEN
    IF OLD.status IN ('contacted', 'hired', 'rejected') THEN
      NEW.status := OLD.status;
    ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('hired', 'contacted', 'rejected') THEN
      RAISE EXCEPTION 'Only administrators or the hiring company may update application hiring status.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 7. Company Recruitment RPC 1: Privacy-Safe Applicant Dossier
-- Excludes email, living_address, grade10_result_url, grade12_result_url, and transcript_url!
CREATE OR REPLACE FUNCTION public.get_company_vacancy_applicants(p_job_id UUID)
RETURNS TABLE (
  id UUID,
  job_post_id UUID,
  applicant_id UUID,
  status TEXT,
  created_at TIMESTAMPTZ,
  full_name TEXT,
  avatar_url TEXT,
  is_verified BOOLEAN,
  university_name TEXT,
  cgpa TEXT,
  subjects TEXT[],
  teaching_experience TEXT,
  bio TEXT,
  rating NUMERIC,
  total_sessions INTEGER,
  cover_letter TEXT,
  proposed_hourly_rate NUMERIC,
  phone_number TEXT,
  telegram_username TEXT,
  city TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    a.id,
    a.job_post_id,
    a.applicant_id,
    a.status,
    a.created_at,
    u.full_name,
    u.avatar_url,
    COALESCE(t.is_verified, FALSE) AS is_verified,
    COALESCE(NULLIF(TRIM(a.university_name), ''), u.university_name) AS university_name,
    COALESCE(NULLIF(TRIM(a.cgpa), ''), u.cgpa) AS cgpa,
    COALESCE(t.subjects, u.interested_subjects, '{}'::TEXT[]) AS subjects,
    t.education AS teaching_experience,
    t.bio,
    t.rating,
    t.total_sessions,
    COALESCE(NULLIF(TRIM(a.cover_letter), ''), NULLIF(TRIM(a.education_status), '')) AS cover_letter,
    a.proposed_hourly_rate,
    COALESCE(NULLIF(TRIM(a.phone_number), ''), u.phone) AS phone_number,
    NULLIF(REPLACE(TRIM(COALESCE(NULLIF(a.telegram_username, ''), u.telegram_username, '')), '@', ''), '') AS telegram_username,
    COALESCE(NULLIF(TRIM(u.city), ''), 'Addis Ababa') AS city
  FROM public.tutor_job_applications a
  JOIN public.tutor_job_posts j ON j.id = a.job_post_id
  JOIN public.users u ON u.id = a.applicant_id
  LEFT JOIN public.tutors t ON t.user_id = a.applicant_id
  WHERE a.job_post_id = p_job_id
    AND (
      public.is_admin()
      OR (j.posted_by = auth.uid() AND j.poster_type = 'company')
    )
  ORDER BY
    CASE a.status
      WHEN 'hired' THEN 0
      WHEN 'contacted' THEN 1
      WHEN 'pending' THEN 2
      ELSE 3
    END,
    a.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_company_vacancy_applicants(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_company_vacancy_applicants(UUID) TO authenticated, service_role;

-- 8. Company Recruitment RPC 2: Shortlist / Mark Contacted or Reject
CREATE OR REPLACE FUNCTION public.company_update_application_status(
  p_application_id UUID,
  p_next_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_app public.tutor_job_applications%ROWTYPE;
  v_job public.tutor_job_posts%ROWTYPE;
  v_company public.companies%ROWTYPE;
  v_status TEXT := LOWER(TRIM(COALESCE(p_next_status, '')));
BEGIN
  IF v_status NOT IN ('contacted', 'rejected') THEN
    RAISE EXCEPTION 'Unsupported status transition: %', p_next_status USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_company_active(auth.uid()) AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Your company account must be verified and active to manage applicants.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_app FROM public.tutor_job_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Application not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_job FROM public.tutor_job_posts WHERE id = v_app.job_post_id FOR UPDATE;
  IF v_job.poster_type <> 'company' OR (v_job.posted_by <> auth.uid() AND NOT public.is_admin()) THEN
    RAISE EXCEPTION 'Unauthorized: You may only manage applicants for your own company vacancies.' USING ERRCODE = '42501';
  END IF;

  IF v_app.status = 'hired' THEN
    RAISE EXCEPTION 'Hired applications cannot be moved back to %.', v_status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_company FROM public.companies WHERE id = v_job.company_id;

  PERFORM set_config('app.company_recruitment_sync', 'on', true);

  UPDATE public.tutor_job_applications
  SET status = v_status, updated_at = NOW()
  WHERE id = p_application_id;

  PERFORM set_config('app.company_recruitment_sync', 'off', true);

  INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
  VALUES (
    v_app.applicant_id,
    'tutor_application_update'::public.notification_type,
    CASE WHEN v_status = 'contacted' THEN 'Shortlisted by Organization! ⭐' ELSE 'Application Update' END,
    CASE
      WHEN v_status = 'contacted' THEN
        COALESCE(v_company.company_name, 'An organization') || ' shortlisted your application for ' || COALESCE(v_job.vacancy_title, 'Grade ' || v_job.grade) || ' (' || v_job.place || '). Watch your phone or Telegram.'
      ELSE
        'Thank you for applying to ' || COALESCE(v_company.company_name, 'this organization') || ' (' || COALESCE(v_job.vacancy_title, v_job.grade) || '). Another candidate was selected.'
    END,
    jsonb_build_object('url', '/my-applications', 'job_post_id', v_job.id, 'application_id', v_app.id),
    FALSE
  );

  RETURN jsonb_build_object('success', TRUE, 'status', v_status, 'applicationId', v_app.id);
END;
$$;

REVOKE ALL ON FUNCTION public.company_update_application_status(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.company_update_application_status(UUID, TEXT) TO authenticated, service_role;

-- 9. Company Recruitment RPC 3: Concurrent-Safe Multi-Hire RPC
-- Locks tutor_job_posts row FOR UPDATE; tracks hires strictly via tutor_job_applications.status = 'hired'.
CREATE OR REPLACE FUNCTION public.company_hire_applicant(
  p_job_id UUID,
  p_application_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_job public.tutor_job_posts%ROWTYPE;
  v_app public.tutor_job_applications%ROWTYPE;
  v_company public.companies%ROWTYPE;
  v_hired_before INTEGER := 0;
  v_hired_after INTEGER := 0;
  v_is_filled BOOLEAN := FALSE;
  v_comp RECORD;
BEGIN
  IF NOT public.is_company_active(auth.uid()) AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Your company account must be verified and active to hire applicants.' USING ERRCODE = '42501';
  END IF;

  -- Lock vacancy first to serialize concurrent hires & positions_count edits
  SELECT * INTO v_job FROM public.tutor_job_posts WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vacancy not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_job.poster_type <> 'company' OR (v_job.posted_by <> auth.uid() AND NOT public.is_admin()) THEN
    RAISE EXCEPTION 'Unauthorized: You may only hire applicants for your own company vacancies.' USING ERRCODE = '42501';
  END IF;

  IF v_job.status NOT IN ('open', 'paused') THEN
    RAISE EXCEPTION 'Vacancy must be open or paused to accept new hires.' USING ERRCODE = '22023';
  END IF;

  SELECT COUNT(*)::INTEGER
  INTO v_hired_before
  FROM public.tutor_job_applications
  WHERE job_post_id = p_job_id AND status = 'hired';

  IF v_hired_before >= v_job.positions_count THEN
    RAISE EXCEPTION 'All % positions for this vacancy are already filled.', v_job.positions_count
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_app
  FROM public.tutor_job_applications
  WHERE id = p_application_id AND job_post_id = p_job_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Applicant record not found for this vacancy.' USING ERRCODE = 'P0002';
  END IF;

  IF v_app.status = 'hired' THEN
    RETURN jsonb_build_object('success', TRUE, 'alreadyHired', TRUE, 'hiredCount', v_hired_before, 'positionsCount', v_job.positions_count, 'vacancyClosed', v_job.status = 'hired');
  END IF;

  SELECT * INTO v_company FROM public.companies WHERE id = v_job.company_id;

  PERFORM set_config('app.company_recruitment_sync', 'on', true);

  UPDATE public.tutor_job_applications
  SET status = 'hired', updated_at = NOW()
  WHERE id = p_application_id;

  SELECT COUNT(*)::INTEGER
  INTO v_hired_after
  FROM public.tutor_job_applications
  WHERE job_post_id = p_job_id AND status = 'hired';

  v_is_filled := (v_hired_after >= v_job.positions_count);

  IF v_is_filled THEN
    PERFORM set_config('app.job_payment_sync', 'on', true);
    PERFORM set_config('app.company_hire_rpc', 'on', true);

    UPDATE public.tutor_job_posts
    SET status = 'hired', updated_at = NOW()
    WHERE id = p_job_id;

    PERFORM set_config('app.job_payment_sync', 'off', true);
    PERFORM set_config('app.company_hire_rpc', 'off', true);

    FOR v_comp IN
      UPDATE public.tutor_job_applications
      SET status = 'rejected', updated_at = NOW()
      WHERE job_post_id = p_job_id
        AND id <> p_application_id
        AND status IN ('pending', 'contacted')
      RETURNING id, applicant_id
    LOOP
      INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
      VALUES (
        v_comp.applicant_id,
        'tutor_application_update'::public.notification_type,
        'Position Filled',
        'All seats for ' || COALESCE(v_job.vacancy_title, v_job.grade) || ' at ' || COALESCE(v_company.company_name, 'this organization') || ' have been filled.',
        jsonb_build_object('url', '/my-applications', 'job_post_id', p_job_id, 'application_id', v_comp.id),
        FALSE
      );
    END LOOP;
  END IF;

  PERFORM set_config('app.company_recruitment_sync', 'off', true);

  INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
  VALUES (
    v_app.applicant_id,
    'tutor_hired'::public.notification_type,
    'You Are Selected! 🎉',
    COALESCE(v_company.company_name, 'An organization') || ' selected you for ' || COALESCE(v_job.vacancy_title, v_job.grade) || ' (' || v_job.place || '). Contact: ' || COALESCE(v_company.contact_phone, 'check Company contact details') || '.',
    jsonb_build_object('url', '/my-applications', 'job_post_id', p_job_id, 'application_id', v_app.id),
    FALSE
  );

  RETURN jsonb_build_object(
    'success', TRUE,
    'hiredCount', v_hired_after,
    'positionsCount', v_job.positions_count,
    'vacancyClosed', v_is_filled
  );
END;
$$;

REVOKE ALL ON FUNCTION public.company_hire_applicant(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.company_hire_applicant(UUID, UUID) TO authenticated, service_role;

-- 10. Privacy-Safe Tutor Directory RPC (replaces raw users(*) joins on Web /tutors & /tutors/[id])
CREATE OR REPLACE FUNCTION public.get_public_tutor_directory(p_tutor_id UUID DEFAULT NULL)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  bio TEXT,
  subjects TEXT[],
  grade_levels TEXT[],
  hourly_rate INTEGER,
  rating NUMERIC,
  total_reviews INTEGER,
  total_sessions INTEGER,
  response_rate INTEGER,
  is_online BOOLEAN,
  is_in_person BOOLEAN,
  location TEXT,
  education TEXT,
  availability JSONB,
  is_verified BOOLEAN,
  listing_payment_status TEXT,
  full_name TEXT,
  avatar_url TEXT,
  university_name TEXT,
  city TEXT,
  interested_subjects TEXT[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role TEXT;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    SELECT u.role::text INTO v_caller_role FROM public.users u WHERE u.id = auth.uid();
    IF v_caller_role = 'company' AND NOT public.is_company_active(auth.uid()) THEN
      RAISE EXCEPTION 'Complete your company profile verification and 999 ETB activation to browse tutors.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    t.id,
    t.user_id,
    t.bio,
    t.subjects,
    t.grade_levels,
    t.hourly_rate,
    t.rating,
    t.total_reviews,
    t.total_sessions,
    t.response_rate,
    t.is_online,
    t.is_in_person,
    t.location,
    t.education,
    t.availability,
    t.is_verified,
    t.listing_payment_status,
    u.full_name,
    u.avatar_url,
    u.university_name,
    u.city,
    u.interested_subjects
  FROM public.tutors t
  JOIN public.users u ON u.id = t.user_id
  WHERE t.is_verified = TRUE
    AND t.listing_payment_status = 'paid'
    AND public.tutor_account_is_active(t.user_id)
    AND (p_tutor_id IS NULL OR t.id = p_tutor_id)
  ORDER BY t.rating DESC NULLS LAST, t.total_sessions DESC NULLS LAST;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_tutor_directory(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_tutor_directory(UUID) TO authenticated, service_role;

-- 11. Notify Company Server-Side Whenever a Tutor Applies to a Company Vacancy
CREATE OR REPLACE FUNCTION public.notify_company_on_new_applicant()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_job public.tutor_job_posts%ROWTYPE;
  v_applicant_name TEXT;
BEGIN
  SELECT * INTO v_job FROM public.tutor_job_posts WHERE id = NEW.job_post_id;
  IF NOT FOUND OR v_job.poster_type <> 'company' OR v_job.posted_by IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT full_name INTO v_applicant_name FROM public.users WHERE id = NEW.applicant_id;

  INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
  VALUES (
    v_job.posted_by,
    'company_new_applicant'::public.notification_type,
    'New Tutor Application Received 📋',
    COALESCE(NULLIF(TRIM(v_applicant_name), ''), 'A verified tutor') || ' applied for ' || COALESCE(NULLIF(TRIM(v_job.vacancy_title), ''), 'Grade ' || v_job.grade) || ' (' || v_job.place || ').',
    jsonb_build_object('url', '/company-vacancies?jobId=' || v_job.id::text, 'job_post_id', v_job.id, 'application_id', NEW.id),
    FALSE
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_company_on_new_applicant ON public.tutor_job_applications;
CREATE TRIGGER trg_notify_company_on_new_applicant
  AFTER INSERT ON public.tutor_job_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_company_on_new_applicant();

COMMIT;

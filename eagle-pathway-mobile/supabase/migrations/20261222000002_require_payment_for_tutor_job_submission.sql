-- Migration: 20261222000002_require_payment_for_tutor_job_submission.sql
-- Purpose:
--   1. Prevent parent/student clients from submitting unpaid tutor_job_posts directly.
--   2. Provide atomic RPC `submit_tutor_job_with_payment(...)` that creates the job post
--      and the 999 ETB Telebirr `job_post_fee` payment record in a single transaction
--      (requiring transaction reference ID or uploaded receipt proof).
--   3. Exclude legacy unpaid parent drafts from Admin's active Pending Approval sidebar count.

BEGIN;

-- 1. Update trigger guard so direct non-company, non-admin parent inserts cannot bypass payment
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
  v_paid_job_submit BOOLEAN := (
    COALESCE(current_setting('app.paid_job_submit', true), '') = 'on'
    AND pg_trigger_depth() > 0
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
    -- Company Vacancy Path (preserved)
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

    -- Parent / Student Tutor Request Path: must go through atomic payment submission RPC
    IF TG_OP = 'INSERT' THEN
      IF NOT v_paid_job_submit THEN
        RAISE EXCEPTION 'Please complete the 999 ETB payment step before submitting your tutor request.'
          USING ERRCODE = '42501';
      END IF;

      NEW.posted_by := auth.uid();
      NEW.poster_type := 'parent';
      NEW.company_id := NULL;
      NEW.status := 'submitted';
      NEW.payment_status := 'pending';
      NEW.posting_fee_amount := 999;
      NEW.paid_at := NULL;
      NEW.payment_id := NULL;
      NEW.verified_at := NULL;
      NEW.publication_epoch := 0;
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
      IF COALESCE(OLD.status, '') IN ('submitted', 'verified') THEN
        NEW.status := OLD.status;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 2. Atomic RPC: submit a parent/student tutor request ONLY together with 999 ETB payment proof
CREATE OR REPLACE FUNCTION public.submit_tutor_job_with_payment(
  p_requester_name TEXT,
  p_requester_phone TEXT,
  p_grade TEXT,
  p_mode TEXT,
  p_place TEXT,
  p_subjects TEXT[],
  p_session_hours NUMERIC DEFAULT 2,
  p_days_per_week INTEGER DEFAULT 3,
  p_start_time TEXT DEFAULT '4:00 PM',
  p_hourly_rate NUMERIC DEFAULT 500,
  p_gender_preference TEXT DEFAULT 'both',
  p_notes TEXT DEFAULT NULL,
  p_tutor_id UUID DEFAULT NULL,
  p_transaction_id TEXT DEFAULT NULL,
  p_receipt_path TEXT DEFAULT NULL,
  p_receipt_url TEXT DEFAULT NULL,
  p_receipt_hash TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean_phone TEXT := NULLIF(TRIM(COALESCE(p_requester_phone, '')), '');
  v_clean_grade TEXT := NULLIF(TRIM(COALESCE(p_grade, '')), '');
  v_clean_place TEXT := NULLIF(TRIM(COALESCE(p_place, '')), '');
  v_clean_name TEXT := COALESCE(NULLIF(TRIM(COALESCE(p_requester_name, '')), ''), 'Parent/Student');
  v_clean_mode TEXT := CASE LOWER(TRIM(COALESCE(p_mode, 'hybrid')))
    WHEN 'online' THEN 'online'
    WHEN 'in-person' THEN 'in-person'
    ELSE 'hybrid'
  END;
  v_clean_gender TEXT := CASE LOWER(TRIM(COALESCE(p_gender_preference, 'both')))
    WHEN 'female' THEN 'female'
    WHEN 'male' THEN 'male'
    ELSE 'both'
  END;
  v_clean_txn TEXT := NULLIF(TRIM(COALESCE(p_transaction_id, '')), '');
  v_clean_receipt_path TEXT := NULLIF(TRIM(COALESCE(p_receipt_path, '')), '');
  v_clean_receipt_url TEXT := NULLIF(TRIM(COALESCE(p_receipt_url, '')), '');
  v_clean_receipt_hash TEXT := NULLIF(TRIM(COALESCE(p_receipt_hash, '')), '');
  v_final_txn TEXT;
  v_job_row public.tutor_job_posts%ROWTYPE;
  v_payment_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in before submitting a tutor request.'
      USING ERRCODE = '42501';
  END IF;

  IF v_clean_phone IS NULL THEN
    RAISE EXCEPTION 'Please provide a valid phone number.'
      USING ERRCODE = '22023';
  END IF;

  IF v_clean_grade IS NULL OR v_clean_place IS NULL OR COALESCE(array_length(p_subjects, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Please fill in grade level, location, and at least one subject.'
      USING ERRCODE = '22023';
  END IF;

  IF v_clean_txn IS NULL AND v_clean_receipt_path IS NULL THEN
    RAISE EXCEPTION 'Please enter your Telebirr transaction reference ID or upload your receipt screenshot before submitting.'
      USING ERRCODE = '22023';
  END IF;

  v_final_txn := COALESCE(
    v_clean_txn,
    'SCREENSHOT_' || FLOOR(EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT::TEXT || '_' || SUBSTR(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6)
  );

  PERFORM set_config('app.paid_job_submit', 'on', true);

  INSERT INTO public.tutor_job_posts (
    posted_by,
    poster_type,
    requester_name,
    requester_phone,
    grade,
    mode,
    place,
    subjects,
    session_hours,
    days_per_week,
    start_time,
    hourly_rate,
    gender_preference,
    tutor_id,
    notes,
    status,
    payment_status,
    posting_fee_amount
  )
  VALUES (
    v_uid,
    'parent',
    v_clean_name,
    v_clean_phone,
    v_clean_grade,
    v_clean_mode,
    v_clean_place,
    p_subjects,
    GREATEST(1, COALESCE(p_session_hours, 2)),
    GREATEST(1, COALESCE(p_days_per_week, 3)),
    COALESCE(NULLIF(TRIM(COALESCE(p_start_time, '')), ''), '4:00 PM'),
    GREATEST(100, COALESCE(p_hourly_rate, 500)),
    v_clean_gender,
    p_tutor_id,
    NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    'submitted',
    'pending',
    999
  )
  RETURNING * INTO v_job_row;

  INSERT INTO public.payments (
    user_id,
    reference_id,
    payment_type,
    method,
    amount,
    transaction_id,
    receipt_path,
    receipt_url,
    receipt_hash,
    status,
    verification_status
  )
  VALUES (
    v_uid,
    v_job_row.id,
    'job_post_fee',
    'telebirr',
    999,
    v_final_txn,
    v_clean_receipt_path,
    v_clean_receipt_url,
    v_clean_receipt_hash,
    'pending',
    'pending_verification'
  )
  RETURNING id INTO v_payment_id;

  PERFORM set_config('app.paid_job_submit', 'off', true);

  RETURN jsonb_build_object(
    'id', v_job_row.id,
    'payment_id', v_payment_id,
    'requester_name', v_job_row.requester_name,
    'requester_phone', v_job_row.requester_phone,
    'grade', v_job_row.grade,
    'mode', v_job_row.mode,
    'place', v_job_row.place,
    'subjects', v_job_row.subjects,
    'hourly_rate', v_job_row.hourly_rate,
    'status', v_job_row.status,
    'payment_status', 'pending',
    'created_at', v_job_row.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_tutor_job_with_payment(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], NUMERIC, INTEGER, TEXT, NUMERIC, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.submit_tutor_job_with_payment(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], NUMERIC, INTEGER, TEXT, NUMERIC, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT
) TO authenticated;

-- 3. Update admin_get_sidebar_counts so abandoned unpaid parent drafts do not inflate Pending Approval count
CREATE OR REPLACE FUNCTION public.admin_get_sidebar_counts()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_direct_unread BIGINT := 0;
  v_room_unread BIGINT := 0;
  v_pending_finance BIGINT := 0;
  v_pending_tutors BIGINT := 0;
  v_pending_documents BIGINT := 0;
  v_pending_career_apps BIGINT := 0;
  v_pending_companies BIGINT := 0;
  v_pending_company_vacancies BIGINT := 0;
  v_pending_tutor_jobs BIGINT := 0;
  v_pending_ref_rewards BIGINT := 0;
  v_pending_ref_payouts BIGINT := 0;
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.is_admin()) THEN
    RAISE EXCEPTION 'Unauthorized: admin privileges required' USING ERRCODE = '42501';
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT COUNT(*) INTO v_direct_unread
    FROM public.messages m
    WHERE m.conversation_id IS NULL
      AND m.recipient_id = v_uid
      AND COALESCE(m.is_read, FALSE) = FALSE;

    SELECT COUNT(*) INTO v_room_unread
    FROM public.conversation_participants cp
    JOIN public.messages m ON m.conversation_id = cp.conversation_id
    WHERE cp.user_id = v_uid
      AND m.sender_id <> v_uid
      AND NOT COALESCE(m.is_system, FALSE)
      AND m.created_at > cp.last_read_at;
  END IF;

  SELECT COUNT(*) INTO v_pending_finance
  FROM public.payments
  WHERE verification_status IN ('manual_review', 'pending_verification');

  SELECT COUNT(*) INTO v_pending_tutors
  FROM public.tutors
  WHERE is_verified = FALSE;

  SELECT COUNT(*) INTO v_pending_documents
  FROM public.documents
  WHERE status = 'pending';

  SELECT COUNT(*) INTO v_pending_career_apps
  FROM public.job_applications
  WHERE status = 'pending';

  SELECT COUNT(*) INTO v_pending_companies
  FROM public.companies
  WHERE verification_status = 'pending';

  SELECT COUNT(*) INTO v_pending_company_vacancies
  FROM public.tutor_job_posts
  WHERE poster_type = 'company'
    AND status IN ('submitted', 'verified');

  SELECT COUNT(*) INTO v_pending_tutor_jobs
  FROM public.tutor_job_posts
  WHERE (poster_type IS NULL OR poster_type <> 'company')
    AND status IN ('submitted', 'verified')
    AND payment_status <> 'unpaid';

  SELECT COUNT(*) INTO v_pending_ref_rewards
  FROM public.referral_rewards
  WHERE status = 'pending';

  SELECT COUNT(*) INTO v_pending_ref_payouts
  FROM public.referral_payout_requests
  WHERE status IN ('pending', 'approved');

  RETURN jsonb_build_object(
    'unread_messages', COALESCE(v_direct_unread, 0) + COALESCE(v_room_unread, 0),
    'pending_finance', COALESCE(v_pending_finance, 0),
    'pending_tutors', COALESCE(v_pending_tutors, 0),
    'pending_documents', COALESCE(v_pending_documents, 0),
    'pending_career_apps', COALESCE(v_pending_career_apps, 0),
    'pending_companies', COALESCE(v_pending_companies, 0) + COALESCE(v_pending_company_vacancies, 0),
    'pending_tutor_jobs', COALESCE(v_pending_tutor_jobs, 0),
    'pending_referrals', COALESCE(v_pending_ref_rewards, 0) + COALESCE(v_pending_ref_payouts, 0)
  );
END;
$$;

COMMIT;

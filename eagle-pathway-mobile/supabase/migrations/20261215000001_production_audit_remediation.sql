-- ============================================================================
-- Migration: Production Audit Remediation (Zero-Commission, RLS, Jobs, Notifs)
-- Preserves all historical bookings, payments, profiles, and agreements.
-- Adds zero-commission trigger for new bookings, locks down tutors anon RLS,
-- fixes broken booking RPC/policies, adds cover_letter & proposed_hourly_rate
-- to tutor_job_applications, and fixes notification targeting & deep links.
-- ============================================================================

-- 1. Extend notification_type enum (must run before BEGIN/COMMIT transaction)
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'tutor_job_posted';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'tutor_listing_activated';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'tutor_hired';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'tutor_job_alert';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'tutor_application_update';

BEGIN;

-- ============================================================================
-- PRIORITY 2: Close Public Tutor Directory RLS Leak & Respect Suspension Status
-- ============================================================================

-- Helper runs SECURITY DEFINER to inspect public.users without triggering 42P17 RLS loops
CREATE OR REPLACE FUNCTION public.tutor_account_is_active(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = p_user_id
      AND COALESCE(u.is_suspended, FALSE) = FALSE
      AND COALESCE(u.is_archived, FALSE) = FALSE
      AND COALESCE(u.role::text, '') <> 'archived'
  );
$$;

REVOKE ALL ON FUNCTION public.tutor_account_is_active(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tutor_account_is_active(UUID) TO anon, authenticated, service_role;

-- Drop EVERY existing FOR SELECT policy on public.tutors (including any legacy permissive policy)
DO $$
DECLARE
  v_pol TEXT;
BEGIN
  FOR v_pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'tutors'
      AND cmd = 'SELECT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.tutors', v_pol);
  END LOOP;
END $$;

CREATE POLICY "tutors_select_policy"
  ON public.tutors
  FOR SELECT
  USING (
    auth.uid() = user_id
    OR public.is_admin()
    OR (
      is_verified = TRUE
      AND listing_payment_status = 'paid'
      AND public.tutor_account_is_active(user_id)
    )
    OR public.student_has_booking_with_tutor(id, auth.uid())
  );

-- ============================================================================
-- PRIORITY 1, 4 & 8: Zero-Commission Bookings Trigger, Client Scope, RPC & Payout RLS
-- ============================================================================

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS client_agreement_scope TEXT,
  ADD COLUMN IF NOT EXISTS payment_method TEXT,
  ADD COLUMN IF NOT EXISTS transaction_ref TEXT;

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_client_agreement_scope_check;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_client_agreement_scope_check
  CHECK (
    client_agreement_scope IS NULL
    OR client_agreement_scope IN ('new_client', 'existing_client')
  );

-- Server-authoritative booking pricing trigger:
--   * Zero platform commission (platform_fee = 0) enforced for new bookings.
--   * Existing historical booking rows keep their recorded total_amount and platform_fee intact.
--   * Distinguishes 'new_client' vs 'existing_client' without inventing a synthetic legacy commission.
CREATE OR REPLACE FUNCTION public.enforce_booking_amounts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_rate NUMERIC;
  v_duration NUMERIC;
  v_has_prior_agreement BOOLEAN := FALSE;
BEGIN
  SELECT hourly_rate INTO v_rate
  FROM public.tutors
  WHERE id = NEW.tutor_id;

  IF v_rate IS NULL OR v_rate <= 0 THEN
    RAISE EXCEPTION 'Tutor hourly rate must be configured before booking this tutor.'
      USING ERRCODE = '22023';
  END IF;

  v_duration := COALESCE(NEW.duration_hours, 1);
  IF v_duration <= 0 THEN
    RAISE EXCEPTION 'Booking duration must be positive.'
      USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT (
      EXISTS (
        SELECT 1
        FROM public.bookings b
        WHERE b.student_id = NEW.student_id
          AND b.tutor_id = NEW.tutor_id
          AND b.status <> 'cancelled'
      )
      OR EXISTS (
        SELECT 1
        FROM public.tutor_agreements ta
        WHERE ta.student_id = NEW.student_id
          AND ta.tutor_id = NEW.tutor_id
      )
    )
    INTO v_has_prior_agreement;

    NEW.client_agreement_scope := CASE
      WHEN v_has_prior_agreement THEN 'existing_client'
      ELSE 'new_client'
    END;

    -- Zero-commission policy on new bookings (no new fee added or invented)
    NEW.platform_fee := 0;
    NEW.total_amount := ROUND(v_rate * v_duration);
    RETURN NEW;
  END IF;

  -- On UPDATE: preserve historical agreements where platform_fee > 0 unless an admin explicitly edits prices
  IF TG_OP = 'UPDATE' THEN
    IF COALESCE(OLD.platform_fee, 0) > 0 THEN
      IF NOT public.is_admin() AND COALESCE(auth.role(), '') <> 'service_role' THEN
        NEW.total_amount := OLD.total_amount;
        NEW.platform_fee := OLD.platform_fee;
        NEW.client_agreement_scope := OLD.client_agreement_scope;
      END IF;
      RETURN NEW;
    END IF;

    IF NEW.tutor_id IS DISTINCT FROM OLD.tutor_id
       OR NEW.duration_hours IS DISTINCT FROM OLD.duration_hours THEN
      NEW.platform_fee := 0;
      NEW.total_amount := ROUND(v_rate * v_duration);
    ELSIF COALESCE(auth.role(), '') = 'authenticated' AND NOT public.is_admin() THEN
      NEW.platform_fee := COALESCE(OLD.platform_fee, 0);
      NEW.total_amount := OLD.total_amount;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_enforce_booking_amounts ON public.bookings;
CREATE TRIGGER tr_enforce_booking_amounts
  BEFORE INSERT OR UPDATE OF tutor_id, duration_hours, total_amount, platform_fee
  ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_booking_amounts();

-- Drop any existing reserve_tutor_slot overloads to prevent PGRST203 resolution ambiguity
DO $$
DECLARE
  v_sig TEXT;
BEGIN
  FOR v_sig IN
    SELECT oid::regprocedure::text
    FROM pg_proc
    WHERE proname = 'reserve_tutor_slot'
      AND pronamespace = 'public'::regnamespace
  LOOP
    EXECUTE 'DROP FUNCTION IF EXISTS ' || v_sig;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.reserve_tutor_slot(
  p_tutor_id UUID,
  p_student_id UUID,
  p_session_time TEXT,
  p_subject TEXT DEFAULT 'General Tutoring',
  p_hourly_rate NUMERIC DEFAULT 400,
  p_duration_hours NUMERIC DEFAULT 1,
  p_session_date DATE DEFAULT NULL,
  p_session_type public.session_type DEFAULT 'online'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_existing_id UUID;
  v_new_booking_id UUID;
  v_date DATE;
  v_time TIME;
  v_rate NUMERIC;
  v_duration NUMERIC := GREATEST(COALESCE(p_duration_hours, 1), 0.5);
  v_clean_time TEXT := TRIM(COALESCE(p_session_time, ''));
BEGIN
  IF COALESCE(auth.role(), '') = 'authenticated' AND NOT public.is_admin() AND auth.uid() <> p_student_id THEN
    RAISE EXCEPTION 'Unauthorized: You can only reserve sessions for your own account.'
      USING ERRCODE = '42501';
  END IF;

  IF v_clean_time ~ 'T' OR v_clean_time ~ '^\d{4}-\d{2}-\d{2}' THEN
    v_date := COALESCE(p_session_date, (v_clean_time::timestamptz AT TIME ZONE 'UTC')::date);
    v_time := (v_clean_time::timestamptz AT TIME ZONE 'UTC')::time;
  ELSE
    v_date := COALESCE(p_session_date, CURRENT_DATE);
    v_time := COALESCE(NULLIF(v_clean_time, ''), '09:00')::time;
  END IF;

  SELECT hourly_rate INTO v_rate FROM public.tutors WHERE id = p_tutor_id;
  v_rate := COALESCE(NULLIF(v_rate, 0), p_hourly_rate, 400);

  SELECT id INTO v_existing_id
  FROM public.bookings
  WHERE tutor_id = p_tutor_id
    AND session_date = v_date
    AND session_time = v_time
    AND status <> 'cancelled'
  FOR UPDATE;

  IF v_existing_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'SLOT_TAKEN',
      'message', 'This session time slot has already been booked by another student. Please select a different time.'
    );
  END IF;

  INSERT INTO public.bookings (
    tutor_id,
    student_id,
    session_date,
    session_time,
    duration_hours,
    session_type,
    subject,
    total_amount,
    platform_fee,
    status,
    created_at
  ) VALUES (
    p_tutor_id,
    p_student_id,
    v_date,
    v_time,
    v_duration,
    COALESCE(p_session_type, 'online'),
    COALESCE(NULLIF(TRIM(p_subject), ''), 'General Tutoring'),
    ROUND(v_rate * v_duration),
    0,
    'confirmed'::public.booking_status,
    NOW()
  ) RETURNING id INTO v_new_booking_id;

  RETURN jsonb_build_object(
    'success', true,
    'booking_id', v_new_booking_id,
    'message', 'Session slot successfully reserved.'
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object(
    'success', false,
    'code', SQLSTATE,
    'message', SQLERRM
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_tutor_slot(UUID, UUID, TEXT, TEXT, NUMERIC, NUMERIC, DATE, public.session_type) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_tutor_slot(UUID, UUID, TEXT, TEXT, NUMERIC, NUMERIC, DATE, public.session_type) TO authenticated, service_role;

-- Fix tutor_payouts RLS so tutors can view and insert their own payout requests using tutors.id -> tutors.user_id
DO $$
DECLARE
  v_pol TEXT;
BEGIN
  FOR v_pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'tutor_payouts'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.tutor_payouts', v_pol);
  END LOOP;
END $$;

CREATE POLICY "tutor_payouts_select_policy"
  ON public.tutor_payouts
  FOR SELECT
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.tutors t
      WHERE t.id = tutor_id AND t.user_id = auth.uid()
    )
    OR tutor_id = auth.uid()
  );

CREATE POLICY "tutor_payouts_insert_policy"
  ON public.tutor_payouts
  FOR INSERT
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.tutors t
      WHERE t.id = tutor_id AND t.user_id = auth.uid()
    )
  );

CREATE POLICY "tutor_payouts_update_admin_policy"
  ON public.tutor_payouts
  FOR UPDATE
  USING (public.is_admin());

-- ============================================================================
-- PRIORITY 3: Fix Job Application Schema, Duplication, & Status Preservation
-- ============================================================================

ALTER TABLE public.tutor_job_applications
  ADD COLUMN IF NOT EXISTS cover_letter TEXT,
  ADD COLUMN IF NOT EXISTS proposed_hourly_rate NUMERIC;

CREATE UNIQUE INDEX IF NOT EXISTS uq_tutor_job_application_pair
  ON public.tutor_job_applications (job_post_id, applicant_id);

CREATE OR REPLACE FUNCTION public.guard_tutor_job_application_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'authenticated' AND NOT public.is_admin() THEN
    -- Applicants updating their own application cannot revert progressed/hired/rejected decisions back to pending
    IF OLD.status IN ('contacted', 'hired', 'rejected') THEN
      NEW.status := OLD.status;
    ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('hired', 'contacted', 'rejected') THEN
      RAISE EXCEPTION 'Only administrators can change application hiring status.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_tutor_job_application_update ON public.tutor_job_applications;
CREATE TRIGGER trg_guard_tutor_job_application_update
  BEFORE UPDATE ON public.tutor_job_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_tutor_job_application_update();

-- ============================================================================
-- PRIORITY 6 & 7: Strict Push Token Targeting, Deep Links & Refund Guard
-- ============================================================================

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS data JSONB DEFAULT '{}'::jsonb;

-- Only push tutor job notifications to currently verified, 999 ETB-paid, non-suspended tutors
CREATE OR REPLACE FUNCTION public.get_approved_tutor_push_tokens()
RETURNS TABLE (user_id UUID, token TEXT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT pt.user_id, pt.token
  FROM public.push_tokens pt
  JOIN public.users u ON u.id = pt.user_id
  JOIN public.tutors t ON t.user_id = u.id
  WHERE (u.role::text = 'tutor' OR u.active_role::text = 'tutor')
    AND t.is_verified = TRUE
    AND t.listing_payment_status = 'paid'
    AND public.tutor_account_is_active(u.id);
$$;

CREATE OR REPLACE FUNCTION public.sync_tutor_listing_from_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_was_paid BOOLEAN := FALSE;
  v_should_notify BOOLEAN := FALSE;
  v_other_approved_exists BOOLEAN := FALSE;
BEGIN
  IF NEW.payment_type <> 'tutor_listing' THEN
    RETURN NEW;
  END IF;

  PERFORM set_config('app.tutor_payment_sync', 'on', true);

  INSERT INTO public.tutors (user_id, listing_payment_status, listing_fee_amount)
  VALUES (NEW.user_id, 'unpaid', 999)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT (listing_payment_status = 'paid')
  INTO v_was_paid
  FROM public.tutors
  WHERE user_id = NEW.user_id;

  IF NEW.verification_status = 'verified'
     AND NEW.status::text = 'approved'
     AND COALESCE(NEW.amount, 0) >= 999 THEN

    UPDATE public.tutors
    SET
      listing_payment_status = 'paid',
      listing_paid_at = COALESCE(listing_paid_at, NEW.verified_at, NOW()),
      listing_payment_id = NEW.id,
      is_verified = TRUE
    WHERE user_id = NEW.user_id;

    UPDATE public.users
    SET is_verified = TRUE
    WHERE id = NEW.user_id;

    UPDATE public.tutor_applications
    SET status = 'approved', reviewed_at = COALESCE(reviewed_at, NOW())
    WHERE tutor_id = NEW.user_id AND status = 'pending';

    IF NOT COALESCE(v_was_paid, FALSE) THEN
      v_should_notify := TRUE;
    END IF;

  ELSIF NEW.status::text = 'refunded' OR NEW.verification_status = 'refunded' THEN
    -- Protect active tutors if a separate unrelated/superseded payment row is refunded
    SELECT EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.user_id = NEW.user_id
        AND p.id <> NEW.id
        AND p.payment_type = 'tutor_listing'
        AND p.status::text = 'approved'
        AND p.verification_status = 'verified'
        AND COALESCE(p.amount, 0) >= 999
    ) INTO v_other_approved_exists;

    IF NOT v_other_approved_exists THEN
      UPDATE public.tutors
      SET
        listing_payment_status = 'refunded',
        listing_payment_id = NEW.id,
        is_verified = FALSE
      WHERE user_id = NEW.user_id
        AND (listing_payment_id IS NULL OR listing_payment_id = NEW.id OR listing_payment_status <> 'paid');

      UPDATE public.users
      SET is_verified = FALSE
      WHERE id = NEW.user_id;
    END IF;

  ELSIF NEW.status::text IN ('failed', 'rejected') OR NEW.verification_status = 'rejected' THEN
    UPDATE public.tutors
    SET
      listing_payment_status = 'failed',
      listing_payment_id = NEW.id
    WHERE user_id = NEW.user_id
      AND listing_payment_status <> 'paid';

  ELSIF NEW.status::text = 'pending' THEN
    UPDATE public.tutors
    SET
      listing_payment_status = 'pending',
      listing_payment_id = NEW.id
    WHERE user_id = NEW.user_id
      AND listing_payment_status <> 'paid';
  END IF;

  PERFORM set_config('app.tutor_payment_sync', 'off', true);

  IF v_should_notify THEN
    INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
    VALUES (
      NEW.user_id,
      'tutor_listing_activated'::public.notification_type,
      'Tutor Listing Activated! 🎉',
      'Your 999 ETB registration fee is verified. Your tutor profile is now active and you can apply to open tutoring jobs!',
      jsonb_build_object('url', '/tutor-jobs'),
      FALSE
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_job_post_from_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_was_paid BOOLEAN := FALSE;
  v_job_status TEXT;
  v_should_notify BOOLEAN := FALSE;
BEGIN
  IF NEW.payment_type <> 'job_post_fee' OR NEW.reference_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM set_config('app.job_payment_sync', 'on', true);

  SELECT (payment_status = 'paid'), status
  INTO v_was_paid, v_job_status
  FROM public.tutor_job_posts
  WHERE id = NEW.reference_id;

  IF NEW.verification_status = 'verified'
     AND NEW.status::text = 'approved'
     AND COALESCE(NEW.amount, 0) >= 999 THEN

    UPDATE public.tutor_job_posts
    SET
      payment_status = 'paid',
      paid_at = COALESCE(paid_at, NEW.verified_at, NOW()),
      payment_id = NEW.id
    WHERE id = NEW.reference_id;

    IF NOT COALESCE(v_was_paid, FALSE) THEN
      v_should_notify := TRUE;
    END IF;

  ELSIF NEW.status::text = 'refunded' OR NEW.verification_status = 'refunded' THEN
    UPDATE public.tutor_job_posts
    SET
      payment_status = 'refunded',
      payment_id = NEW.id
    WHERE id = NEW.reference_id;

  ELSIF NEW.status::text IN ('failed', 'rejected') OR NEW.verification_status = 'rejected' THEN
    UPDATE public.tutor_job_posts
    SET
      payment_status = 'failed',
      payment_id = NEW.id
    WHERE id = NEW.reference_id
      AND payment_status <> 'paid';

  ELSIF NEW.status::text = 'pending' THEN
    UPDATE public.tutor_job_posts
    SET
      payment_status = 'pending',
      payment_id = NEW.id
    WHERE id = NEW.reference_id
      AND payment_status <> 'paid';
  END IF;

  PERFORM set_config('app.job_payment_sync', 'off', true);

  IF v_should_notify THEN
    INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
    VALUES (
      NEW.user_id,
      'tutor_application_update'::public.notification_type,
      'Job Request Payment Verified! 🎉',
      CASE
        WHEN v_job_status = 'open'
          THEN 'Your 999 ETB job posting fee is confirmed and your tutor request is live!'
        ELSE 'Your 999 ETB job posting fee is verified. Our team is reviewing and publishing your tutor request shortly!'
      END,
      jsonb_build_object('url', '/request-tutor', 'job_post_id', NEW.reference_id),
      FALSE
    );
  END IF;

  RETURN NEW;
END;
$$;

COMMIT;

-- ============================================================================
-- Migration: Tutor Registration / Listing Fee (999 ETB)
-- Adds listing_payment_status tracking on public.tutors, grandfathers existing
-- tutors for zero disruption, hardens payments anti-replay & client guards,
-- adds atomic backend activation trigger, and enforces paid-listing job gate.
-- ============================================================================

BEGIN;

-- 1. Extend public.tutors with listing payment tracking
ALTER TABLE public.tutors
  ADD COLUMN IF NOT EXISTS listing_payment_status TEXT NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS listing_fee_amount NUMERIC NOT NULL DEFAULT 999,
  ADD COLUMN IF NOT EXISTS listing_paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS listing_payment_id UUID REFERENCES public.payments(id) ON DELETE SET NULL;

ALTER TABLE public.tutors DROP CONSTRAINT IF EXISTS tutors_listing_payment_status_check;
ALTER TABLE public.tutors
  ADD CONSTRAINT tutors_listing_payment_status_check
  CHECK (listing_payment_status IN ('unpaid', 'pending', 'paid', 'failed', 'refunded'));

-- Update existing protect_tutor_verification() trigger function (if attached in live DB)
-- so Supabase SQL Editor migrations, service_role / Edge Functions, and internal
-- payment verification triggers (app.tutor_payment_sync = 'on') are permitted, while
-- direct client attempts by non-admins to alter is_verified remain blocked.
CREATE OR REPLACE FUNCTION public.protect_tutor_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF COALESCE(current_setting('app.tutor_payment_sync', true), '') = 'on' THEN
    RETURN NEW;
  END IF;

  IF session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' AND COALESCE(NEW.is_verified, FALSE) = FALSE THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.is_verified IS NOT DISTINCT FROM OLD.is_verified THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Only administrators can modify tutor verification status.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

-- Existing tutors rollout:
-- 1) Ensure every existing user with role='tutor' has a trackable row in public.tutors.
INSERT INTO public.tutors (user_id, listing_payment_status, listing_fee_amount, is_verified)
SELECT u.id, 'unpaid', 999, FALSE
FROM public.users u
WHERE (u.role = 'tutor' OR u.active_role = 'tutor')
  AND NOT EXISTS (SELECT 1 FROM public.tutors t WHERE t.user_id = u.id);

-- 2) Require the 999 ETB listing fee for all existing tutors who have not yet paid
--    a verified tutor_listing fee (existing student bookings remain protected by RLS).
UPDATE public.tutors t
SET
  listing_payment_status = CASE
    WHEN EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.user_id = t.user_id
        AND p.payment_type = 'tutor_listing'
        AND p.verification_status = 'verified'
        AND p.status = 'approved'
        AND COALESCE(p.amount, 0) >= 999
    ) THEN 'paid'
    ELSE 'unpaid'
  END,
  is_verified = CASE
    WHEN EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.user_id = t.user_id
        AND p.payment_type = 'tutor_listing'
        AND p.verification_status = 'verified'
        AND p.status = 'approved'
        AND COALESCE(p.amount, 0) >= 999
    ) THEN TRUE
    ELSE FALSE
  END;

CREATE INDEX IF NOT EXISTS idx_tutors_listing_status
  ON public.tutors (is_verified, listing_payment_status);

-- 2. Harden public.payments schema & anti-replay constraints
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS bank_verification_data JSONB,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_receipt_hash
  ON public.payments (receipt_hash)
  WHERE receipt_hash IS NOT NULL;

-- Prevent duplicate active or pending 999 ETB listing charges per tutor
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_one_active_tutor_listing
  ON public.payments (user_id)
  WHERE payment_type = 'tutor_listing' AND status IN ('pending', 'approved');

-- 3. Prevent authenticated non-admin clients from forging verified payments
CREATE OR REPLACE FUNCTION public.guard_payments_client_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'authenticated' AND NOT public.is_admin() THEN
    NEW.user_id := auth.uid();
    NEW.status := 'pending';
    NEW.verification_status := 'pending_verification';
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.verified_at := NULL;
    NEW.admin_notes := NULL;

    IF NEW.payment_type = 'tutor_listing' THEN
      NEW.amount := 999;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_payments_client_insert ON public.payments;
CREATE TRIGGER trg_guard_payments_client_insert
  BEFORE INSERT ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_payments_client_insert();

-- 4. Guard public.tutors so clients cannot self-activate or bypass payment
CREATE OR REPLACE FUNCTION public.enforce_tutor_listing_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_internal_sync TEXT := COALESCE(current_setting('app.tutor_payment_sync', true), '');
BEGIN
  IF v_internal_sync = 'on' THEN
    RETURN NEW;
  END IF;

  IF COALESCE(auth.role(), '') = 'authenticated' AND NOT public.is_admin() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.listing_payment_status := 'unpaid';
      NEW.listing_paid_at := NULL;
      NEW.listing_payment_id := NULL;
      NEW.is_verified := FALSE;
    ELSIF TG_OP = 'UPDATE' THEN
      NEW.listing_payment_status := OLD.listing_payment_status;
      NEW.listing_fee_amount := OLD.listing_fee_amount;
      NEW.listing_paid_at := OLD.listing_paid_at;
      NEW.listing_payment_id := OLD.listing_payment_id;
      NEW.is_verified := OLD.is_verified;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_tutor_listing_guard ON public.tutors;
CREATE TRIGGER trg_enforce_tutor_listing_guard
  BEFORE INSERT OR UPDATE ON public.tutors
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_tutor_listing_guard();

-- 5. Atomic server-side activation when tutor_listing payment changes status
CREATE OR REPLACE FUNCTION public.sync_tutor_listing_from_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_was_paid BOOLEAN := FALSE;
  v_should_notify BOOLEAN := FALSE;
BEGIN
  IF NEW.payment_type <> 'tutor_listing' THEN
    RETURN NEW;
  END IF;

  PERFORM set_config('app.tutor_payment_sync', 'on', true);

  -- Ensure a tutor row exists for this user
  INSERT INTO public.tutors (user_id, listing_payment_status, listing_fee_amount)
  VALUES (NEW.user_id, 'unpaid', 999)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT (listing_payment_status = 'paid')
  INTO v_was_paid
  FROM public.tutors
  WHERE user_id = NEW.user_id;

  IF NEW.verification_status = 'verified'
     AND NEW.status = 'approved'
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

  ELSIF COALESCE(NEW.admin_notes, '') LIKE '[REFUNDED]%' THEN
    UPDATE public.tutors
    SET
      listing_payment_status = 'refunded',
      listing_payment_id = NEW.id,
      is_verified = FALSE
    WHERE user_id = NEW.user_id;

    UPDATE public.users
    SET is_verified = FALSE
    WHERE id = NEW.user_id;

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
    INSERT INTO public.notifications (user_id, type, title, body, is_read)
    VALUES (
      NEW.user_id,
      'application_update',
      'Tutor Listing Activated! 🎉',
      'Your 999 ETB registration fee is verified. Your tutor profile is now active and you can apply to open tutoring jobs!',
      FALSE
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_tutor_listing_from_payment ON public.payments;
CREATE TRIGGER trg_sync_tutor_listing_from_payment
  AFTER INSERT OR UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_tutor_listing_from_payment();

-- 6. Enforce paid listing visibility in tutors RLS (own profile, admin, existing bookings, or paid & verified)
-- Uses a SECURITY DEFINER helper so tutors_select_policy -> bookings -> bookings_select_policy -> tutors never triggers 42P17 recursion.
CREATE OR REPLACE FUNCTION public.student_has_booking_with_tutor(p_tutor_id UUID, p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.tutor_id = p_tutor_id AND b.student_id = p_student_id
  );
$$;

DROP POLICY IF EXISTS "tutors_select_policy" ON public.tutors;
CREATE POLICY "tutors_select_policy"
  ON public.tutors
  FOR SELECT
  USING (
    auth.uid() = user_id
    OR public.is_admin()
    OR (is_verified = TRUE AND listing_payment_status = 'paid')
    OR public.student_has_booking_with_tutor(id, auth.uid())
  );

-- Ensure tutors can insert/update their own tutor profile row (guarded by trg_enforce_tutor_listing_guard)
DROP POLICY IF EXISTS "tutors_insert_own_policy" ON public.tutors;
CREATE POLICY "tutors_insert_own_policy"
  ON public.tutors
  FOR INSERT
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "tutors_update_own_policy" ON public.tutors;
CREATE POLICY "tutors_update_own_policy"
  ON public.tutors
  FOR UPDATE
  USING (auth.uid() = user_id OR public.is_admin());

-- 7. Enforce paid listing gate on tutor_job_applications at database level
CREATE OR REPLACE FUNCTION public.enforce_paid_tutor_job_application()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_applicant UUID;
BEGIN
  IF COALESCE(auth.role(), '') = 'authenticated' AND NOT public.is_admin() THEN
    v_applicant := COALESCE(NEW.applicant_id, auth.uid());
    IF NOT EXISTS (
      SELECT 1
      FROM public.tutors t
      WHERE t.user_id = v_applicant
        AND t.listing_payment_status = 'paid'
        AND t.is_verified = TRUE
    ) THEN
      RAISE EXCEPTION 'Tutor listing activation (999 ETB) is required before applying to tutoring jobs.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'tutor_job_applications'
  ) THEN
    DROP TRIGGER IF EXISTS trg_enforce_paid_tutor_job_application ON public.tutor_job_applications;
    CREATE TRIGGER trg_enforce_paid_tutor_job_application
      BEFORE INSERT ON public.tutor_job_applications
      FOR EACH ROW
      EXECUTE FUNCTION public.enforce_paid_tutor_job_application();
  END IF;
END $$;

COMMIT;

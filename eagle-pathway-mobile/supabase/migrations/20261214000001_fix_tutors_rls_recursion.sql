-- ============================================================================
-- Hotfix:
-- 1. Break circular RLS recursion (42P17) between users, tutors, and bookings
-- 2. Align legacy tutors whose active_role/roles drifted to 'student'
-- 3. Update tutor listing fee to 999 ETB across defaults & triggers
-- ============================================================================

BEGIN;

-- 1. Fix RLS recursion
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

-- 2. Align legacy tutors whose primary role is 'tutor' but active_role/roles drifted to 'student'
ALTER TABLE public.users DISABLE TRIGGER USER;

UPDATE public.users
SET
  active_role = 'tutor',
  roles = ARRAY['tutor']::text[]
WHERE role = 'tutor'
  AND (active_role IS DISTINCT FROM 'tutor');

ALTER TABLE public.users ENABLE TRIGGER USER;

-- 3. Update tutor listing fee to 999 ETB
ALTER TABLE public.tutors
  ALTER COLUMN listing_fee_amount SET DEFAULT 999;

UPDATE public.tutors
SET listing_fee_amount = 999
WHERE listing_payment_status <> 'paid'
  AND COALESCE(listing_fee_amount, 0) <> 999;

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

COMMIT;

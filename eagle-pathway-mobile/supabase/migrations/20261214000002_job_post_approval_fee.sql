-- ============================================================================
-- Migration: Parent / Job Request Approval Fee (999 ETB)
-- Extends tutor_job_posts with payment_status tracking, secures submission status
-- and payment amounts via server triggers, prevents duplicate active job charges,
-- and adds atomic job_post_fee synchronization + requester RLS policies.
-- ============================================================================

BEGIN;

-- 1. Extend public.tutor_job_posts with 999 ETB payment tracking
ALTER TABLE public.tutor_job_posts
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS posting_fee_amount NUMERIC NOT NULL DEFAULT 999,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payment_id UUID REFERENCES public.payments(id) ON DELETE SET NULL;

ALTER TABLE public.tutor_job_posts DROP CONSTRAINT IF EXISTS tutor_job_posts_payment_status_check;
ALTER TABLE public.tutor_job_posts
  ADD CONSTRAINT tutor_job_posts_payment_status_check
  CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'failed', 'refunded'));

ALTER TABLE public.tutor_job_posts
  ALTER COLUMN status SET DEFAULT 'submitted';

-- Backfill existing pre-migration open/hired/closed jobs so live tutor listings are unaffected,
-- while any existing unapproved 'submitted' jobs remain tracked as unpaid unless already paid.
UPDATE public.tutor_job_posts
SET payment_status = 'paid',
    paid_at = COALESCE(paid_at, verified_at, created_at)
WHERE status IN ('open', 'hired', 'closed')
  AND payment_status = 'unpaid';

CREATE INDEX IF NOT EXISTS idx_tutor_job_posts_payment_status
  ON public.tutor_job_posts (status, payment_status, posted_by);

-- 2. Prevent duplicate pending/approved 999 ETB fee payments per job post
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_one_active_job_post
  ON public.payments (reference_id)
  WHERE payment_type = 'job_post_fee' AND reference_id IS NOT NULL AND status IN ('pending', 'approved');

-- 3. Update payments client-insert guard to enforce 999 ETB for both tutor_listing and job_post_fee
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

    IF NEW.payment_type IN ('tutor_listing', 'job_post_fee') THEN
      NEW.amount := 999;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 4. Guard public.tutor_job_posts so non-admin clients cannot bypass approval or fake paid state
CREATE OR REPLACE FUNCTION public.guard_tutor_job_post_submission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_internal_sync TEXT := COALESCE(current_setting('app.job_payment_sync', true), '');
BEGIN
  IF v_internal_sync = 'on' THEN
    RETURN NEW;
  END IF;

  IF session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF COALESCE(auth.role(), '') = 'authenticated' AND NOT public.is_admin() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.posted_by := auth.uid();
      NEW.status := 'submitted';
      NEW.payment_status := 'unpaid';
      NEW.posting_fee_amount := 999;
      NEW.paid_at := NULL;
      NEW.payment_id := NULL;
      NEW.verified_at := NULL;
    ELSIF TG_OP = 'UPDATE' THEN
      NEW.posted_by := OLD.posted_by;
      NEW.status := OLD.status;
      NEW.payment_status := OLD.payment_status;
      NEW.posting_fee_amount := OLD.posting_fee_amount;
      NEW.paid_at := OLD.paid_at;
      NEW.payment_id := OLD.payment_id;
      NEW.verified_at := OLD.verified_at;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_tutor_job_post_submission ON public.tutor_job_posts;
CREATE TRIGGER trg_guard_tutor_job_post_submission
  BEFORE INSERT OR UPDATE ON public.tutor_job_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_tutor_job_post_submission();

-- 5. Atomic server-side sync when a job_post_fee payment changes status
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
     AND NEW.status = 'approved'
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

  ELSIF COALESCE(NEW.admin_notes, '') LIKE '[REFUNDED]%' THEN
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
    INSERT INTO public.notifications (user_id, type, title, body, is_read)
    VALUES (
      NEW.user_id,
      'application_update',
      'Job Request Payment Verified! 🎉',
      CASE
        WHEN v_job_status = 'open'
          THEN 'Your 999 ETB job posting fee is confirmed and your tutor request is live!'
        ELSE 'Your 999 ETB job posting fee is verified. Our team is reviewing and publishing your tutor request shortly!'
      END,
      FALSE
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_job_post_from_payment ON public.payments;
CREATE TRIGGER trg_sync_job_post_from_payment
  AFTER INSERT OR UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_job_post_from_payment();

-- 6. RLS policies on public.tutor_job_posts (posters see their own drafts/unpaid requests; tutors see open jobs)
DROP POLICY IF EXISTS "tutor_job_posts_select_policy" ON public.tutor_job_posts;
CREATE POLICY "tutor_job_posts_select_policy"
  ON public.tutor_job_posts
  FOR SELECT
  USING (
    public.is_admin()
    OR auth.uid() = posted_by
    OR (
      status = 'open'
      AND (
        EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role = 'tutor')
        OR EXISTS (SELECT 1 FROM public.tutors WHERE user_id = auth.uid() AND is_verified = TRUE)
      )
    )
  );

DROP POLICY IF EXISTS "tutor_job_posts_insert_policy" ON public.tutor_job_posts;
CREATE POLICY "tutor_job_posts_insert_policy"
  ON public.tutor_job_posts
  FOR INSERT
  WITH CHECK (auth.uid() = posted_by OR public.is_admin());

DROP POLICY IF EXISTS "tutor_job_posts_update_policy" ON public.tutor_job_posts;
CREATE POLICY "tutor_job_posts_update_policy"
  ON public.tutor_job_posts
  FOR UPDATE
  USING (auth.uid() = posted_by OR public.is_admin());

COMMIT;

-- ============================================================================
-- Migration: First-Class 'refunded' Status & Atomic Admin Payment RPC
-- 1. Adds 'refunded' to public.payment_status enum & verification_status check
-- 2. Updates triggers to rely on status/verification_status = 'refunded'
--    instead of overloaded [REFUNDED] admin notes
-- 3. Adds advisory-locked public.admin_process_fee_payment() RPC so /tutors,
--    /tutor-jobs, and /finance share one idempotent, race-free activation/refund path
-- ============================================================================

-- Note: Run this enum alteration outside any transaction block before BEGIN;
ALTER TYPE public.payment_status ADD VALUE IF NOT EXISTS 'refunded';

BEGIN;

-- 1. Extend verification_status check constraint on public.payments to allow 'refunded'
DO $$
DECLARE
  v_conname TEXT;
BEGIN
  FOR v_conname IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.payments'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%verification_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.payments DROP CONSTRAINT %I', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.payments
  ADD CONSTRAINT payments_verification_status_check
  CHECK (verification_status IN ('pending_verification', 'verified', 'manual_review', 'rejected', 'refunded'));

-- Migrate any legacy [REFUNDED] records cleanly to first-class 'refunded' state
UPDATE public.payments
SET
  status = 'refunded',
  verification_status = 'refunded'
WHERE COALESCE(admin_notes, '') LIKE '[REFUNDED]%'
  AND (status::text <> 'refunded' OR verification_status <> 'refunded');

-- 2. Update sync_tutor_listing_from_payment() to use first-class 'refunded' state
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

-- 3. Update sync_job_post_from_payment() to use first-class 'refunded' state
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

-- 4. Atomic, serialized Admin Payment Review / Activation / Refund RPC
-- Guarantees /tutors, /tutor-jobs, and /finance cannot double-activate or create conflicting records.
CREATE OR REPLACE FUNCTION public.admin_process_fee_payment(
  p_action TEXT,
  p_payment_id UUID DEFAULT NULL,
  p_payment_type TEXT DEFAULT NULL,
  p_target_id UUID DEFAULT NULL,
  p_method TEXT DEFAULT 'telebirr',
  p_transaction_id TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_action TEXT := LOWER(TRIM(COALESCE(p_action, '')));
  v_method TEXT := CASE WHEN LOWER(TRIM(COALESCE(p_method, ''))) = 'cbe' THEN 'cbe' ELSE 'telebirr' END;
  v_admin_id UUID := COALESCE(p_admin_id, auth.uid());
  v_now TIMESTAMPTZ := NOW();
  v_pay public.payments%ROWTYPE;
  v_resolved_type TEXT;
  v_lock_target UUID;
  v_existing_active_id UUID;
  v_tutor_active BOOLEAN := FALSE;
  v_job_paid BOOLEAN := FALSE;
  v_job_posted_by UUID;
  v_clean_notes TEXT;
  v_txn_id TEXT;
  v_new_id UUID;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Only administrators may review or refund payments.'
      USING ERRCODE = '42501';
  END IF;

  IF v_action NOT IN ('approve', 'reject', 'refund') THEN
    RAISE EXCEPTION 'Invalid payment action: %', p_action USING ERRCODE = '22023';
  END IF;

  -- Determine advisory lock scope before taking row locks so /tutors and /finance serialize cleanly
  IF p_payment_id IS NOT NULL THEN
    SELECT payment_type, user_id, reference_id
    INTO v_resolved_type, v_pay.user_id, v_pay.reference_id
    FROM public.payments
    WHERE id = p_payment_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Payment record not found.' USING ERRCODE = 'P0002';
    END IF;

    v_lock_target := CASE
      WHEN v_resolved_type = 'tutor_listing' THEN v_pay.user_id
      WHEN v_resolved_type = 'job_post_fee' AND v_pay.reference_id IS NOT NULL THEN v_pay.reference_id
      ELSE p_payment_id
    END;
  ELSE
    v_resolved_type := TRIM(COALESCE(p_payment_type, ''));
    IF v_resolved_type NOT IN ('tutor_listing', 'job_post_fee') OR p_target_id IS NULL THEN
      RAISE EXCEPTION 'Missing p_payment_type or p_target_id.' USING ERRCODE = '22023';
    END IF;
    v_lock_target := p_target_id;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_resolved_type || ':' || v_lock_target::text));

  -- Lock target payment row (if p_payment_id provided) or locate pending/approved row for entity
  IF p_payment_id IS NOT NULL THEN
    SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  ELSIF v_action = 'refund' THEN
    IF v_resolved_type = 'tutor_listing' THEN
      SELECT * INTO v_pay
      FROM public.payments
      WHERE user_id = p_target_id AND payment_type = 'tutor_listing' AND status::text = 'approved'
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
    ELSE
      SELECT * INTO v_pay
      FROM public.payments
      WHERE reference_id = p_target_id AND payment_type = 'job_post_fee' AND status::text = 'approved'
      ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
    END IF;
  END IF;

  -- ── REJECT ─────────────────────────────────────────────────────────────────
  IF v_action = 'reject' THEN
    IF v_pay.id IS NULL THEN
      RAISE EXCEPTION 'No payment record found to reject.' USING ERRCODE = 'P0002';
    END IF;
    IF v_pay.status::text = 'rejected' THEN
      RETURN jsonb_build_object(
        'outcome', 'already_rejected',
        'paymentId', v_pay.id,
        'paymentType', v_pay.payment_type,
        'userId', v_pay.user_id,
        'referenceId', v_pay.reference_id
      );
    END IF;
    IF v_pay.status::text IN ('approved', 'refunded') THEN
      RAISE EXCEPTION 'Approved or refunded payments cannot be marked rejected.' USING ERRCODE = '22023';
    END IF;

    v_clean_notes := COALESCE(
      NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      'Invalid or unverified receipt. Please check details and try again.'
    );

    UPDATE public.payments
    SET
      status = 'rejected'::public.payment_status,
      verification_status = 'rejected',
      admin_notes = v_clean_notes,
      reviewed_by = v_admin_id,
      reviewed_at = v_now,
      updated_at = v_now
    WHERE id = v_pay.id;

    RETURN jsonb_build_object(
      'outcome', 'rejected',
      'paymentId', v_pay.id,
      'paymentType', v_pay.payment_type,
      'userId', v_pay.user_id,
      'referenceId', v_pay.reference_id
    );
  END IF;

  -- ── REFUND ─────────────────────────────────────────────────────────────────
  IF v_action = 'refund' THEN
    IF v_pay.id IS NULL THEN
      IF v_resolved_type = 'tutor_listing' AND EXISTS (
        SELECT 1 FROM public.payments WHERE user_id = p_target_id AND payment_type = 'tutor_listing' AND status::text = 'refunded'
      ) THEN
        RETURN jsonb_build_object('outcome', 'already_refunded');
      ELSIF v_resolved_type = 'job_post_fee' AND EXISTS (
        SELECT 1 FROM public.payments WHERE reference_id = p_target_id AND payment_type = 'job_post_fee' AND status::text = 'refunded'
      ) THEN
        RETURN jsonb_build_object('outcome', 'already_refunded');
      END IF;
      RAISE EXCEPTION 'No approved payment found to refund.' USING ERRCODE = 'P0002';
    END IF;

    IF v_pay.status::text = 'refunded' THEN
      RETURN jsonb_build_object(
        'outcome', 'already_refunded',
        'paymentId', v_pay.id,
        'paymentType', v_pay.payment_type,
        'userId', v_pay.user_id,
        'referenceId', v_pay.reference_id
      );
    END IF;

    IF v_pay.status::text <> 'approved' THEN
      RAISE EXCEPTION 'Only approved payments can be refunded.' USING ERRCODE = '22023';
    END IF;

    v_clean_notes := COALESCE(
      NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      'Payment refunded by administrator.'
    );

    UPDATE public.payments
    SET
      status = 'refunded'::public.payment_status,
      verification_status = 'refunded',
      admin_notes = v_clean_notes,
      reviewed_by = v_admin_id,
      reviewed_at = v_now,
      updated_at = v_now
    WHERE id = v_pay.id;

    INSERT INTO public.notifications (user_id, type, title, body, is_read)
    VALUES (
      v_pay.user_id,
      'application_update',
      'Payment Refunded',
      CASE
        WHEN v_pay.payment_type = 'tutor_listing'
          THEN 'Your 999 ETB tutor listing payment has been refunded and your tutor listing is now inactive.'
        WHEN v_pay.payment_type = 'job_post_fee'
          THEN 'Your 999 ETB job request approval payment has been refunded.'
        ELSE 'Your payment has been marked as refunded by our team.'
      END,
      FALSE
    );

    RETURN jsonb_build_object(
      'outcome', 'refunded',
      'paymentId', v_pay.id,
      'paymentType', v_pay.payment_type,
      'userId', v_pay.user_id,
      'referenceId', v_pay.reference_id
    );
  END IF;

  -- ── APPROVE / ACTIVATE ─────────────────────────────────────────────────────
  IF p_payment_id IS NOT NULL THEN
    IF v_pay.status::text = 'approved' THEN
      RETURN jsonb_build_object(
        'outcome', 'already_approved',
        'paymentId', v_pay.id,
        'paymentType', v_pay.payment_type,
        'userId', v_pay.user_id,
        'referenceId', v_pay.reference_id
      );
    END IF;

    IF v_pay.status::text = 'refunded' THEN
      RAISE EXCEPTION 'Refunded payments cannot be re-approved.' USING ERRCODE = '22023';
    END IF;

    IF v_pay.payment_type IN ('tutor_listing', 'job_post_fee') AND COALESCE(v_pay.amount, 0) < 999 THEN
      RAISE EXCEPTION 'Payment amount (% ETB) is below the required 999 ETB fee.', COALESCE(v_pay.amount, 0)
        USING ERRCODE = '22023';
    END IF;

    -- Guard against a second concurrent approval for the same tutor or job post
    IF v_pay.payment_type = 'tutor_listing' THEN
      SELECT id INTO v_existing_active_id
      FROM public.payments
      WHERE user_id = v_pay.user_id
        AND payment_type = 'tutor_listing'
        AND status::text = 'approved'
        AND id <> v_pay.id
      LIMIT 1;

      SELECT (listing_payment_status = 'paid' AND is_verified = TRUE)
      INTO v_tutor_active
      FROM public.tutors
      WHERE user_id = v_pay.user_id;

      IF v_existing_active_id IS NOT NULL OR COALESCE(v_tutor_active, FALSE) THEN
        RETURN jsonb_build_object(
          'outcome', 'already_active',
          'paymentId', COALESCE(v_existing_active_id, v_pay.id),
          'paymentType', v_pay.payment_type,
          'userId', v_pay.user_id,
          'referenceId', v_pay.reference_id
        );
      END IF;
    ELSIF v_pay.payment_type = 'job_post_fee' AND v_pay.reference_id IS NOT NULL THEN
      SELECT id INTO v_existing_active_id
      FROM public.payments
      WHERE reference_id = v_pay.reference_id
        AND payment_type = 'job_post_fee'
        AND status::text = 'approved'
        AND id <> v_pay.id
      LIMIT 1;

      SELECT (payment_status = 'paid')
      INTO v_job_paid
      FROM public.tutor_job_posts
      WHERE id = v_pay.reference_id;

      IF v_existing_active_id IS NOT NULL OR COALESCE(v_job_paid, FALSE) THEN
        RETURN jsonb_build_object(
          'outcome', 'already_active',
          'paymentId', COALESCE(v_existing_active_id, v_pay.id),
          'paymentType', v_pay.payment_type,
          'userId', v_pay.user_id,
          'referenceId', v_pay.reference_id
        );
      END IF;
    END IF;

    v_clean_notes := COALESCE(
      NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      'Manually verified and approved by admin.'
    );

    UPDATE public.payments
    SET
      status = 'approved'::public.payment_status,
      verification_status = 'verified',
      admin_notes = v_clean_notes,
      reviewed_by = v_admin_id,
      reviewed_at = v_now,
      verified_at = COALESCE(verified_at, v_now),
      updated_at = v_now
    WHERE id = v_pay.id;

    RETURN jsonb_build_object(
      'outcome', 'activated',
      'paymentId', v_pay.id,
      'paymentType', v_pay.payment_type,
      'userId', v_pay.user_id,
      'referenceId', v_pay.reference_id
    );
  END IF;

  -- Direct /tutors or /tutor-jobs fast-activation (no specific p_payment_id passed)
  IF v_resolved_type = 'tutor_listing' THEN
    SELECT id INTO v_existing_active_id
    FROM public.payments
    WHERE user_id = p_target_id AND payment_type = 'tutor_listing' AND status::text = 'approved'
    LIMIT 1;

    SELECT (listing_payment_status = 'paid' AND is_verified = TRUE)
    INTO v_tutor_active
    FROM public.tutors
    WHERE user_id = p_target_id;

    IF v_existing_active_id IS NOT NULL OR COALESCE(v_tutor_active, FALSE) THEN
      RETURN jsonb_build_object(
        'outcome', 'already_active',
        'paymentId', v_existing_active_id,
        'paymentType', 'tutor_listing',
        'userId', p_target_id
      );
    END IF;

    SELECT * INTO v_pay
    FROM public.payments
    WHERE user_id = p_target_id AND payment_type = 'tutor_listing' AND status::text = 'pending'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

    v_clean_notes := COALESCE(
      NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      'Verified via Telegram (@eagle_tutorials_services) / Admin fast-activation.'
    );

    IF v_pay.id IS NOT NULL THEN
      UPDATE public.payments
      SET
        status = 'approved'::public.payment_status,
        verification_status = 'verified',
        method = v_method,
        transaction_id = COALESCE(NULLIF(TRIM(COALESCE(p_transaction_id, '')), ''), transaction_id),
        admin_notes = v_clean_notes,
        reviewed_by = v_admin_id,
        reviewed_at = v_now,
        verified_at = v_now,
        updated_at = v_now
      WHERE id = v_pay.id;

      RETURN jsonb_build_object(
        'outcome', 'activated',
        'paymentId', v_pay.id,
        'paymentType', 'tutor_listing',
        'userId', p_target_id
      );
    END IF;

    v_txn_id := COALESCE(
      NULLIF(TRIM(COALESCE(p_transaction_id, '')), ''),
      'TG_FAST_' || UPPER(v_method) || '_' || (EXTRACT(EPOCH FROM v_now)::bigint)::text || '_' || LEFT(p_target_id::text, 6)
    );

    INSERT INTO public.payments (
      user_id, payment_type, method, amount, transaction_id,
      status, verification_status, admin_notes, reviewed_by, reviewed_at, verified_at, updated_at
    )
    VALUES (
      p_target_id, 'tutor_listing', v_method, 999, v_txn_id,
      'approved'::public.payment_status, 'verified', v_clean_notes, v_admin_id, v_now, v_now, v_now
    )
    RETURNING id INTO v_new_id;

    RETURN jsonb_build_object(
      'outcome', 'activated',
      'paymentId', v_new_id,
      'paymentType', 'tutor_listing',
      'userId', p_target_id
    );
  ELSE
    -- job_post_fee
    SELECT posted_by, (payment_status = 'paid')
    INTO v_job_posted_by, v_job_paid
    FROM public.tutor_job_posts
    WHERE id = p_target_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Tutor job request not found.' USING ERRCODE = 'P0002';
    END IF;

    SELECT id INTO v_existing_active_id
    FROM public.payments
    WHERE reference_id = p_target_id AND payment_type = 'job_post_fee' AND status::text = 'approved'
    LIMIT 1;

    IF v_existing_active_id IS NOT NULL OR COALESCE(v_job_paid, FALSE) THEN
      RETURN jsonb_build_object(
        'outcome', 'already_active',
        'paymentId', v_existing_active_id,
        'paymentType', 'job_post_fee',
        'userId', v_job_posted_by,
        'referenceId', p_target_id
      );
    END IF;

    SELECT * INTO v_pay
    FROM public.payments
    WHERE reference_id = p_target_id AND payment_type = 'job_post_fee' AND status::text = 'pending'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

    v_clean_notes := COALESCE(
      NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      'Verified via Telegram (@eagle_tutorials_services) / Admin fast-approval.'
    );

    IF v_pay.id IS NOT NULL THEN
      UPDATE public.payments
      SET
        status = 'approved'::public.payment_status,
        verification_status = 'verified',
        method = v_method,
        transaction_id = COALESCE(NULLIF(TRIM(COALESCE(p_transaction_id, '')), ''), transaction_id),
        admin_notes = v_clean_notes,
        reviewed_by = v_admin_id,
        reviewed_at = v_now,
        verified_at = v_now,
        updated_at = v_now
      WHERE id = v_pay.id;

      RETURN jsonb_build_object(
        'outcome', 'activated',
        'paymentId', v_pay.id,
        'paymentType', 'job_post_fee',
        'userId', v_pay.user_id,
        'referenceId', p_target_id
      );
    END IF;

    v_txn_id := COALESCE(
      NULLIF(TRIM(COALESCE(p_transaction_id, '')), ''),
      'TG_JOB_' || UPPER(v_method) || '_' || (EXTRACT(EPOCH FROM v_now)::bigint)::text || '_' || LEFT(p_target_id::text, 6)
    );

    INSERT INTO public.payments (
      user_id, reference_id, payment_type, method, amount, transaction_id,
      status, verification_status, admin_notes, reviewed_by, reviewed_at, verified_at, updated_at
    )
    VALUES (
      COALESCE(v_job_posted_by, v_admin_id), p_target_id, 'job_post_fee', v_method, 999, v_txn_id,
      'approved'::public.payment_status, 'verified', v_clean_notes, v_admin_id, v_now, v_now, v_now
    )
    RETURNING id INTO v_new_id;

    RETURN jsonb_build_object(
      'outcome', 'activated',
      'paymentId', v_new_id,
      'paymentType', 'job_post_fee',
      'userId', COALESCE(v_job_posted_by, v_admin_id),
      'referenceId', p_target_id
    );
  END IF;
END;
$$;

COMMIT;

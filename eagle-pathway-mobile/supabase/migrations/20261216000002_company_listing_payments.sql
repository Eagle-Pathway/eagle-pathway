-- Migration 2: Company 999 ETB Registration Fee & Payment Sync (Strictly Decoupled from Profile Approval)
-- Guarantees:
--   1. Retry-safe partial unique index: rejected/failed/refunded rows stay intact and allow clean retries.
--   2. Finance payment approval NEVER sets companies.is_verified = TRUE or alters verification_status.
--   3. Only when BOTH Finance payment='paid' AND Admin verification_status='approved' does activation complete
--      and trigger a single 'company_listing_activated' notification via maybe_notify_company_activated().

BEGIN;

-- 1. Partial unique index allowing clean retry after rejected/failed/refunded payments
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_one_active_company_listing
  ON public.payments (user_id)
  WHERE payment_type = 'company_listing' AND status IN ('pending', 'approved');

-- 2. Enforce 999 ETB & company role ownership on client payment inserts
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

    IF NEW.payment_type = 'company_listing' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = auth.uid() AND u.role = 'company'::public.user_role
      ) THEN
        RAISE EXCEPTION 'Only dedicated company accounts may submit a company listing fee.'
          USING ERRCODE = '42501';
      END IF;
      NEW.amount := 999;
    ELSIF NEW.payment_type IN ('tutor_listing', 'job_post_fee') THEN
      NEW.amount := 999;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 3. Extend atomic admin_process_fee_payment() to support 'company_listing' + write company_audit_logs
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
  v_company_paid BOOLEAN := FALSE;
  v_company_id UUID;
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

  IF p_payment_id IS NOT NULL THEN
    SELECT payment_type, user_id, reference_id
    INTO v_resolved_type, v_pay.user_id, v_pay.reference_id
    FROM public.payments
    WHERE id = p_payment_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Payment record not found.' USING ERRCODE = 'P0002';
    END IF;

    v_lock_target := CASE
      WHEN v_resolved_type IN ('tutor_listing', 'company_listing') THEN v_pay.user_id
      WHEN v_resolved_type = 'job_post_fee' AND v_pay.reference_id IS NOT NULL THEN v_pay.reference_id
      ELSE p_payment_id
    END;
  ELSE
    v_resolved_type := TRIM(COALESCE(p_payment_type, ''));
    IF v_resolved_type NOT IN ('tutor_listing', 'company_listing', 'job_post_fee') OR p_target_id IS NULL THEN
      RAISE EXCEPTION 'Missing p_payment_type or p_target_id.' USING ERRCODE = '22023';
    END IF;
    v_lock_target := p_target_id;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_resolved_type || ':' || v_lock_target::text));

  IF p_payment_id IS NOT NULL THEN
    SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  ELSIF v_action = 'refund' THEN
    IF v_resolved_type IN ('tutor_listing', 'company_listing') THEN
      SELECT * INTO v_pay
      FROM public.payments
      WHERE user_id = p_target_id AND payment_type = v_resolved_type AND status::text = 'approved'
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

    IF v_pay.payment_type = 'company_listing' THEN
      SELECT id INTO v_company_id FROM public.companies WHERE user_id = v_pay.user_id;
      IF v_company_id IS NOT NULL THEN
        INSERT INTO public.company_audit_logs (company_id, actor_user_id, action, reason, metadata)
        VALUES (v_company_id, v_admin_id, 'payment_rejected', v_clean_notes, jsonb_build_object('payment_id', v_pay.id));
      END IF;
    END IF;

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
      IF v_resolved_type IN ('tutor_listing', 'company_listing') AND EXISTS (
        SELECT 1 FROM public.payments WHERE user_id = p_target_id AND payment_type = v_resolved_type AND status::text = 'refunded'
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

    IF v_pay.payment_type = 'company_listing' THEN
      SELECT id INTO v_company_id FROM public.companies WHERE user_id = v_pay.user_id;
      IF v_company_id IS NOT NULL THEN
        INSERT INTO public.company_audit_logs (company_id, actor_user_id, action, reason, metadata)
        VALUES (v_company_id, v_admin_id, 'payment_refunded', v_clean_notes, jsonb_build_object('payment_id', v_pay.id));
      END IF;
    END IF;

    INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
    VALUES (
      v_pay.user_id,
      CASE
        WHEN v_pay.payment_type = 'company_listing' THEN 'company_listing_update'::public.notification_type
        ELSE 'application_update'::public.notification_type
      END,
      'Payment Refunded',
      CASE
        WHEN v_pay.payment_type = 'tutor_listing'
          THEN 'Your 999 ETB tutor listing payment has been refunded and your tutor listing is now inactive.'
        WHEN v_pay.payment_type = 'company_listing'
          THEN 'Your 999 ETB company registration payment has been refunded and your company vacancy publishing is paused.'
        WHEN v_pay.payment_type = 'job_post_fee'
          THEN 'Your 999 ETB job request approval payment has been refunded.'
        ELSE 'Your payment has been marked as refunded by our team.'
      END,
      CASE
        WHEN v_pay.payment_type = 'company_listing' THEN jsonb_build_object('url', '/company-activation')
        ELSE '{}'::jsonb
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

  -- ── APPROVE ────────────────────────────────────────────────────────────────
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

    IF v_pay.payment_type IN ('tutor_listing', 'company_listing', 'job_post_fee') AND COALESCE(v_pay.amount, 0) < 999 THEN
      RAISE EXCEPTION 'Payment amount (% ETB) is below the required 999 ETB fee.', COALESCE(v_pay.amount, 0)
        USING ERRCODE = '22023';
    END IF;

    IF v_pay.payment_type = 'tutor_listing' THEN
      SELECT id INTO v_existing_active_id
      FROM public.payments
      WHERE user_id = v_pay.user_id AND payment_type = 'tutor_listing' AND status::text = 'approved' AND id <> v_pay.id
      LIMIT 1;

      SELECT (listing_payment_status = 'paid' AND is_verified = TRUE)
      INTO v_tutor_active
      FROM public.tutors WHERE user_id = v_pay.user_id;

      IF v_existing_active_id IS NOT NULL OR COALESCE(v_tutor_active, FALSE) THEN
        RETURN jsonb_build_object(
          'outcome', 'already_active',
          'paymentId', COALESCE(v_existing_active_id, v_pay.id),
          'paymentType', v_pay.payment_type,
          'userId', v_pay.user_id,
          'referenceId', v_pay.reference_id
        );
      END IF;
    ELSIF v_pay.payment_type = 'company_listing' THEN
      SELECT id INTO v_existing_active_id
      FROM public.payments
      WHERE user_id = v_pay.user_id AND payment_type = 'company_listing' AND status::text = 'approved' AND id <> v_pay.id
      LIMIT 1;

      SELECT id, (listing_payment_status = 'paid')
      INTO v_company_id, v_company_paid
      FROM public.companies WHERE user_id = v_pay.user_id;

      IF v_existing_active_id IS NOT NULL OR COALESCE(v_company_paid, FALSE) THEN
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
      WHERE reference_id = v_pay.reference_id AND payment_type = 'job_post_fee' AND status::text = 'approved' AND id <> v_pay.id
      LIMIT 1;

      SELECT (payment_status = 'paid')
      INTO v_job_paid
      FROM public.tutor_job_posts WHERE id = v_pay.reference_id;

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

    IF v_pay.payment_type = 'company_listing' AND v_company_id IS NOT NULL THEN
      INSERT INTO public.company_audit_logs (company_id, actor_user_id, action, reason, metadata)
      VALUES (v_company_id, v_admin_id, 'payment_approved', v_clean_notes, jsonb_build_object('payment_id', v_pay.id));
    END IF;

    RETURN jsonb_build_object(
      'outcome', 'activated',
      'paymentId', v_pay.id,
      'paymentType', v_pay.payment_type,
      'userId', v_pay.user_id,
      'referenceId', v_pay.reference_id
    );
  END IF;

  -- Direct /tutors, /companies, or /tutor-jobs activation (no p_payment_id)
  IF v_resolved_type = 'tutor_listing' THEN
    SELECT id INTO v_existing_active_id
    FROM public.payments
    WHERE user_id = p_target_id AND payment_type = 'tutor_listing' AND status::text = 'approved'
    LIMIT 1;

    SELECT (listing_payment_status = 'paid' AND is_verified = TRUE)
    INTO v_tutor_active
    FROM public.tutors WHERE user_id = p_target_id;

    IF v_existing_active_id IS NOT NULL OR COALESCE(v_tutor_active, FALSE) THEN
      RETURN jsonb_build_object('outcome', 'already_active', 'paymentId', v_existing_active_id, 'paymentType', 'tutor_listing', 'userId', p_target_id);
    END IF;

    SELECT * INTO v_pay
    FROM public.payments
    WHERE user_id = p_target_id AND payment_type = 'tutor_listing' AND status::text = 'pending'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

    v_clean_notes := COALESCE(NULLIF(TRIM(COALESCE(p_notes, '')), ''), 'Verified via Telegram (@eagle_tutorials_services) / Admin fast-activation.');

    IF v_pay.id IS NOT NULL THEN
      UPDATE public.payments
      SET status = 'approved'::public.payment_status, verification_status = 'verified', method = v_method,
          transaction_id = COALESCE(NULLIF(TRIM(COALESCE(p_transaction_id, '')), ''), transaction_id),
          admin_notes = v_clean_notes, reviewed_by = v_admin_id, reviewed_at = v_now, verified_at = v_now, updated_at = v_now
      WHERE id = v_pay.id;
      RETURN jsonb_build_object('outcome', 'activated', 'paymentId', v_pay.id, 'paymentType', 'tutor_listing', 'userId', p_target_id);
    END IF;

    v_txn_id := COALESCE(
      NULLIF(TRIM(COALESCE(p_transaction_id, '')), ''),
      'TG_FAST_' || UPPER(v_method) || '_' || (EXTRACT(EPOCH FROM v_now)::bigint)::text || '_' || LEFT(p_target_id::text, 6)
    );

    INSERT INTO public.payments (user_id, payment_type, method, amount, transaction_id, status, verification_status, admin_notes, reviewed_by, reviewed_at, verified_at, updated_at)
    VALUES (p_target_id, 'tutor_listing', v_method, 999, v_txn_id, 'approved'::public.payment_status, 'verified', v_clean_notes, v_admin_id, v_now, v_now, v_now)
    RETURNING id INTO v_new_id;

    RETURN jsonb_build_object('outcome', 'activated', 'paymentId', v_new_id, 'paymentType', 'tutor_listing', 'userId', p_target_id);

  ELSIF v_resolved_type = 'company_listing' THEN
    SELECT id, (listing_payment_status = 'paid')
    INTO v_company_id, v_company_paid
    FROM public.companies WHERE user_id = p_target_id FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Company profile not found for this user.' USING ERRCODE = 'P0002';
    END IF;

    SELECT id INTO v_existing_active_id
    FROM public.payments
    WHERE user_id = p_target_id AND payment_type = 'company_listing' AND status::text = 'approved'
    LIMIT 1;

    IF v_existing_active_id IS NOT NULL OR COALESCE(v_company_paid, FALSE) THEN
      RETURN jsonb_build_object('outcome', 'already_active', 'paymentId', v_existing_active_id, 'paymentType', 'company_listing', 'userId', p_target_id);
    END IF;

    SELECT * INTO v_pay
    FROM public.payments
    WHERE user_id = p_target_id AND payment_type = 'company_listing' AND status::text = 'pending'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

    v_clean_notes := COALESCE(NULLIF(TRIM(COALESCE(p_notes, '')), ''), 'Verified via Finance / Telegram (@eagle_tutorials_services).');

    IF v_pay.id IS NOT NULL THEN
      UPDATE public.payments
      SET status = 'approved'::public.payment_status, verification_status = 'verified', method = v_method,
          transaction_id = COALESCE(NULLIF(TRIM(COALESCE(p_transaction_id, '')), ''), transaction_id),
          admin_notes = v_clean_notes, reviewed_by = v_admin_id, reviewed_at = v_now, verified_at = v_now, updated_at = v_now
      WHERE id = v_pay.id;

      INSERT INTO public.company_audit_logs (company_id, actor_user_id, action, reason, metadata)
      VALUES (v_company_id, v_admin_id, 'payment_approved', v_clean_notes, jsonb_build_object('payment_id', v_pay.id));

      RETURN jsonb_build_object('outcome', 'activated', 'paymentId', v_pay.id, 'paymentType', 'company_listing', 'userId', p_target_id);
    END IF;

    v_txn_id := COALESCE(
      NULLIF(TRIM(COALESCE(p_transaction_id, '')), ''),
      'TG_COMP_' || UPPER(v_method) || '_' || (EXTRACT(EPOCH FROM v_now)::bigint)::text || '_' || LEFT(p_target_id::text, 6)
    );

    INSERT INTO public.payments (user_id, payment_type, method, amount, transaction_id, status, verification_status, admin_notes, reviewed_by, reviewed_at, verified_at, updated_at)
    VALUES (p_target_id, 'company_listing', v_method, 999, v_txn_id, 'approved'::public.payment_status, 'verified', v_clean_notes, v_admin_id, v_now, v_now, v_now)
    RETURNING id INTO v_new_id;

    INSERT INTO public.company_audit_logs (company_id, actor_user_id, action, reason, metadata)
    VALUES (v_company_id, v_admin_id, 'payment_approved', v_clean_notes, jsonb_build_object('payment_id', v_new_id));

    RETURN jsonb_build_object('outcome', 'activated', 'paymentId', v_new_id, 'paymentType', 'company_listing', 'userId', p_target_id);

  ELSE
    SELECT posted_by, (payment_status = 'paid')
    INTO v_job_posted_by, v_job_paid
    FROM public.tutor_job_posts WHERE id = p_target_id FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Tutor job request not found.' USING ERRCODE = 'P0002';
    END IF;

    SELECT id INTO v_existing_active_id
    FROM public.payments
    WHERE reference_id = p_target_id AND payment_type = 'job_post_fee' AND status::text = 'approved'
    LIMIT 1;

    IF v_existing_active_id IS NOT NULL OR COALESCE(v_job_paid, FALSE) THEN
      RETURN jsonb_build_object('outcome', 'already_active', 'paymentId', v_existing_active_id, 'paymentType', 'job_post_fee', 'userId', v_job_posted_by, 'referenceId', p_target_id);
    END IF;

    SELECT * INTO v_pay
    FROM public.payments
    WHERE reference_id = p_target_id AND payment_type = 'job_post_fee' AND status::text = 'pending'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

    v_clean_notes := COALESCE(NULLIF(TRIM(COALESCE(p_notes, '')), ''), 'Verified via Telegram (@eagle_tutorials_services) / Admin fast-approval.');

    IF v_pay.id IS NOT NULL THEN
      UPDATE public.payments
      SET status = 'approved'::public.payment_status, verification_status = 'verified', method = v_method,
          transaction_id = COALESCE(NULLIF(TRIM(COALESCE(p_transaction_id, '')), ''), transaction_id),
          admin_notes = v_clean_notes, reviewed_by = v_admin_id, reviewed_at = v_now, verified_at = v_now, updated_at = v_now
      WHERE id = v_pay.id;
      RETURN jsonb_build_object('outcome', 'activated', 'paymentId', v_pay.id, 'paymentType', 'job_post_fee', 'userId', v_pay.user_id, 'referenceId', p_target_id);
    END IF;

    v_txn_id := COALESCE(
      NULLIF(TRIM(COALESCE(p_transaction_id, '')), ''),
      'TG_JOB_' || UPPER(v_method) || '_' || (EXTRACT(EPOCH FROM v_now)::bigint)::text || '_' || LEFT(p_target_id::text, 6)
    );

    INSERT INTO public.payments (user_id, reference_id, payment_type, method, amount, transaction_id, status, verification_status, admin_notes, reviewed_by, reviewed_at, verified_at, updated_at)
    VALUES (COALESCE(v_job_posted_by, v_admin_id), p_target_id, 'job_post_fee', v_method, 999, v_txn_id, 'approved'::public.payment_status, 'verified', v_clean_notes, v_admin_id, v_now, v_now, v_now)
    RETURNING id INTO v_new_id;

    RETURN jsonb_build_object('outcome', 'activated', 'paymentId', v_new_id, 'paymentType', 'job_post_fee', 'userId', COALESCE(v_job_posted_by, v_admin_id), 'referenceId', p_target_id);
  END IF;
END;
$$;

-- 4. Independent Company Listing Payment Trigger (NEVER sets companies.is_verified = TRUE)
CREATE OR REPLACE FUNCTION public.sync_company_listing_from_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_was_paid BOOLEAN := FALSE;
  v_ver_status TEXT;
  v_other_approved_exists BOOLEAN := FALSE;
  v_activated_now BOOLEAN := FALSE;
BEGIN
  IF NEW.payment_type <> 'company_listing' THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.companies WHERE user_id = NEW.user_id) THEN
    RETURN NEW;
  END IF;

  PERFORM set_config('app.company_payment_sync', 'on', true);

  SELECT (listing_payment_status = 'paid'), verification_status
  INTO v_was_paid, v_ver_status
  FROM public.companies
  WHERE user_id = NEW.user_id;

  IF NEW.verification_status = 'verified'
     AND NEW.status::text = 'approved'
     AND COALESCE(NEW.amount, 0) >= 999 THEN

    UPDATE public.companies
    SET
      listing_payment_status = 'paid',
      listing_paid_at = COALESCE(listing_paid_at, NEW.verified_at, NOW()),
      listing_payment_id = NEW.id
    WHERE user_id = NEW.user_id;

    -- Emit activation notice ONLY if profile verification is ALSO already approved; otherwise inform payment verified
    SELECT public.maybe_notify_company_activated(NEW.user_id) INTO v_activated_now;

    IF NOT COALESCE(v_was_paid, FALSE) AND NOT COALESCE(v_activated_now, FALSE) THEN
      INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
      VALUES (
        NEW.user_id,
        'company_listing_update'::public.notification_type,
        '999 ETB Payment Verified ✅',
        CASE
          WHEN v_ver_status IN ('rejected', 'suspended')
            THEN 'Your 999 ETB registration payment is recorded, but your company profile requires Admin review.'
          ELSE 'Your 999 ETB payment is verified! Your company will activate automatically once Admin approves your organization profile.'
        END,
        jsonb_build_object('url', '/company-activation'),
        FALSE
      );
    END IF;

  ELSIF NEW.status::text = 'refunded' OR NEW.verification_status = 'refunded' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.user_id = NEW.user_id
        AND p.id <> NEW.id
        AND p.payment_type = 'company_listing'
        AND p.status::text = 'approved'
        AND p.verification_status = 'verified'
        AND COALESCE(p.amount, 0) >= 999
    ) INTO v_other_approved_exists;

    IF NOT v_other_approved_exists THEN
      UPDATE public.companies
      SET
        listing_payment_status = 'refunded',
        listing_payment_id = NEW.id
      WHERE user_id = NEW.user_id
        AND (listing_payment_id IS NULL OR listing_payment_id = NEW.id OR listing_payment_status <> 'paid');
    END IF;

  ELSIF NEW.status::text IN ('failed', 'rejected') OR NEW.verification_status = 'rejected' THEN
    UPDATE public.companies
    SET
      listing_payment_status = 'failed',
      listing_payment_id = NEW.id
    WHERE user_id = NEW.user_id
      AND listing_payment_status <> 'paid';

  ELSIF NEW.status::text = 'pending' THEN
    UPDATE public.companies
    SET
      listing_payment_status = 'pending',
      listing_payment_id = NEW.id
    WHERE user_id = NEW.user_id
      AND listing_payment_status <> 'paid';
  END IF;

  PERFORM set_config('app.company_payment_sync', 'off', true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_company_listing_from_payment ON public.payments;
CREATE TRIGGER trg_sync_company_listing_from_payment
  AFTER INSERT OR UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_company_listing_from_payment();

COMMIT;

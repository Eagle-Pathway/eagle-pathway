-- Migration 1: Eagle Pathway Referral Growth Engine
-- Prerequisite: Run 20261219000002_referral_enums.sql first and let it commit.
-- Architecture:
--   - 7 referral tables with strict RLS and server-authoritative SECURITY DEFINER RPCs.
--   - Anti-abuse: self-referral blocking, normalized ET phone pattern detection, duplicate
--     receipt_hash checks, immutable referral_audit_logs, and advisory-locked balance ledger.
--   - Preserves 100% of existing handle_new_user() and payments/tutors/companies/job_post triggers.

BEGIN;

-- ============================================================================
-- 0. Ensure Attribution Columns Exist on public.users & Shared Helpers
-- ============================================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS referral_code TEXT,
  ADD COLUMN IF NOT EXISTS signup_source TEXT,
  ADD COLUMN IF NOT EXISTS utm_source TEXT,
  ADD COLUMN IF NOT EXISTS utm_medium TEXT,
  ADD COLUMN IF NOT EXISTS utm_campaign TEXT,
  ADD COLUMN IF NOT EXISTS utm_content TEXT,
  ADD COLUMN IF NOT EXISTS first_landing_url TEXT;

CREATE OR REPLACE FUNCTION public.referral_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.normalize_et_phone(p_phone TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_digits TEXT;
BEGIN
  v_digits := regexp_replace(TRIM(COALESCE(p_phone, '')), '[^0-9]', '', 'g');
  IF v_digits = '' THEN
    RETURN NULL;
  END IF;

  IF v_digits LIKE '251%' AND length(v_digits) >= 12 THEN
    RETURN '0' || substr(v_digits, 4);
  END IF;

  IF (v_digits LIKE '9%' OR v_digits LIKE '7%') AND length(v_digits) = 9 THEN
    RETURN '0' || v_digits;
  END IF;

  RETURN v_digits;
END;
$$;

CREATE OR REPLACE FUNCTION public.mask_referral_display_name(p_full_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean TEXT;
  v_first TEXT;
  v_second TEXT;
BEGIN
  v_clean := regexp_replace(TRIM(COALESCE(p_full_name, '')), '\s+', ' ', 'g');
  IF v_clean = '' THEN
    RETURN 'Eagle User';
  END IF;

  v_first := split_part(v_clean, ' ', 1);
  v_second := NULLIF(split_part(v_clean, ' ', 2), '');

  IF v_second IS NOT NULL THEN
    RETURN v_first || ' ' || LEFT(v_second, 1) || '.';
  END IF;

  RETURN v_first;
END;
$$;

REVOKE ALL ON FUNCTION public.normalize_et_phone(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.normalize_et_phone(TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.mask_referral_display_name(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mask_referral_display_name(TEXT) TO authenticated, service_role;

-- ============================================================================
-- 1. Core Referral Tables & Constraints
-- ============================================================================

-- 1.1 Singleton Referral Program Settings
CREATE TABLE IF NOT EXISTS public.referral_program_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
  default_reward_etb NUMERIC NOT NULL DEFAULT 100 CHECK (default_reward_etb >= 0),
  min_withdrawal_etb NUMERIC NOT NULL DEFAULT 100 CHECK (min_withdrawal_etb >= 1),
  min_qualifying_payment_etb NUMERIC NOT NULL DEFAULT 999 CHECK (min_qualifying_payment_etb >= 1),
  qualify_tutor_listing BOOLEAN NOT NULL DEFAULT TRUE,
  qualify_company_listing BOOLEAN NOT NULL DEFAULT TRUE,
  qualify_parent_job_post BOOLEAN NOT NULL DEFAULT TRUE,
  require_profile_approval_for_tutor BOOLEAN NOT NULL DEFAULT TRUE,
  require_profile_approval_for_company BOOLEAN NOT NULL DEFAULT TRUE,
  require_admin_reward_approval BOOLEAN NOT NULL DEFAULT TRUE,
  payout_method TEXT NOT NULL DEFAULT 'telebirr',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  milestones JSONB NOT NULL DEFAULT '[{"count":5,"label":"Starter Ambassador","total_etb":500},{"count":10,"label":"Growth Partner","total_etb":1000},{"count":25,"label":"Senior Catalyst","total_etb":2500},{"count":50,"label":"Eagle Legend","total_etb":5000}]'::jsonb,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.referral_program_settings (id)
VALUES (TRUE)
ON CONFLICT (id) DO NOTHING;

-- 1.2 Unique User Referral Codes
CREATE TABLE IF NOT EXISTS public.referral_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code TEXT UNIQUE NOT NULL CHECK (code = UPPER(TRIM(code)) AND code ~ '^[A-Z0-9]{4,16}$'),
  clicks_count INTEGER NOT NULL DEFAULT 0 CHECK (clicks_count >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.3 Referral Click Telemetry
CREATE TABLE IF NOT EXISTS public.referral_clicks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_code_id UUID NOT NULL REFERENCES public.referral_codes(id) ON DELETE CASCADE,
  referral_code TEXT NOT NULL,
  source TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.4 Referral Attributions (1 Referrer per Referred User)
CREATE TABLE IF NOT EXISTS public.referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  referred_user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  referral_code_id UUID NOT NULL REFERENCES public.referral_codes(id) ON DELETE RESTRICT,
  referral_code TEXT NOT NULL,
  referred_role TEXT,
  status TEXT NOT NULL DEFAULT 'registered'
    CHECK (status IN ('registered','qualified','reward_pending','reward_approved','reward_paid','rejected','reversed')),
  attribution_source TEXT,
  signup_phone_normalized TEXT,
  fraud_flag BOOLEAN NOT NULL DEFAULT FALSE,
  fraud_reason TEXT,
  qualifying_payment_id UUID REFERENCES public.payments(id) ON DELETE SET NULL,
  qualifying_event_type TEXT
    CHECK (qualifying_event_type IS NULL OR qualifying_event_type IN ('tutor_listing','company_listing','job_post_fee')),
  qualified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (referrer_user_id <> referred_user_id)
);

-- 1.5 Referral Payout Requests (Telebirr Withdrawals)
CREATE TABLE IF NOT EXISTS public.referral_payout_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  amount_etb NUMERIC NOT NULL CHECK (amount_etb > 0),
  payout_method TEXT NOT NULL DEFAULT 'telebirr' CHECK (payout_method IN ('telebirr')),
  telebirr_phone TEXT NOT NULL,
  telebirr_account_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','paid')),
  payout_reference TEXT,
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  paid_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ,
  admin_notes TEXT,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.6 Referral Rewards Ledger
CREATE TABLE IF NOT EXISTS public.referral_rewards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id UUID UNIQUE NOT NULL REFERENCES public.referrals(id) ON DELETE RESTRICT,
  referrer_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  referred_user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  qualifying_payment_id UUID UNIQUE NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  qualifying_event_type TEXT NOT NULL
    CHECK (qualifying_event_type IN ('tutor_listing','company_listing','job_post_fee')),
  amount_etb NUMERIC NOT NULL CHECK (amount_etb > 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected','reversed','paid')),
  fraud_flag BOOLEAN NOT NULL DEFAULT FALSE,
  fraud_reason TEXT,
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  payout_request_id UUID REFERENCES public.referral_payout_requests(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (referrer_user_id <> referred_user_id)
);

-- 1.7 Immutable Referral Audit Logs
CREATE TABLE IF NOT EXISTS public.referral_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('referral','reward','payout','settings','code')),
  entity_id UUID NOT NULL,
  actor_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT,
  amount_etb NUMERIC,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.prevent_referral_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'referral_audit_logs records are immutable and cannot be modified or deleted.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_referral_audit_log_mutation ON public.referral_audit_logs;
CREATE TRIGGER trg_prevent_referral_audit_log_mutation
  BEFORE UPDATE OR DELETE ON public.referral_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_referral_audit_log_mutation();

DROP TRIGGER IF EXISTS trg_referrals_updated_at ON public.referrals;
CREATE TRIGGER trg_referrals_updated_at
  BEFORE UPDATE ON public.referrals
  FOR EACH ROW
  EXECUTE FUNCTION public.referral_set_updated_at();

DROP TRIGGER IF EXISTS trg_referral_payout_requests_updated_at ON public.referral_payout_requests;
CREATE TRIGGER trg_referral_payout_requests_updated_at
  BEFORE UPDATE ON public.referral_payout_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.referral_set_updated_at();

DROP TRIGGER IF EXISTS trg_referral_rewards_updated_at ON public.referral_rewards;
CREATE TRIGGER trg_referral_rewards_updated_at
  BEFORE UPDATE ON public.referral_rewards
  FOR EACH ROW
  EXECUTE FUNCTION public.referral_set_updated_at();

-- Indexes
CREATE INDEX IF NOT EXISTS idx_referrals_referrer_created
  ON public.referrals (referrer_user_id, created_at);

CREATE INDEX IF NOT EXISTS idx_referrals_referrer_phone
  ON public.referrals (referrer_user_id, signup_phone_normalized)
  WHERE signup_phone_normalized IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_referral_rewards_referrer_status_created
  ON public.referral_rewards (referrer_user_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_referral_payout_requests_user_status_created
  ON public.referral_payout_requests (user_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_referral_audit_logs_entity_created
  ON public.referral_audit_logs (entity_type, entity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_referral_clicks_code_created
  ON public.referral_clicks (referral_code_id, created_at DESC);

-- ============================================================================
-- 2. Strict Row Level Security (RLS) on All 7 Tables
-- ============================================================================

ALTER TABLE public.referral_program_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_clicks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_payout_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_audit_logs ENABLE ROW LEVEL SECURITY;

-- Table grants (mutations go strictly through SECURITY DEFINER RPCs/triggers)
REVOKE ALL ON public.referral_program_settings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.referral_program_settings TO authenticated;
GRANT ALL ON public.referral_program_settings TO service_role;

REVOKE ALL ON public.referral_codes FROM anon, authenticated;
GRANT SELECT ON public.referral_codes TO authenticated;
GRANT ALL ON public.referral_codes TO service_role;

REVOKE ALL ON public.referral_clicks FROM anon, authenticated;
GRANT SELECT ON public.referral_clicks TO authenticated;
GRANT ALL ON public.referral_clicks TO service_role;

REVOKE ALL ON public.referrals FROM anon, authenticated;
GRANT SELECT ON public.referrals TO authenticated;
GRANT ALL ON public.referrals TO service_role;

REVOKE ALL ON public.referral_rewards FROM anon, authenticated;
GRANT SELECT ON public.referral_rewards TO authenticated;
GRANT ALL ON public.referral_rewards TO service_role;

REVOKE ALL ON public.referral_payout_requests FROM anon, authenticated;
GRANT SELECT ON public.referral_payout_requests TO authenticated;
GRANT ALL ON public.referral_payout_requests TO service_role;

REVOKE ALL ON public.referral_audit_logs FROM anon, authenticated;
GRANT SELECT ON public.referral_audit_logs TO authenticated;
GRANT ALL ON public.referral_audit_logs TO service_role;

-- referral_program_settings policies
DROP POLICY IF EXISTS "referral_program_settings_select_policy" ON public.referral_program_settings;
CREATE POLICY "referral_program_settings_select_policy"
  ON public.referral_program_settings
  FOR SELECT
  TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "referral_program_settings_insert_policy" ON public.referral_program_settings;
CREATE POLICY "referral_program_settings_insert_policy"
  ON public.referral_program_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "referral_program_settings_update_policy" ON public.referral_program_settings;
CREATE POLICY "referral_program_settings_update_policy"
  ON public.referral_program_settings
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- referral_codes policies
DROP POLICY IF EXISTS "referral_codes_select_policy" ON public.referral_codes;
CREATE POLICY "referral_codes_select_policy"
  ON public.referral_codes
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

-- referral_clicks policies
DROP POLICY IF EXISTS "referral_clicks_select_policy" ON public.referral_clicks;
CREATE POLICY "referral_clicks_select_policy"
  ON public.referral_clicks
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- referrals policies
DROP POLICY IF EXISTS "referrals_select_policy" ON public.referrals;
CREATE POLICY "referrals_select_policy"
  ON public.referrals
  FOR SELECT
  TO authenticated
  USING (auth.uid() = referrer_user_id OR public.is_admin());

-- referral_rewards policies
DROP POLICY IF EXISTS "referral_rewards_select_policy" ON public.referral_rewards;
CREATE POLICY "referral_rewards_select_policy"
  ON public.referral_rewards
  FOR SELECT
  TO authenticated
  USING (auth.uid() = referrer_user_id OR public.is_admin());

-- referral_payout_requests policies
DROP POLICY IF EXISTS "referral_payout_requests_select_policy" ON public.referral_payout_requests;
CREATE POLICY "referral_payout_requests_select_policy"
  ON public.referral_payout_requests
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

-- referral_audit_logs policies
DROP POLICY IF EXISTS "referral_audit_logs_select_policy" ON public.referral_audit_logs;
CREATE POLICY "referral_audit_logs_select_policy"
  ON public.referral_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- ============================================================================
-- 3. Security-Definer Attribution, Qualification & Trigger Functions
-- ============================================================================

-- 3.1 Internal Attribution Assignment (never directly exposed to clients)
CREATE OR REPLACE FUNCTION public.internal_assign_referral_attribution(
  p_referred_user_id UUID,
  p_referral_code TEXT,
  p_source TEXT,
  p_referred_role TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_code TEXT := UPPER(TRIM(COALESCE(p_referral_code, '')));
  v_source TEXT := COALESCE(NULLIF(TRIM(COALESCE(p_source, '')), ''), 'signup_metadata');
  v_code_rec public.referral_codes%ROWTYPE;
  v_referred_user public.users%ROWTYPE;
  v_referrer_user public.users%ROWTYPE;
  v_referred_phone_norm TEXT;
  v_referrer_phone_norm TEXT;
  v_referred_email TEXT;
  v_referrer_email TEXT;
  v_resolved_role TEXT;
  v_fraud_flag BOOLEAN := FALSE;
  v_fraud_reason TEXT := NULL;
  v_referral_id UUID;
  v_masked_name TEXT;
BEGIN
  IF pg_trigger_depth() = 0
     AND COALESCE(current_setting('app.referral_internal', true), '') <> 'on'
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL) THEN
    RAISE EXCEPTION 'Unauthorized internal call.' USING ERRCODE = '42501';
  END IF;

  IF p_referred_user_id IS NULL OR v_code = '' THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'missing_input');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('referral_attr:' || p_referred_user_id::text));

  SELECT * INTO v_code_rec
  FROM public.referral_codes
  WHERE code = v_code
    AND is_active = TRUE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'invalid_or_inactive_code');
  END IF;

  IF v_code_rec.user_id = p_referred_user_id THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'self_referral_blocked');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.referrals r WHERE r.referred_user_id = p_referred_user_id
  ) THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'already_attributed');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.payments p WHERE p.user_id = p_referred_user_id
  ) THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'payment_already_exists');
  END IF;

  SELECT * INTO v_referred_user FROM public.users WHERE id = p_referred_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'referred_user_not_found');
  END IF;

  SELECT * INTO v_referrer_user FROM public.users WHERE id = v_code_rec.user_id;
  IF NOT FOUND
     OR COALESCE(v_referrer_user.is_archived, FALSE) = TRUE
     OR COALESCE(v_referrer_user.is_suspended, FALSE) = TRUE THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'referrer_inactive');
  END IF;

  v_referred_phone_norm := public.normalize_et_phone(v_referred_user.phone);
  v_referrer_phone_norm := public.normalize_et_phone(v_referrer_user.phone);
  v_referred_email := NULLIF(LOWER(TRIM(COALESCE(v_referred_user.email, ''))), '');
  v_referrer_email := NULLIF(LOWER(TRIM(COALESCE(v_referrer_user.email, ''))), '');

  -- Block identical email or identical normalized phone self-referral attempts
  IF v_referred_email IS NOT NULL AND v_referrer_email IS NOT NULL AND v_referred_email = v_referrer_email THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'self_referral_email_blocked');
  END IF;

  IF v_referred_phone_norm IS NOT NULL AND v_referrer_phone_norm IS NOT NULL AND v_referred_phone_norm = v_referrer_phone_norm THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'self_referral_phone_blocked');
  END IF;

  -- Flag if same normalized phone already appeared for another referred user on the same referrer
  IF v_referred_phone_norm IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.referrals r
    WHERE r.referrer_user_id = v_code_rec.user_id
      AND r.signup_phone_normalized = v_referred_phone_norm
      AND r.referred_user_id <> p_referred_user_id
  ) THEN
    v_fraud_flag := TRUE;
    v_fraud_reason := 'Duplicate phone pattern detected';
  END IF;

  v_resolved_role := LOWER(COALESCE(
    NULLIF(TRIM(p_referred_role), ''),
    NULLIF(TRIM(v_referred_user.role::text), ''),
    'student'
  ));

  INSERT INTO public.referrals (
    referrer_user_id,
    referred_user_id,
    referral_code_id,
    referral_code,
    referred_role,
    status,
    attribution_source,
    signup_phone_normalized,
    fraud_flag,
    fraud_reason
  )
  VALUES (
    v_code_rec.user_id,
    p_referred_user_id,
    v_code_rec.id,
    v_code_rec.code,
    v_resolved_role,
    'registered',
    v_source,
    v_referred_phone_norm,
    v_fraud_flag,
    v_fraud_reason
  )
  ON CONFLICT (referred_user_id) DO NOTHING
  RETURNING id INTO v_referral_id;

  IF v_referral_id IS NULL THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'already_attributed');
  END IF;

  UPDATE public.users
  SET referral_code = v_code_rec.code
  WHERE id = p_referred_user_id
    AND (referral_code IS NULL OR TRIM(referral_code) = '');

  INSERT INTO public.referral_audit_logs (
    entity_type,
    entity_id,
    actor_user_id,
    action,
    previous_status,
    new_status,
    reason,
    metadata
  )
  VALUES (
    'referral',
    v_referral_id,
    p_referred_user_id,
    'attribution_created',
    NULL,
    'registered',
    v_fraud_reason,
    jsonb_build_object(
      'referral_code', v_code_rec.code,
      'source', v_source,
      'referred_role', v_resolved_role,
      'fraud_flag', v_fraud_flag
    )
  );

  v_masked_name := public.mask_referral_display_name(v_referred_user.full_name);

  INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
  VALUES (
    v_code_rec.user_id,
    'referral_signup'::public.notification_type,
    'New Referral Joined!',
    v_masked_name || ' just joined Eagle Pathway using your referral link.',
    jsonb_build_object('url', '/referrals', 'referral_id', v_referral_id),
    FALSE
  );

  RETURN jsonb_build_object(
    'assigned', TRUE,
    'referral_id', v_referral_id,
    'referral_code', v_code_rec.code,
    'fraud_flag', v_fraud_flag
  );
END;
$$;

REVOKE ALL ON FUNCTION public.internal_assign_referral_attribution(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.internal_assign_referral_attribution(UUID, TEXT, TEXT, TEXT) TO service_role;

-- 3.2 Update handle_new_user() preserving 100% of 20261216000001 behavior + attribution capture
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_full_name TEXT;
  v_phone TEXT;
  v_role_text TEXT;
  v_role_enum public.user_role;
  v_avatar_url TEXT;
  v_referral_code TEXT;
  v_signup_source TEXT;
  v_utm_source TEXT;
  v_utm_medium TEXT;
  v_utm_campaign TEXT;
  v_utm_content TEXT;
  v_first_landing_url TEXT;
BEGIN
  v_full_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'name'), ''),
    NULLIF(TRIM(split_part(NEW.email, '@', 1)), ''),
    'Eagle User'
  );

  v_role_text := LOWER(COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'role'), ''), 'student'));
  IF v_role_text NOT IN ('student', 'parent', 'tutor', 'admin', 'company') THEN
    v_role_text := 'student';
  END IF;
  v_role_enum := v_role_text::public.user_role;

  v_avatar_url := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'avatar_url'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'picture'), '')
  );

  v_phone := NULLIF(TRIM(COALESCE(NEW.phone, NEW.raw_user_meta_data->>'phone')), '');
  IF v_phone IS NOT NULL AND EXISTS (SELECT 1 FROM public.users WHERE phone = v_phone AND id <> NEW.id) THEN
    v_phone := NULL;
  END IF;

  v_referral_code := UPPER(NULLIF(TRIM(NEW.raw_user_meta_data->>'referral_code'), ''));
  v_signup_source := NULLIF(TRIM(NEW.raw_user_meta_data->>'signup_source'), '');
  v_utm_source := NULLIF(TRIM(NEW.raw_user_meta_data->>'utm_source'), '');
  v_utm_medium := NULLIF(TRIM(NEW.raw_user_meta_data->>'utm_medium'), '');
  v_utm_campaign := NULLIF(TRIM(NEW.raw_user_meta_data->>'utm_campaign'), '');
  v_utm_content := NULLIF(TRIM(NEW.raw_user_meta_data->>'utm_content'), '');
  v_first_landing_url := NULLIF(TRIM(NEW.raw_user_meta_data->>'first_landing_url'), '');

  INSERT INTO public.users (
    id,
    full_name,
    email,
    phone,
    role,
    active_role,
    avatar_url,
    referral_code,
    signup_source,
    utm_source,
    utm_medium,
    utm_campaign,
    utm_content,
    first_landing_url
  )
  VALUES (
    NEW.id,
    v_full_name,
    NEW.email,
    v_phone,
    v_role_enum,
    v_role_text,
    v_avatar_url,
    v_referral_code,
    v_signup_source,
    v_utm_source,
    v_utm_medium,
    v_utm_campaign,
    v_utm_content,
    v_first_landing_url
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = CASE
      WHEN public.users.full_name IS NULL OR public.users.full_name = 'Eagle User'
      THEN EXCLUDED.full_name
      ELSE public.users.full_name
    END,
    email = EXCLUDED.email,
    avatar_url = COALESCE(public.users.avatar_url, EXCLUDED.avatar_url),
    active_role = COALESCE(public.users.active_role, EXCLUDED.active_role),
    referral_code = COALESCE(NULLIF(TRIM(public.users.referral_code), ''), EXCLUDED.referral_code),
    signup_source = COALESCE(public.users.signup_source, EXCLUDED.signup_source),
    utm_source = COALESCE(public.users.utm_source, EXCLUDED.utm_source),
    utm_medium = COALESCE(public.users.utm_medium, EXCLUDED.utm_medium),
    utm_campaign = COALESCE(public.users.utm_campaign, EXCLUDED.utm_campaign),
    utm_content = COALESCE(public.users.utm_content, EXCLUDED.utm_content),
    first_landing_url = COALESCE(public.users.first_landing_url, EXCLUDED.first_landing_url);

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, v_role_text)
  ON CONFLICT (user_id, role) DO NOTHING;

  IF v_referral_code IS NOT NULL THEN
    BEGIN
      PERFORM set_config('app.referral_internal', 'on', TRUE);
      PERFORM public.internal_assign_referral_attribution(
        NEW.id,
        v_referral_code,
        'signup_metadata',
        v_role_text
      );
      PERFORM set_config('app.referral_internal', 'off', TRUE);
    EXCEPTION WHEN OTHERS THEN
      PERFORM set_config('app.referral_internal', 'off', TRUE);
      RAISE WARNING 'handle_new_user referral attribution error for user %: %', NEW.id, SQLERRM;
    END;
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'handle_new_user error for user % (%): %', NEW.id, NEW.email, SQLERRM;
  RETURN NEW;
END;
$$;

-- 3.3 Post-Signup / OAuth Referral Attribution Claim RPC
CREATE OR REPLACE FUNCTION public.claim_referral_attribution(
  p_referral_code TEXT,
  p_source TEXT DEFAULT 'oauth_callback'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_user_rec public.users%ROWTYPE;
  v_result JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_user_rec
  FROM public.users
  WHERE id = v_uid;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'user_not_found');
  END IF;

  IF v_user_rec.created_at < NOW() - INTERVAL '30 minutes' THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'attribution_window_expired');
  END IF;

  IF EXISTS (SELECT 1 FROM public.referrals WHERE referred_user_id = v_uid) THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'already_attributed');
  END IF;

  IF EXISTS (SELECT 1 FROM public.payments WHERE user_id = v_uid) THEN
    RETURN jsonb_build_object('assigned', FALSE, 'reason', 'payment_already_exists');
  END IF;

  PERFORM set_config('app.referral_internal', 'on', TRUE);
  v_result := public.internal_assign_referral_attribution(
    v_uid,
    p_referral_code,
    COALESCE(NULLIF(TRIM(COALESCE(p_source, '')), ''), 'oauth_callback'),
    v_user_rec.role::text
  );
  PERFORM set_config('app.referral_internal', 'off', TRUE);

  RETURN v_result;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('app.referral_internal', 'off', TRUE);
  RAISE;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_referral_attribution(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_referral_attribution(TEXT, TEXT) TO authenticated, service_role;

-- 3.4 Get or Create Caller's Unique Referral Code
CREATE OR REPLACE FUNCTION public.get_or_create_my_referral_code()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_rec public.referral_codes%ROWTYPE;
  v_alphabet CONSTANT TEXT := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_candidate TEXT;
  v_i INTEGER;
  v_attempt INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('referral_code:' || v_uid::text));

  SELECT * INTO v_rec
  FROM public.referral_codes
  WHERE user_id = v_uid;

  IF NOT FOUND THEN
    LOOP
      v_attempt := v_attempt + 1;
      IF v_attempt > 25 THEN
        RAISE EXCEPTION 'Unable to generate unique referral code. Please try again.' USING ERRCODE = 'P0001';
      END IF;

      v_candidate := 'EGL';
      FOR v_i IN 1..5 LOOP
        v_candidate := v_candidate || substr(v_alphabet, 1 + floor(random() * 32)::int, 1);
      END LOOP;

      BEGIN
        INSERT INTO public.referral_codes (user_id, code)
        VALUES (v_uid, v_candidate)
        RETURNING * INTO v_rec;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        SELECT * INTO v_rec FROM public.referral_codes WHERE user_id = v_uid;
        IF FOUND THEN
          EXIT;
        END IF;
      END;
    END LOOP;

    INSERT INTO public.referral_audit_logs (
      entity_type,
      entity_id,
      actor_user_id,
      action,
      new_status,
      metadata
    )
    VALUES (
      'code',
      v_rec.id,
      v_uid,
      'code_created',
      'active',
      jsonb_build_object('code', v_rec.code)
    );
  END IF;

  RETURN jsonb_build_object(
    'referral_code_id', v_rec.id,
    'code', v_rec.code,
    'clicks_count', v_rec.clicks_count,
    'is_active', v_rec.is_active,
    'share_url', 'https://web.eaglespathway.com/register?ref=' || v_rec.code
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_my_referral_code() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_or_create_my_referral_code() TO authenticated, service_role;

-- 3.5 Public / Authenticated Click Recorder
CREATE OR REPLACE FUNCTION public.record_referral_click(
  p_code TEXT,
  p_source TEXT DEFAULT 'link'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_code TEXT := UPPER(TRIM(COALESCE(p_code, '')));
  v_code_id UUID;
  v_matched_code TEXT;
  v_source TEXT := COALESCE(NULLIF(LEFT(TRIM(COALESCE(p_source, '')), 64), ''), 'link');
BEGIN
  IF v_code = '' OR v_code !~ '^[A-Z0-9]{4,16}$' THEN
    RETURN jsonb_build_object('recorded', FALSE, 'reason', 'invalid_code');
  END IF;

  UPDATE public.referral_codes
  SET clicks_count = clicks_count + 1
  WHERE code = v_code
    AND is_active = TRUE
  RETURNING id, code INTO v_code_id, v_matched_code;

  IF v_code_id IS NULL THEN
    RETURN jsonb_build_object('recorded', FALSE, 'reason', 'not_found');
  END IF;

  INSERT INTO public.referral_clicks (referral_code_id, referral_code, source)
  VALUES (v_code_id, v_matched_code, v_source);

  RETURN jsonb_build_object('recorded', TRUE, 'referral_code', v_matched_code);
END;
$$;

REVOKE ALL ON FUNCTION public.record_referral_click(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_referral_click(TEXT, TEXT) TO anon, authenticated, service_role;

-- 3.6 Authoritative Referral Qualification Evaluator
CREATE OR REPLACE FUNCTION public.evaluate_referral_qualification_for_user(p_referred_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_settings public.referral_program_settings%ROWTYPE;
  v_ref public.referrals%ROWTYPE;
  v_user public.users%ROWTYPE;
  v_referrer public.users%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_event_type TEXT := NULL;
  v_role TEXT;
  v_fraud_flag BOOLEAN := FALSE;
  v_fraud_reason TEXT := NULL;
  v_reward_status TEXT;
  v_ref_status TEXT;
  v_reward_id UUID;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF pg_trigger_depth() = 0
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;

  IF p_referred_user_id IS NULL THEN
    RETURN jsonb_build_object('qualified', FALSE, 'reason', 'missing_user_id');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('referral_qualify:' || p_referred_user_id::text));

  SELECT * INTO v_settings
  FROM public.referral_program_settings
  WHERE id = TRUE;

  IF NOT FOUND OR NOT v_settings.is_active THEN
    RETURN jsonb_build_object('qualified', FALSE, 'reason', 'program_inactive');
  END IF;

  IF COALESCE(v_settings.default_reward_etb, 0) <= 0 THEN
    RETURN jsonb_build_object('qualified', FALSE, 'reason', 'zero_reward_configured');
  END IF;

  SELECT * INTO v_ref
  FROM public.referrals
  WHERE referred_user_id = p_referred_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('qualified', FALSE, 'reason', 'no_referral');
  END IF;

  IF v_ref.status IN ('rejected', 'reversed') THEN
    RETURN jsonb_build_object('qualified', FALSE, 'reason', 'referral_' || v_ref.status);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.referral_rewards WHERE referred_user_id = p_referred_user_id
  ) THEN
    RETURN jsonb_build_object('qualified', FALSE, 'reason', 'reward_already_exists');
  END IF;

  SELECT * INTO v_user FROM public.users WHERE id = p_referred_user_id;
  IF NOT FOUND
     OR COALESCE(v_user.is_archived, FALSE) = TRUE
     OR COALESCE(v_user.is_suspended, FALSE) = TRUE THEN
    RETURN jsonb_build_object('qualified', FALSE, 'reason', 'referred_user_inactive');
  END IF;

  SELECT * INTO v_referrer FROM public.users WHERE id = v_ref.referrer_user_id;
  IF NOT FOUND
     OR COALESCE(v_referrer.is_archived, FALSE) = TRUE
     OR COALESCE(v_referrer.is_suspended, FALSE) = TRUE THEN
    RETURN jsonb_build_object('qualified', FALSE, 'reason', 'referrer_inactive');
  END IF;

  v_role := LOWER(COALESCE(v_user.role::text, v_ref.referred_role, 'student'));

  IF v_role = 'student' THEN
    RETURN jsonb_build_object('qualified', FALSE, 'reason', 'student_free_signup_not_qualifying');
  END IF;

  IF v_role = 'tutor' THEN
    IF NOT v_settings.qualify_tutor_listing THEN
      RETURN jsonb_build_object('qualified', FALSE, 'reason', 'tutor_qualification_disabled');
    END IF;

    IF v_settings.require_profile_approval_for_tutor THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.tutors t
        WHERE t.user_id = p_referred_user_id
          AND t.is_verified = TRUE
          AND t.listing_payment_status = 'paid'
      ) THEN
        RETURN jsonb_build_object('qualified', FALSE, 'reason', 'tutor_profile_not_yet_approved');
      END IF;
    END IF;

    SELECT p.* INTO v_payment
    FROM public.payments p
    WHERE p.user_id = p_referred_user_id
      AND p.payment_type = 'tutor_listing'
      AND p.status::text = 'approved'
      AND p.verification_status = 'verified'
      AND COALESCE(p.amount, 0) >= v_settings.min_qualifying_payment_etb
    ORDER BY COALESCE(p.verified_at, p.created_at) ASC
    LIMIT 1;

    IF v_payment.id IS NOT NULL THEN
      v_event_type := 'tutor_listing';
    END IF;

  ELSIF v_role = 'company' THEN
    IF NOT v_settings.qualify_company_listing THEN
      RETURN jsonb_build_object('qualified', FALSE, 'reason', 'company_qualification_disabled');
    END IF;

    IF v_settings.require_profile_approval_for_company THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.companies c
        WHERE c.user_id = p_referred_user_id
          AND c.verification_status = 'approved'
          AND c.is_verified = TRUE
          AND c.listing_payment_status = 'paid'
      ) THEN
        RETURN jsonb_build_object('qualified', FALSE, 'reason', 'company_profile_not_yet_approved');
      END IF;
    END IF;

    SELECT p.* INTO v_payment
    FROM public.payments p
    WHERE p.user_id = p_referred_user_id
      AND p.payment_type = 'company_listing'
      AND p.status::text = 'approved'
      AND p.verification_status = 'verified'
      AND COALESCE(p.amount, 0) >= v_settings.min_qualifying_payment_etb
    ORDER BY COALESCE(p.verified_at, p.created_at) ASC
    LIMIT 1;

    IF v_payment.id IS NOT NULL THEN
      v_event_type := 'company_listing';
    END IF;

  ELSIF v_role = 'parent' THEN
    IF NOT v_settings.qualify_parent_job_post THEN
      RETURN jsonb_build_object('qualified', FALSE, 'reason', 'parent_qualification_disabled');
    END IF;

    IF v_user.role <> 'parent'::public.user_role THEN
      RETURN jsonb_build_object('qualified', FALSE, 'reason', 'not_parent_role');
    END IF;

    SELECT p.* INTO v_payment
    FROM public.payments p
    JOIN public.tutor_job_posts j ON j.id = p.reference_id
    WHERE p.user_id = p_referred_user_id
      AND p.payment_type = 'job_post_fee'
      AND p.status::text = 'approved'
      AND p.verification_status = 'verified'
      AND COALESCE(p.amount, 0) >= v_settings.min_qualifying_payment_etb
      AND j.posted_by = p_referred_user_id
      AND j.poster_type = 'parent'
      AND j.payment_status = 'paid'
      AND j.status IN ('verified', 'open', 'hired', 'closed')
    ORDER BY COALESCE(p.verified_at, p.created_at) ASC
    LIMIT 1;

    IF v_payment.id IS NOT NULL THEN
      v_event_type := 'job_post_fee';
    END IF;

  ELSE
    RETURN jsonb_build_object('qualified', FALSE, 'reason', 'role_not_qualifying');
  END IF;

  IF v_payment.id IS NULL OR v_event_type IS NULL THEN
    RETURN jsonb_build_object('qualified', FALSE, 'reason', 'no_qualifying_payment');
  END IF;

  v_fraud_flag := COALESCE(v_ref.fraud_flag, FALSE);
  v_fraud_reason := NULLIF(TRIM(COALESCE(v_ref.fraud_reason, '')), '');

  IF v_payment.receipt_hash IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.payments p2
    WHERE p2.user_id <> p_referred_user_id
      AND p2.receipt_hash IS NOT NULL
      AND p2.receipt_hash = v_payment.receipt_hash
  ) THEN
    v_fraud_flag := TRUE;
    v_fraud_reason := CASE
      WHEN v_fraud_reason IS NOT NULL THEN v_fraud_reason || '; Duplicate receipt hash detected'
      ELSE 'Duplicate receipt hash detected'
    END;
  END IF;

  IF v_settings.require_admin_reward_approval OR v_fraud_flag THEN
    v_reward_status := 'pending';
    v_ref_status := 'reward_pending';
  ELSE
    v_reward_status := 'approved';
    v_ref_status := 'reward_approved';
  END IF;

  INSERT INTO public.referral_rewards (
    referral_id,
    referrer_user_id,
    referred_user_id,
    qualifying_payment_id,
    qualifying_event_type,
    amount_etb,
    status,
    fraud_flag,
    fraud_reason,
    reviewed_at
  )
  VALUES (
    v_ref.id,
    v_ref.referrer_user_id,
    p_referred_user_id,
    v_payment.id,
    v_event_type,
    v_settings.default_reward_etb,
    v_reward_status,
    v_fraud_flag,
    v_fraud_reason,
    CASE WHEN v_reward_status = 'approved' THEN v_now ELSE NULL END
  )
  RETURNING id INTO v_reward_id;

  UPDATE public.referrals
  SET
    referred_role = COALESCE(NULLIF(TRIM(referred_role), ''), v_role),
    status = v_ref_status,
    fraud_flag = v_fraud_flag,
    fraud_reason = v_fraud_reason,
    qualifying_payment_id = v_payment.id,
    qualifying_event_type = v_event_type,
    qualified_at = COALESCE(qualified_at, v_now)
  WHERE id = v_ref.id;

  INSERT INTO public.referral_audit_logs (
    entity_type,
    entity_id,
    actor_user_id,
    action,
    previous_status,
    new_status,
    amount_etb,
    reason,
    metadata
  )
  VALUES (
    'reward',
    v_reward_id,
    p_referred_user_id,
    'reward_created',
    v_ref.status,
    v_reward_status,
    v_settings.default_reward_etb,
    v_fraud_reason,
    jsonb_build_object(
      'referral_id', v_ref.id,
      'qualifying_payment_id', v_payment.id,
      'qualifying_event_type', v_event_type,
      'fraud_flag', v_fraud_flag
    )
  );

  IF v_reward_status = 'approved' THEN
    INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
    VALUES (
      v_ref.referrer_user_id,
      'referral_reward_approved'::public.notification_type,
      'Referral Reward Approved! 🎉',
      'Your referral qualified and ' || ROUND(v_settings.default_reward_etb)::text || ' ETB has been credited to your referral wallet.',
      jsonb_build_object('url', '/referrals', 'referral_id', v_ref.id, 'reward_id', v_reward_id),
      FALSE
    );
  ELSE
    INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
    VALUES (
      v_ref.referrer_user_id,
      'referral_reward_earned'::public.notification_type,
      'Referral Reward Earned! ⏳',
      'Your referral completed qualification! A ' || ROUND(v_settings.default_reward_etb)::text || ' ETB reward is pending admin review.',
      jsonb_build_object('url', '/referrals', 'referral_id', v_ref.id, 'reward_id', v_reward_id),
      FALSE
    );
  END IF;

  RETURN jsonb_build_object(
    'qualified', TRUE,
    'reward_id', v_reward_id,
    'reward_status', v_reward_status,
    'amount_etb', v_settings.default_reward_etb,
    'event_type', v_event_type,
    'fraud_flag', v_fraud_flag
  );
END;
$$;

REVOKE ALL ON FUNCTION public.evaluate_referral_qualification_for_user(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.evaluate_referral_qualification_for_user(UUID) TO service_role;

-- 3.7 Payment Change Trigger (Qualification + Refund Clawback)
-- Named trg_z_reconcile_referral_on_payment so PostgreSQL executes it AFTER
-- trg_sync_company_listing_from_payment, trg_sync_job_post_from_payment, and
-- trg_sync_tutor_listing_from_payment.
CREATE OR REPLACE FUNCTION public.reconcile_referral_on_payment_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_reward public.referral_rewards%ROWTYPE;
  v_total_earned NUMERIC;
  v_committed_payouts NUMERIC;
  v_payout_req public.referral_payout_requests%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF NEW.payment_type NOT IN ('tutor_listing', 'company_listing', 'job_post_fee') THEN
    RETURN NEW;
  END IF;

  IF NEW.status::text = 'approved' AND NEW.verification_status = 'verified' THEN
    PERFORM public.evaluate_referral_qualification_for_user(NEW.user_id);
    RETURN NEW;
  END IF;

  IF NEW.status::text = 'refunded' OR NEW.verification_status = 'refunded' THEN
    SELECT * INTO v_reward
    FROM public.referral_rewards
    WHERE qualifying_payment_id = NEW.id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext('referral_payout:' || v_reward.referrer_user_id::text));

    IF v_reward.status IN ('pending', 'approved') THEN
      UPDATE public.referral_rewards
      SET
        status = 'reversed',
        review_notes = COALESCE(NULLIF(review_notes, ''), 'Reversed automatically due to qualifying payment refund.'),
        reviewed_at = v_now
      WHERE id = v_reward.id;

      UPDATE public.referrals
      SET status = 'reversed'
      WHERE id = v_reward.referral_id;

      INSERT INTO public.referral_audit_logs (
        entity_type,
        entity_id,
        actor_user_id,
        action,
        previous_status,
        new_status,
        amount_etb,
        reason,
        metadata
      )
      VALUES (
        'reward',
        v_reward.id,
        NEW.reviewed_by,
        'reward_reversed',
        v_reward.status,
        'reversed',
        v_reward.amount_etb,
        'Qualifying payment refunded',
        jsonb_build_object('payment_id', NEW.id, 'referral_id', v_reward.referral_id)
      );

      INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
      VALUES (
        v_reward.referrer_user_id,
        'referral_reward_reversed'::public.notification_type,
        'Referral Reward Reversed',
        'A referral reward of ' || ROUND(v_reward.amount_etb)::text || ' ETB was reversed because the qualifying payment was refunded.',
        jsonb_build_object('url', '/referrals', 'reward_id', v_reward.id, 'referral_id', v_reward.referral_id),
        FALSE
      );

      -- Auto-reject pending/approved payout requests if remaining approved+paid rewards drop below committed payouts
      SELECT COALESCE(SUM(amount_etb), 0)
      INTO v_total_earned
      FROM public.referral_rewards
      WHERE referrer_user_id = v_reward.referrer_user_id
        AND status IN ('approved', 'paid');

      SELECT COALESCE(SUM(amount_etb), 0)
      INTO v_committed_payouts
      FROM public.referral_payout_requests
      WHERE user_id = v_reward.referrer_user_id
        AND status IN ('pending', 'approved', 'paid');

      IF v_committed_payouts > v_total_earned THEN
        FOR v_payout_req IN
          SELECT *
          FROM public.referral_payout_requests
          WHERE user_id = v_reward.referrer_user_id
            AND status IN ('pending', 'approved')
          ORDER BY created_at DESC
          FOR UPDATE
        LOOP
          EXIT WHEN v_committed_payouts <= v_total_earned;

          UPDATE public.referral_payout_requests
          SET
            status = 'rejected',
            rejection_reason = 'Automatically cancelled because a qualifying referral payment was refunded.',
            reviewed_at = v_now
          WHERE id = v_payout_req.id;

          v_committed_payouts := v_committed_payouts - v_payout_req.amount_etb;

          INSERT INTO public.referral_audit_logs (
            entity_type,
            entity_id,
            actor_user_id,
            action,
            previous_status,
            new_status,
            amount_etb,
            reason,
            metadata
          )
          VALUES (
            'payout',
            v_payout_req.id,
            NEW.reviewed_by,
            'payout_auto_rejected_clawback',
            v_payout_req.status,
            'rejected',
            v_payout_req.amount_etb,
            'Remaining earned rewards dropped below committed payouts after payment refund',
            jsonb_build_object('payment_id', NEW.id, 'reward_id', v_reward.id)
          );

          INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
          VALUES (
            v_reward.referrer_user_id,
            'referral_payout_updated'::public.notification_type,
            'Payout Request Cancelled',
            'Your ' || ROUND(v_payout_req.amount_etb)::text || ' ETB payout request was cancelled because a qualifying referral payment was refunded.',
            jsonb_build_object('url', '/referrals', 'payout_id', v_payout_req.id),
            FALSE
          );
        END LOOP;
      END IF;

    ELSIF v_reward.status = 'paid' THEN
      UPDATE public.referral_rewards
      SET
        fraud_flag = TRUE,
        fraud_reason = CASE
          WHEN NULLIF(TRIM(COALESCE(fraud_reason, '')), '') IS NOT NULL
            THEN fraud_reason || '; Qualifying payment refunded after payout was already paid'
          ELSE 'Qualifying payment refunded after payout was already paid'
        END,
        review_notes = COALESCE(NULLIF(review_notes, '') || E'\n', '') || '[CLAWBACK FLAG] Qualifying payment refunded after reward was already marked paid.'
      WHERE id = v_reward.id;

      UPDATE public.referrals
      SET
        fraud_flag = TRUE,
        fraud_reason = CASE
          WHEN NULLIF(TRIM(COALESCE(fraud_reason, '')), '') IS NOT NULL
            THEN fraud_reason || '; Qualifying payment refunded after payout was already paid'
          ELSE 'Qualifying payment refunded after payout was already paid'
        END
      WHERE id = v_reward.referral_id;

      INSERT INTO public.referral_audit_logs (
        entity_type,
        entity_id,
        actor_user_id,
        action,
        previous_status,
        new_status,
        amount_etb,
        reason,
        metadata
      )
      VALUES (
        'reward',
        v_reward.id,
        NEW.reviewed_by,
        'paid_reward_refund_flagged',
        'paid',
        'paid',
        v_reward.amount_etb,
        'Qualifying payment refunded after referral reward was already paid',
        jsonb_build_object('payment_id', NEW.id, 'referral_id', v_reward.referral_id)
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_z_reconcile_referral_on_payment ON public.payments;
CREATE TRIGGER trg_z_reconcile_referral_on_payment
  AFTER INSERT OR UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.reconcile_referral_on_payment_change();

-- 3.8 Lightweight Profile / Job Approval Triggers
CREATE OR REPLACE FUNCTION public.reconcile_referral_on_company_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF NEW.verification_status = 'approved'
     AND NEW.is_verified = TRUE
     AND NEW.listing_payment_status = 'paid' THEN
    PERFORM public.evaluate_referral_qualification_for_user(NEW.user_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reconcile_referral_on_company_update ON public.companies;
CREATE TRIGGER trg_reconcile_referral_on_company_update
  AFTER UPDATE OF verification_status, is_verified, listing_payment_status ON public.companies
  FOR EACH ROW
  EXECUTE FUNCTION public.reconcile_referral_on_company_update();

CREATE OR REPLACE FUNCTION public.reconcile_referral_on_tutor_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF NEW.is_verified = TRUE AND NEW.listing_payment_status = 'paid' THEN
    PERFORM public.evaluate_referral_qualification_for_user(NEW.user_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reconcile_referral_on_tutor_update ON public.tutors;
CREATE TRIGGER trg_reconcile_referral_on_tutor_update
  AFTER UPDATE OF is_verified, listing_payment_status ON public.tutors
  FOR EACH ROW
  EXECUTE FUNCTION public.reconcile_referral_on_tutor_update();

CREATE OR REPLACE FUNCTION public.reconcile_referral_on_job_post_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF NEW.poster_type = 'parent'
     AND NEW.posted_by IS NOT NULL
     AND NEW.payment_status = 'paid'
     AND NEW.status IN ('verified', 'open', 'hired', 'closed') THEN
    PERFORM public.evaluate_referral_qualification_for_user(NEW.posted_by);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reconcile_referral_on_job_post_update ON public.tutor_job_posts;
CREATE TRIGGER trg_reconcile_referral_on_job_post_update
  AFTER UPDATE OF status, payment_status ON public.tutor_job_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.reconcile_referral_on_job_post_update();

-- ============================================================================
-- 4. User-Facing Dashboard, Leaderboard & Telebirr Payout RPCs
-- ============================================================================

-- 4.1 Caller's Referral Dashboard (Privacy-Safe, Authoritative Ledger)
CREATE OR REPLACE FUNCTION public.get_my_referral_dashboard()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_code_info JSONB;
  v_settings public.referral_program_settings%ROWTYPE;
  v_approved_etb NUMERIC := 0;
  v_paid_rewards_etb NUMERIC := 0;
  v_pending_etb NUMERIC := 0;
  v_total_earned_etb NUMERIC := 0;
  v_total_withdrawn_etb NUMERIC := 0;
  v_reserved_payouts_etb NUMERIC := 0;
  v_available_balance_etb NUMERIC := 0;
  v_total_referrals_count INTEGER := 0;
  v_qualified_referrals_count INTEGER := 0;
  v_pending_referrals_count INTEGER := 0;
  v_current_badge TEXT := NULL;
  v_next_milestone JSONB := NULL;
  v_referrals_json JSONB := '[]'::jsonb;
  v_payouts_json JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  v_code_info := public.get_or_create_my_referral_code();

  SELECT * INTO v_settings
  FROM public.referral_program_settings
  WHERE id = TRUE;

  SELECT
    COALESCE(SUM(amount_etb) FILTER (WHERE status = 'approved'), 0),
    COALESCE(SUM(amount_etb) FILTER (WHERE status = 'paid'), 0),
    COALESCE(SUM(amount_etb) FILTER (WHERE status = 'pending'), 0),
    COALESCE(SUM(amount_etb) FILTER (WHERE status IN ('approved', 'paid')), 0),
    COUNT(*) FILTER (WHERE status IN ('approved', 'paid'))::INTEGER
  INTO
    v_approved_etb,
    v_paid_rewards_etb,
    v_pending_etb,
    v_total_earned_etb,
    v_qualified_referrals_count
  FROM public.referral_rewards
  WHERE referrer_user_id = v_uid;

  SELECT
    COALESCE(SUM(amount_etb) FILTER (WHERE status = 'paid'), 0),
    COALESCE(SUM(amount_etb) FILTER (WHERE status IN ('pending', 'approved')), 0),
    COALESCE(SUM(amount_etb) FILTER (WHERE status IN ('pending', 'approved', 'paid')), 0)
  INTO
    v_total_withdrawn_etb,
    v_reserved_payouts_etb,
    v_available_balance_etb
  FROM public.referral_payout_requests
  WHERE user_id = v_uid;

  -- Available balance = earned (approved + paid) minus all non-rejected payouts (pending + approved + paid)
  v_available_balance_etb := GREATEST(0, v_total_earned_etb - v_available_balance_etb);

  SELECT
    COUNT(*)::INTEGER,
    COUNT(*) FILTER (WHERE status IN ('registered', 'qualified', 'reward_pending'))::INTEGER
  INTO
    v_total_referrals_count,
    v_pending_referrals_count
  FROM public.referrals
  WHERE referrer_user_id = v_uid;

  SELECT m->>'label'
  INTO v_current_badge
  FROM jsonb_array_elements(COALESCE(v_settings.milestones, '[]'::jsonb)) AS m
  WHERE v_qualified_referrals_count >= COALESCE((m->>'count')::integer, 999999)
  ORDER BY (m->>'count')::integer DESC
  LIMIT 1;

  SELECT m
  INTO v_next_milestone
  FROM jsonb_array_elements(COALESCE(v_settings.milestones, '[]'::jsonb)) AS m
  WHERE v_qualified_referrals_count < COALESCE((m->>'count')::integer, 0)
  ORDER BY (m->>'count')::integer ASC
  LIMIT 1;

  SELECT COALESCE(jsonb_agg(item ORDER BY item_created_at DESC), '[]'::jsonb)
  INTO v_referrals_json
  FROM (
    SELECT
      r.created_at AS item_created_at,
      jsonb_build_object(
        'id', r.id,
        'display_name', public.mask_referral_display_name(u.full_name),
        'referred_role', COALESCE(NULLIF(TRIM(r.referred_role), ''), u.role::text),
        'status', r.status,
        'qualifying_event_type', COALESCE(rw.qualifying_event_type, r.qualifying_event_type),
        'reward_id', rw.id,
        'reward_status', rw.status,
        'reward_amount_etb', rw.amount_etb,
        'qualified_at', r.qualified_at,
        'created_at', r.created_at
      ) AS item
    FROM public.referrals r
    JOIN public.users u ON u.id = r.referred_user_id
    LEFT JOIN public.referral_rewards rw ON rw.referral_id = r.id
    WHERE r.referrer_user_id = v_uid
    ORDER BY r.created_at DESC
    LIMIT 100
  ) sub;

  SELECT COALESCE(jsonb_agg(item ORDER BY item_created_at DESC), '[]'::jsonb)
  INTO v_payouts_json
  FROM (
    SELECT
      p.created_at AS item_created_at,
      jsonb_build_object(
        'id', p.id,
        'amount_etb', p.amount_etb,
        'payout_method', p.payout_method,
        'telebirr_phone', p.telebirr_phone,
        'telebirr_account_name', p.telebirr_account_name,
        'status', p.status,
        'payout_reference', p.payout_reference,
        'rejection_reason', p.rejection_reason,
        'reviewed_at', p.reviewed_at,
        'paid_at', p.paid_at,
        'created_at', p.created_at
      ) AS item
    FROM public.referral_payout_requests p
    WHERE p.user_id = v_uid
    ORDER BY p.created_at DESC
    LIMIT 50
  ) sub;

  RETURN jsonb_build_object(
    'code_info', v_code_info,
    'program', jsonb_build_object(
      'is_active', COALESCE(v_settings.is_active, TRUE),
      'default_reward_etb', COALESCE(v_settings.default_reward_etb, 100),
      'min_withdrawal_etb', COALESCE(v_settings.min_withdrawal_etb, 100),
      'min_qualifying_payment_etb', COALESCE(v_settings.min_qualifying_payment_etb, 999),
      'qualify_tutor_listing', COALESCE(v_settings.qualify_tutor_listing, TRUE),
      'qualify_company_listing', COALESCE(v_settings.qualify_company_listing, TRUE),
      'qualify_parent_job_post', COALESCE(v_settings.qualify_parent_job_post, TRUE),
      'payout_method', COALESCE(v_settings.payout_method, 'telebirr'),
      'milestones', COALESCE(v_settings.milestones, '[]'::jsonb)
    ),
    'balances', jsonb_build_object(
      'available_balance_etb', v_available_balance_etb,
      'pending_etb', v_pending_etb,
      'approved_etb', v_approved_etb,
      'paid_rewards_etb', v_paid_rewards_etb,
      'total_earned_etb', v_total_earned_etb,
      'reserved_payouts_etb', v_reserved_payouts_etb,
      'total_withdrawn_etb', v_total_withdrawn_etb
    ),
    'stats', jsonb_build_object(
      'clicks_count', COALESCE((v_code_info->>'clicks_count')::integer, 0),
      'total_referrals_count', v_total_referrals_count,
      'qualified_referrals_count', v_qualified_referrals_count,
      'pending_referrals_count', v_pending_referrals_count,
      'current_badge', v_current_badge,
      'next_milestone', v_next_milestone
    ),
    'referrals', v_referrals_json,
    'payout_requests', v_payouts_json
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_referral_dashboard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_referral_dashboard() TO authenticated, service_role;

-- 4.2 Privacy-Safe Referral Leaderboard
CREATE OR REPLACE FUNCTION public.get_referral_leaderboard(
  p_period TEXT DEFAULT 'all',
  p_limit INTEGER DEFAULT 25
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_period TEXT := LOWER(TRIM(COALESCE(p_period, 'all')));
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
  v_start_at TIMESTAMPTZ;
  v_milestones JSONB;
  v_entries JSONB := '[]'::jsonb;
  v_my_entry JSONB := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF v_period NOT IN ('weekly', 'monthly', 'all') THEN
    v_period := 'all';
  END IF;

  v_start_at := CASE
    WHEN v_period = 'weekly' THEN date_trunc('week', NOW())
    WHEN v_period = 'monthly' THEN date_trunc('month', NOW())
    ELSE '-infinity'::timestamptz
  END;

  SELECT COALESCE(milestones, '[]'::jsonb)
  INTO v_milestones
  FROM public.referral_program_settings
  WHERE id = TRUE;

  WITH ranked AS (
    SELECT
      rw.referrer_user_id,
      public.mask_referral_display_name(u.full_name) AS display_name,
      u.role::text AS role,
      u.avatar_url,
      COUNT(*)::INTEGER AS conversions_count,
      COALESCE(SUM(rw.amount_etb), 0) AS earned_etb,
      ROW_NUMBER() OVER (
        ORDER BY COUNT(*) DESC, COALESCE(SUM(rw.amount_etb), 0) DESC, MIN(rw.created_at) ASC
      )::INTEGER AS rank
    FROM public.referral_rewards rw
    JOIN public.users u ON u.id = rw.referrer_user_id
    WHERE rw.status IN ('approved', 'paid')
      AND rw.created_at >= v_start_at
      AND COALESCE(u.is_archived, FALSE) = FALSE
      AND COALESCE(u.is_suspended, FALSE) = FALSE
    GROUP BY rw.referrer_user_id, u.full_name, u.role, u.avatar_url
  ),
  with_badges AS (
    SELECT
      r.*,
      (
        SELECT m->>'label'
        FROM jsonb_array_elements(COALESCE(v_milestones, '[]'::jsonb)) AS m
        WHERE r.conversions_count >= COALESCE((m->>'count')::integer, 999999)
        ORDER BY (m->>'count')::integer DESC
        LIMIT 1
      ) AS badge_label
    FROM ranked r
  )
  SELECT
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'rank', wb.rank,
          'display_name', wb.display_name,
          'role', wb.role,
          'avatar_url', wb.avatar_url,
          'conversions_count', wb.conversions_count,
          'earned_etb', wb.earned_etb,
          'badge_label', wb.badge_label,
          'is_me', (wb.referrer_user_id = v_uid)
        )
        ORDER BY wb.rank ASC
      )
      FROM with_badges wb
      WHERE wb.rank <= v_limit
    ), '[]'::jsonb),
    (
      SELECT jsonb_build_object(
        'rank', wb.rank,
        'display_name', wb.display_name,
        'role', wb.role,
        'avatar_url', wb.avatar_url,
        'conversions_count', wb.conversions_count,
        'earned_etb', wb.earned_etb,
        'badge_label', wb.badge_label,
        'is_me', TRUE
      )
      FROM with_badges wb
      WHERE wb.referrer_user_id = v_uid
      LIMIT 1
    )
  INTO v_entries, v_my_entry;

  IF v_my_entry IS NULL THEN
    SELECT jsonb_build_object(
      'rank', NULL,
      'display_name', public.mask_referral_display_name(u.full_name),
      'role', u.role::text,
      'avatar_url', u.avatar_url,
      'conversions_count', 0,
      'earned_etb', 0,
      'badge_label', NULL,
      'is_me', TRUE
    )
    INTO v_my_entry
    FROM public.users u
    WHERE u.id = v_uid;
  END IF;

  RETURN jsonb_build_object(
    'period', v_period,
    'entries', COALESCE(v_entries, '[]'::jsonb),
    'my_entry', v_my_entry
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_referral_leaderboard(TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_referral_leaderboard(TEXT, INTEGER) TO authenticated, service_role;

-- 4.3 Atomic Telebirr Payout Request RPC
CREATE OR REPLACE FUNCTION public.request_referral_payout(
  p_amount_etb NUMERIC,
  p_telebirr_phone TEXT,
  p_telebirr_account_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_settings public.referral_program_settings%ROWTYPE;
  v_user public.users%ROWTYPE;
  v_phone TEXT := TRIM(COALESCE(p_telebirr_phone, ''));
  v_account_name TEXT := TRIM(COALESCE(p_telebirr_account_name, ''));
  v_phone_norm TEXT;
  v_earned_etb NUMERIC := 0;
  v_committed_etb NUMERIC := 0;
  v_available_balance NUMERIC := 0;
  v_payout_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('referral_payout:' || v_uid::text));

  SELECT * INTO v_settings
  FROM public.referral_program_settings
  WHERE id = TRUE;

  IF NOT FOUND OR NOT v_settings.is_active THEN
    RAISE EXCEPTION 'The referral program is currently paused.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE id = v_uid;

  IF NOT FOUND
     OR COALESCE(v_user.is_archived, FALSE) = TRUE
     OR COALESCE(v_user.is_suspended, FALSE) = TRUE THEN
    RAISE EXCEPTION 'Your account is not eligible for referral withdrawals.' USING ERRCODE = '42501';
  END IF;

  IF p_amount_etb IS NULL OR p_amount_etb <= 0 THEN
    RAISE EXCEPTION 'Withdrawal amount must be greater than zero.' USING ERRCODE = '22023';
  END IF;

  IF p_amount_etb < v_settings.min_withdrawal_etb THEN
    RAISE EXCEPTION 'Minimum withdrawal amount is % ETB.', v_settings.min_withdrawal_etb
      USING ERRCODE = '22023';
  END IF;

  v_phone_norm := public.normalize_et_phone(v_phone);
  IF v_phone = '' OR v_phone_norm IS NULL OR length(v_phone_norm) < 9 THEN
    RAISE EXCEPTION 'Please enter a valid Telebirr phone number.' USING ERRCODE = '22023';
  END IF;

  IF length(v_account_name) < 2 THEN
    RAISE EXCEPTION 'Please enter the Telebirr account holder name.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(SUM(amount_etb), 0)
  INTO v_earned_etb
  FROM public.referral_rewards
  WHERE referrer_user_id = v_uid
    AND status IN ('approved', 'paid');

  SELECT COALESCE(SUM(amount_etb), 0)
  INTO v_committed_etb
  FROM public.referral_payout_requests
  WHERE user_id = v_uid
    AND status IN ('pending', 'approved', 'paid');

  v_available_balance := GREATEST(0, v_earned_etb - v_committed_etb);

  IF p_amount_etb > v_available_balance THEN
    RAISE EXCEPTION 'Requested amount (% ETB) exceeds your available balance (% ETB).', p_amount_etb, v_available_balance
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.referral_payout_requests (
    user_id,
    amount_etb,
    payout_method,
    telebirr_phone,
    telebirr_account_name,
    status
  )
  VALUES (
    v_uid,
    p_amount_etb,
    'telebirr',
    v_phone,
    v_account_name,
    'pending'
  )
  RETURNING id INTO v_payout_id;

  INSERT INTO public.referral_audit_logs (
    entity_type,
    entity_id,
    actor_user_id,
    action,
    previous_status,
    new_status,
    amount_etb,
    metadata
  )
  VALUES (
    'payout',
    v_payout_id,
    v_uid,
    'payout_requested',
    NULL,
    'pending',
    p_amount_etb,
    jsonb_build_object(
      'telebirr_phone', v_phone,
      'telebirr_account_name', v_account_name,
      'payout_method', 'telebirr'
    )
  );

  INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
  VALUES (
    v_uid,
    'referral_payout_updated'::public.notification_type,
    'Withdrawal Request Submitted',
    'Your Telebirr withdrawal request for ' || ROUND(p_amount_etb)::text || ' ETB has been submitted for review.',
    jsonb_build_object('url', '/referrals', 'payout_id', v_payout_id),
    FALSE
  );

  RETURN jsonb_build_object(
    'payout_id', v_payout_id,
    'status', 'pending',
    'amount_etb', p_amount_etb,
    'remaining_available_balance_etb', GREATEST(0, v_available_balance - p_amount_etb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.request_referral_payout(NUMERIC, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_referral_payout(NUMERIC, TEXT, TEXT) TO authenticated, service_role;

-- ============================================================================
-- 5. Admin Governance & Reconciliation RPCs
-- ============================================================================

-- 5.1 Admin Review Referral Reward ('approve' | 'reject' | 'reverse')
CREATE OR REPLACE FUNCTION public.admin_review_referral_reward(
  p_reward_id UUID,
  p_action TEXT,
  p_notes TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_admin_id UUID := COALESCE(p_admin_id, auth.uid());
  v_action TEXT := LOWER(TRIM(COALESCE(p_action, '')));
  v_notes TEXT := NULLIF(TRIM(COALESCE(p_notes, '')), '');
  v_reward public.referral_rewards%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
  v_total_earned NUMERIC;
  v_committed_payouts NUMERIC;
  v_payout_req public.referral_payout_requests%ROWTYPE;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Only administrators may review referral rewards.'
      USING ERRCODE = '42501';
  END IF;

  IF v_action NOT IN ('approve', 'reject', 'reverse') THEN
    RAISE EXCEPTION 'Invalid reward action: %', p_action USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_reward
  FROM public.referral_rewards
  WHERE id = p_reward_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referral reward not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('referral_payout:' || v_reward.referrer_user_id::text));

  IF v_action = 'approve' THEN
    IF v_reward.status = 'approved' THEN
      RETURN jsonb_build_object('outcome', 'already_approved', 'reward_id', v_reward.id, 'status', v_reward.status);
    END IF;
    IF v_reward.status <> 'pending' THEN
      RAISE EXCEPTION 'Only pending referral rewards can be approved (current: %).', v_reward.status
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.referral_rewards
    SET
      status = 'approved',
      reviewed_by = v_admin_id,
      reviewed_at = v_now,
      review_notes = COALESCE(v_notes, review_notes)
    WHERE id = v_reward.id;

    UPDATE public.referrals
    SET status = 'reward_approved'
    WHERE id = v_reward.referral_id;

    INSERT INTO public.referral_audit_logs (
      entity_type, entity_id, actor_user_id, action, previous_status, new_status, amount_etb, reason, metadata
    )
    VALUES (
      'reward', v_reward.id, v_admin_id, 'reward_approved', v_reward.status, 'approved', v_reward.amount_etb, v_notes,
      jsonb_build_object('referral_id', v_reward.referral_id, 'referrer_user_id', v_reward.referrer_user_id)
    );

    INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
    VALUES (
      v_reward.referrer_user_id,
      'referral_reward_approved'::public.notification_type,
      'Referral Reward Approved! 🎉',
      'Your ' || ROUND(v_reward.amount_etb)::text || ' ETB referral reward has been approved and added to your available balance.',
      jsonb_build_object('url', '/referrals', 'reward_id', v_reward.id, 'referral_id', v_reward.referral_id),
      FALSE
    );

    RETURN jsonb_build_object('outcome', 'approved', 'reward_id', v_reward.id, 'status', 'approved');

  ELSIF v_action = 'reject' THEN
    IF v_reward.status = 'rejected' THEN
      RETURN jsonb_build_object('outcome', 'already_rejected', 'reward_id', v_reward.id, 'status', v_reward.status);
    END IF;
    IF v_reward.status <> 'pending' THEN
      RAISE EXCEPTION 'Only pending referral rewards can be rejected (current: %).', v_reward.status
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.referral_rewards
    SET
      status = 'rejected',
      reviewed_by = v_admin_id,
      reviewed_at = v_now,
      review_notes = COALESCE(v_notes, 'Rejected by administrator.')
    WHERE id = v_reward.id;

    UPDATE public.referrals
    SET status = 'rejected'
    WHERE id = v_reward.referral_id;

    INSERT INTO public.referral_audit_logs (
      entity_type, entity_id, actor_user_id, action, previous_status, new_status, amount_etb, reason, metadata
    )
    VALUES (
      'reward', v_reward.id, v_admin_id, 'reward_rejected', v_reward.status, 'rejected', v_reward.amount_etb,
      COALESCE(v_notes, 'Rejected by administrator.'),
      jsonb_build_object('referral_id', v_reward.referral_id, 'referrer_user_id', v_reward.referrer_user_id)
    );

    RETURN jsonb_build_object('outcome', 'rejected', 'reward_id', v_reward.id, 'status', 'rejected');

  ELSE
    -- 'reverse'
    IF v_reward.status = 'reversed' THEN
      RETURN jsonb_build_object('outcome', 'already_reversed', 'reward_id', v_reward.id, 'status', v_reward.status);
    END IF;
    IF v_reward.status NOT IN ('pending', 'approved') THEN
      RAISE EXCEPTION 'Only pending or approved referral rewards can be reversed (current: %).', v_reward.status
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.referral_rewards
    SET
      status = 'reversed',
      reviewed_by = v_admin_id,
      reviewed_at = v_now,
      review_notes = COALESCE(v_notes, 'Reversed by administrator.')
    WHERE id = v_reward.id;

    UPDATE public.referrals
    SET status = 'reversed'
    WHERE id = v_reward.referral_id;

    INSERT INTO public.referral_audit_logs (
      entity_type, entity_id, actor_user_id, action, previous_status, new_status, amount_etb, reason, metadata
    )
    VALUES (
      'reward', v_reward.id, v_admin_id, 'reward_reversed', v_reward.status, 'reversed', v_reward.amount_etb,
      COALESCE(v_notes, 'Reversed by administrator.'),
      jsonb_build_object('referral_id', v_reward.referral_id, 'referrer_user_id', v_reward.referrer_user_id)
    );

    INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
    VALUES (
      v_reward.referrer_user_id,
      'referral_reward_reversed'::public.notification_type,
      'Referral Reward Reversed',
      'A referral reward of ' || ROUND(v_reward.amount_etb)::text || ' ETB was reversed by administration.',
      jsonb_build_object('url', '/referrals', 'reward_id', v_reward.id, 'referral_id', v_reward.referral_id),
      FALSE
    );

    -- Enforce balance integrity across pending/approved payouts
    SELECT COALESCE(SUM(amount_etb), 0)
    INTO v_total_earned
    FROM public.referral_rewards
    WHERE referrer_user_id = v_reward.referrer_user_id
      AND status IN ('approved', 'paid');

    SELECT COALESCE(SUM(amount_etb), 0)
    INTO v_committed_payouts
    FROM public.referral_payout_requests
    WHERE user_id = v_reward.referrer_user_id
      AND status IN ('pending', 'approved', 'paid');

    IF v_committed_payouts > v_total_earned THEN
      FOR v_payout_req IN
        SELECT *
        FROM public.referral_payout_requests
        WHERE user_id = v_reward.referrer_user_id
          AND status IN ('pending', 'approved')
        ORDER BY created_at DESC
        FOR UPDATE
      LOOP
        EXIT WHEN v_committed_payouts <= v_total_earned;

        UPDATE public.referral_payout_requests
        SET
          status = 'rejected',
          rejection_reason = 'Automatically cancelled because a referral reward was reversed.',
          reviewed_by = v_admin_id,
          reviewed_at = v_now
        WHERE id = v_payout_req.id;

        v_committed_payouts := v_committed_payouts - v_payout_req.amount_etb;

        INSERT INTO public.referral_audit_logs (
          entity_type, entity_id, actor_user_id, action, previous_status, new_status, amount_etb, reason, metadata
        )
        VALUES (
          'payout', v_payout_req.id, v_admin_id, 'payout_auto_rejected_clawback', v_payout_req.status, 'rejected',
          v_payout_req.amount_etb, 'Remaining earned rewards dropped below committed payouts after reward reversal',
          jsonb_build_object('reward_id', v_reward.id)
        );

        INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
        VALUES (
          v_reward.referrer_user_id,
          'referral_payout_updated'::public.notification_type,
          'Payout Request Cancelled',
          'Your ' || ROUND(v_payout_req.amount_etb)::text || ' ETB payout request was cancelled following a reward reversal.',
          jsonb_build_object('url', '/referrals', 'payout_id', v_payout_req.id),
          FALSE
        );
      END LOOP;
    END IF;

    RETURN jsonb_build_object('outcome', 'reversed', 'reward_id', v_reward.id, 'status', 'reversed');
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_referral_reward(UUID, TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_review_referral_reward(UUID, TEXT, TEXT, UUID) TO authenticated, service_role;

-- 5.2 Admin Process Referral Payout ('approve' | 'reject' | 'mark_paid')
CREATE OR REPLACE FUNCTION public.admin_process_referral_payout(
  p_payout_id UUID,
  p_action TEXT,
  p_payout_reference TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_admin_id UUID := COALESCE(p_admin_id, auth.uid());
  v_action TEXT := LOWER(TRIM(COALESCE(p_action, '')));
  v_ref_code TEXT := NULLIF(TRIM(COALESCE(p_payout_reference, '')), '');
  v_notes TEXT := NULLIF(TRIM(COALESCE(p_notes, '')), '');
  v_user_id UUID;
  v_payout public.referral_payout_requests%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
  v_total_earned NUMERIC;
  v_committed_payouts NUMERIC;
  v_allocated NUMERIC := 0;
  v_rw RECORD;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Only administrators may process referral payouts.'
      USING ERRCODE = '42501';
  END IF;

  IF v_action NOT IN ('approve', 'reject', 'mark_paid') THEN
    RAISE EXCEPTION 'Invalid payout action: %', p_action USING ERRCODE = '22023';
  END IF;

  SELECT user_id INTO v_user_id
  FROM public.referral_payout_requests
  WHERE id = p_payout_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout request not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('referral_payout:' || v_user_id::text));

  SELECT * INTO v_payout
  FROM public.referral_payout_requests
  WHERE id = p_payout_id
  FOR UPDATE;

  IF v_action = 'approve' THEN
    IF v_payout.status = 'approved' THEN
      RETURN jsonb_build_object('outcome', 'already_approved', 'payout_id', v_payout.id, 'status', v_payout.status);
    END IF;
    IF v_payout.status <> 'pending' THEN
      RAISE EXCEPTION 'Only pending payout requests can be approved (current: %).', v_payout.status
        USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(SUM(amount_etb), 0) INTO v_total_earned
    FROM public.referral_rewards
    WHERE referrer_user_id = v_payout.user_id AND status IN ('approved', 'paid');

    SELECT COALESCE(SUM(amount_etb), 0) INTO v_committed_payouts
    FROM public.referral_payout_requests
    WHERE user_id = v_payout.user_id AND status IN ('pending', 'approved', 'paid');

    IF v_committed_payouts > v_total_earned THEN
      RAISE EXCEPTION 'Insufficient earned balance (% ETB) to cover committed payouts (% ETB).', v_total_earned, v_committed_payouts
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.referral_payout_requests
    SET
      status = 'approved',
      reviewed_by = v_admin_id,
      reviewed_at = v_now,
      admin_notes = COALESCE(v_notes, admin_notes)
    WHERE id = v_payout.id;

    INSERT INTO public.referral_audit_logs (
      entity_type, entity_id, actor_user_id, action, previous_status, new_status, amount_etb, reason, metadata
    )
    VALUES (
      'payout', v_payout.id, v_admin_id, 'payout_approved', v_payout.status, 'approved', v_payout.amount_etb, v_notes,
      jsonb_build_object('user_id', v_payout.user_id, 'telebirr_phone', v_payout.telebirr_phone)
    );

    INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
    VALUES (
      v_payout.user_id,
      'referral_payout_updated'::public.notification_type,
      'Payout Request Approved',
      'Your ' || ROUND(v_payout.amount_etb)::text || ' ETB Telebirr payout request is approved and queued for transfer.',
      jsonb_build_object('url', '/referrals', 'payout_id', v_payout.id),
      FALSE
    );

    RETURN jsonb_build_object('outcome', 'approved', 'payout_id', v_payout.id, 'status', 'approved');

  ELSIF v_action = 'reject' THEN
    IF v_payout.status = 'rejected' THEN
      RETURN jsonb_build_object('outcome', 'already_rejected', 'payout_id', v_payout.id, 'status', v_payout.status);
    END IF;
    IF v_payout.status = 'paid' THEN
      RAISE EXCEPTION 'Paid payout requests cannot be rejected.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.referral_payout_requests
    SET
      status = 'rejected',
      reviewed_by = v_admin_id,
      reviewed_at = v_now,
      rejection_reason = COALESCE(v_notes, 'Payout request rejected by administrator.'),
      admin_notes = COALESCE(v_notes, admin_notes)
    WHERE id = v_payout.id;

    INSERT INTO public.referral_audit_logs (
      entity_type, entity_id, actor_user_id, action, previous_status, new_status, amount_etb, reason, metadata
    )
    VALUES (
      'payout', v_payout.id, v_admin_id, 'payout_rejected', v_payout.status, 'rejected', v_payout.amount_etb,
      COALESCE(v_notes, 'Payout request rejected by administrator.'),
      jsonb_build_object('user_id', v_payout.user_id)
    );

    INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
    VALUES (
      v_payout.user_id,
      'referral_payout_updated'::public.notification_type,
      'Payout Request Rejected',
      'Your ' || ROUND(v_payout.amount_etb)::text || ' ETB payout request was not approved. The funds remain in your available balance.',
      jsonb_build_object('url', '/referrals', 'payout_id', v_payout.id),
      FALSE
    );

    RETURN jsonb_build_object('outcome', 'rejected', 'payout_id', v_payout.id, 'status', 'rejected');

  ELSE
    -- 'mark_paid'
    IF v_payout.status = 'paid' THEN
      RETURN jsonb_build_object('outcome', 'already_paid', 'payout_id', v_payout.id, 'status', v_payout.status);
    END IF;
    IF v_payout.status = 'rejected' THEN
      RAISE EXCEPTION 'Rejected payout requests cannot be marked paid.' USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(SUM(amount_etb), 0) INTO v_total_earned
    FROM public.referral_rewards
    WHERE referrer_user_id = v_payout.user_id AND status IN ('approved', 'paid');

    SELECT COALESCE(SUM(amount_etb), 0) INTO v_committed_payouts
    FROM public.referral_payout_requests
    WHERE user_id = v_payout.user_id AND status IN ('pending', 'approved', 'paid');

    IF v_committed_payouts > v_total_earned THEN
      RAISE EXCEPTION 'Insufficient earned balance (% ETB) to mark payout paid (committed: % ETB).', v_total_earned, v_committed_payouts
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.referral_payout_requests
    SET
      status = 'paid',
      payout_reference = COALESCE(v_ref_code, payout_reference),
      reviewed_by = COALESCE(reviewed_by, v_admin_id),
      reviewed_at = COALESCE(reviewed_at, v_now),
      paid_by = v_admin_id,
      paid_at = v_now,
      admin_notes = COALESCE(v_notes, admin_notes)
    WHERE id = v_payout.id;

    -- Allocate FIFO approved rewards up to v_payout.amount_etb for clean reward-level reconciliation
    FOR v_rw IN
      SELECT id, referral_id, amount_etb
      FROM public.referral_rewards
      WHERE referrer_user_id = v_payout.user_id
        AND status = 'approved'
      ORDER BY created_at ASC
      FOR UPDATE
    LOOP
      EXIT WHEN v_allocated + v_rw.amount_etb > v_payout.amount_etb;

      UPDATE public.referral_rewards
      SET
        status = 'paid',
        payout_request_id = v_payout.id,
        paid_at = v_now
      WHERE id = v_rw.id;

      UPDATE public.referrals
      SET status = 'reward_paid'
      WHERE id = v_rw.referral_id;

      v_allocated := v_allocated + v_rw.amount_etb;
    END LOOP;

    INSERT INTO public.referral_audit_logs (
      entity_type, entity_id, actor_user_id, action, previous_status, new_status, amount_etb, reason, metadata
    )
    VALUES (
      'payout', v_payout.id, v_admin_id, 'payout_marked_paid', v_payout.status, 'paid', v_payout.amount_etb, v_notes,
      jsonb_build_object(
        'user_id', v_payout.user_id,
        'payout_reference', v_ref_code,
        'telebirr_phone', v_payout.telebirr_phone,
        'allocated_rewards_etb', v_allocated
      )
    );

    INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
    VALUES (
      v_payout.user_id,
      'referral_payout_updated'::public.notification_type,
      'Telebirr Payout Sent! 🎉',
      'Your ' || ROUND(v_payout.amount_etb)::text || ' ETB referral payout has been sent to your Telebirr account (' || v_payout.telebirr_phone || ').',
      jsonb_build_object('url', '/referrals', 'payout_id', v_payout.id, 'payout_reference', v_ref_code),
      FALSE
    );

    RETURN jsonb_build_object(
      'outcome', 'paid',
      'payout_id', v_payout.id,
      'status', 'paid',
      'payout_reference', v_ref_code
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_process_referral_payout(UUID, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_process_referral_payout(UUID, TEXT, TEXT, TEXT, UUID) TO authenticated, service_role;

-- 5.3 Admin Update Referral Program Settings
CREATE OR REPLACE FUNCTION public.admin_update_referral_settings(
  p_default_reward_etb NUMERIC,
  p_min_withdrawal_etb NUMERIC,
  p_min_qualifying_payment_etb NUMERIC,
  p_qualify_tutor_listing BOOLEAN,
  p_qualify_company_listing BOOLEAN,
  p_qualify_parent_job_post BOOLEAN,
  p_require_profile_approval_for_tutor BOOLEAN,
  p_require_profile_approval_for_company BOOLEAN,
  p_require_admin_reward_approval BOOLEAN,
  p_is_active BOOLEAN,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_admin_id UUID := COALESCE(p_admin_id, auth.uid());
  v_settings public.referral_program_settings%ROWTYPE;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Only administrators may update referral program settings.'
      USING ERRCODE = '42501';
  END IF;

  IF p_default_reward_etb IS NULL OR p_default_reward_etb < 0 THEN
    RAISE EXCEPTION 'Default reward must be 0 or greater.' USING ERRCODE = '22023';
  END IF;

  IF p_min_withdrawal_etb IS NULL OR p_min_withdrawal_etb < 1 THEN
    RAISE EXCEPTION 'Minimum withdrawal must be at least 1 ETB.' USING ERRCODE = '22023';
  END IF;

  IF p_min_qualifying_payment_etb IS NULL OR p_min_qualifying_payment_etb < 1 THEN
    RAISE EXCEPTION 'Minimum qualifying payment must be at least 1 ETB.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.referral_program_settings (id)
  VALUES (TRUE)
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.referral_program_settings
  SET
    default_reward_etb = p_default_reward_etb,
    min_withdrawal_etb = p_min_withdrawal_etb,
    min_qualifying_payment_etb = p_min_qualifying_payment_etb,
    qualify_tutor_listing = COALESCE(p_qualify_tutor_listing, TRUE),
    qualify_company_listing = COALESCE(p_qualify_company_listing, TRUE),
    qualify_parent_job_post = COALESCE(p_qualify_parent_job_post, TRUE),
    require_profile_approval_for_tutor = COALESCE(p_require_profile_approval_for_tutor, TRUE),
    require_profile_approval_for_company = COALESCE(p_require_profile_approval_for_company, TRUE),
    require_admin_reward_approval = COALESCE(p_require_admin_reward_approval, TRUE),
    is_active = COALESCE(p_is_active, TRUE),
    updated_by = v_admin_id,
    updated_at = NOW()
  WHERE id = TRUE
  RETURNING * INTO v_settings;

  INSERT INTO public.referral_audit_logs (
    entity_type,
    entity_id,
    actor_user_id,
    action,
    new_status,
    amount_etb,
    metadata
  )
  VALUES (
    'settings',
    '00000000-0000-0000-0000-000000000001'::uuid,
    v_admin_id,
    'settings_updated',
    CASE WHEN v_settings.is_active THEN 'active' ELSE 'paused' END,
    v_settings.default_reward_etb,
    to_jsonb(v_settings)
  );

  RETURN to_jsonb(v_settings);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_referral_settings(NUMERIC, NUMERIC, NUMERIC, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_referral_settings(NUMERIC, NUMERIC, NUMERIC, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, UUID) TO authenticated, service_role;

COMMIT;

/*
================================================================================
ROLLBACK SCRIPT (Manual Execution Only — Do NOT run automatically)
================================================================================
BEGIN;

-- 1. Drop Triggers
DROP TRIGGER IF EXISTS trg_reconcile_referral_on_job_post_update ON public.tutor_job_posts;
DROP TRIGGER IF EXISTS trg_reconcile_referral_on_tutor_update ON public.tutors;
DROP TRIGGER IF EXISTS trg_reconcile_referral_on_company_update ON public.companies;
DROP TRIGGER IF EXISTS trg_z_reconcile_referral_on_payment ON public.payments;
DROP TRIGGER IF EXISTS trg_referral_rewards_updated_at ON public.referral_rewards;
DROP TRIGGER IF EXISTS trg_referral_payout_requests_updated_at ON public.referral_payout_requests;
DROP TRIGGER IF EXISTS trg_referrals_updated_at ON public.referrals;
DROP TRIGGER IF EXISTS trg_prevent_referral_audit_log_mutation ON public.referral_audit_logs;

-- 2. Drop Referral RPCs & Helper Functions
DROP FUNCTION IF EXISTS public.admin_update_referral_settings(NUMERIC, NUMERIC, NUMERIC, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, UUID);
DROP FUNCTION IF EXISTS public.admin_process_referral_payout(UUID, TEXT, TEXT, TEXT, UUID);
DROP FUNCTION IF EXISTS public.admin_review_referral_reward(UUID, TEXT, TEXT, UUID);
DROP FUNCTION IF EXISTS public.request_referral_payout(NUMERIC, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.get_referral_leaderboard(TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.get_my_referral_dashboard();
DROP FUNCTION IF EXISTS public.reconcile_referral_on_job_post_update();
DROP FUNCTION IF EXISTS public.reconcile_referral_on_tutor_update();
DROP FUNCTION IF EXISTS public.reconcile_referral_on_company_update();
DROP FUNCTION IF EXISTS public.reconcile_referral_on_payment_change();
DROP FUNCTION IF EXISTS public.evaluate_referral_qualification_for_user(UUID);
DROP FUNCTION IF EXISTS public.record_referral_click(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.get_or_create_my_referral_code();
DROP FUNCTION IF EXISTS public.claim_referral_attribution(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.internal_assign_referral_attribution(UUID, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.prevent_referral_audit_log_mutation();
DROP FUNCTION IF EXISTS public.mask_referral_display_name(TEXT);
DROP FUNCTION IF EXISTS public.normalize_et_phone(TEXT);
DROP FUNCTION IF EXISTS public.referral_set_updated_at();

-- 3. Drop Tables (in FK-safe order)
DROP TABLE IF EXISTS public.referral_audit_logs;
DROP TABLE IF EXISTS public.referral_rewards;
DROP TABLE IF EXISTS public.referral_payout_requests;
DROP TABLE IF EXISTS public.referrals;
DROP TABLE IF EXISTS public.referral_clicks;
DROP TABLE IF EXISTS public.referral_codes;
DROP TABLE IF EXISTS public.referral_program_settings;

-- 4. Note on public.handle_new_user():
-- Restore public.handle_new_user() from 20261216000001_company_role_profiles_and_audit.sql
-- if rolling back referral attribution at signup.
-- Note: PostgreSQL does not support removing values from an existing enum type
-- (public.notification_type) without recreating the type.

COMMIT;
================================================================================
*/

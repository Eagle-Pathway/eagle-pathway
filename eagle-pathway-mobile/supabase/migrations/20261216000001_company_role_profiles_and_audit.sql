-- Migration 1: Canonical Company Role, Companies Table, Audit Logs, Post-Approval Edit Protection & Storage
-- Prerequisite: Run 20261216000000_company_enums.sql first and let it commit.
-- Reconciled against live production schema:
--   - 'archived' stays on users.is_archived (not user_role enum).
--   - admin_set_user_role() left untouched.
--   - Payment verification and Company profile verification stay strictly independent.

BEGIN;

-- 1. Update public.user_roles check constraint & tighten self-insert privilege escalation gap
ALTER TABLE public.user_roles DROP CONSTRAINT IF EXISTS user_roles_role_check;
ALTER TABLE public.user_roles
  ADD CONSTRAINT user_roles_role_check
  CHECK (role = ANY (ARRAY['student'::text, 'parent'::text, 'tutor'::text, 'admin'::text, 'company'::text]));

DROP POLICY IF EXISTS "Users can insert own roles" ON public.user_roles;
CREATE POLICY "Users can insert own roles"
  ON public.user_roles
  FOR INSERT
  TO public
  WITH CHECK (
    public.is_admin()
    OR (
      auth.uid() = user_id
      AND role = ANY (ARRAY['student'::text, 'parent'::text, 'tutor'::text, 'company']::text[])
    )
  );

-- 2. Update handle_new_user() fail-safe trigger function to whitelist 'company' cleanly (no 'archived' enum cast)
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

  INSERT INTO public.users (
    id,
    full_name,
    email,
    phone,
    role,
    active_role,
    avatar_url
  )
  VALUES (
    NEW.id,
    v_full_name,
    NEW.email,
    v_phone,
    v_role_enum,
    v_role_text,
    v_avatar_url
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = CASE
      WHEN public.users.full_name IS NULL OR public.users.full_name = 'Eagle User'
      THEN EXCLUDED.full_name
      ELSE public.users.full_name
    END,
    email = EXCLUDED.email,
    avatar_url = COALESCE(public.users.avatar_url, EXCLUDED.avatar_url),
    active_role = COALESCE(public.users.active_role, EXCLUDED.active_role);

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, v_role_text)
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'handle_new_user error for user % (%): %', NEW.id, NEW.email, SQLERRM;
  RETURN NEW;
END;
$$;

-- 3. Create public.companies (profile verification & fee status are strictly decoupled)
CREATE TABLE IF NOT EXISTS public.companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  company_name TEXT NOT NULL,
  organization_type TEXT NOT NULL
    CHECK (organization_type IN ('tutoring_center', 'education_agency', 'school_academy', 'exam_prep', 'other')),
  representative_name TEXT NOT NULL,
  representative_title TEXT,
  contact_phone TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  telegram_username TEXT,
  telegram_channel_url TEXT,
  city_location TEXT NOT NULL,
  overview TEXT NOT NULL,
  focus_subjects TEXT[] NOT NULL DEFAULT '{}',
  logo_url TEXT,
  has_formal_registration BOOLEAN NOT NULL DEFAULT FALSE,
  tin_number TEXT,
  business_license_url TEXT,
  tin_certificate_url TEXT,
  -- Independent Admin Profile Verification State
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'approved', 'rejected', 'suspended')),
  -- Independent Finance 999 ETB Payment State
  listing_payment_status TEXT NOT NULL DEFAULT 'unpaid'
    CHECK (listing_payment_status IN ('unpaid', 'pending', 'paid', 'failed', 'refunded')),
  listing_fee_amount INTEGER NOT NULL DEFAULT 999,
  listing_paid_at TIMESTAMPTZ,
  listing_payment_id UUID REFERENCES public.payments(id) ON DELETE SET NULL,
  -- Admin Permissions & Idempotent Activation Notification Lock
  can_direct_publish BOOLEAN NOT NULL DEFAULT FALSE,
  activation_notified_at TIMESTAMPTZ,
  admin_notes TEXT,
  verified_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_companies_status_pair
  ON public.companies (verification_status, listing_payment_status, is_verified);

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;

-- 4. Immutable Admin & System Audit Log for Company Governance
CREATE TABLE IF NOT EXISTS public.company_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN (
    'profile_approved',
    'profile_rejected',
    'profile_suspended',
    'profile_reinstated',
    'payment_approved',
    'payment_rejected',
    'payment_refunded',
    'direct_publish_enabled',
    'direct_publish_disabled',
    'identity_edited_re_review'
  )),
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_company_audit_logs_company_created
  ON public.company_audit_logs (company_id, created_at DESC);

ALTER TABLE public.company_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "company_audit_logs_admin_select" ON public.company_audit_logs;
CREATE POLICY "company_audit_logs_admin_select"
  ON public.company_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- 5. Authoritative Activation Helper: Requires BOTH Payment Paid AND Profile Approved
CREATE OR REPLACE FUNCTION public.is_company_active(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    JOIN public.companies c ON c.user_id = u.id
    WHERE u.id = p_user_id
      AND u.role = 'company'::public.user_role
      AND COALESCE(u.is_suspended, FALSE) = FALSE
      AND COALESCE(u.is_archived, FALSE) = FALSE
      AND c.listing_payment_status = 'paid'
      AND c.verification_status = 'approved'
      AND c.is_verified = TRUE
  );
$$;

REVOKE ALL ON FUNCTION public.is_company_active(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_company_active(UUID) TO anon, authenticated, service_role;

-- 6. Atomic Once-Only Activation Notification Helper
-- Fires exactly once whichever approval (Finance payment or Admin profile review) happens second.
CREATE OR REPLACE FUNCTION public.maybe_notify_company_activated(p_company_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_company_id UUID;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
     AND NOT public.is_admin()
     AND pg_trigger_depth() = 0 THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.company_payment_sync', 'on', true);

  UPDATE public.companies c
  SET activation_notified_at = NOW()
  FROM public.users u
  WHERE c.user_id = u.id
    AND c.user_id = p_company_user_id
    AND u.role = 'company'::public.user_role
    AND COALESCE(u.is_suspended, FALSE) = FALSE
    AND COALESCE(u.is_archived, FALSE) = FALSE
    AND c.listing_payment_status = 'paid'
    AND c.verification_status = 'approved'
    AND c.is_verified = TRUE
    AND c.activation_notified_at IS NULL
  RETURNING c.id INTO v_company_id;

  IF v_company_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, type, title, body, data, is_read)
    VALUES (
      p_company_user_id,
      'company_listing_activated'::public.notification_type,
      'Company Account Activated! 🎉',
      'Both your 999 ETB fee and company verification are approved. You can now publish tutoring vacancies and browse verified tutors.',
      jsonb_build_object('url', '/company-vacancies', 'company_id', v_company_id),
      FALSE
    );
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

-- 7. Trigger: Protect Verification/Payment Columns & Trigger Re-Review on Post-Approval Core Identity Edits
CREATE OR REPLACE FUNCTION public.protect_company_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_internal_sync BOOLEAN := (pg_trigger_depth() > 0 AND COALESCE(current_setting('app.company_payment_sync', true), '') = 'on');
  v_is_admin_or_service BOOLEAN := (
    COALESCE(auth.role(), '') = 'service_role'
    OR (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
    OR public.is_admin()
  );
  v_changed_fields TEXT[] := ARRAY[]::TEXT[];
BEGIN
  -- Ensure only 'company' user accounts can own a company profile
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.users u WHERE u.id = NEW.user_id AND u.role = 'company'::public.user_role
    ) THEN
      RAISE EXCEPTION 'Only dedicated company accounts may create a company profile.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_internal_sync OR v_is_admin_or_service THEN
    -- Keep is_verified strictly aligned with verification_status when admin/service updates
    NEW.is_verified := (NEW.verification_status = 'approved');
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.user_id := auth.uid();
    NEW.is_verified := FALSE;
    NEW.verification_status := 'pending';
    NEW.listing_payment_status := 'unpaid';
    NEW.listing_fee_amount := 999;
    NEW.listing_paid_at := NULL;
    NEW.listing_payment_id := NULL;
    NEW.can_direct_publish := FALSE;
    NEW.activation_notified_at := NULL;
    NEW.admin_notes := NULL;
    NEW.verified_by := NULL;
    NEW.verified_at := NULL;
    RETURN NEW;
  END IF;

  -- Non-admin UPDATE: Lock privileged payment, verification & governance columns
  NEW.user_id := OLD.user_id;
  NEW.is_verified := OLD.is_verified;
  NEW.verification_status := OLD.verification_status;
  NEW.listing_payment_status := OLD.listing_payment_status;
  NEW.listing_fee_amount := OLD.listing_fee_amount;
  NEW.listing_paid_at := OLD.listing_paid_at;
  NEW.listing_payment_id := OLD.listing_payment_id;
  NEW.can_direct_publish := OLD.can_direct_publish;
  NEW.activation_notified_at := OLD.activation_notified_at;
  NEW.admin_notes := OLD.admin_notes;
  NEW.verified_by := OLD.verified_by;
  NEW.verified_at := OLD.verified_at;

  -- Core identity & legal changes trigger Admin re-review when approved (payment remains paid!)
  IF OLD.company_name IS DISTINCT FROM NEW.company_name THEN v_changed_fields := array_append(v_changed_fields, 'company_name'); END IF;
  IF OLD.organization_type IS DISTINCT FROM NEW.organization_type THEN v_changed_fields := array_append(v_changed_fields, 'organization_type'); END IF;
  IF OLD.representative_name IS DISTINCT FROM NEW.representative_name THEN v_changed_fields := array_append(v_changed_fields, 'representative_name'); END IF;
  IF OLD.contact_phone IS DISTINCT FROM NEW.contact_phone THEN v_changed_fields := array_append(v_changed_fields, 'contact_phone'); END IF;
  IF OLD.contact_email IS DISTINCT FROM NEW.contact_email THEN v_changed_fields := array_append(v_changed_fields, 'contact_email'); END IF;
  IF OLD.city_location IS DISTINCT FROM NEW.city_location THEN v_changed_fields := array_append(v_changed_fields, 'city_location'); END IF;
  IF OLD.has_formal_registration IS DISTINCT FROM NEW.has_formal_registration THEN v_changed_fields := array_append(v_changed_fields, 'has_formal_registration'); END IF;
  IF OLD.tin_number IS DISTINCT FROM NEW.tin_number THEN v_changed_fields := array_append(v_changed_fields, 'tin_number'); END IF;
  IF OLD.business_license_url IS DISTINCT FROM NEW.business_license_url THEN v_changed_fields := array_append(v_changed_fields, 'business_license_url'); END IF;
  IF OLD.tin_certificate_url IS DISTINCT FROM NEW.tin_certificate_url THEN v_changed_fields := array_append(v_changed_fields, 'tin_certificate_url'); END IF;

  IF array_length(v_changed_fields, 1) > 0 THEN
    IF OLD.verification_status = 'approved' THEN
      NEW.verification_status := 'pending';
      NEW.is_verified := FALSE;

      INSERT INTO public.company_audit_logs (company_id, actor_user_id, action, reason, metadata)
      VALUES (
        OLD.id,
        auth.uid(),
        'identity_edited_re_review',
        'Company modified core identity, location, or verification fields after approval.',
        jsonb_build_object('changed_fields', v_changed_fields)
      );
    ELSIF OLD.verification_status = 'rejected' THEN
      NEW.verification_status := 'pending';
      NEW.is_verified := FALSE;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_company_verification ON public.companies;
CREATE TRIGGER trg_protect_company_verification
  BEFORE INSERT OR UPDATE ON public.companies
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_company_verification();

DROP TRIGGER IF EXISTS update_companies_updated_at ON public.companies;
CREATE TRIGGER update_companies_updated_at
  BEFORE UPDATE ON public.companies
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- 8. RLS Policies on public.companies
DROP POLICY IF EXISTS "companies_select_policy" ON public.companies;
CREATE POLICY "companies_select_policy"
  ON public.companies
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "companies_insert_policy" ON public.companies;
CREATE POLICY "companies_insert_policy"
  ON public.companies
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (
      auth.uid() = user_id
      AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'company'::public.user_role)
    )
  );

DROP POLICY IF EXISTS "companies_update_policy" ON public.companies;
CREATE POLICY "companies_update_policy"
  ON public.companies
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- 9. Storage Buckets & Policies for Company Verification Documents (Private) and Logos (Public)
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('company-documents', 'company-documents', FALSE),
  ('company-logos', 'company-logos', TRUE)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Companies can upload own company documents" ON storage.objects;
CREATE POLICY "Companies can upload own company documents"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'company-documents'
    AND (storage.foldername(name))[1] = (auth.uid())::text
    AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'company'::public.user_role)
  );

DROP POLICY IF EXISTS "Companies and admins can view company documents" ON storage.objects;
CREATE POLICY "Companies and admins can view company documents"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'company-documents'
    AND ((storage.foldername(name))[1] = (auth.uid())::text OR public.is_admin())
  );

DROP POLICY IF EXISTS "Companies can update own company documents" ON storage.objects;
CREATE POLICY "Companies can update own company documents"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'company-documents'
    AND ((storage.foldername(name))[1] = (auth.uid())::text OR public.is_admin())
  );

DROP POLICY IF EXISTS "Company logos are public" ON storage.objects;
CREATE POLICY "Company logos are public"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'company-logos');

DROP POLICY IF EXISTS "Companies can upload own company logos" ON storage.objects;
CREATE POLICY "Companies can upload own company logos"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'company-logos'
    AND (storage.foldername(name))[1] = (auth.uid())::text
    AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'company'::public.user_role)
  );

DROP POLICY IF EXISTS "Companies can update own company logos" ON storage.objects;
CREATE POLICY "Companies can update own company logos"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'company-logos'
    AND ((storage.foldername(name))[1] = (auth.uid())::text OR public.is_admin())
  );

COMMIT;

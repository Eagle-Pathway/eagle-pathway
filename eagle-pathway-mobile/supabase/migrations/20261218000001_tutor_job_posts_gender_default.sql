-- 1. Defensive default on tutor_job_posts.gender_preference so company vacancies
-- and any callers omitting gender_preference never hit NOT NULL 23502.
ALTER TABLE public.tutor_job_posts
  ALTER COLUMN gender_preference SET DEFAULT 'both';

-- 2. Safe, privacy-preserving branding lookup for open company vacancies shown
-- to verified tutors (never exposes private company documents or admin notes).
CREATE OR REPLACE FUNCTION public.get_open_company_branding(p_company_ids UUID[])
RETURNS TABLE (
  id UUID,
  company_name TEXT,
  organization_type TEXT,
  logo_url TEXT,
  is_verified BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.id,
    c.company_name,
    c.organization_type,
    c.logo_url,
    c.is_verified
  FROM public.companies c
  JOIN public.users u ON u.id = c.user_id
  WHERE c.id = ANY(p_company_ids)
    AND c.is_verified = TRUE
    AND c.verification_status = 'approved'
    AND c.listing_payment_status = 'paid'
    AND COALESCE(u.is_suspended, FALSE) = FALSE
    AND COALESCE(u.is_archived, FALSE) = FALSE;
$$;

REVOKE ALL ON FUNCTION public.get_open_company_branding(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_open_company_branding(UUID[]) TO authenticated, service_role;

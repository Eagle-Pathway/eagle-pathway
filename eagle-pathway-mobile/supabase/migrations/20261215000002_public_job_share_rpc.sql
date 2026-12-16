-- Migration: Public PII-Free Tutor Job Share RPC
-- Purpose: Safely power shareable public links (https://web.eaglespathway.com/jobs/<id>)
--          without relaxing RLS on public.tutor_job_posts (which holds requester PII).

BEGIN;

DROP FUNCTION IF EXISTS public.get_public_tutor_job(UUID);

CREATE OR REPLACE FUNCTION public.get_public_tutor_job(p_job_id UUID)
RETURNS TABLE (
  id UUID,
  place TEXT,
  grade TEXT,
  mode TEXT,
  subjects TEXT[],
  session_hours NUMERIC,
  days_per_week INTEGER,
  start_time TEXT,
  hourly_rate NUMERIC,
  gender_preference TEXT,
  notes TEXT,
  status TEXT,
  created_at TIMESTAMPTZ,
  hired_status_label TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    j.id,
    j.place,
    j.grade,
    j.mode,
    j.subjects,
    j.session_hours,
    j.days_per_week,
    j.start_time,
    j.hourly_rate,
    j.gender_preference,
    j.notes,
    j.status,
    j.created_at,
    CASE
      WHEN j.status = 'hired' THEN 'Position Filled — Tutor Hired'
      WHEN j.status = 'closed' THEN 'Position Closed'
      ELSE 'Open for Verified Tutors'
    END AS hired_status_label
  FROM public.tutor_job_posts j
  WHERE j.id = p_job_id
    AND j.status IN ('open', 'hired', 'closed')
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_tutor_job(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_tutor_job(UUID) TO anon, authenticated, service_role;

COMMIT;

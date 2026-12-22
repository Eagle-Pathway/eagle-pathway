-- Migration: 20261222000001_performance_indexes_and_sidebar_rpc.sql
-- Purpose: Reduce Postgres memory, swap, and connection pressure on Supabase by:
--   1. Adding missing composite/partial indexes for hot RLS & portal/admin queries.
--   2. Collapsing Admin Sidebar's 11 parallel queries into 1 single RPC (`admin_get_sidebar_counts`).

-- =====================================================================
-- 1. HOT COMPOSITE & PARTIAL INDEXES
-- =====================================================================

-- Notifications (Portal/Mobile unread badge + history lists)
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, is_read);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);

-- Messages (Direct unread badges, direct threads, and room threads)
CREATE INDEX IF NOT EXISTS idx_messages_recipient_unread_direct
  ON public.messages (recipient_id, is_read)
  WHERE conversation_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_messages_recipient_created_direct
  ON public.messages (recipient_id, created_at DESC)
  WHERE conversation_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_messages_sender_recipient_created
  ON public.messages (sender_id, recipient_id, created_at DESC)
  WHERE conversation_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_messages_conv_created
  ON public.messages (conversation_id, created_at DESC)
  WHERE conversation_id IS NOT NULL;

-- Bookings (Critical for tutors_select_policy RLS `student_has_booking_with_tutor`, plus dashboards & finance)
CREATE INDEX IF NOT EXISTS idx_bookings_student_tutor
  ON public.bookings (student_id, tutor_id);

CREATE INDEX IF NOT EXISTS idx_bookings_student_created
  ON public.bookings (student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bookings_status_created
  ON public.bookings (status, created_at DESC);

-- Payments (Admin Finance verification queue & per-user payment checks)
CREATE INDEX IF NOT EXISTS idx_payments_verification_status
  ON public.payments (verification_status);

CREATE INDEX IF NOT EXISTS idx_payments_user_type_created
  ON public.payments (user_id, payment_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_reference_id
  ON public.payments (reference_id)
  WHERE reference_id IS NOT NULL;

-- Documents (Admin Documents queue & student application dossier joins)
CREATE INDEX IF NOT EXISTS idx_documents_user_uploaded
  ON public.documents (user_id, uploaded_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_application_id
  ON public.documents (application_id)
  WHERE application_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_documents_status
  ON public.documents (status);

-- Tutor Job Posts & Applications (Parent/Company jobs, tutor apply feeds, Admin moderation)
CREATE INDEX IF NOT EXISTS idx_tutor_job_posts_status_created
  ON public.tutor_job_posts (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tutor_job_posts_posted_by_created
  ON public.tutor_job_posts (posted_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tutor_job_applications_applicant_created
  ON public.tutor_job_applications (applicant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tutor_job_applications_post_status
  ON public.tutor_job_applications (job_post_id, status);

-- Scholarship Applications & Tutor Applications
CREATE INDEX IF NOT EXISTS idx_applications_student_updated
  ON public.applications (student_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_applications_status
  ON public.applications (status);

CREATE INDEX IF NOT EXISTS idx_tutor_applications_tutor_created
  ON public.tutor_applications (tutor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tutor_applications_status
  ON public.tutor_applications (status);

-- Scholarships & Careers
CREATE INDEX IF NOT EXISTS idx_scholarships_active_deadline
  ON public.scholarships (is_active, deadline);

CREATE INDEX IF NOT EXISTS idx_job_applications_status_created
  ON public.job_applications (status, created_at DESC);

-- =====================================================================
-- 2. SINGLE-ROUND-TRIP ADMIN SIDEBAR COUNTS RPC
-- =====================================================================

CREATE OR REPLACE FUNCTION public.admin_get_sidebar_counts()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_direct_unread BIGINT := 0;
  v_room_unread BIGINT := 0;
  v_pending_finance BIGINT := 0;
  v_pending_tutors BIGINT := 0;
  v_pending_documents BIGINT := 0;
  v_pending_career_apps BIGINT := 0;
  v_pending_companies BIGINT := 0;
  v_pending_company_vacancies BIGINT := 0;
  v_pending_tutor_jobs BIGINT := 0;
  v_pending_ref_rewards BIGINT := 0;
  v_pending_ref_payouts BIGINT := 0;
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role' OR public.is_admin()) THEN
    RAISE EXCEPTION 'Unauthorized: admin privileges required' USING ERRCODE = '42501';
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT COUNT(*) INTO v_direct_unread
    FROM public.messages m
    WHERE m.conversation_id IS NULL
      AND m.recipient_id = v_uid
      AND COALESCE(m.is_read, FALSE) = FALSE;

    SELECT COUNT(*) INTO v_room_unread
    FROM public.conversation_participants cp
    JOIN public.messages m ON m.conversation_id = cp.conversation_id
    WHERE cp.user_id = v_uid
      AND m.sender_id <> v_uid
      AND NOT COALESCE(m.is_system, FALSE)
      AND m.created_at > cp.last_read_at;
  END IF;

  SELECT COUNT(*) INTO v_pending_finance
  FROM public.payments
  WHERE verification_status IN ('manual_review', 'pending_verification');

  SELECT COUNT(*) INTO v_pending_tutors
  FROM public.tutors
  WHERE is_verified = FALSE;

  SELECT COUNT(*) INTO v_pending_documents
  FROM public.documents
  WHERE status = 'pending';

  SELECT COUNT(*) INTO v_pending_career_apps
  FROM public.job_applications
  WHERE status = 'pending';

  SELECT COUNT(*) INTO v_pending_companies
  FROM public.companies
  WHERE verification_status = 'pending';

  SELECT COUNT(*) INTO v_pending_company_vacancies
  FROM public.tutor_job_posts
  WHERE poster_type = 'company'
    AND status IN ('submitted', 'verified');

  SELECT COUNT(*) INTO v_pending_tutor_jobs
  FROM public.tutor_job_posts
  WHERE (poster_type IS NULL OR poster_type <> 'company')
    AND status IN ('submitted', 'verified');

  SELECT COUNT(*) INTO v_pending_ref_rewards
  FROM public.referral_rewards
  WHERE status = 'pending';

  SELECT COUNT(*) INTO v_pending_ref_payouts
  FROM public.referral_payout_requests
  WHERE status IN ('pending', 'approved');

  RETURN jsonb_build_object(
    'unread_messages', COALESCE(v_direct_unread, 0) + COALESCE(v_room_unread, 0),
    'pending_finance', COALESCE(v_pending_finance, 0),
    'pending_tutors', COALESCE(v_pending_tutors, 0),
    'pending_documents', COALESCE(v_pending_documents, 0),
    'pending_career_apps', COALESCE(v_pending_career_apps, 0),
    'pending_companies', COALESCE(v_pending_companies, 0) + COALESCE(v_pending_company_vacancies, 0),
    'pending_tutor_jobs', COALESCE(v_pending_tutor_jobs, 0),
    'pending_referrals', COALESCE(v_pending_ref_rewards, 0) + COALESCE(v_pending_ref_payouts, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_sidebar_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_sidebar_counts() TO authenticated, service_role;

-- =====================================================================
-- ROLLBACK REFERENCE (Manual revert if ever needed)
-- =====================================================================
-- DROP FUNCTION IF EXISTS public.admin_get_sidebar_counts();
-- DROP INDEX IF EXISTS public.idx_notifications_user_unread;
-- DROP INDEX IF EXISTS public.idx_notifications_user_created;
-- DROP INDEX IF EXISTS public.idx_messages_recipient_unread_direct;
-- DROP INDEX IF EXISTS public.idx_messages_recipient_created_direct;
-- DROP INDEX IF EXISTS public.idx_messages_sender_recipient_created;
-- DROP INDEX IF EXISTS public.idx_messages_conv_created;
-- DROP INDEX IF EXISTS public.idx_bookings_student_tutor;
-- DROP INDEX IF EXISTS public.idx_bookings_student_created;
-- DROP INDEX IF EXISTS public.idx_bookings_status_created;
-- DROP INDEX IF EXISTS public.idx_payments_verification_status;
-- DROP INDEX IF EXISTS public.idx_payments_user_type_created;
-- DROP INDEX IF EXISTS public.idx_payments_reference_id;
-- DROP INDEX IF EXISTS public.idx_documents_user_uploaded;
-- DROP INDEX IF EXISTS public.idx_documents_application_id;
-- DROP INDEX IF EXISTS public.idx_documents_status;
-- DROP INDEX IF EXISTS public.idx_tutor_job_posts_status_created;
-- DROP INDEX IF EXISTS public.idx_tutor_job_posts_posted_by_created;
-- DROP INDEX IF EXISTS public.idx_tutor_job_applications_applicant_created;
-- DROP INDEX IF EXISTS public.idx_tutor_job_applications_post_status;
-- DROP INDEX IF EXISTS public.idx_applications_student_updated;
-- DROP INDEX IF EXISTS public.idx_applications_status;
-- DROP INDEX IF EXISTS public.idx_tutor_applications_tutor_created;
-- DROP INDEX IF EXISTS public.idx_tutor_applications_status;
-- DROP INDEX IF EXISTS public.idx_scholarships_active_deadline;
-- DROP INDEX IF EXISTS public.idx_job_applications_status_created;

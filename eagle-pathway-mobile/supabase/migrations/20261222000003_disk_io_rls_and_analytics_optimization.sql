-- ============================================================================
-- Migration: 20261222000003_disk_io_rls_and_analytics_optimization.sql
-- Purpose:
--   1. Drop redundant write-IO indexes.
--   2. Add targeted composite/partial indexes for hot booking, DM, referral, and
--      job moderation queries.
--   3. Convert public.is_admin() to STABLE SQL SECURITY DEFINER with search_path.
--   4. Add public.my_conversation_ids() helper for InitPlan-cached chat RLS.
--   5. Optimize hot RLS policies with (SELECT auth.uid()) / (SELECT public.is_admin())
--      and my_conversation_ids() without changing authorization semantics.
--   6. Rewrite heavy RPCs (single-pass aggregations, remove per-row helper calls,
--      fast-path SELECT before advisory lock).
--   7. Add admin_get_overview_analytics() and get_job_applicant_counts() RPCs.
--   8. Add WHEN clauses to referral reconciliation triggers and early-exit in
--      reconcile_referral_on_payment_change().
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. DROP REDUNDANT WRITE-IO INDEXES
-- ============================================================================

DROP INDEX IF EXISTS public.idx_notifications_user_id;
DROP INDEX IF EXISTS public.idx_push_tokens_user_id;
DROP INDEX IF EXISTS public.idx_messages_conv_created;
DROP INDEX IF EXISTS public.idx_job_applications_status;
DROP INDEX IF EXISTS public.idx_service_documents_slug;

-- ============================================================================
-- 2. ADD HIGH-VALUE MISSING COMPOSITE / PARTIAL INDEXES
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_bookings_tutor_session_date
  ON public.bookings (tutor_id, session_date DESC);

CREATE INDEX IF NOT EXISTS idx_messages_sender_recipient_created_direct
  ON public.messages (sender_id, recipient_id, created_at DESC)
  WHERE conversation_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_messages_recipient_sender_created_direct
  ON public.messages (recipient_id, sender_id, created_at DESC)
  WHERE conversation_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_referral_rewards_status_created
  ON public.referral_rewards (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tutor_job_posts_pending_moderation
  ON public.tutor_job_posts (status, poster_type, payment_status)
  WHERE status IN ('submitted', 'verified');

-- ============================================================================
-- 3. FIX public.is_admin() FOR STABLE SQL + SEARCH_PATH SAFETY
--    Preserve whichever signature already exists in the target database (0-arg
--    or 1-arg DEFAULT auth.uid()) so we never create an ambiguous overload.
-- ============================================================================

DO $$
DECLARE
  v_has_zero_arg BOOLEAN;
  v_has_uuid_arg BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'is_admin'
      AND p.pronargs = 0
  ) INTO v_has_zero_arg;

  SELECT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'is_admin'
      AND p.pronargs = 1
  ) INTO v_has_uuid_arg;

  IF v_has_zero_arg THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.is_admin()
      RETURNS BOOLEAN
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
        SELECT auth.uid() IS NOT NULL AND (
          EXISTS (
            SELECT 1
            FROM public.users u
            WHERE u.id = auth.uid()
              AND (u.role::text = 'admin' OR u.active_role::text = 'admin')
          )
          OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND ur.role = 'admin'
          )
        );
      $body$;
    $fn$;
    EXECUTE 'REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role';
  ELSIF v_has_uuid_arg THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.is_admin(p_user_id UUID DEFAULT auth.uid())
      RETURNS BOOLEAN
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
        SELECT p_user_id IS NOT NULL AND (
          EXISTS (
            SELECT 1
            FROM public.users u
            WHERE u.id = p_user_id
              AND (u.role::text = 'admin' OR u.active_role::text = 'admin')
          )
          OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = p_user_id
              AND ur.role = 'admin'
          )
        );
      $body$;
    $fn$;
    EXECUTE 'REVOKE ALL ON FUNCTION public.is_admin(UUID) FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_admin(UUID) TO anon, authenticated, service_role';
  ELSE
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.is_admin()
      RETURNS BOOLEAN
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $body$
        SELECT auth.uid() IS NOT NULL AND (
          EXISTS (
            SELECT 1
            FROM public.users u
            WHERE u.id = auth.uid()
              AND (u.role::text = 'admin' OR u.active_role::text = 'admin')
          )
          OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND ur.role = 'admin'
          )
        );
      $body$;
    $fn$;
    EXECUTE 'REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role';
  END IF;
END $$;

-- ============================================================================
-- 4. ADD public.my_conversation_ids() FOR INITPLAN-CACHED CHAT RLS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.my_conversation_ids()
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT cp.conversation_id
  FROM public.conversation_participants cp
  WHERE cp.user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.my_conversation_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_conversation_ids() TO authenticated;

-- ============================================================================
-- 5. OPTIMIZE HOT RLS POLICIES (InitPlan-cached auth.uid() & is_admin())
-- ============================================================================

-- 5.1 public.users
DROP POLICY IF EXISTS "users_select_policy" ON public.users;
CREATE POLICY "users_select_policy"
  ON public.users
  FOR SELECT
  USING (
    (SELECT auth.uid()) = id
    OR (SELECT public.is_admin())
    OR role = 'tutor'
    OR EXISTS (
      SELECT 1
      FROM public.tutors t
      WHERE t.user_id = users.id
        AND t.is_verified = TRUE
    )
  );

-- 5.2 public.bookings
DROP POLICY IF EXISTS "bookings_select_policy" ON public.bookings;
CREATE POLICY "bookings_select_policy"
  ON public.bookings
  FOR SELECT
  USING (
    (SELECT auth.uid()) = student_id
    OR EXISTS (
      SELECT 1
      FROM public.tutors t
      WHERE t.id = tutor_id
        AND t.user_id = (SELECT auth.uid())
    )
    OR (SELECT public.is_admin())
  );

DROP POLICY IF EXISTS "bookings_update_policy" ON public.bookings;
CREATE POLICY "bookings_update_policy"
  ON public.bookings
  FOR UPDATE
  USING (
    (SELECT auth.uid()) = student_id
    OR EXISTS (
      SELECT 1
      FROM public.tutors t
      WHERE t.id = tutor_id
        AND t.user_id = (SELECT auth.uid())
    )
    OR (SELECT public.is_admin())
  );

-- 5.3 public.tutors
DROP POLICY IF EXISTS "tutors_select_policy" ON public.tutors;
CREATE POLICY "tutors_select_policy"
  ON public.tutors
  FOR SELECT
  USING (
    (SELECT auth.uid()) = user_id
    OR (SELECT public.is_admin())
    OR (
      is_verified = TRUE
      AND listing_payment_status = 'paid'
      AND public.tutor_account_is_active(user_id)
    )
    OR public.student_has_booking_with_tutor(id, (SELECT auth.uid()))
  );

-- 5.4 public.tutor_payouts
DROP POLICY IF EXISTS "tutor_payouts_select_policy" ON public.tutor_payouts;
CREATE POLICY "tutor_payouts_select_policy"
  ON public.tutor_payouts
  FOR SELECT
  USING (
    (SELECT public.is_admin())
    OR EXISTS (
      SELECT 1
      FROM public.tutors t
      WHERE t.id = tutor_id
        AND t.user_id = (SELECT auth.uid())
    )
    OR tutor_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "tutor_payouts_insert_policy" ON public.tutor_payouts;
CREATE POLICY "tutor_payouts_insert_policy"
  ON public.tutor_payouts
  FOR INSERT
  WITH CHECK (
    (SELECT public.is_admin())
    OR EXISTS (
      SELECT 1
      FROM public.tutors t
      WHERE t.id = tutor_id
        AND t.user_id = (SELECT auth.uid())
    )
  );

-- 5.5 public.tutor_job_posts
DROP POLICY IF EXISTS "tutor_job_posts_select_policy" ON public.tutor_job_posts;
CREATE POLICY "tutor_job_posts_select_policy"
  ON public.tutor_job_posts
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.is_admin())
    OR (SELECT auth.uid()) = posted_by
    OR (
      status = 'open'
      AND (poster_type <> 'company' OR public.is_company_active(posted_by))
      AND (
        EXISTS (
          SELECT 1
          FROM public.users u
          WHERE u.id = (SELECT auth.uid())
            AND (u.role = 'tutor'::public.user_role OR u.active_role = 'tutor')
        )
        OR EXISTS (
          SELECT 1
          FROM public.tutors t
          WHERE t.user_id = (SELECT auth.uid())
            AND t.is_verified = TRUE
        )
      )
    )
  );

-- 5.6 public.conversations
DROP POLICY IF EXISTS "conversations_select_policy" ON public.conversations;
CREATE POLICY "conversations_select_policy"
  ON public.conversations
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.is_admin())
    OR id IN (SELECT public.my_conversation_ids())
  );

DROP POLICY IF EXISTS "conversations_update_policy" ON public.conversations;
CREATE POLICY "conversations_update_policy"
  ON public.conversations
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT public.is_admin())
    OR id IN (SELECT public.my_conversation_ids())
  );

-- 5.7 public.conversation_participants
DROP POLICY IF EXISTS "conversation_participants_select_policy" ON public.conversation_participants;
CREATE POLICY "conversation_participants_select_policy"
  ON public.conversation_participants
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT public.is_admin())
    OR conversation_id IN (SELECT public.my_conversation_ids())
  );

-- 5.8 public.messages
DROP POLICY IF EXISTS "Participants can view messages" ON public.messages;
CREATE POLICY "Participants can view messages"
  ON public.messages
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.is_admin())
    OR (SELECT auth.uid()) = sender_id
    OR (recipient_id IS NOT NULL AND (SELECT auth.uid()) = recipient_id)
    OR (conversation_id IS NOT NULL AND conversation_id IN (SELECT public.my_conversation_ids()))
  );

DROP POLICY IF EXISTS "Participants can send messages" ON public.messages;
CREATE POLICY "Participants can send messages"
  ON public.messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      (SELECT auth.uid()) = sender_id
      AND (
        (conversation_id IS NULL AND recipient_id IS NOT NULL)
        OR (
          conversation_id IS NOT NULL
          AND (
            conversation_id IN (SELECT public.my_conversation_ids())
            OR (SELECT public.is_admin())
          )
        )
      )
    )
    OR (SELECT public.is_admin())
  );

DROP POLICY IF EXISTS "Participants can update messages" ON public.messages;
CREATE POLICY "Participants can update messages"
  ON public.messages
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT public.is_admin())
    OR (SELECT auth.uid()) = sender_id
    OR (recipient_id IS NOT NULL AND (SELECT auth.uid()) = recipient_id)
    OR (conversation_id IS NOT NULL AND conversation_id IN (SELECT public.my_conversation_ids()))
  );

-- ============================================================================
-- 6. REWRITE HEAVY RPCS
-- ============================================================================

-- 6.1 get_user_conversations: single-pass room & direct unread aggregation
CREATE OR REPLACE FUNCTION public.get_user_conversations(p_user_id UUID)
RETURNS TABLE (
  conversation_id UUID,
  kind TEXT,
  job_post_id UUID,
  job_application_id UUID,
  job_title TEXT,
  admin_joined BOOLEAN,
  other_user_id UUID,
  full_name TEXT,
  avatar_url TEXT,
  roles TEXT[],
  active_role TEXT,
  last_message TEXT,
  last_time TIMESTAMPTZ,
  unread_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH auth_check AS (
    SELECT (
      p_user_id = (SELECT auth.uid())
      OR (SELECT public.is_admin())
      OR COALESCE(auth.role(), '') = 'service_role'
    ) AS allowed
  ),
  my_rooms AS (
    SELECT
      cp.conversation_id,
      cp.user_id,
      cp.last_read_at
    FROM public.conversation_participants cp
    CROSS JOIN auth_check ac
    WHERE ac.allowed
      AND cp.user_id = p_user_id
  ),
  room_unread AS (
    SELECT
      mr.conversation_id,
      COUNT(*)::BIGINT AS unread_count
    FROM my_rooms mr
    JOIN public.messages m ON m.conversation_id = mr.conversation_id
    WHERE m.sender_id <> p_user_id
      AND NOT COALESCE(m.is_system, FALSE)
      AND m.created_at > mr.last_read_at
    GROUP BY mr.conversation_id
  ),
  room_threads AS (
    SELECT
      c.id AS conversation_id,
      c.kind,
      c.job_post_id,
      c.job_application_id,
      c.title AS job_title,
      c.admin_joined,
      CASE
        WHEN mr.user_id = j.posted_by THEN a.applicant_id
        WHEN mr.user_id = a.applicant_id THEN j.posted_by
        ELSE COALESCE(a.applicant_id, j.posted_by)
      END AS other_user_id,
      CASE
        WHEN mr.user_id = j.posted_by THEN COALESCE(t_u.full_name, 'Tutor Applicant')
        WHEN mr.user_id = a.applicant_id THEN COALESCE(comp.company_name, p_u.full_name, 'Job Poster')
        ELSE COALESCE(comp.company_name, p_u.full_name, 'Poster') || ' ↔ ' || COALESCE(t_u.full_name, 'Tutor')
      END AS full_name,
      CASE
        WHEN mr.user_id = j.posted_by THEN t_u.avatar_url
        WHEN mr.user_id = a.applicant_id THEN COALESCE(comp.logo_url, p_u.avatar_url)
        ELSE t_u.avatar_url
      END AS avatar_url,
      CASE
        WHEN mr.user_id = j.posted_by THEN ARRAY['tutor']::TEXT[]
        WHEN mr.user_id = a.applicant_id THEN ARRAY[COALESCE(j.poster_type, 'parent')]::TEXT[]
        ELSE ARRAY['tutor']::TEXT[]
      END AS roles,
      CASE
        WHEN mr.user_id = j.posted_by THEN 'tutor'
        WHEN mr.user_id = a.applicant_id THEN COALESCE(j.poster_type, 'parent')
        ELSE 'job_discussion'
      END AS active_role,
      COALESCE(c.last_message, 'Discussion opened') AS last_message,
      COALESCE(c.last_message_at, c.created_at) AS last_time,
      COALESCE(ru.unread_count, 0)::BIGINT AS unread_count
    FROM my_rooms mr
    JOIN public.conversations c ON c.id = mr.conversation_id
    LEFT JOIN room_unread ru ON ru.conversation_id = c.id
    LEFT JOIN public.tutor_job_applications a ON a.id = c.job_application_id
    LEFT JOIN public.tutor_job_posts j ON j.id = c.job_post_id
    LEFT JOIN public.users t_u ON t_u.id = a.applicant_id
    LEFT JOIN public.users p_u ON p_u.id = j.posted_by
    LEFT JOIN public.companies comp ON comp.id = j.company_id
  ),
  direct_messages_raw AS (
    SELECT
      m.id,
      m.recipient_id AS other_id,
      m.content,
      m.created_at,
      FALSE AS is_unread
    FROM public.messages m
    CROSS JOIN auth_check ac
    WHERE ac.allowed
      AND m.conversation_id IS NULL
      AND m.sender_id = p_user_id
      AND m.recipient_id IS NOT NULL
      AND m.recipient_id <> p_user_id
    UNION ALL
    SELECT
      m.id,
      m.sender_id AS other_id,
      m.content,
      m.created_at,
      (COALESCE(m.is_read, FALSE) = FALSE) AS is_unread
    FROM public.messages m
    CROSS JOIN auth_check ac
    WHERE ac.allowed
      AND m.conversation_id IS NULL
      AND m.recipient_id = p_user_id
  ),
  direct_messages_ranked AS (
    SELECT
      dm.other_id,
      dm.content,
      dm.created_at,
      ROW_NUMBER() OVER (
        PARTITION BY dm.other_id
        ORDER BY dm.created_at DESC, dm.id DESC
      ) AS rn,
      COUNT(*) FILTER (WHERE dm.is_unread) OVER (
        PARTITION BY dm.other_id
      ) AS unread_count
    FROM direct_messages_raw dm
  ),
  direct_agg AS (
    SELECT
      NULL::UUID AS conversation_id,
      'direct'::TEXT AS kind,
      NULL::UUID AS job_post_id,
      NULL::UUID AS job_application_id,
      NULL::TEXT AS job_title,
      FALSE AS admin_joined,
      dm.other_id AS other_user_id,
      COALESCE(u.full_name, 'Eagle User') AS full_name,
      u.avatar_url,
      ARRAY[u.role::text]::TEXT[] AS roles,
      u.role::text AS active_role,
      dm.content AS last_message,
      dm.created_at AS last_time,
      dm.unread_count::BIGINT AS unread_count
    FROM direct_messages_ranked dm
    JOIN public.users u ON u.id = dm.other_id
    WHERE dm.rn = 1
  )
  SELECT * FROM room_threads
  UNION ALL
  SELECT * FROM direct_agg
  ORDER BY last_time DESC NULLS LAST;
$$;

REVOKE ALL ON FUNCTION public.get_user_conversations(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_user_conversations(UUID) TO authenticated, service_role;

-- 6.2 get_public_tutor_directory: filter joined public.users directly
CREATE OR REPLACE FUNCTION public.get_public_tutor_directory(p_tutor_id UUID DEFAULT NULL)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  bio TEXT,
  subjects TEXT[],
  grade_levels TEXT[],
  hourly_rate INTEGER,
  rating NUMERIC,
  total_reviews INTEGER,
  total_sessions INTEGER,
  response_rate INTEGER,
  is_online BOOLEAN,
  is_in_person BOOLEAN,
  location TEXT,
  education TEXT,
  availability JSONB,
  is_verified BOOLEAN,
  listing_payment_status TEXT,
  full_name TEXT,
  avatar_url TEXT,
  university_name TEXT,
  city TEXT,
  interested_subjects TEXT[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_caller_role TEXT;
BEGIN
  IF v_caller_id IS NOT NULL THEN
    SELECT u.role::text INTO v_caller_role FROM public.users u WHERE u.id = v_caller_id;
    IF v_caller_role = 'company' AND NOT public.is_company_active(v_caller_id) THEN
      RAISE EXCEPTION 'Complete your company profile verification and 999 ETB activation to browse tutors.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    t.id,
    t.user_id,
    t.bio,
    t.subjects,
    t.grade_levels,
    t.hourly_rate,
    t.rating,
    t.total_reviews,
    t.total_sessions,
    t.response_rate,
    t.is_online,
    t.is_in_person,
    t.location,
    t.education,
    t.availability,
    t.is_verified,
    t.listing_payment_status,
    u.full_name,
    u.avatar_url,
    u.university_name,
    u.city,
    u.interested_subjects
  FROM public.tutors t
  JOIN public.users u ON u.id = t.user_id
  WHERE t.is_verified = TRUE
    AND t.listing_payment_status = 'paid'
    AND COALESCE(u.is_suspended, FALSE) = FALSE
    AND COALESCE(u.is_archived, FALSE) = FALSE
    AND COALESCE(u.role::text, '') <> 'archived'
    AND (p_tutor_id IS NULL OR t.id = p_tutor_id)
  ORDER BY t.rating DESC NULLS LAST, t.total_sessions DESC NULLS LAST;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_tutor_directory(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_tutor_directory(UUID) TO authenticated, service_role;

-- 6.3 get_job_applicants_for_poster: single LATERAL aggregation over messages
CREATE OR REPLACE FUNCTION public.get_job_applicants_for_poster(p_job_id UUID)
RETURNS TABLE (
  id UUID,
  job_post_id UUID,
  applicant_id UUID,
  status TEXT,
  created_at TIMESTAMPTZ,
  full_name TEXT,
  avatar_url TEXT,
  is_verified BOOLEAN,
  university_name TEXT,
  cgpa TEXT,
  subjects TEXT[],
  teaching_experience TEXT,
  bio TEXT,
  rating NUMERIC,
  total_sessions INTEGER,
  cover_letter TEXT,
  proposed_hourly_rate NUMERIC,
  phone_number TEXT,
  telegram_username TEXT,
  city TEXT,
  conversation_id UUID,
  unread_count BIGINT,
  message_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    a.id,
    a.job_post_id,
    a.applicant_id,
    a.status,
    a.created_at,
    u.full_name,
    u.avatar_url,
    COALESCE(t.is_verified, FALSE) AS is_verified,
    COALESCE(NULLIF(TRIM(a.university_name), ''), u.university_name) AS university_name,
    COALESCE(NULLIF(TRIM(a.cgpa), ''), u.cgpa) AS cgpa,
    COALESCE(t.subjects, u.interested_subjects, '{}'::TEXT[]) AS subjects,
    t.education AS teaching_experience,
    t.bio,
    t.rating,
    t.total_sessions,
    COALESCE(NULLIF(TRIM(a.cover_letter), ''), NULLIF(TRIM(a.education_status), '')) AS cover_letter,
    a.proposed_hourly_rate,
    CASE
      WHEN (SELECT public.is_admin()) OR j.poster_type = 'company' OR a.status IN ('contacted', 'hired')
        THEN COALESCE(NULLIF(TRIM(a.phone_number), ''), u.phone)
      ELSE NULL
    END AS phone_number,
    CASE
      WHEN (SELECT public.is_admin()) OR j.poster_type = 'company' OR a.status IN ('contacted', 'hired')
        THEN NULLIF(REPLACE(TRIM(COALESCE(NULLIF(a.telegram_username, ''), u.telegram_username, '')), '@', ''), '')
      ELSE NULL
    END AS telegram_username,
    COALESCE(NULLIF(TRIM(u.city), ''), 'Addis Ababa') AS city,
    c.id AS conversation_id,
    COALESCE(msg_stats.unread_count, 0)::BIGINT AS unread_count,
    COALESCE(msg_stats.message_count, 0)::BIGINT AS message_count
  FROM public.tutor_job_applications a
  JOIN public.tutor_job_posts j ON j.id = a.job_post_id
  JOIN public.users u ON u.id = a.applicant_id
  LEFT JOIN public.tutors t ON t.user_id = a.applicant_id
  LEFT JOIN public.conversations c ON c.job_application_id = a.id
  LEFT JOIN public.conversation_participants cp
    ON cp.conversation_id = c.id
    AND cp.user_id = (SELECT auth.uid())
  LEFT JOIN LATERAL (
    SELECT
      COUNT(*) FILTER (
        WHERE m.sender_id <> (SELECT auth.uid())
          AND m.created_at > COALESCE(cp.last_read_at, '1970-01-01'::timestamptz)
      ) AS unread_count,
      COUNT(*) AS message_count
    FROM public.messages m
    WHERE m.conversation_id = c.id
      AND NOT COALESCE(m.is_system, FALSE)
  ) msg_stats ON c.id IS NOT NULL
  WHERE a.job_post_id = p_job_id
    AND (
      (SELECT public.is_admin())
      OR (
        j.posted_by = (SELECT auth.uid())
        AND (
          j.poster_type IS NULL
          OR j.poster_type = 'parent'
          OR (j.poster_type = 'company' AND public.is_company_active((SELECT auth.uid())))
        )
      )
    )
  ORDER BY
    CASE a.status
      WHEN 'hired' THEN 0
      WHEN 'contacted' THEN 1
      WHEN 'pending' THEN 2
      ELSE 3
    END,
    a.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_job_applicants_for_poster(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_job_applicants_for_poster(UUID) TO authenticated, service_role;

-- 6.4 get_or_create_my_referral_code: fast SELECT before pg_advisory_xact_lock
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

  -- Fast path: avoid acquiring an advisory lock on every dashboard/share read
  SELECT * INTO v_rec
  FROM public.referral_codes
  WHERE user_id = v_uid;

  IF NOT FOUND THEN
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

-- 6.5 get_approved_tutor_push_tokens: filter joined public.users directly
CREATE OR REPLACE FUNCTION public.get_approved_tutor_push_tokens()
RETURNS TABLE (user_id UUID, token TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT pt.user_id, pt.token
  FROM public.push_tokens pt
  JOIN public.users u ON u.id = pt.user_id
  JOIN public.tutors t ON t.user_id = u.id
  WHERE (u.role::text = 'tutor' OR u.active_role::text = 'tutor')
    AND t.is_verified = TRUE
    AND t.listing_payment_status = 'paid'
    AND COALESCE(u.is_suspended, FALSE) = FALSE
    AND COALESCE(u.is_archived, FALSE) = FALSE
    AND COALESCE(u.role::text, '') <> 'archived';
$$;

REVOKE ALL ON FUNCTION public.get_approved_tutor_push_tokens() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_approved_tutor_push_tokens() TO service_role;

-- ============================================================================
-- 7. NEW RPCS: admin_get_overview_analytics & get_job_applicant_counts
-- ============================================================================

-- 7.1 Single-round-trip Admin Overview Analytics RPC
CREATE OR REPLACE FUNCTION public.admin_get_overview_analytics(
  p_days INTEGER DEFAULT 30,
  p_tz_offset_minutes INTEGER DEFAULT 180
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz_offset INTEGER := GREATEST(LEAST(COALESCE(p_tz_offset_minutes, 180), 840), -720);
  v_tz_interval INTERVAL := make_interval(mins => v_tz_offset);
  v_is_all BOOLEAN := (p_days IS NULL OR p_days <= 0);
  v_bucket_days INTEGER := CASE WHEN p_days IS NULL OR p_days <= 0 THEN 365 ELSE LEAST(p_days, 365) END;
  v_today_local DATE := ((NOW() AT TIME ZONE 'UTC') + v_tz_interval)::date;
  v_series_start_local DATE := v_today_local - (v_bucket_days - 1);
  v_filter_start TIMESTAMPTZ := CASE
    WHEN v_is_all THEN NULL
    ELSE (v_series_start_local::timestamp - v_tz_interval) AT TIME ZONE 'UTC'
  END;

  v_total_users BIGINT := 0;
  v_students_count BIGINT := 0;
  v_tutors_count BIGINT := 0;
  v_admins_count BIGINT := 0;
  v_tutors_pending BIGINT := 0;
  v_active_scholarships BIGINT := 0;
  v_bookings_total BIGINT := 0;
  v_total_applications BIGINT := 0;
  v_applications_pending BIGINT := 0;
  v_pending_docs BIGINT := 0;
  v_total_docs BIGINT := 0;
  v_pending_payments BIGINT := 0;
  v_unassigned_apps BIGINT := 0;
  v_pending_services BIGINT := 0;

  v_period_totals JSONB;
  v_status_totals JSONB;
  v_channel_totals JSONB;
  v_daily_series JSONB;
BEGIN
  IF NOT ((SELECT public.is_admin()) OR COALESCE(auth.role(), '') = 'service_role') THEN
    RAISE EXCEPTION 'Unauthorized: admin privileges required' USING ERRCODE = '42501';
  END IF;

  -- Summary counts
  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE role::text = 'student'),
    COUNT(*) FILTER (WHERE role::text = 'tutor'),
    COUNT(*) FILTER (WHERE role::text = 'admin')
  INTO v_total_users, v_students_count, v_tutors_count, v_admins_count
  FROM public.users;

  SELECT COUNT(*) INTO v_tutors_pending
  FROM public.tutors
  WHERE is_verified = FALSE;

  SELECT COUNT(*) INTO v_active_scholarships
  FROM public.scholarships
  WHERE is_active = TRUE;

  SELECT COUNT(*) INTO v_bookings_total
  FROM public.bookings;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE status::text IN ('submitted', 'under_review', 'interview'))
  INTO v_total_applications, v_applications_pending
  FROM public.applications;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'applications'
      AND column_name = 'consultant_id'
  ) THEN
    EXECUTE 'SELECT COUNT(*) FROM public.applications WHERE consultant_id IS NULL'
    INTO v_unassigned_apps;
  ELSE
    v_unassigned_apps := 0;
  END IF;

  SELECT
    COUNT(*) FILTER (WHERE status::text = 'pending'),
    COUNT(*)
  INTO v_pending_docs, v_total_docs
  FROM public.documents;

  SELECT COUNT(*) INTO v_pending_payments
  FROM public.payments
  WHERE status::text = 'pending';

  IF to_regclass('public.service_requests') IS NOT NULL THEN
    EXECUTE 'SELECT COUNT(*) FROM public.service_requests WHERE status::text = ''pending'''
    INTO v_pending_services;
  ELSE
    v_pending_services := 0;
  END IF;

  -- Period totals, status breakdown, channel attribution, and contiguous daily_series
  WITH
  apps_filtered AS (
    SELECT
      ((a.created_at AT TIME ZONE 'UTC') + v_tz_interval)::date AS local_day,
      LOWER(COALESCE(a.status::text, '')) AS st
    FROM public.applications a
    WHERE a.created_at IS NOT NULL
      AND (v_filter_start IS NULL OR a.created_at >= v_filter_start)
  ),
  apps_daily AS (
    SELECT
      local_day,
      COUNT(*)::BIGINT AS applications,
      COUNT(*) FILTER (WHERE st = 'submitted')::BIGINT AS ops_submitted,
      COUNT(*) FILTER (WHERE st NOT IN ('under_review', 'interview', 'accepted', 'approved', 'draft', 'rejected'))::BIGINT AS submitted,
      COUNT(*) FILTER (WHERE st IN ('under_review', 'interview'))::BIGINT AS review,
      COUNT(*) FILTER (WHERE st IN ('accepted', 'approved'))::BIGINT AS accepted,
      COUNT(*) FILTER (WHERE st IN ('draft', 'rejected'))::BIGINT AS action
    FROM apps_filtered
    GROUP BY local_day
  ),
  apps_totals AS (
    SELECT
      COALESCE(SUM(applications), 0)::BIGINT AS total_apps,
      COALESCE(SUM(submitted), 0)::BIGINT AS total_submitted,
      COALESCE(SUM(review), 0)::BIGINT AS total_review,
      COALESCE(SUM(accepted), 0)::BIGINT AS total_accepted,
      COALESCE(SUM(action), 0)::BIGINT AS total_action
    FROM apps_daily
  ),
  users_classified AS (
    SELECT
      ((u.created_at AT TIME ZONE 'UTC') + v_tz_interval)::date AS local_day,
      CASE
        WHEN NULLIF(u.referral_code, '') IS NOT NULL THEN 'referral'
        WHEN NULLIF(LOWER(TRIM(COALESCE(u.utm_campaign, ''))), '') IS NOT NULL
             AND LOWER(u.utm_campaign) ~ '(cpc|ppc|paid|sponsored|promo|ad)' THEN 'paid'
        WHEN LOWER(COALESCE(u.utm_source, '')) ~ '(facebook|instagram|twitter|linkedin|tiktok|snapchat|pinterest|telegram)'
             OR LOWER(COALESCE(u.signup_source, '')) ~ '(facebook|instagram|twitter|linkedin|tiktok|snapchat|pinterest|telegram)' THEN 'social'
        WHEN LOWER(TRIM(COALESCE(u.utm_source, ''))) IN ('organic', 'google')
             OR LOWER(TRIM(COALESCE(u.signup_source, ''))) = 'organic' THEN 'organic'
        ELSE 'direct'
      END AS channel
    FROM public.users u
    WHERE u.created_at IS NOT NULL
      AND (v_filter_start IS NULL OR u.created_at >= v_filter_start)
  ),
  users_daily AS (
    SELECT
      local_day,
      COUNT(*)::BIGINT AS signups,
      COUNT(*) FILTER (WHERE channel = 'referral')::BIGINT AS referral,
      COUNT(*) FILTER (WHERE channel = 'social')::BIGINT AS social,
      COUNT(*) FILTER (WHERE channel = 'organic')::BIGINT AS organic,
      COUNT(*) FILTER (WHERE channel = 'direct')::BIGINT AS direct,
      COUNT(*) FILTER (WHERE channel = 'paid')::BIGINT AS paid
    FROM users_classified
    GROUP BY local_day
  ),
  users_totals AS (
    SELECT
      COALESCE(SUM(signups), 0)::BIGINT AS total_signups,
      COALESCE(SUM(referral), 0)::BIGINT AS total_referral,
      COALESCE(SUM(social), 0)::BIGINT AS total_social,
      COALESCE(SUM(organic), 0)::BIGINT AS total_organic,
      COALESCE(SUM(direct), 0)::BIGINT AS total_direct,
      COALESCE(SUM(paid), 0)::BIGINT AS total_paid
    FROM users_daily
  ),
  bookings_filtered AS (
    SELECT
      ((COALESCE(b.created_at, b.session_date::timestamptz) AT TIME ZONE 'UTC') + v_tz_interval)::date AS local_day,
      COALESCE(b.total_amount, 0)::NUMERIC AS amt
    FROM public.bookings b
    WHERE COALESCE(b.created_at, b.session_date::timestamptz) IS NOT NULL
      AND (v_filter_start IS NULL OR b.created_at >= v_filter_start)
  ),
  bookings_daily AS (
    SELECT
      local_day,
      COUNT(*)::BIGINT AS bookings,
      COALESCE(SUM(amt), 0)::NUMERIC AS revenue
    FROM bookings_filtered
    GROUP BY local_day
  ),
  bookings_totals AS (
    SELECT
      COALESCE(SUM(bookings), 0)::BIGINT AS total_bookings,
      COALESCE(SUM(revenue), 0)::NUMERIC AS total_revenue
    FROM bookings_daily
  ),
  schol_daily AS (
    SELECT
      ((s.created_at AT TIME ZONE 'UTC') + v_tz_interval)::date AS local_day,
      COUNT(*)::BIGINT AS scholarships
    FROM public.scholarships s
    WHERE s.created_at IS NOT NULL
      AND (v_filter_start IS NULL OR s.created_at >= v_filter_start)
    GROUP BY 1
  ),
  schol_totals AS (
    SELECT COALESCE(SUM(scholarships), 0)::BIGINT AS total_scholarships
    FROM schol_daily
  ),
  docs_ops_daily AS (
    SELECT
      ((d.uploaded_at AT TIME ZONE 'UTC') + v_tz_interval)::date AS local_day,
      COUNT(*)::BIGINT AS ops_docs
    FROM public.documents d
    WHERE d.status::text = 'pending'
      AND d.uploaded_at IS NOT NULL
      AND (v_filter_start IS NULL OR d.uploaded_at >= v_filter_start)
    GROUP BY 1
  ),
  payments_ops_daily AS (
    SELECT
      ((p.created_at AT TIME ZONE 'UTC') + v_tz_interval)::date AS local_day,
      COUNT(*)::BIGINT AS ops_payments
    FROM public.payments p
    WHERE p.status::text = 'pending'
      AND p.created_at IS NOT NULL
      AND (v_filter_start IS NULL OR p.created_at >= v_filter_start)
    GROUP BY 1
  ),
  date_spine AS (
    SELECT gs::date AS local_day
    FROM generate_series(v_series_start_local, v_today_local, interval '1 day') AS gs
  ),
  series_rows AS (
    SELECT
      to_char(ds.local_day, 'YYYY-MM-DD') AS date,
      CASE
        WHEN v_bucket_days <= 7 THEN to_char(ds.local_day, 'Dy')
        ELSE to_char(ds.local_day, 'Mon FMDD')
      END AS label,
      COALESCE(ad.applications, 0) AS applications,
      COALESCE(ud.signups, 0) AS signups,
      COALESCE(bd.bookings, 0) AS bookings,
      COALESCE(bd.revenue, 0) AS revenue,
      COALESCE(sd.scholarships, 0) AS scholarships,
      (COALESCE(ad.ops_submitted, 0) + COALESCE(dd.ops_docs, 0) + COALESCE(pd.ops_payments, 0)) AS ops,
      COALESCE(ad.submitted, 0) AS submitted,
      COALESCE(ad.review, 0) AS review,
      COALESCE(ad.accepted, 0) AS accepted,
      COALESCE(ad.action, 0) AS action,
      COALESCE(ud.referral, 0) AS referral,
      COALESCE(ud.social, 0) AS social,
      COALESCE(ud.organic, 0) AS organic,
      COALESCE(ud.direct, 0) AS direct,
      COALESCE(ud.paid, 0) AS paid,
      ds.local_day
    FROM date_spine ds
    LEFT JOIN apps_daily ad ON ad.local_day = ds.local_day
    LEFT JOIN users_daily ud ON ud.local_day = ds.local_day
    LEFT JOIN bookings_daily bd ON bd.local_day = ds.local_day
    LEFT JOIN schol_daily sd ON sd.local_day = ds.local_day
    LEFT JOIN docs_ops_daily dd ON dd.local_day = ds.local_day
    LEFT JOIN payments_ops_daily pd ON pd.local_day = ds.local_day
  )
  SELECT
    jsonb_build_object(
      'applications', (SELECT total_apps FROM apps_totals),
      'signups', (SELECT total_signups FROM users_totals),
      'bookings', (SELECT total_bookings FROM bookings_totals),
      'booking_revenue', (SELECT total_revenue FROM bookings_totals),
      'scholarships', (SELECT total_scholarships FROM schol_totals)
    ),
    jsonb_build_object(
      'submitted', (SELECT total_submitted FROM apps_totals),
      'review', (SELECT total_review FROM apps_totals),
      'accepted', (SELECT total_accepted FROM apps_totals),
      'action', (SELECT total_action FROM apps_totals)
    ),
    jsonb_build_object(
      'referral', (SELECT total_referral FROM users_totals),
      'social', (SELECT total_social FROM users_totals),
      'organic', (SELECT total_organic FROM users_totals),
      'direct', (SELECT total_direct FROM users_totals),
      'paid', (SELECT total_paid FROM users_totals)
    ),
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'date', sr.date,
            'label', sr.label,
            'applications', sr.applications,
            'signups', sr.signups,
            'bookings', sr.bookings,
            'revenue', sr.revenue,
            'scholarships', sr.scholarships,
            'ops', sr.ops,
            'submitted', sr.submitted,
            'review', sr.review,
            'accepted', sr.accepted,
            'action', sr.action,
            'referral', sr.referral,
            'social', sr.social,
            'organic', sr.organic,
            'direct', sr.direct,
            'paid', sr.paid
          )
          ORDER BY sr.local_day ASC
        )
        FROM series_rows sr
      ),
      '[]'::jsonb
    )
  INTO v_period_totals, v_status_totals, v_channel_totals, v_daily_series;

  RETURN jsonb_build_object(
    'summary', jsonb_build_object(
      'total_users', COALESCE(v_total_users, 0),
      'students_count', COALESCE(v_students_count, 0),
      'tutors_count', COALESCE(v_tutors_count, 0),
      'admins_count', COALESCE(v_admins_count, 0),
      'tutors_pending', COALESCE(v_tutors_pending, 0),
      'active_scholarships', COALESCE(v_active_scholarships, 0),
      'bookings', COALESCE(v_bookings_total, 0),
      'total_applications', COALESCE(v_total_applications, 0),
      'applications_pending', COALESCE(v_applications_pending, 0),
      'pending_docs', COALESCE(v_pending_docs, 0),
      'total_docs', COALESCE(v_total_docs, 0),
      'pending_payments', COALESCE(v_pending_payments, 0),
      'unassigned_apps', COALESCE(v_unassigned_apps, 0),
      'pending_services', COALESCE(v_pending_services, 0)
    ),
    'period_totals', v_period_totals,
    'status_totals', v_status_totals,
    'channel_totals', v_channel_totals,
    'daily_series', v_daily_series
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_overview_analytics(INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_overview_analytics(INTEGER, INTEGER) TO authenticated, service_role;

-- 7.2 Job Applicant Counts RPC (strictly scoped to caller-visible/owned jobs or admin)
CREATE OR REPLACE FUNCTION public.get_job_applicant_counts(p_job_ids UUID[])
RETURNS TABLE (
  job_post_id UUID,
  applicant_count BIGINT,
  hired_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_service BOOLEAN := (COALESCE(auth.role(), '') = 'service_role');
  v_is_admin BOOLEAN;
  v_is_tutor BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL AND NOT v_is_service THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_job_ids IS NULL OR COALESCE(array_length(p_job_ids, 1), 0) = 0 THEN
    RETURN;
  END IF;

  v_is_admin := public.is_admin();

  IF v_uid IS NOT NULL AND NOT v_is_admin AND NOT v_is_service THEN
    SELECT (
      EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.id = v_uid
          AND (u.role = 'tutor'::public.user_role OR u.active_role = 'tutor')
      )
      OR EXISTS (
        SELECT 1
        FROM public.tutors t
        WHERE t.user_id = v_uid
          AND t.is_verified = TRUE
      )
    ) INTO v_is_tutor;
  END IF;

  RETURN QUERY
  SELECT
    j.id AS job_post_id,
    COUNT(a.id)::BIGINT AS applicant_count,
    COUNT(a.id) FILTER (WHERE a.status = 'hired')::BIGINT AS hired_count
  FROM public.tutor_job_posts j
  LEFT JOIN public.tutor_job_applications a ON a.job_post_id = j.id
  WHERE j.id = ANY(p_job_ids)
    AND (
      v_is_service
      OR v_is_admin
      OR j.posted_by = v_uid
      OR (
        v_is_tutor
        AND j.status = 'open'
        AND (j.poster_type <> 'company' OR public.is_company_active(j.posted_by))
      )
    )
  GROUP BY j.id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_job_applicant_counts(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_job_applicant_counts(UUID[]) TO authenticated, service_role;

-- ============================================================================
-- 8. REFERRAL TRIGGER WHEN CLAUSES + EARLY EXIT FOR NON-REFERRED USERS
-- ============================================================================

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

  -- Early exit: skip qualification and refund scans when the payer was never referred
  IF NOT EXISTS (
    SELECT 1
    FROM public.referrals r
    WHERE r.referred_user_id = NEW.user_id
  ) THEN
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
  AFTER INSERT OR UPDATE OF payment_type, status, verification_status ON public.payments
  FOR EACH ROW
  WHEN (
    NEW.payment_type IN ('tutor_listing', 'company_listing', 'job_post_fee')
    AND (
      (NEW.status = 'approved' AND NEW.verification_status = 'verified')
      OR NEW.status = 'refunded'
      OR NEW.verification_status = 'refunded'
    )
  )
  EXECUTE FUNCTION public.reconcile_referral_on_payment_change();

DROP TRIGGER IF EXISTS trg_reconcile_referral_on_company_update ON public.companies;
CREATE TRIGGER trg_reconcile_referral_on_company_update
  AFTER UPDATE OF verification_status, is_verified, listing_payment_status ON public.companies
  FOR EACH ROW
  WHEN (
    NEW.verification_status = 'approved'
    AND NEW.is_verified = TRUE
    AND NEW.listing_payment_status = 'paid'
    AND (
      OLD.verification_status IS DISTINCT FROM NEW.verification_status
      OR OLD.is_verified IS DISTINCT FROM NEW.is_verified
      OR OLD.listing_payment_status IS DISTINCT FROM NEW.listing_payment_status
    )
  )
  EXECUTE FUNCTION public.reconcile_referral_on_company_update();

DROP TRIGGER IF EXISTS trg_reconcile_referral_on_tutor_update ON public.tutors;
CREATE TRIGGER trg_reconcile_referral_on_tutor_update
  AFTER UPDATE OF is_verified, listing_payment_status ON public.tutors
  FOR EACH ROW
  WHEN (
    NEW.is_verified = TRUE
    AND NEW.listing_payment_status = 'paid'
    AND (
      OLD.is_verified IS DISTINCT FROM NEW.is_verified
      OR OLD.listing_payment_status IS DISTINCT FROM NEW.listing_payment_status
    )
  )
  EXECUTE FUNCTION public.reconcile_referral_on_tutor_update();

DROP TRIGGER IF EXISTS trg_reconcile_referral_on_job_post_update ON public.tutor_job_posts;
CREATE TRIGGER trg_reconcile_referral_on_job_post_update
  AFTER UPDATE OF status, payment_status ON public.tutor_job_posts
  FOR EACH ROW
  WHEN (
    NEW.poster_type = 'parent'
    AND NEW.posted_by IS NOT NULL
    AND NEW.payment_status = 'paid'
    AND NEW.status IN ('verified', 'open', 'hired', 'closed')
    AND (
      OLD.status IS DISTINCT FROM NEW.status
      OR OLD.payment_status IS DISTINCT FROM NEW.payment_status
    )
  )
  EXECUTE FUNCTION public.reconcile_referral_on_job_post_update();

COMMIT;

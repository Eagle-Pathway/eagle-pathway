-- Migration: Real-Life Job Discussions (Poster + Tutor + Admin Mediation),
-- Parent "My Tutor Requests" Applicant Review/Shortlist/Hire RPCs,
-- Chat Notification Trigger, and Reconciled Messages/Applications RLS.

BEGIN;

-- 1. Reconcile baseline public.messages & public.tutor_job_applications safety
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  recipient_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  application_id UUID REFERENCES public.applications(id) ON DELETE SET NULL,
  content TEXT NOT NULL,
  image_url TEXT,
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Allow multi-participant job_discussion messages where recipient_id is NULL
ALTER TABLE public.messages
  ALTER COLUMN recipient_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_sender_recipient_created
  ON public.messages(sender_id, recipient_id, created_at DESC);

-- Ensure applicants can update their own pending re-applications while status guard protects hiring statuses
DROP POLICY IF EXISTS "Applicants can update own job applications" ON public.tutor_job_applications;
CREATE POLICY "Applicants can update own job applications"
  ON public.tutor_job_applications
  FOR UPDATE
  TO authenticated
  USING (applicant_id = auth.uid())
  WITH CHECK (applicant_id = auth.uid());

-- 2. Conversations & Participants for Job-Scoped Multi-Party Discussions
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL DEFAULT 'job_discussion'
    CHECK (kind IN ('direct', 'job_discussion')),
  job_post_id UUID REFERENCES public.tutor_job_posts(id) ON DELETE CASCADE,
  job_application_id UUID UNIQUE REFERENCES public.tutor_job_applications(id) ON DELETE CASCADE,
  title TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  admin_joined BOOLEAN NOT NULL DEFAULT FALSE,
  last_message TEXT,
  last_message_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_job_post
  ON public.conversations (job_post_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS public.conversation_participants (
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role_in_chat TEXT NOT NULL DEFAULT 'member'
    CHECK (role_in_chat IN ('poster', 'tutor', 'admin', 'member')),
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_conversation_participants_user
  ON public.conversation_participants (user_id, conversation_id);

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS sender_role TEXT,
  ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON public.messages (conversation_id, created_at ASC)
  WHERE conversation_id IS NOT NULL;

-- Non-recursive membership helper for RLS policies
CREATE OR REPLACE FUNCTION public.is_conversation_participant(
  p_conversation_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = p_user_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_conversation_participant(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_conversation_participant(UUID, UUID) TO authenticated, service_role;

-- RLS on conversations
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "conversations_select_policy" ON public.conversations;
CREATE POLICY "conversations_select_policy"
  ON public.conversations
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_conversation_participant(id, auth.uid())
  );

DROP POLICY IF EXISTS "conversations_insert_policy" ON public.conversations;
CREATE POLICY "conversations_insert_policy"
  ON public.conversations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR created_by = auth.uid()
  );

DROP POLICY IF EXISTS "conversations_update_policy" ON public.conversations;
CREATE POLICY "conversations_update_policy"
  ON public.conversations
  FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_conversation_participant(id, auth.uid())
  );

-- RLS on conversation_participants
ALTER TABLE public.conversation_participants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "conversation_participants_select_policy" ON public.conversation_participants;
CREATE POLICY "conversation_participants_select_policy"
  ON public.conversation_participants
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_admin()
    OR public.is_conversation_participant(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "conversation_participants_update_own" ON public.conversation_participants;
CREATE POLICY "conversation_participants_update_own"
  ON public.conversation_participants
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

-- Reconcile RLS on public.messages for both 1-on-1 DMs and Job Discussions
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Participants can view messages" ON public.messages;
DROP POLICY IF EXISTS "Participants can send messages" ON public.messages;
DROP POLICY IF EXISTS "Participants can update messages" ON public.messages;
DROP POLICY IF EXISTS "messages_select_policy" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_policy" ON public.messages;
DROP POLICY IF EXISTS "messages_update_policy" ON public.messages;

CREATE POLICY "Participants can view messages"
  ON public.messages
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR auth.uid() = sender_id
    OR (recipient_id IS NOT NULL AND auth.uid() = recipient_id)
    OR (conversation_id IS NOT NULL AND public.is_conversation_participant(conversation_id, auth.uid()))
  );

CREATE POLICY "Participants can send messages"
  ON public.messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      auth.uid() = sender_id
      AND (
        (conversation_id IS NULL AND recipient_id IS NOT NULL)
        OR (conversation_id IS NOT NULL AND (public.is_conversation_participant(conversation_id, auth.uid()) OR public.is_admin()))
      )
    )
    OR public.is_admin()
  );

CREATE POLICY "Participants can update messages"
  ON public.messages
  FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR auth.uid() = sender_id
    OR (recipient_id IS NOT NULL AND auth.uid() = recipient_id)
    OR (conversation_id IS NOT NULL AND public.is_conversation_participant(conversation_id, auth.uid()))
  );

-- Enable realtime on conversations, conversation_participants, and messages safely
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_participants;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 3. Chat Insert Sync & In-App Notification Trigger
CREATE OR REPLACE FUNCTION public.handle_new_chat_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_conv public.conversations%ROWTYPE;
  v_sender_name TEXT;
  v_sender_role TEXT;
  v_recipient RECORD;
BEGIN
  SELECT COALESCE(NULLIF(TRIM(u.full_name), ''), 'Eagle Pathway User'), u.role::text
  INTO v_sender_name, v_sender_role
  FROM public.users u
  WHERE u.id = NEW.sender_id;

  IF NEW.conversation_id IS NOT NULL THEN
    SELECT * INTO v_conv FROM public.conversations WHERE id = NEW.conversation_id;

    UPDATE public.conversations
    SET
      last_message = CASE
        WHEN NEW.is_system AND last_message IS NOT NULL THEN last_message
        ELSE NEW.content
      END,
      last_message_at = NEW.created_at,
      updated_at = NOW(),
      admin_joined = CASE
        WHEN v_sender_role = 'admin' AND NOT NEW.is_system THEN TRUE
        ELSE admin_joined
      END
    WHERE id = NEW.conversation_id;

    -- Ensure admin joining a thread becomes an active participant cleanly
    IF v_sender_role = 'admin' AND NOT NEW.is_system THEN
      INSERT INTO public.conversation_participants (conversation_id, user_id, role_in_chat, last_read_at)
      VALUES (NEW.conversation_id, NEW.sender_id, 'admin', NEW.created_at)
      ON CONFLICT (conversation_id, user_id) DO UPDATE
      SET last_read_at = NEW.created_at;
    ELSE
      UPDATE public.conversation_participants
      SET last_read_at = NEW.created_at
      WHERE conversation_id = NEW.conversation_id AND user_id = NEW.sender_id;
    END IF;

    IF NOT COALESCE(NEW.is_system, FALSE) THEN
      FOR v_recipient IN
        SELECT cp.user_id
        FROM public.conversation_participants cp
        WHERE cp.conversation_id = NEW.conversation_id
          AND cp.user_id <> NEW.sender_id
      LOOP
        INSERT INTO public.notifications (user_id, title, body, type, data, is_read)
        VALUES (
          v_recipient.user_id,
          COALESCE(v_conv.title, 'Job Discussion Update'),
          v_sender_name || ': ' || LEFT(NEW.content, 120),
          'application_update',
          jsonb_build_object(
            'url', '/chat?conversationId=' || NEW.conversation_id::text,
            'conversation_id', NEW.conversation_id,
            'job_post_id', v_conv.job_post_id,
            'kind', 'job_discussion'
          ),
          FALSE
        );
      END LOOP;
    END IF;
  ELSIF NEW.recipient_id IS NOT NULL AND NEW.recipient_id <> NEW.sender_id AND NOT COALESCE(NEW.is_system, FALSE) THEN
    INSERT INTO public.notifications (user_id, title, body, type, data, is_read)
    VALUES (
      NEW.recipient_id,
      'New message from ' || COALESCE(v_sender_name, 'User'),
      LEFT(NEW.content, 140),
      'application_update',
      jsonb_build_object(
        'url', '/chat?userId=' || NEW.sender_id::text,
        'sender_id', NEW.sender_id,
        'kind', 'direct'
      ),
      FALSE
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_handle_new_chat_message ON public.messages;
CREATE TRIGGER trg_handle_new_chat_message
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_chat_message();

-- 4. Update guard_tutor_job_application_update to permit Parent & Company RPCs
CREATE OR REPLACE FUNCTION public.guard_tutor_job_application_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_allow_company_rpc BOOLEAN := (
    COALESCE(current_setting('app.company_recruitment_sync', true), '') = 'on'
    AND public.is_company_active(auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.tutor_job_posts j
      WHERE j.id = NEW.job_post_id
        AND j.posted_by = auth.uid()
        AND j.poster_type = 'company'
    )
  );
  v_allow_poster_rpc BOOLEAN := (
    COALESCE(current_setting('app.poster_recruitment_sync', true), '') = 'on'
    AND EXISTS (
      SELECT 1 FROM public.tutor_job_posts j
      WHERE j.id = NEW.job_post_id
        AND j.posted_by = auth.uid()
        AND (
          j.poster_type IS NULL
          OR j.poster_type = 'parent'
          OR (j.poster_type = 'company' AND public.is_company_active(auth.uid()))
        )
    )
  );
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (session_user IN ('postgres', 'supabase_admin') AND auth.uid() IS NULL)
     OR public.is_admin()
     OR v_allow_company_rpc
     OR v_allow_poster_rpc THEN
    RETURN NEW;
  END IF;

  IF COALESCE(auth.role(), '') = 'authenticated' THEN
    IF OLD.status IN ('contacted', 'hired', 'rejected') THEN
      NEW.status := OLD.status;
    ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('hired', 'contacted', 'rejected') THEN
      RAISE EXCEPTION 'Only administrators or the job poster may update application hiring status.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 5. Open / Join Job Discussion RPC (Poster + Applied Tutor + Admin Mediation)
CREATE OR REPLACE FUNCTION public.open_job_discussion(
  p_application_id UUID,
  p_shortlist_if_pending BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_is_admin BOOLEAN := public.is_admin();
  v_app public.tutor_job_applications%ROWTYPE;
  v_job public.tutor_job_posts%ROWTYPE;
  v_conv public.conversations%ROWTYPE;
  v_conv_id UUID;
  v_title TEXT;
  v_company_name TEXT;
  v_next_status TEXT;
  v_created_new BOOLEAN := FALSE;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_app FROM public.tutor_job_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Job application not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_job FROM public.tutor_job_posts WHERE id = v_app.job_post_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Job post not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_is_admin AND v_caller <> v_job.posted_by AND v_caller <> v_app.applicant_id THEN
    RAISE EXCEPTION 'Unauthorized: You are not a participant of this job application.' USING ERRCODE = '42501';
  END IF;

  IF NOT v_is_admin AND v_caller = v_job.posted_by AND v_job.poster_type = 'company' THEN
    IF NOT public.is_company_active(v_caller) THEN
      RAISE EXCEPTION 'Your company account must be verified and active before contacting applicants.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_job.company_id IS NOT NULL THEN
    SELECT c.company_name INTO v_company_name FROM public.companies c WHERE c.id = v_job.company_id;
  END IF;

  v_title := COALESCE(
    NULLIF(TRIM(v_job.vacancy_title), ''),
    'Tutoring · ' || COALESCE(NULLIF(TRIM(v_job.grade), ''), 'Tutor Request') || ' (' || COALESCE(NULLIF(TRIM(v_job.place), ''), 'Addis Ababa') || ')'
  );

  SELECT * INTO v_conv FROM public.conversations WHERE job_application_id = p_application_id;

  IF NOT FOUND THEN
    -- If tutor clicks chat while application is still unshortlisted & unread, keep room strictly poster/admin-initiated OR allow once shortlisted/open
    IF NOT v_is_admin AND v_caller = v_app.applicant_id AND v_app.status = 'pending' THEN
      RAISE EXCEPTION 'The job poster or administrator will start a discussion once your application is shortlisted.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.conversations (kind, job_post_id, job_application_id, title, created_by, admin_joined, last_message, last_message_at)
    VALUES (
      'job_discussion',
      v_job.id,
      v_app.id,
      v_title,
      v_caller,
      v_is_admin,
      'Discussion opened for ' || v_title,
      NOW()
    )
    RETURNING id INTO v_conv_id;
    v_created_new := TRUE;
  ELSE
    v_conv_id := v_conv.id;
  END IF;

  IF v_job.posted_by IS NOT NULL THEN
    INSERT INTO public.conversation_participants (conversation_id, user_id, role_in_chat)
    VALUES (v_conv_id, v_job.posted_by, 'poster')
    ON CONFLICT (conversation_id, user_id) DO NOTHING;
  END IF;

  IF v_app.applicant_id IS NOT NULL THEN
    INSERT INTO public.conversation_participants (conversation_id, user_id, role_in_chat)
    VALUES (v_conv_id, v_app.applicant_id, 'tutor')
    ON CONFLICT (conversation_id, user_id) DO NOTHING;
  END IF;

  IF v_is_admin THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.conversation_participants
      WHERE conversation_id = v_conv_id AND user_id = v_caller
    ) THEN
      INSERT INTO public.conversation_participants (conversation_id, user_id, role_in_chat)
      VALUES (v_conv_id, v_caller, 'admin')
      ON CONFLICT (conversation_id, user_id) DO NOTHING;

      IF NOT v_created_new THEN
        INSERT INTO public.messages (conversation_id, sender_id, content, sender_role, is_system, is_read)
        VALUES (
          v_conv_id,
          v_caller,
          'Eagle Tutorials Administrator joined this discussion to help coordinate.',
          'admin',
          TRUE,
          FALSE
        );
      END IF;
    END IF;

    UPDATE public.conversations
    SET admin_joined = TRUE, updated_at = NOW()
    WHERE id = v_conv_id AND NOT admin_joined;
  END IF;

  v_next_status := v_app.status;
  IF p_shortlist_if_pending AND v_app.status = 'pending' AND (v_is_admin OR v_caller = v_job.posted_by) THEN
    PERFORM set_config('app.poster_recruitment_sync', 'on', true);
    UPDATE public.tutor_job_applications
    SET status = 'contacted', updated_at = NOW()
    WHERE id = v_app.id;
    PERFORM set_config('app.poster_recruitment_sync', 'off', true);
    v_next_status := 'contacted';

    INSERT INTO public.notifications (user_id, title, body, type, data, is_read)
    VALUES (
      v_app.applicant_id,
      'Shortlisted & Discussion Opened! 💬',
      COALESCE(v_company_name, 'The job poster') || ' shortlisted your application for "' || v_title || '". Open Messages to chat and confirm details!',
      'tutor_application_update',
      jsonb_build_object(
        'url', '/chat?conversationId=' || v_conv_id::text,
        'conversation_id', v_conv_id,
        'job_post_id', v_job.id,
        'application_id', v_app.id
      ),
      FALSE
    );
  END IF;

  IF v_created_new THEN
    INSERT INTO public.messages (conversation_id, sender_id, content, sender_role, is_system, is_read)
    VALUES (
      v_conv_id,
      v_caller,
      CASE
        WHEN v_is_admin THEN 'Administrator opened a direct job discussion so poster and tutor can align on schedule, rate, and fit.'
        ELSE 'Discussion started for "' || v_title || '". Talk through schedule, syllabus, and hourly rate here before confirming hire.'
      END,
      CASE WHEN v_is_admin THEN 'admin' ELSE 'poster' END,
      TRUE,
      FALSE
    );
  END IF;

  RETURN jsonb_build_object(
    'conversation_id', v_conv_id,
    'job_post_id', v_job.id,
    'application_id', v_app.id,
    'status', v_next_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.open_job_discussion(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.open_job_discussion(UUID, BOOLEAN) TO authenticated, service_role;

-- 6. Unified Poster Applicant Dossier RPC (Parents + Active Companies + Admin)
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
SET search_path = public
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
    -- Parents see direct phone/Telegram once shortlisted or hired (always chat in-app first); Companies & Admin retain direct contact
    CASE
      WHEN public.is_admin() OR j.poster_type = 'company' OR a.status IN ('contacted', 'hired')
        THEN COALESCE(NULLIF(TRIM(a.phone_number), ''), u.phone)
      ELSE NULL
    END AS phone_number,
    CASE
      WHEN public.is_admin() OR j.poster_type = 'company' OR a.status IN ('contacted', 'hired')
        THEN NULLIF(REPLACE(TRIM(COALESCE(NULLIF(a.telegram_username, ''), u.telegram_username, '')), '@', ''), '')
      ELSE NULL
    END AS telegram_username,
    COALESCE(NULLIF(TRIM(u.city), ''), 'Addis Ababa') AS city,
    c.id AS conversation_id,
    COALESCE((
      SELECT COUNT(*)
      FROM public.messages m
      LEFT JOIN public.conversation_participants cp
        ON cp.conversation_id = c.id AND cp.user_id = auth.uid()
      WHERE m.conversation_id = c.id
        AND m.sender_id <> auth.uid()
        AND NOT COALESCE(m.is_system, FALSE)
        AND m.created_at > COALESCE(cp.last_read_at, '1970-01-01'::timestamptz)
    ), 0) AS unread_count,
    COALESCE((
      SELECT COUNT(*)
      FROM public.messages m
      WHERE m.conversation_id = c.id AND NOT COALESCE(m.is_system, FALSE)
    ), 0) AS message_count
  FROM public.tutor_job_applications a
  JOIN public.tutor_job_posts j ON j.id = a.job_post_id
  JOIN public.users u ON u.id = a.applicant_id
  LEFT JOIN public.tutors t ON t.user_id = a.applicant_id
  LEFT JOIN public.conversations c ON c.job_application_id = a.id
  WHERE a.job_post_id = p_job_id
    AND (
      public.is_admin()
      OR (j.posted_by = auth.uid() AND (j.poster_type IS NULL OR j.poster_type = 'parent' OR (j.poster_type = 'company' AND public.is_company_active(auth.uid()))))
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

-- 7. Unified Poster Application Status Update RPC (Parents + Active Companies + Admin)
CREATE OR REPLACE FUNCTION public.poster_update_application_status(
  p_application_id UUID,
  p_next_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_app public.tutor_job_applications%ROWTYPE;
  v_job public.tutor_job_posts%ROWTYPE;
  v_company_name TEXT;
  v_title TEXT;
BEGIN
  IF p_next_status NOT IN ('contacted', 'rejected') THEN
    RAISE EXCEPTION 'Invalid status transition: %', p_next_status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_app FROM public.tutor_job_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Application not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_job FROM public.tutor_job_posts WHERE id = v_app.job_post_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Job post not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_admin() THEN
    IF v_job.posted_by <> auth.uid() THEN
      RAISE EXCEPTION 'Unauthorized: You may only manage applicants for your own posts.' USING ERRCODE = '42501';
    END IF;
    IF v_job.poster_type = 'company' AND NOT public.is_company_active(auth.uid()) THEN
      RAISE EXCEPTION 'Your company account must be verified and active to manage applicants.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_app.status = 'hired' THEN
    RAISE EXCEPTION 'Cannot change the status of an already hired tutor.' USING ERRCODE = '22023';
  END IF;

  IF v_app.status = p_next_status THEN
    RETURN jsonb_build_object('success', TRUE, 'status', v_app.status, 'unchanged', TRUE);
  END IF;

  PERFORM set_config('app.poster_recruitment_sync', 'on', true);
  UPDATE public.tutor_job_applications
  SET status = p_next_status, updated_at = NOW()
  WHERE id = p_application_id;
  PERFORM set_config('app.poster_recruitment_sync', 'off', true);

  IF v_job.company_id IS NOT NULL THEN
    SELECT c.company_name INTO v_company_name FROM public.companies c WHERE c.id = v_job.company_id;
  END IF;

  v_title := COALESCE(
    NULLIF(TRIM(v_job.vacancy_title), ''),
    'Tutoring · ' || COALESCE(NULLIF(TRIM(v_job.grade), ''), 'Tutor Request')
  );

  INSERT INTO public.notifications (user_id, title, body, type, data, is_read)
  VALUES (
    v_app.applicant_id,
    CASE WHEN p_next_status = 'contacted' THEN 'Shortlisted for Discussion! ⭐' ELSE 'Application Update' END,
    CASE
      WHEN p_next_status = 'contacted'
        THEN COALESCE(v_company_name, 'The job poster') || ' shortlisted your application for "' || v_title || '". Open Messages to chat directly!'
      ELSE 'Thank you for applying to "' || v_title || '". Another candidate was selected.'
    END,
    'tutor_application_update',
    jsonb_build_object('url', '/my-applications', 'job_post_id', v_job.id, 'application_id', v_app.id),
    FALSE
  );

  RETURN jsonb_build_object('success', TRUE, 'status', p_next_status);
END;
$$;

REVOKE ALL ON FUNCTION public.poster_update_application_status(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.poster_update_application_status(UUID, TEXT) TO authenticated, service_role;

-- 8. Unified Poster Hire RPC (Parents + Active Companies + Admin)
CREATE OR REPLACE FUNCTION public.poster_hire_applicant(
  p_job_id UUID,
  p_application_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_job public.tutor_job_posts%ROWTYPE;
  v_app public.tutor_job_applications%ROWTYPE;
  v_company public.companies%ROWTYPE;
  v_tutor_id UUID;
  v_tutor_name TEXT;
  v_poster_phone TEXT;
  v_hired_before INTEGER := 0;
  v_hired_after INTEGER := 0;
  v_seats INTEGER := 1;
  v_is_filled BOOLEAN := FALSE;
  v_comp RECORD;
  v_conv_id UUID;
  v_title TEXT;
BEGIN
  SELECT * INTO v_job FROM public.tutor_job_posts WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Job post not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_admin() THEN
    IF v_job.posted_by <> auth.uid() THEN
      RAISE EXCEPTION 'Unauthorized: You may only hire applicants for your own posts.' USING ERRCODE = '42501';
    END IF;
    IF v_job.poster_type = 'company' AND NOT public.is_company_active(auth.uid()) THEN
      RAISE EXCEPTION 'Your company account must be verified and active to hire applicants.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_job.status NOT IN ('open', 'paused') THEN
    RAISE EXCEPTION 'This post must be open or paused to hire a tutor.' USING ERRCODE = '22023';
  END IF;

  v_seats := CASE WHEN v_job.poster_type = 'company' THEN GREATEST(COALESCE(v_job.positions_count, 1), 1) ELSE 1 END;

  SELECT COUNT(*)::INTEGER
  INTO v_hired_before
  FROM public.tutor_job_applications
  WHERE job_post_id = p_job_id AND status = 'hired';

  IF v_hired_before >= v_seats THEN
    RAISE EXCEPTION 'All % positions for this post are already filled.', v_seats USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_app
  FROM public.tutor_job_applications
  WHERE id = p_application_id AND job_post_id = p_job_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Applicant record not found for this job.' USING ERRCODE = 'P0002';
  END IF;

  IF v_app.status = 'hired' THEN
    RETURN jsonb_build_object('success', TRUE, 'alreadyHired', TRUE, 'hiredCount', v_hired_before, 'positionsCount', v_seats, 'vacancyClosed', v_job.status = 'hired');
  END IF;

  IF v_job.company_id IS NOT NULL THEN
    SELECT * INTO v_company FROM public.companies WHERE id = v_job.company_id;
  END IF;

  SELECT t.id INTO v_tutor_id FROM public.tutors t WHERE t.user_id = v_app.applicant_id LIMIT 1;
  SELECT u.full_name INTO v_tutor_name FROM public.users u WHERE u.id = v_app.applicant_id;
  SELECT COALESCE(NULLIF(TRIM(v_job.requester_phone), ''), u.phone)
  INTO v_poster_phone
  FROM public.users u WHERE u.id = v_job.posted_by;

  v_title := COALESCE(
    NULLIF(TRIM(v_job.vacancy_title), ''),
    'Tutoring · ' || COALESCE(NULLIF(TRIM(v_job.grade), ''), 'Tutor Request')
  );

  PERFORM set_config('app.poster_recruitment_sync', 'on', true);

  UPDATE public.tutor_job_applications
  SET status = 'hired', updated_at = NOW()
  WHERE id = p_application_id;

  SELECT COUNT(*)::INTEGER
  INTO v_hired_after
  FROM public.tutor_job_applications
  WHERE job_post_id = p_job_id AND status = 'hired';

  v_is_filled := (v_hired_after >= v_seats);

  IF v_is_filled THEN
    PERFORM set_config('app.job_payment_sync', 'on', true);
    PERFORM set_config('app.company_hire_rpc', 'on', true);

    UPDATE public.tutor_job_posts
    SET
      status = 'hired',
      hired_tutor_id = COALESCE(v_tutor_id, hired_tutor_id),
      updated_at = NOW()
    WHERE id = p_job_id;

    PERFORM set_config('app.job_payment_sync', 'off', true);
    PERFORM set_config('app.company_hire_rpc', 'off', true);

    FOR v_comp IN
      UPDATE public.tutor_job_applications
      SET status = 'rejected', updated_at = NOW()
      WHERE job_post_id = p_job_id
        AND id <> p_application_id
        AND status IN ('pending', 'contacted')
      RETURNING id, applicant_id
    LOOP
      INSERT INTO public.notifications (user_id, title, body, type, data, is_read)
      VALUES (
        v_comp.applicant_id,
        'Position Filled',
        'All seats for "' || v_title || '" have now been filled. Check Tutor Jobs for more open roles.',
        'tutor_application_update',
        jsonb_build_object('url', '/my-applications', 'job_post_id', p_job_id, 'application_id', v_comp.id),
        FALSE
      );
    END LOOP;
  END IF;

  PERFORM set_config('app.poster_recruitment_sync', 'off', true);

  -- Notify hired tutor with poster contact info
  INSERT INTO public.notifications (user_id, title, body, type, data, is_read)
  VALUES (
    v_app.applicant_id,
    'You Are Hired! 🎉',
    CASE
      WHEN v_job.poster_type = 'company' THEN
        COALESCE(v_company.company_name, 'A verified partner') || ' hired you for "' || v_title || '". Contact: ' ||
        COALESCE(v_company.contact_phone, 'In-App Chat') ||
        CASE WHEN NULLIF(v_company.telegram_username, '') IS NOT NULL THEN ' (@' || REPLACE(v_company.telegram_username, '@', '') || ')' ELSE '' END || '.'
      ELSE
        'You have been hired for "' || v_title || '" (' || COALESCE(v_job.place, 'Addis Ababa') || '). Poster Phone: ' ||
        COALESCE(v_poster_phone, 'Available in App Chat') || '.'
    END,
    'tutor_hired',
    jsonb_build_object('url', '/application-detail?applicationId=' || v_app.id::text, 'job_post_id', p_job_id, 'application_id', v_app.id),
    FALSE
  );

  -- Post confirmation inside active Job Discussion thread if one exists
  SELECT id INTO v_conv_id FROM public.conversations WHERE job_application_id = p_application_id;
  IF v_conv_id IS NOT NULL THEN
    INSERT INTO public.messages (conversation_id, sender_id, content, sender_role, is_system, is_read)
    VALUES (
      v_conv_id,
      COALESCE(auth.uid(), v_job.posted_by),
      COALESCE(v_tutor_name, 'Selected Tutor') || ' has been officially hired for "' || v_title || '"! Direct contact details are now unlocked.',
      'poster',
      TRUE,
      FALSE
    );
  END IF;

  RETURN jsonb_build_object(
    'success', TRUE,
    'hiredCount', v_hired_after,
    'positionsCount', v_seats,
    'vacancyClosed', v_is_filled
  );
END;
$$;

REVOKE ALL ON FUNCTION public.poster_hire_applicant(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.poster_hire_applicant(UUID, UUID) TO authenticated, service_role;

-- 9. Parent Job Status Toggle RPC (pause / close / reopen for paid parent requests)
CREATE OR REPLACE FUNCTION public.poster_update_job_status(
  p_job_id UUID,
  p_next_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_job public.tutor_job_posts%ROWTYPE;
BEGIN
  IF p_next_status NOT IN ('open', 'paused', 'closed') THEN
    RAISE EXCEPTION 'Invalid status: %', p_next_status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job FROM public.tutor_job_posts WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Job post not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_admin() AND v_job.posted_by <> auth.uid() THEN
    RAISE EXCEPTION 'Unauthorized: You can only manage your own requests.' USING ERRCODE = '42501';
  END IF;

  IF COALESCE(v_job.poster_type, 'parent') = 'parent' AND v_job.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'Complete the 999 ETB posting fee and admin verification before publishing or toggling this request.' USING ERRCODE = '42501';
  END IF;

  IF v_job.status IN ('submitted', 'verified') AND p_next_status = 'open' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Your request is awaiting administrator approval before going live.' USING ERRCODE = '42501';
  END IF;

  IF v_job.status = 'hired' AND p_next_status = 'open' AND COALESCE(v_job.poster_type, 'parent') = 'parent' THEN
    RAISE EXCEPTION 'This tutor request is already marked as hired. Post a new request if you need another tutor.' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('app.job_payment_sync', 'on', true);
  PERFORM set_config('app.company_hire_rpc', 'on', true);

  UPDATE public.tutor_job_posts
  SET status = p_next_status, updated_at = NOW()
  WHERE id = p_job_id;

  PERFORM set_config('app.job_payment_sync', 'off', true);
  PERFORM set_config('app.company_hire_rpc', 'off', true);

  RETURN jsonb_build_object('success', TRUE, 'status', p_next_status);
END;
$$;

REVOKE ALL ON FUNCTION public.poster_update_job_status(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.poster_update_job_status(UUID, TEXT) TO authenticated, service_role;

-- 10. Mark Unified Conversation Read RPC
CREATE OR REPLACE FUNCTION public.mark_conversation_read(p_conversation_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  IF NOT public.is_admin() AND NOT public.is_conversation_participant(p_conversation_id, v_uid) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  UPDATE public.conversation_participants
  SET last_read_at = NOW()
  WHERE conversation_id = p_conversation_id AND user_id = v_uid;

  UPDATE public.messages
  SET is_read = TRUE
  WHERE conversation_id = p_conversation_id
    AND sender_id <> v_uid
    AND is_read = FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_conversation_read(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_conversation_read(UUID) TO authenticated, service_role;

-- 11. Unified Inbox RPC (Job Discussions + Legacy 1-on-1 Direct Messages, backward-compatible columns)
DROP FUNCTION IF EXISTS public.get_user_conversations(UUID);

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
SET search_path = public
AS $$
  WITH room_threads AS (
    SELECT
      c.id AS conversation_id,
      c.kind,
      c.job_post_id,
      c.job_application_id,
      c.title AS job_title,
      c.admin_joined,
      CASE
        WHEN cp.user_id = j.posted_by THEN a.applicant_id
        WHEN cp.user_id = a.applicant_id THEN j.posted_by
        ELSE COALESCE(a.applicant_id, j.posted_by)
      END AS other_user_id,
      CASE
        WHEN cp.user_id = j.posted_by THEN COALESCE(t_u.full_name, 'Tutor Applicant')
        WHEN cp.user_id = a.applicant_id THEN COALESCE(comp.company_name, p_u.full_name, 'Job Poster')
        ELSE COALESCE(comp.company_name, p_u.full_name, 'Poster') || ' ↔ ' || COALESCE(t_u.full_name, 'Tutor')
      END AS full_name,
      CASE
        WHEN cp.user_id = j.posted_by THEN t_u.avatar_url
        WHEN cp.user_id = a.applicant_id THEN COALESCE(comp.logo_url, p_u.avatar_url)
        ELSE t_u.avatar_url
      END AS avatar_url,
      CASE
        WHEN cp.user_id = j.posted_by THEN ARRAY['tutor']::TEXT[]
        WHEN cp.user_id = a.applicant_id THEN ARRAY[COALESCE(j.poster_type, 'parent')]::TEXT[]
        ELSE ARRAY['tutor']::TEXT[]
      END AS roles,
      CASE
        WHEN cp.user_id = j.posted_by THEN 'tutor'
        WHEN cp.user_id = a.applicant_id THEN COALESCE(j.poster_type, 'parent')
        ELSE 'job_discussion'
      END AS active_role,
      COALESCE(c.last_message, 'Discussion opened') AS last_message,
      COALESCE(c.last_message_at, c.created_at) AS last_time,
      COALESCE((
        SELECT COUNT(*)
        FROM public.messages m
        WHERE m.conversation_id = c.id
          AND m.sender_id <> p_user_id
          AND NOT COALESCE(m.is_system, FALSE)
          AND m.created_at > cp.last_read_at
      ), 0) AS unread_count
    FROM public.conversation_participants cp
    JOIN public.conversations c ON c.id = cp.conversation_id
    LEFT JOIN public.tutor_job_applications a ON a.id = c.job_application_id
    LEFT JOIN public.tutor_job_posts j ON j.id = c.job_post_id
    LEFT JOIN public.users t_u ON t_u.id = a.applicant_id
    LEFT JOIN public.users p_u ON p_u.id = j.posted_by
    LEFT JOIN public.companies comp ON comp.id = j.company_id
    WHERE cp.user_id = p_user_id
      AND (p_user_id = auth.uid() OR public.is_admin() OR COALESCE(auth.role(), '') = 'service_role')
  ),
  direct_pairs AS (
    SELECT
      CASE WHEN m.sender_id = p_user_id THEN m.recipient_id ELSE m.sender_id END AS other_id,
      m.content,
      m.created_at,
      (m.recipient_id = p_user_id AND COALESCE(m.is_read, FALSE) = FALSE) AS is_unread
    FROM public.messages m
    WHERE (p_user_id = auth.uid() OR public.is_admin() OR COALESCE(auth.role(), '') = 'service_role')
      AND m.conversation_id IS NULL
      AND m.recipient_id IS NOT NULL
      AND (m.sender_id = p_user_id OR m.recipient_id = p_user_id)
  ),
  direct_agg AS (
    SELECT DISTINCT ON (dp.other_id)
      NULL::UUID AS conversation_id,
      'direct'::TEXT AS kind,
      NULL::UUID AS job_post_id,
      NULL::UUID AS job_application_id,
      NULL::TEXT AS job_title,
      FALSE AS admin_joined,
      dp.other_id AS other_user_id,
      COALESCE(u.full_name, 'Eagle User') AS full_name,
      u.avatar_url,
      ARRAY[u.role::text]::TEXT[] AS roles,
      u.role::text AS active_role,
      dp.content AS last_message,
      dp.created_at AS last_time,
      (SELECT COUNT(*) FROM direct_pairs d2 WHERE d2.other_id = dp.other_id AND d2.is_unread) AS unread_count
    FROM direct_pairs dp
    JOIN public.users u ON u.id = dp.other_id
    ORDER BY dp.other_id, dp.created_at DESC
  )
  SELECT * FROM room_threads
  UNION ALL
  SELECT * FROM direct_agg
  ORDER BY last_time DESC NULLS LAST;
$$;

REVOKE ALL ON FUNCTION public.get_user_conversations(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_user_conversations(UUID) TO authenticated, service_role;

COMMIT;

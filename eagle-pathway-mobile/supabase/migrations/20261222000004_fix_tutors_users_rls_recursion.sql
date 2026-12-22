-- ============================================================================
-- Migration: 20261222000004_fix_tutors_users_rls_recursion.sql
-- Purpose:
--   Break circular RLS recursion (42P17: "infinite recursion detected in policy
--   for relation tutors") between public.users, public.tutors, and public.bookings.
-- ============================================================================

BEGIN;

-- 1. Remove direct public.tutors subquery from public.users SELECT policy.
--    Verified tutors already have role = 'tutor' or active_role = 'tutor',
--    and public directory reads use SECURITY DEFINER RPC get_public_tutor_directory().
DROP POLICY IF EXISTS "users_select_policy" ON public.users;
CREATE POLICY "users_select_policy"
  ON public.users
  FOR SELECT
  USING (
    (SELECT auth.uid()) = id
    OR (SELECT public.is_admin())
    OR role = 'tutor'
    OR active_role = 'tutor'
  );

-- 2. Re-assert SECURITY DEFINER on tutors RLS helper functions so they never
--    re-enter RLS on public.users or public.bookings.
CREATE OR REPLACE FUNCTION public.tutor_account_is_active(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = p_user_id
      AND COALESCE(u.is_suspended, FALSE) = FALSE
      AND COALESCE(u.is_archived, FALSE) = FALSE
      AND COALESCE(u.role::text, '') <> 'archived'
  );
$$;

REVOKE ALL ON FUNCTION public.tutor_account_is_active(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tutor_account_is_active(UUID) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.student_has_booking_with_tutor(p_tutor_id UUID, p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_student_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.tutor_id = p_tutor_id
      AND b.student_id = p_student_id
  );
$$;

REVOKE ALL ON FUNCTION public.student_has_booking_with_tutor(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.student_has_booking_with_tutor(UUID, UUID) TO anon, authenticated, service_role;

-- 3. Drop ALL existing policies on public.tutors (including any legacy FOR ALL / FOR UPDATE
--    policies that may reference users/tutors/bookings) and recreate clean non-recursive ones.
DO $$
DECLARE
  v_pol TEXT;
BEGIN
  FOR v_pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'tutors'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.tutors', v_pol);
  END LOOP;
END $$;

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

CREATE POLICY "tutors_insert_own_policy"
  ON public.tutors
  FOR INSERT
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    OR (SELECT public.is_admin())
  );

CREATE POLICY "tutors_update_own_policy"
  ON public.tutors
  FOR UPDATE
  USING (
    (SELECT auth.uid()) = user_id
    OR (SELECT public.is_admin())
  )
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    OR (SELECT public.is_admin())
  );

COMMIT;

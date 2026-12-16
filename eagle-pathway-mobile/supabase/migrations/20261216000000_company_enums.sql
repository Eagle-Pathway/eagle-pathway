-- Migration 0: Add Company Enum Values (Run and commit BEFORE Migration 1)
-- Postgres requires newly added enum values to be committed before SQL statements
-- or PL/pgSQL functions reference them in the same session/batch.

ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'company';

ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'company_listing_activated';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'company_listing_update';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'company_new_applicant';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'company_vacancy_approved';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'company_vacancy_rejected';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'company_directory_invite';

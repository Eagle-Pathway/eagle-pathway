-- Migration 0: Add Referral Notification Enum Values (Run and commit BEFORE Migration 1)
-- Postgres requires newly added enum values to be committed before SQL statements
-- or PL/pgSQL functions reference them in the same session/batch (SQLSTATE 55P04).

ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'referral_signup';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'referral_reward_earned';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'referral_reward_approved';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'referral_reward_reversed';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'referral_payout_updated';

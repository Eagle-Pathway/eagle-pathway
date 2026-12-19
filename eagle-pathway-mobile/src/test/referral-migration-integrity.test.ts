import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const MIGRATION_ENUMS = join(__dirname, '..', '..', 'supabase', 'migrations', '20261219000002_referral_enums.sql');
const MIGRATION_CORE = join(__dirname, '..', '..', 'supabase', 'migrations', '20261219000003_referral_growth_engine.sql');

const enumsSql = readFileSync(MIGRATION_ENUMS, 'utf8');
const coreSql = readFileSync(MIGRATION_CORE, 'utf8');

describe('Referral SQL migration security & business-rule invariants', () => {
  it('isolates notification_type enum additions in their own pre-commit migration (55P04 safe)', () => {
    expect(enumsSql).not.toMatch(/BEGIN;/i);
    for (const val of [
      'referral_signup',
      'referral_reward_earned',
      'referral_reward_approved',
      'referral_reward_reversed',
      'referral_payout_updated',
    ]) {
      expect(enumsSql).toContain(`ADD VALUE IF NOT EXISTS '${val}'`);
    }
  });

  it('enables RLS on every referral table and revokes direct client mutations', () => {
    const tables = [
      'referral_program_settings',
      'referral_codes',
      'referral_clicks',
      'referrals',
      'referral_payout_requests',
      'referral_rewards',
      'referral_audit_logs',
    ];

    for (const t of tables) {
      expect(coreSql).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`);
      expect(coreSql).toMatch(new RegExp(`REVOKE ALL ON public\\.${t} FROM anon, authenticated;`, 'i'));
    }
  });

  it('enforces self-referral prevention, 1-reward-per-account uniqueness, and immutable audit logs', () => {
    expect(coreSql).toMatch(/referred_user_id UUID UNIQUE NOT NULL/i);
    expect(coreSql).toMatch(/qualifying_payment_id UUID UNIQUE NOT NULL/i);
    expect(coreSql).toContain('CHECK (referrer_user_id <> referred_user_id)');
    expect(coreSql).toContain('trg_prevent_referral_audit_log_mutation');
    expect(coreSql).toContain('referral_audit_logs records are immutable');
  });

  it('blocks existing accounts from claiming referral attribution after registration', () => {
    expect(coreSql).toContain("created_at < NOW() - INTERVAL '30 minutes'");
    expect(coreSql).toContain('attribution_window_expired');
    expect(coreSql).toContain('FROM public.payments WHERE user_id = v_uid');
    expect(coreSql).toContain('FROM public.referrals WHERE referred_user_id = v_uid');
  });

  it('evaluates role-specific qualification strictly for tutor, company, and parent (excluding student free signups)', () => {
    expect(coreSql).toContain("IF v_role = 'tutor' THEN");
    expect(coreSql).toContain("payment_type = 'tutor_listing'");
    expect(coreSql).toContain("ELSIF v_role = 'company' THEN");
    expect(coreSql).toContain("payment_type = 'company_listing'");
    expect(coreSql).toContain("ELSIF v_role = 'parent' THEN");
    expect(coreSql).toContain("payment_type = 'job_post_fee'");
    expect(coreSql).toContain("poster_type = 'parent'");
    expect(coreSql).toContain('student_free_signup_not_qualifying');
  });

  it('uses transactional advisory locks and ordered triggers for concurrency and refund reconciliation', () => {
    expect(coreSql).toContain("pg_advisory_xact_lock(hashtext('referral_attr:'");
    expect(coreSql).toContain("pg_advisory_xact_lock(hashtext('referral_qualify:'");
    expect(coreSql).toContain("pg_advisory_xact_lock(hashtext('referral_payout:'");
    expect(coreSql).toContain('trg_z_reconcile_referral_on_payment');
    expect(coreSql).toContain("NEW.status::text = 'refunded'");
    expect(coreSql).toContain('payout_auto_rejected_clawback');
  });

  it('restricts leaderboard scoring strictly to approved or paid rewards', () => {
    expect(coreSql).toMatch(/FROM public\.referral_rewards rw[\s\S]*WHERE rw\.status IN \('approved', 'paid'\)/);
  });

  it('enforces admin authorization on reward, payout, and settings RPCs', () => {
    for (const fn of [
      'admin_review_referral_reward',
      'admin_process_referral_payout',
      'admin_update_referral_settings',
    ]) {
      const idx = coreSql.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}`);
      expect(idx).toBeGreaterThan(-1);
      const snippet = coreSql.slice(idx, idx + 1500);
      expect(snippet).toContain('public.is_admin()');
    }
  });
});

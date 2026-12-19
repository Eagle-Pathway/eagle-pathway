import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockRpc, mockAsyncStorage } = vi.hoisted(() => {
  const store = new Map<string, string>();
  return {
    mockRpc: vi.fn(),
    mockAsyncStorage: {
      store,
      getItem: vi.fn(async (key: string) => store.get(key) ?? null),
      setItem: vi.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      removeItem: vi.fn(async (key: string) => {
        store.delete(key);
      }),
    },
  };
});

vi.mock('./supabase', () => ({
  supabase: {
    rpc: mockRpc,
  },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: mockAsyncStorage,
}));

import {
  PENDING_REFERRAL_CODE_KEY,
  referralsService,
} from './referrals';
import {
  buildQrSvgPathData,
  buildReferralShareUrl,
} from '@eagle-pathway/shared';
import { resolveNotificationRoute } from '../utils/deepLink';

describe('referralsService & mobile referral integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAsyncStorage.store.clear();
  });

  describe('recordReferralClick', () => {
    it('normalizes code and invokes record_referral_click RPC', async () => {
      mockRpc.mockResolvedValueOnce({
        data: { recorded: true, referral_code: 'EGL7K9P2' },
        error: null,
      });

      const res = await referralsService.recordReferralClick('  egl7k9p2  ', 'mobile_signup');

      expect(mockRpc).toHaveBeenCalledWith('record_referral_click', {
        p_code: 'EGL7K9P2',
        p_source: 'mobile_signup',
      });
      expect(res).toEqual({
        recorded: true,
        referral_code: 'EGL7K9P2',
        reason: null,
      });
    });

    it('extracts code from referral URL and skips invalid codes safely', async () => {
      mockRpc.mockResolvedValueOnce({
        data: { recorded: true, referral_code: 'ABC123' },
        error: null,
      });

      await referralsService.recordReferralClick('https://web.eaglespathway.com/register?ref=abc123');
      expect(mockRpc).toHaveBeenCalledWith('record_referral_click', {
        p_code: 'ABC123',
        p_source: 'mobile_signup',
      });

      mockRpc.mockClear();
      const invalidRes = await referralsService.recordReferralClick('!!');
      expect(mockRpc).not.toHaveBeenCalled();
      expect(invalidRes).toEqual({ recorded: false, reason: 'invalid_code' });
    });

    it('never throws if record_referral_click RPC errors', async () => {
      mockRpc.mockResolvedValueOnce({
        data: null,
        error: { message: 'PGRST500 relation referral_clicks failed' },
      });

      const res = await referralsService.recordReferralClick('EGL7K9P2');
      expect(res).toEqual({ recorded: false, reason: 'rpc_error' });
    });
  });

  describe('claimReferralAttribution & pending AsyncStorage helpers', () => {
    it('persists, reads, and clears eagle_pending_referral_code in AsyncStorage', async () => {
      const saved = await referralsService.savePendingReferralCode('egl99xyz');
      expect(saved).toBe('EGL99XYZ');
      expect(mockAsyncStorage.setItem).toHaveBeenCalledWith(PENDING_REFERRAL_CODE_KEY, 'EGL99XYZ');

      const pending = await referralsService.getPendingReferralCode();
      expect(pending).toBe('EGL99XYZ');

      await referralsService.clearPendingReferralCode();
      expect(mockAsyncStorage.removeItem).toHaveBeenCalledWith(PENDING_REFERRAL_CODE_KEY);
      expect(await referralsService.getPendingReferralCode()).toBeNull();
    });

    it('claims referral attribution cleanly via claim_referral_attribution RPC', async () => {
      mockRpc.mockResolvedValueOnce({
        data: { assigned: true, referral_id: 'ref-1', referral_code: 'EGL99XYZ' },
        error: null,
      });

      const res = await referralsService.claimReferralAttribution('egl99xyz', 'oauth_callback');
      expect(mockRpc).toHaveBeenCalledWith('claim_referral_attribution', {
        p_referral_code: 'EGL99XYZ',
        p_source: 'oauth_callback',
      });
      expect(res).toEqual({
        assigned: true,
        referral_id: 'ref-1',
        referral_code: 'EGL99XYZ',
        reason: null,
      });
    });
  });

  describe('getMyReferralDashboard & getReferralLeaderboard error safety', () => {
    it('maps get_my_referral_dashboard RPC payload cleanly', async () => {
      mockRpc.mockResolvedValueOnce({
        data: {
          code_info: {
            code: 'EGL24680',
            clicks_count: 14,
            share_url: 'https://web.eaglespathway.com/register?ref=EGL24680',
          },
          program: {
            default_reward_etb: 100,
            min_withdrawal_etb: 100,
            min_qualifying_payment_etb: 999,
            is_active: true,
          },
          balances: {
            available_balance_etb: 300,
            pending_etb: 100,
            approved_etb: 300,
            paid_rewards_etb: 200,
            total_earned_etb: 500,
            reserved_payouts_etb: 0,
          },
          stats: {
            clicks_count: 14,
            total_referrals_count: 6,
            qualified_referrals_count: 5,
            pending_referrals_count: 1,
          },
          referrals: [
            {
              id: 'r-1',
              display_name: 'Abebe B.',
              referred_role: 'tutor',
              status: 'reward_approved',
              qualifying_event_type: 'tutor_listing',
              reward_status: 'approved',
              reward_amount_etb: 100,
              created_at: '2026-12-18T10:00:00Z',
            },
          ],
          payout_requests: [],
        },
        error: null,
      });

      const dash = await referralsService.getMyReferralDashboard();
      expect(mockRpc).toHaveBeenCalledWith('get_my_referral_dashboard');
      expect(dash.referral_code).toBe('EGL24680');
      expect(dash.stats.clicks).toBe(14);
      expect(dash.stats.qualified_conversions).toBe(5);
      expect(dash.stats.available_balance_etb).toBe(300);
      expect(dash.badge_label).toBe('Starter Ambassador');
      expect(dash.recent_activity[0].referred_name).toBe('Abebe B.');
    });

    it('never exposes raw Postgres/PGRST errors from dashboard or leaderboard RPCs', async () => {
      mockRpc.mockResolvedValueOnce({
        data: null,
        error: { message: 'PGRST204: Could not find the column "foo" in schema cache' },
      });

      await expect(referralsService.getMyReferralDashboard()).rejects.toThrow(
        'Something went wrong while saving your details. Please try again in a moment.',
      );

      mockRpc.mockResolvedValueOnce({
        data: null,
        error: { message: 'permission denied for relation referral_rewards' },
      });

      await expect(referralsService.getReferralLeaderboard('weekly', 25)).rejects.toThrow(
        'You do not have permission to complete this action.',
      );
    });

    it('maps get_referral_leaderboard RPC payload cleanly', async () => {
      mockRpc.mockResolvedValueOnce({
        data: {
          period: 'monthly',
          entries: [
            {
              rank: 1,
              display_name: 'Dawit T.',
              role: 'tutor',
              conversions_count: 12,
              earned_etb: 1200,
              badge_label: 'Growth Partner',
              is_me: true,
            },
          ],
          my_entry: {
            rank: 1,
            display_name: 'Dawit T.',
            role: 'tutor',
            conversions_count: 12,
            earned_etb: 1200,
            badge_label: 'Growth Partner',
            is_me: true,
          },
        },
        error: null,
      });

      const lb = await referralsService.getReferralLeaderboard('monthly', 25);
      expect(mockRpc).toHaveBeenCalledWith('get_referral_leaderboard', {
        p_period: 'monthly',
        p_limit: 25,
      });
      expect(lb.period).toBe('monthly');
      expect(lb.entries[0].is_current_user).toBe(true);
      expect(lb.current_user_entry?.total_earned_etb).toBe(1200);
    });
  });

  describe('requestReferralPayout', () => {
    it('validates input and normalizes Ethiopian Telebirr phone before calling RPC', async () => {
      mockRpc.mockResolvedValueOnce({
        data: { payout_id: 'pay-1', status: 'pending' },
        error: null,
      });

      await referralsService.requestReferralPayout({
        amountEtb: 200,
        telebirrPhone: '+251 911 223 344',
        telebirrAccountName: 'Abebe  Kebede',
        availableBalanceEtb: 300,
        minWithdrawalEtb: 100,
      });

      expect(mockRpc).toHaveBeenCalledWith('request_referral_payout', {
        p_amount_etb: 200,
        p_telebirr_phone: '0911223344',
        p_telebirr_account_name: 'Abebe Kebede',
      });
    });

    it('rejects invalid withdrawal inputs locally without calling RPC', async () => {
      await expect(
        referralsService.requestReferralPayout({
          amountEtb: 50,
          telebirrPhone: '0911223344',
          telebirrAccountName: 'Abebe Kebede',
          availableBalanceEtb: 300,
          minWithdrawalEtb: 100,
        }),
      ).rejects.toThrow('Minimum Telebirr withdrawal amount is 100 ETB.');

      await expect(
        referralsService.requestReferralPayout({
          amountEtb: 500,
          telebirrPhone: '0911223344',
          telebirrAccountName: 'Abebe Kebede',
          availableBalanceEtb: 300,
          minWithdrawalEtb: 100,
        }),
      ).rejects.toThrow('exceeds your available balance');

      expect(mockRpc).not.toHaveBeenCalled();
    });

    it('sanitizes raw SQL constraint errors from request_referral_payout RPC', async () => {
      mockRpc.mockResolvedValueOnce({
        data: null,
        error: { message: 'violates check constraint "referral_payout_requests_amount_check"' },
      });

      await expect(
        referralsService.requestReferralPayout({
          amountEtb: 100,
          telebirrPhone: '0911223344',
          telebirrAccountName: 'Abebe Kebede',
          availableBalanceEtb: 300,
          minWithdrawalEtb: 100,
        }),
      ).rejects.toThrow('Something went wrong while saving your details. Please try again in a moment.');
    });
  });

  describe('QR SVG path generation', () => {
    it('builds valid SVG path data and viewBoxSize from referral share URL', () => {
      const shareUrl = buildReferralShareUrl('EGL7K9P2');
      const qr = buildQrSvgPathData(shareUrl, { quietZone: 3 });

      expect(shareUrl).toBe('https://web.eaglespathway.com/register?ref=EGL7K9P2');
      expect(qr.viewBoxSize).toBeGreaterThan(21);
      expect(qr.d.startsWith('M')).toBe(true);
      expect(qr.d.length).toBeGreaterThan(100);
    });
  });

  describe('Referral notification deep-link routing', () => {
    it.each([
      'referral_signup',
      'referral_reward_earned',
      'referral_reward_approved',
      'referral_reward_reversed',
      'referral_payout_updated',
    ])('routes %s notifications to /referrals even with id in payload', (notifType) => {
      expect(resolveNotificationRoute({ id: 'ref-123' }, notifType)).toEqual({
        pathname: '/referrals',
      });
      expect(resolveNotificationRoute({ url: '/referrals', referral_id: 'ref-123' }, notifType)).toEqual({
        pathname: '/referrals',
      });
    });
  });
});

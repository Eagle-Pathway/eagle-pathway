import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const { mockVerifyAdmin, mockRpc, mockFrom } = vi.hoisted(() => ({
  mockVerifyAdmin: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
}));

vi.mock('@/lib/adminAuthGuard', () => ({
  verifyAdminRequest: mockVerifyAdmin,
  getStrictAdminClient: () => ({
    rpc: mockRpc,
    from: mockFrom,
  }),
}));

import { GET as referralsGet } from '../app/api/admin/referrals/route';
import { POST as rewardsPost } from '../app/api/admin/referrals/rewards/route';
import { POST as payoutsPost } from '../app/api/admin/referrals/payouts/route';
import { POST as settingsPost } from '../app/api/admin/referrals/settings/route';

function makeGetReq(): NextRequest {
  return new NextRequest('http://localhost/api/admin/referrals', {
    method: 'GET',
  });
}

function makePostReq(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Admin Referrals API authorization & handlers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifyAdmin.mockResolvedValue({ authorized: true, userId: 'admin-1' });
  });

  describe('Authorization enforcement across all referral endpoints', () => {
    it('returns 401 when verifyAdminRequest rejects unauthenticated requests', async () => {
      mockVerifyAdmin.mockResolvedValue({
        authorized: false,
        userId: null,
        errorResponse: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
      });

      const res1 = await referralsGet(makeGetReq());
      const res2 = await rewardsPost(
        makePostReq('http://localhost/api/admin/referrals/rewards', { rewardId: 'rw-1', action: 'approve' })
      );
      const res3 = await payoutsPost(
        makePostReq('http://localhost/api/admin/referrals/payouts', { payoutId: 'po-1', action: 'approve' })
      );
      const res4 = await settingsPost(
        makePostReq('http://localhost/api/admin/referrals/settings', {
          default_reward_etb: 100,
          min_withdrawal_etb: 100,
          min_qualifying_payment_etb: 999,
          qualify_tutor_listing: true,
          qualify_company_listing: true,
          qualify_parent_job_post: true,
          require_profile_approval_for_tutor: true,
          require_profile_approval_for_company: true,
          require_admin_reward_approval: true,
          is_active: true,
        })
      );

      expect(res1.status).toBe(401);
      expect(res2.status).toBe(401);
      expect(res3.status).toBe(401);
      expect(res4.status).toBe(401);
      expect(mockRpc).not.toHaveBeenCalled();
      expect(mockFrom).not.toHaveBeenCalled();
    });

    it('returns 403 when verifyAdminRequest rejects non-admin users', async () => {
      mockVerifyAdmin.mockResolvedValue({
        authorized: false,
        userId: 'student-1',
        errorResponse: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
      });

      const res1 = await referralsGet(makeGetReq());
      const res2 = await rewardsPost(
        makePostReq('http://localhost/api/admin/referrals/rewards', { rewardId: 'rw-1', action: 'approve' })
      );
      const res3 = await payoutsPost(
        makePostReq('http://localhost/api/admin/referrals/payouts', { payoutId: 'po-1', action: 'approve' })
      );
      const res4 = await settingsPost(
        makePostReq('http://localhost/api/admin/referrals/settings', {})
      );

      expect(res1.status).toBe(403);
      expect(res2.status).toBe(403);
      expect(res3.status).toBe(403);
      expect(res4.status).toBe(403);
    });
  });

  describe('GET /api/admin/referrals', () => {
    it('fetches referral tables, enriches user summaries, and computes server-authoritative KPIs', async () => {
      mockFrom.mockImplementation((table: string) => {
        if (table === 'referral_program_settings') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: true,
                    default_reward_etb: 100,
                    min_withdrawal_etb: 100,
                    min_qualifying_payment_etb: 999,
                    qualify_tutor_listing: true,
                    qualify_company_listing: true,
                    qualify_parent_job_post: true,
                    require_profile_approval_for_tutor: true,
                    require_profile_approval_for_company: true,
                    require_admin_reward_approval: true,
                    payout_method: 'telebirr',
                    is_active: true,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'referral_codes') {
          return {
            select: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({
                data: [
                  { id: 'code-1', user_id: 'u-ref-1', code: 'EGLABC12', clicks_count: 14, is_active: true },
                  { id: 'code-2', user_id: 'u-ref-2', code: 'EGLXYZ99', clicks_count: 6, is_active: true },
                ],
                error: null,
              }),
            }),
          };
        }
        if (table === 'referrals') {
          return {
            select: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({
                data: [
                  {
                    id: 'r-1',
                    referrer_user_id: 'u-ref-1',
                    referred_user_id: 'u-tut-1',
                    referral_code: 'EGLABC12',
                    referred_role: 'tutor',
                    status: 'reward_approved',
                    qualifying_event_type: 'tutor_listing',
                    qualified_at: '2026-12-10T10:00:00Z',
                    fraud_flag: false,
                    fraud_reason: null,
                    created_at: '2026-12-09T10:00:00Z',
                  },
                  {
                    id: 'r-2',
                    referrer_user_id: 'u-ref-1',
                    referred_user_id: 'u-comp-1',
                    referral_code: 'EGLABC12',
                    referred_role: 'company',
                    status: 'reward_pending',
                    qualifying_event_type: 'company_listing',
                    qualified_at: '2026-12-11T10:00:00Z',
                    fraud_flag: true,
                    fraud_reason: 'Duplicate phone pattern detected',
                    created_at: '2026-12-10T10:00:00Z',
                  },
                  {
                    id: 'r-3',
                    referrer_user_id: 'u-ref-2',
                    referred_user_id: 'u-stu-1',
                    referral_code: 'EGLXYZ99',
                    referred_role: 'student',
                    status: 'registered',
                    qualifying_event_type: null,
                    qualified_at: null,
                    fraud_flag: false,
                    fraud_reason: null,
                    created_at: '2026-12-12T10:00:00Z',
                  },
                ],
                error: null,
              }),
            }),
          };
        }
        if (table === 'referral_rewards') {
          return {
            select: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({
                data: [
                  {
                    id: 'rw-1',
                    referral_id: 'r-1',
                    referrer_user_id: 'u-ref-1',
                    referred_user_id: 'u-tut-1',
                    qualifying_event_type: 'tutor_listing',
                    amount_etb: 100,
                    status: 'approved',
                    fraud_flag: false,
                    reviewed_by: 'admin-1',
                    created_at: '2026-12-10T10:00:00Z',
                  },
                  {
                    id: 'rw-2',
                    referral_id: 'r-2',
                    referrer_user_id: 'u-ref-1',
                    referred_user_id: 'u-comp-1',
                    qualifying_event_type: 'company_listing',
                    amount_etb: 100,
                    status: 'pending',
                    fraud_flag: true,
                    fraud_reason: 'Duplicate phone pattern detected',
                    reviewed_by: null,
                    created_at: '2026-12-11T10:00:00Z',
                  },
                ],
                error: null,
              }),
            }),
          };
        }
        if (table === 'referral_payout_requests') {
          return {
            select: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({
                data: [
                  {
                    id: 'po-1',
                    user_id: 'u-ref-1',
                    amount_etb: 100,
                    payout_method: 'telebirr',
                    telebirr_phone: '0911223344',
                    telebirr_account_name: 'Abebe Kebede',
                    status: 'pending',
                    created_at: '2026-12-12T08:00:00Z',
                  },
                ],
                error: null,
              }),
            }),
          };
        }
        if (table === 'referral_audit_logs') {
          return {
            select: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue({
                  data: [
                    {
                      id: 'log-1',
                      entity_type: 'reward',
                      entity_id: 'rw-1',
                      actor_user_id: 'admin-1',
                      action: 'reward_approved',
                      previous_status: 'pending',
                      new_status: 'approved',
                      amount_etb: 100,
                      reason: 'Verified',
                      created_at: '2026-12-10T11:00:00Z',
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'users') {
          return {
            select: vi.fn().mockReturnValue({
              in: vi.fn().mockResolvedValue({
                data: [
                  { id: 'u-ref-1', full_name: 'Abebe Kebede', email: 'abebe@test.et', phone: '0911223344', role: 'tutor' },
                  { id: 'u-ref-2', full_name: 'Sara Tesfaye', email: 'sara@test.et', phone: '0922334455', role: 'parent' },
                  { id: 'u-tut-1', full_name: 'Dawit Bekele', email: 'dawit@test.et', phone: '0933445566', role: 'tutor' },
                  { id: 'u-comp-1', full_name: 'Bright Academy', email: 'bright@test.et', phone: '0944556677', role: 'company' },
                  { id: 'u-stu-1', full_name: 'Hana Alemu', email: 'hana@test.et', phone: '0955667788', role: 'student' },
                  { id: 'admin-1', full_name: 'Admin User', email: 'admin@eagle.et', phone: null, role: 'admin' },
                ],
                error: null,
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      });

      const res = await referralsGet(makeGetReq());
      expect(res.status).toBe(200);
      const json = await res.json();

      expect(json.analytics.total_clicks).toBe(20);
      expect(json.analytics.total_referrals).toBe(3);
      expect(json.analytics.qualified_conversions).toBe(2);
      expect(json.analytics.conversion_rate_pct).toBe(66.7);
      expect(json.analytics.pending_rewards_count).toBe(1);
      expect(json.analytics.pending_rewards_etb).toBe(100);
      expect(json.analytics.approved_rewards_etb).toBe(100);
      expect(json.analytics.pending_payouts_count).toBe(1);
      expect(json.analytics.pending_payouts_etb).toBe(100);
      expect(json.analytics.flagged_fraud_count).toBe(1);
      expect(json.referrals[0].referrer.full_name).toBe('Abebe Kebede');
      expect(json.referrals[0].referred_user.full_name).toBe('Dawit Bekele');
      expect(json.payoutRequests[0].server_total_earned_etb).toBe(100);
      expect(json.payoutRequests[0].server_available_balance_etb).toBe(0);
      expect(json.auditLogs[0].actor.full_name).toBe('Admin User');
    });
  });

  describe('POST /api/admin/referrals/rewards', () => {
    it('returns 400 on missing rewardId, invalid action, or missing notes for reject/reverse', async () => {
      const missingId = await rewardsPost(
        makePostReq('http://localhost/api/admin/referrals/rewards', { action: 'approve' })
      );
      expect(missingId.status).toBe(400);

      const invalidAction = await rewardsPost(
        makePostReq('http://localhost/api/admin/referrals/rewards', { rewardId: 'rw-1', action: 'delete' })
      );
      expect(invalidAction.status).toBe(400);

      const missingRejectNotes = await rewardsPost(
        makePostReq('http://localhost/api/admin/referrals/rewards', { rewardId: 'rw-1', action: 'reject', notes: '   ' })
      );
      expect(missingRejectNotes.status).toBe(400);

      const missingReverseNotes = await rewardsPost(
        makePostReq('http://localhost/api/admin/referrals/rewards', { rewardId: 'rw-1', action: 'reverse' })
      );
      expect(missingReverseNotes.status).toBe(400);

      expect(mockRpc).not.toHaveBeenCalled();
    });

    it('invokes admin_review_referral_reward with p_admin_id for approve and reverse', async () => {
      mockRpc.mockResolvedValueOnce({
        data: { outcome: 'approved', reward_id: 'rw-1', status: 'approved' },
        error: null,
      });

      const approveRes = await rewardsPost(
        makePostReq('http://localhost/api/admin/referrals/rewards', {
          rewardId: 'rw-1',
          action: 'approve',
        })
      );
      expect(approveRes.status).toBe(200);
      expect(mockRpc).toHaveBeenCalledWith('admin_review_referral_reward', {
        p_reward_id: 'rw-1',
        p_action: 'approve',
        p_notes: null,
        p_admin_id: 'admin-1',
      });

      mockRpc.mockResolvedValueOnce({
        data: { outcome: 'reversed', reward_id: 'rw-1', status: 'reversed' },
        error: null,
      });

      const reverseRes = await rewardsPost(
        makePostReq('http://localhost/api/admin/referrals/rewards', {
          rewardId: 'rw-1',
          action: 'reverse',
          notes: 'Chargeback detected',
        })
      );
      expect(reverseRes.status).toBe(200);
      expect(mockRpc).toHaveBeenCalledWith('admin_review_referral_reward', {
        p_reward_id: 'rw-1',
        p_action: 'reverse',
        p_notes: 'Chargeback detected',
        p_admin_id: 'admin-1',
      });
    });

    it('maps RPC P0002 (not found) to 404', async () => {
      mockRpc.mockResolvedValue({
        data: null,
        error: { code: 'P0002', message: 'Referral reward not found.' },
      });

      const res = await rewardsPost(
        makePostReq('http://localhost/api/admin/referrals/rewards', {
          rewardId: 'missing-id',
          action: 'approve',
        })
      );
      expect(res.status).toBe(404);
    });
  });

  describe('POST /api/admin/referrals/payouts', () => {
    it('validates payoutId, action, and required rejection notes', async () => {
      const missingId = await payoutsPost(
        makePostReq('http://localhost/api/admin/referrals/payouts', { action: 'approve' })
      );
      expect(missingId.status).toBe(400);

      const badAction = await payoutsPost(
        makePostReq('http://localhost/api/admin/referrals/payouts', { payoutId: 'po-1', action: 'cancel' })
      );
      expect(badAction.status).toBe(400);

      const rejectWithoutReason = await payoutsPost(
        makePostReq('http://localhost/api/admin/referrals/payouts', { payoutId: 'po-1', action: 'reject' })
      );
      expect(rejectWithoutReason.status).toBe(400);
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it('invokes admin_process_referral_payout with p_admin_id and payoutReference on mark_paid', async () => {
      mockRpc.mockResolvedValue({
        data: { outcome: 'paid', payout_id: 'po-1', status: 'paid', payout_reference: 'TB99112233' },
        error: null,
      });

      const res = await payoutsPost(
        makePostReq('http://localhost/api/admin/referrals/payouts', {
          payoutId: 'po-1',
          action: 'mark_paid',
          payoutReference: 'TB99112233',
          notes: 'Sent via Telebirr business',
        })
      );
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.outcome).toBe('paid');
      expect(mockRpc).toHaveBeenCalledWith('admin_process_referral_payout', {
        p_payout_id: 'po-1',
        p_action: 'mark_paid',
        p_payout_reference: 'TB99112233',
        p_notes: 'Sent via Telebirr business',
        p_admin_id: 'admin-1',
      });
    });
  });

  describe('POST /api/admin/referrals/settings', () => {
    const validPayload = {
      default_reward_etb: 150,
      min_withdrawal_etb: 200,
      min_qualifying_payment_etb: 999,
      qualify_tutor_listing: true,
      qualify_company_listing: true,
      qualify_parent_job_post: false,
      require_profile_approval_for_tutor: true,
      require_profile_approval_for_company: true,
      require_admin_reward_approval: true,
      is_active: true,
    };

    it('rejects negative numbers, zero thresholds, or invalid booleans with 400', async () => {
      const negReward = await settingsPost(
        makePostReq('http://localhost/api/admin/referrals/settings', {
          ...validPayload,
          default_reward_etb: -10,
        })
      );
      expect(negReward.status).toBe(400);

      const zeroWithdrawal = await settingsPost(
        makePostReq('http://localhost/api/admin/referrals/settings', {
          ...validPayload,
          min_withdrawal_etb: 0,
        })
      );
      expect(zeroWithdrawal.status).toBe(400);

      const badBoolean = await settingsPost(
        makePostReq('http://localhost/api/admin/referrals/settings', {
          ...validPayload,
          is_active: 'yes',
        })
      );
      expect(badBoolean.status).toBe(400);
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it('calls admin_update_referral_settings with p_admin_id and returns updated settings', async () => {
      mockRpc.mockResolvedValue({
        data: { ...validPayload, id: true, payout_method: 'telebirr' },
        error: null,
      });

      const res = await settingsPost(
        makePostReq('http://localhost/api/admin/referrals/settings', validPayload)
      );
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(mockRpc).toHaveBeenCalledWith('admin_update_referral_settings', {
        p_default_reward_etb: 150,
        p_min_withdrawal_etb: 200,
        p_min_qualifying_payment_etb: 999,
        p_qualify_tutor_listing: true,
        p_qualify_company_listing: true,
        p_qualify_parent_job_post: false,
        p_require_profile_approval_for_tutor: true,
        p_require_profile_approval_for_company: true,
        p_require_admin_reward_approval: true,
        p_is_active: true,
        p_admin_id: 'admin-1',
      });
    });
  });
});

import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';

interface UserSummary {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  role: string | null;
}

const DEFAULT_PROGRAM_SETTINGS = {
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
  payout_method: 'telebirr' as const,
  is_active: true,
  milestones: [
    { count: 5, label: 'Starter Ambassador', total_etb: 500 },
    { count: 10, label: 'Growth Partner', total_etb: 1000 },
    { count: 25, label: 'Senior Catalyst', total_etb: 2500 },
    { count: 50, label: 'Eagle Legend', total_etb: 5000 },
  ],
  updated_at: null,
};

function chunkIds(ids: string[], size = 200): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const adminSupabase = getStrictAdminClient();

    const withLimit = <T,>(q: T, n: number): T =>
      typeof (q as any)?.limit === 'function' ? (q as any).limit(n) : q;

    const [
      settingsRes,
      codesRes,
      referralsRes,
      rewardsRes,
      payoutsRes,
      auditLogsRes,
    ] = await Promise.all([
      adminSupabase.from('referral_program_settings').select('*').eq('id', true).maybeSingle(),
      withLimit(adminSupabase.from('referral_codes').select('*').order('clicks_count', { ascending: false }), 200),
      withLimit(adminSupabase.from('referrals').select('*').order('created_at', { ascending: false }), 300),
      withLimit(adminSupabase.from('referral_rewards').select('*').order('created_at', { ascending: false }), 300),
      withLimit(adminSupabase.from('referral_payout_requests').select('*').order('created_at', { ascending: false }), 200),
      withLimit(adminSupabase.from('referral_audit_logs').select('*').order('created_at', { ascending: false }), 200),
    ]);

    const firstError =
      settingsRes.error ||
      codesRes.error ||
      referralsRes.error ||
      rewardsRes.error ||
      payoutsRes.error ||
      auditLogsRes.error;

    if (firstError) {
      console.error('GET /api/admin/referrals query error:', firstError);
      return NextResponse.json(
        { error: 'Unable to load referral program data right now.' },
        { status: 500 }
      );
    }

    const settings = settingsRes.data || DEFAULT_PROGRAM_SETTINGS;
    const codes = codesRes.data || [];
    const referrals = referralsRes.data || [];
    const rewards = rewardsRes.data || [];
    const payouts = payoutsRes.data || [];
    const auditLogs = auditLogsRes.data || [];

    // Collect all user IDs referenced across referral tables
    const userIdSet = new Set<string>();
    for (const c of codes) {
      if (c.user_id) userIdSet.add(c.user_id);
    }
    for (const r of referrals) {
      if (r.referrer_user_id) userIdSet.add(r.referrer_user_id);
      if (r.referred_user_id) userIdSet.add(r.referred_user_id);
    }
    for (const rw of rewards) {
      if (rw.referrer_user_id) userIdSet.add(rw.referrer_user_id);
      if (rw.referred_user_id) userIdSet.add(rw.referred_user_id);
      if (rw.reviewed_by) userIdSet.add(rw.reviewed_by);
    }
    for (const p of payouts) {
      if (p.user_id) userIdSet.add(p.user_id);
      if (p.reviewed_by) userIdSet.add(p.reviewed_by);
      if (p.paid_by) userIdSet.add(p.paid_by);
    }
    for (const log of auditLogs) {
      if (log.actor_user_id) userIdSet.add(log.actor_user_id);
    }

    const userMap = new Map<string, UserSummary>();
    const allUserIds = Array.from(userIdSet);
    if (allUserIds.length > 0) {
      const userBatches = await Promise.all(
        chunkIds(allUserIds, 200).map((batch) =>
          adminSupabase
            .from('users')
            .select('id, full_name, email, phone, role')
            .in('id', batch)
        )
      );

      for (const batchRes of userBatches) {
        if (batchRes.error) {
          console.error('GET /api/admin/referrals users lookup error:', batchRes.error);
          continue;
        }
        for (const u of batchRes.data || []) {
          userMap.set(u.id, u as UserSummary);
        }
      }
    }

    // Build lookup maps & server-authoritative per-referrer ledger balances
    const referralById = new Map<string, any>();
    for (const r of referrals) {
      referralById.set(r.id, r);
    }

    const rewardByReferralId = new Map<string, any>();
    const ledgerByUser = new Map<
      string,
      { earned_etb: number; pending_etb: number; committed_payouts_etb: number; paid_out_etb: number }
    >();

    const ensureLedger = (uid: string) => {
      let cur = ledgerByUser.get(uid);
      if (!cur) {
        cur = { earned_etb: 0, pending_etb: 0, committed_payouts_etb: 0, paid_out_etb: 0 };
        ledgerByUser.set(uid, cur);
      }
      return cur;
    };

    for (const rw of rewards) {
      rewardByReferralId.set(rw.referral_id, rw);
      const amt = Math.max(0, Number(rw.amount_etb) || 0);
      const ledger = ensureLedger(rw.referrer_user_id);
      if (rw.status === 'approved' || rw.status === 'paid') {
        ledger.earned_etb += amt;
      } else if (rw.status === 'pending') {
        ledger.pending_etb += amt;
      }
    }

    for (const p of payouts) {
      const amt = Math.max(0, Number(p.amount_etb) || 0);
      const ledger = ensureLedger(p.user_id);
      if (p.status === 'pending' || p.status === 'approved' || p.status === 'paid') {
        ledger.committed_payouts_etb += amt;
      }
      if (p.status === 'paid') {
        ledger.paid_out_etb += amt;
      }
    }

    // Enrich rows with user summaries
    const enrichedReferrals = referrals.map((r: any) => {
      const linkedReward = rewardByReferralId.get(r.id);
      return {
        ...r,
        referrer: userMap.get(r.referrer_user_id) || null,
        referred_user: userMap.get(r.referred_user_id) || null,
        reward: linkedReward
          ? {
              id: linkedReward.id,
              status: linkedReward.status,
              amount_etb: Number(linkedReward.amount_etb) || 0,
              fraud_flag: Boolean(linkedReward.fraud_flag),
            }
          : null,
      };
    });

    const enrichedRewards = rewards.map((rw: any) => {
      const linkedRef = referralById.get(rw.referral_id);
      return {
        ...rw,
        amount_etb: Number(rw.amount_etb) || 0,
        referrer: userMap.get(rw.referrer_user_id) || null,
        referred_user: userMap.get(rw.referred_user_id) || null,
        reviewer: rw.reviewed_by ? userMap.get(rw.reviewed_by) || null : null,
        referral_code: linkedRef?.referral_code || null,
        referral_status: linkedRef?.status || null,
      };
    });

    const enrichedPayouts = payouts.map((p: any) => {
      const ledger = ledgerByUser.get(p.user_id) || {
        earned_etb: 0,
        pending_etb: 0,
        committed_payouts_etb: 0,
        paid_out_etb: 0,
      };
      return {
        ...p,
        amount_etb: Number(p.amount_etb) || 0,
        user: userMap.get(p.user_id) || null,
        reviewer: p.reviewed_by ? userMap.get(p.reviewed_by) || null : null,
        paid_by_user: p.paid_by ? userMap.get(p.paid_by) || null : null,
        server_total_earned_etb: ledger.earned_etb,
        server_available_balance_etb: Math.max(0, ledger.earned_etb - ledger.committed_payouts_etb),
      };
    });

    const enrichedAuditLogs = auditLogs.map((log: any) => ({
      ...log,
      amount_etb: log.amount_etb !== null && log.amount_etb !== undefined ? Number(log.amount_etb) : null,
      actor: log.actor_user_id ? userMap.get(log.actor_user_id) || null : null,
    }));

    // Compute overview KPIs & analytics
    const totalClicks = codes.reduce((acc: number, c: any) => acc + (Number(c.clicks_count) || 0), 0);
    const activeCodesCount = codes.filter((c: any) => Boolean(c.is_active)).length;

    const funnel = {
      clicks: totalClicks,
      registered: 0,
      qualified: 0,
      reward_pending: 0,
      reward_approved: 0,
      reward_paid: 0,
      rejected: 0,
      reversed: 0,
    };

    const byEvent = {
      tutor_listing: 0,
      company_listing: 0,
      job_post_fee: 0,
    };

    const flaggedReferralIds = new Set<string>();

    for (const r of referrals) {
      if (r.status === 'registered') funnel.registered += 1;
      else if (r.status === 'qualified') funnel.qualified += 1;
      else if (r.status === 'reward_pending') funnel.reward_pending += 1;
      else if (r.status === 'reward_approved') funnel.reward_approved += 1;
      else if (r.status === 'reward_paid') funnel.reward_paid += 1;
      else if (r.status === 'rejected') funnel.rejected += 1;
      else if (r.status === 'reversed') funnel.reversed += 1;

      if (
        ['qualified', 'reward_pending', 'reward_approved', 'reward_paid'].includes(r.status) &&
        r.qualifying_event_type
      ) {
        if (r.qualifying_event_type === 'tutor_listing') byEvent.tutor_listing += 1;
        else if (r.qualifying_event_type === 'company_listing') byEvent.company_listing += 1;
        else if (r.qualifying_event_type === 'job_post_fee') byEvent.job_post_fee += 1;
      }

      if (r.fraud_flag) {
        flaggedReferralIds.add(r.id);
      }
    }

    let pendingRewardsCount = 0;
    let pendingRewardsEtb = 0;
    let approvedRewardsCount = 0;
    let approvedRewardsEtb = 0;
    let paidRewardsCount = 0;
    let paidRewardsEtb = 0;
    let reversedRewardsCount = 0;
    let reversedRewardsEtb = 0;
    let rejectedRewardsCount = 0;

    for (const rw of rewards) {
      const amt = Math.max(0, Number(rw.amount_etb) || 0);
      if (rw.status === 'pending') {
        pendingRewardsCount += 1;
        pendingRewardsEtb += amt;
      } else if (rw.status === 'approved') {
        approvedRewardsCount += 1;
        approvedRewardsEtb += amt;
      } else if (rw.status === 'paid') {
        paidRewardsCount += 1;
        paidRewardsEtb += amt;
      } else if (rw.status === 'reversed') {
        reversedRewardsCount += 1;
        reversedRewardsEtb += amt;
      } else if (rw.status === 'rejected') {
        rejectedRewardsCount += 1;
      }

      if (rw.fraud_flag && rw.referral_id) {
        flaggedReferralIds.add(rw.referral_id);
      }
    }

    let pendingPayoutsCount = 0;
    let pendingPayoutsEtb = 0;
    let approvedPayoutsCount = 0;
    let approvedPayoutsEtb = 0;
    let paidPayoutsCount = 0;
    let totalPaidOutEtb = 0;

    for (const p of payouts) {
      const amt = Math.max(0, Number(p.amount_etb) || 0);
      if (p.status === 'pending') {
        pendingPayoutsCount += 1;
        pendingPayoutsEtb += amt;
      } else if (p.status === 'approved') {
        approvedPayoutsCount += 1;
        approvedPayoutsEtb += amt;
      } else if (p.status === 'paid') {
        paidPayoutsCount += 1;
        totalPaidOutEtb += amt;
      }
    }

    const totalReferrals = referrals.length;
    const qualifiedConversions =
      funnel.qualified + funnel.reward_pending + funnel.reward_approved + funnel.reward_paid;
    const conversionRatePct =
      totalReferrals > 0 ? Math.round((qualifiedConversions / totalReferrals) * 1000) / 10 : 0;

    // Top referrers leaderboard for admin
    const codeByUserId = new Map<string, any>();
    for (const c of codes) {
      codeByUserId.set(c.user_id, c);
    }

    const referrerStatsMap = new Map<
      string,
      {
        user_id: string;
        total_referrals: number;
        qualified_conversions: number;
      }
    >();

    for (const r of referrals) {
      const cur = referrerStatsMap.get(r.referrer_user_id) || {
        user_id: r.referrer_user_id,
        total_referrals: 0,
        qualified_conversions: 0,
      };
      cur.total_referrals += 1;
      if (['qualified', 'reward_pending', 'reward_approved', 'reward_paid'].includes(r.status)) {
        cur.qualified_conversions += 1;
      }
      referrerStatsMap.set(r.referrer_user_id, cur);
    }

    const topReferrers = Array.from(referrerStatsMap.values())
      .map((stat) => {
        const codeRec = codeByUserId.get(stat.user_id);
        const ledger = ledgerByUser.get(stat.user_id) || {
          earned_etb: 0,
          pending_etb: 0,
          committed_payouts_etb: 0,
          paid_out_etb: 0,
        };
        return {
          user_id: stat.user_id,
          user: userMap.get(stat.user_id) || null,
          referral_code: codeRec?.code || null,
          clicks_count: Number(codeRec?.clicks_count) || 0,
          total_referrals: stat.total_referrals,
          qualified_conversions: stat.qualified_conversions,
          pending_etb: ledger.pending_etb,
          total_earned_etb: ledger.earned_etb,
          available_balance_etb: Math.max(0, ledger.earned_etb - ledger.committed_payouts_etb),
          paid_out_etb: ledger.paid_out_etb,
        };
      })
      .sort(
        (a, b) =>
          b.qualified_conversions - a.qualified_conversions ||
          b.total_earned_etb - a.total_earned_etb ||
          b.total_referrals - a.total_referrals
      )
      .slice(0, 10);

    return NextResponse.json({
      settings,
      analytics: {
        total_clicks: totalClicks,
        active_codes_count: activeCodesCount,
        total_referrals: totalReferrals,
        registered_referrals: funnel.registered,
        qualified_conversions: qualifiedConversions,
        conversion_rate_pct: conversionRatePct,
        pending_rewards_count: pendingRewardsCount,
        pending_rewards_etb: pendingRewardsEtb,
        approved_rewards_count: approvedRewardsCount,
        approved_rewards_etb: approvedRewardsEtb,
        paid_rewards_count: paidRewardsCount,
        paid_rewards_etb: paidRewardsEtb,
        reversed_rewards_count: reversedRewardsCount,
        reversed_rewards_etb: reversedRewardsEtb,
        rejected_rewards_count: rejectedRewardsCount,
        pending_payouts_count: pendingPayoutsCount,
        pending_payouts_etb: pendingPayoutsEtb,
        approved_payouts_count: approvedPayoutsCount,
        approved_payouts_etb: approvedPayoutsEtb,
        actionable_payouts_count: pendingPayoutsCount + approvedPayoutsCount,
        actionable_payouts_etb: pendingPayoutsEtb + approvedPayoutsEtb,
        paid_payouts_count: paidPayoutsCount,
        total_paid_out_etb: totalPaidOutEtb,
        flagged_fraud_count: flaggedReferralIds.size,
        by_event: byEvent,
        funnel,
        top_referrers: topReferrers,
      },
      referrals: enrichedReferrals,
      rewards: enrichedRewards,
      payoutRequests: enrichedPayouts,
      auditLogs: enrichedAuditLogs,
    });
  } catch (err: any) {
    console.error('GET /api/admin/referrals error:', err);
    return NextResponse.json(
      { error: 'Unable to load referral program data right now.' },
      { status: 500 }
    );
  }
}

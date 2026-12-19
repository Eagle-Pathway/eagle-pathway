'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { formatDate } from '@/lib/date';
import { getErrorMessage } from '@/utils/errorHandler';
import ReferralShareCard from '@/components/referrals/ReferralShareCard';
import {
  REFERRAL_MILESTONES,
  getReferralMilestoneProgress,
  getReferralPayoutStatusMeta,
  getReferralStatusMeta,
  mapRpcReferralDashboard,
  mapRpcReferralLeaderboard,
  validateTelebirrPayoutInput,
  type ReferralDashboardData,
  type ReferralLeaderboardData,
  type ReferralLeaderboardPeriod,
  type ReferralStatusTone,
} from '@eagle-pathway/shared';
import {
  AlertCircle,
  Award,
  Banknote,
  CheckCircle2,
  Clock,
  Gift,
  History,
  Info,
  Loader2,
  MousePointerClick,
  Phone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';

type ActiveTab = 'referrals' | 'leaderboard' | 'payouts';

const TONE_BADGE_CLASSES: Record<ReferralStatusTone, string> = {
  slate: 'bg-slate-100 text-slate-700 border-slate-200/80',
  blue: 'bg-blue-50 text-[#1E4D9B] border-blue-200/80',
  amber: 'bg-amber-50 text-amber-800 border-amber-200/80',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  rose: 'bg-rose-50 text-rose-700 border-rose-200/80',
};

const PERIOD_LABELS: Array<{ id: ReferralLeaderboardPeriod; label: string }> = [
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'all', label: 'All Time' },
];

function formatQualifyingEvent(event?: string | null): string {
  switch (event) {
    case 'tutor_listing':
      return 'Tutor Listing Activation';
    case 'company_listing':
      return 'Company Activation';
    case 'job_post_fee':
      return 'Parent Job Post';
    default:
      return 'Awaiting Qualification';
  }
}

function formatRoleLabel(role?: string | null): string {
  if (!role) return 'Member';
  const clean = role.trim().toLowerCase();
  if (clean === 'company') return 'Company';
  if (clean === 'tutor') return 'Tutor';
  if (clean === 'parent') return 'Parent';
  if (clean === 'student') return 'Student';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function toFriendlyReferralError(err: unknown, fallback: string): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message?: unknown }).message ?? '')
      : typeof err === 'string'
      ? err
      : '';
  const lower = raw.toLowerCase();

  if (lower.includes('program is currently paused')) {
    return 'The referral program is currently paused. Withdrawals will resume once re-enabled.';
  }
  if (lower.includes('not eligible for referral withdrawals')) {
    return 'Your account is currently not eligible for referral withdrawals. Please contact support.';
  }
  if (lower.includes('minimum withdrawal amount')) {
    return 'Your withdrawal amount is below the minimum Telebirr payout threshold.';
  }
  if (lower.includes('exceeds your available balance')) {
    return 'Requested amount exceeds your current withdrawable balance.';
  }
  if (lower.includes('valid telebirr phone')) {
    return 'Please enter a valid Ethiopian Telebirr phone number (e.g. 0911223344).';
  }
  if (lower.includes('account holder name')) {
    return 'Please enter the Telebirr account holder full name.';
  }
  if (lower.includes('authentication required')) {
    return 'Your session expired. Please sign in again to continue.';
  }

  return getErrorMessage(err, fallback);
}

export default function ReferralsPage() {
  const { user } = useAuthStore();

  const [dashboard, setDashboard] = useState<ReferralDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('referrals');
  const [leaderboardPeriod, setLeaderboardPeriod] = useState<ReferralLeaderboardPeriod>('monthly');
  const [leaderboard, setLeaderboard] = useState<ReferralLeaderboardData | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  // Telebirr withdrawal form state
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [telebirrPhone, setTelebirrPhone] = useState('');
  const [accountName, setAccountName] = useState('');
  const [payoutSubmitting, setPayoutSubmitting] = useState(false);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [payoutSuccess, setPayoutSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (user?.phone && !telebirrPhone) {
      setTelebirrPhone(user.phone);
    }
    if (user?.full_name && !accountName) {
      setAccountName(user.full_name);
    }
  }, [user?.phone, user?.full_name, telebirrPhone, accountName]);

  const fetchDashboard = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);
    try {
      const { data, error } = await supabase.rpc('get_my_referral_dashboard');
      if (error) throw error;
      const mapped = mapRpcReferralDashboard(data);
      setDashboard(mapped);
    } catch (err) {
      setLoadError(
        toFriendlyReferralError(
          err,
          'We could not load your referral dashboard right now. Please try again.'
        )
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const fetchLeaderboard = useCallback(async (period: ReferralLeaderboardPeriod) => {
    setLeaderboardLoading(true);
    setLeaderboardError(null);
    try {
      const { data, error } = await supabase.rpc('get_referral_leaderboard', {
        p_period: period,
        p_limit: 25,
      });
      if (error) throw error;
      setLeaderboard(mapRpcReferralLeaderboard(data));
    } catch (err) {
      setLeaderboardError(
        toFriendlyReferralError(
          err,
          'Could not load the referral leaderboard right now. Please try again.'
        )
      );
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    fetchDashboard();
  }, [user?.id, fetchDashboard]);

  useEffect(() => {
    if (!user?.id) return;
    if (activeTab === 'leaderboard' || !leaderboard) {
      fetchLeaderboard(leaderboardPeriod);
    }
  }, [user?.id, activeTab, leaderboardPeriod, fetchLeaderboard]); // eslint-disable-line react-hooks/exhaustive-deps

  const milestonesList = useMemo(() => {
    if (dashboard?.program?.milestones?.length) {
      return dashboard.program.milestones;
    }
    return REFERRAL_MILESTONES;
  }, [dashboard?.program?.milestones]);

  const milestoneProgress = useMemo(() => {
    return getReferralMilestoneProgress(
      dashboard?.stats?.qualified_conversions ?? 0,
      milestonesList
    );
  }, [dashboard?.stats?.qualified_conversions, milestonesList]);

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dashboard || payoutSubmitting) return;

    setPayoutError(null);
    setPayoutSuccess(null);

    if (!dashboard.program.is_active) {
      setPayoutError('The referral program is currently paused. Withdrawals are temporarily unavailable.');
      return;
    }

    const numericAmount = Number(withdrawAmount);
    const validation = validateTelebirrPayoutInput(
      numericAmount,
      dashboard.stats.available_balance_etb,
      dashboard.program.min_withdrawal_etb,
      telebirrPhone,
      accountName
    );

    if (!validation.valid) {
      setPayoutError(validation.error || 'Please check your withdrawal details and try again.');
      return;
    }

    setPayoutSubmitting(true);
    try {
      const { error } = await supabase.rpc('request_referral_payout', {
        p_amount_etb: numericAmount,
        p_telebirr_phone: validation.normalizedPhone || telebirrPhone.trim(),
        p_telebirr_account_name: accountName.trim().replace(/\s+/g, ' '),
      });

      if (error) throw error;

      setPayoutSuccess(
        `Your Telebirr withdrawal request for ${numericAmount.toLocaleString()} ETB has been submitted for review.`
      );
      setWithdrawAmount('');
      await fetchDashboard(true);
      setActiveTab('payouts');
    } catch (err) {
      setPayoutError(
        toFriendlyReferralError(
          err,
          'We could not submit your Telebirr withdrawal request. Please verify your details and try again.'
        )
      );
    } finally {
      setPayoutSubmitting(false);
    }
  };

  if (loading && !dashboard) {
    return (
      <div className="space-y-6 pb-16 animate-pulse">
        <div className="h-12 w-64 rounded-xl bg-slate-200/70" />
        <div className="h-56 w-full rounded-2xl bg-slate-200/70" />
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-slate-200/70" />
          ))}
        </div>
        <div className="h-44 w-full rounded-2xl bg-slate-200/70" />
      </div>
    );
  }

  if (loadError && !dashboard) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
          <AlertCircle size={24} />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Unable to Load Referrals</h2>
        <p className="text-xs text-slate-500 leading-relaxed">{loadError}</p>
        <button
          type="button"
          onClick={() => fetchDashboard()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B2A5B] hover:bg-[#1E4D9B] px-4 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
        >
          <RefreshCw size={14} />
          <span>Try Again</span>
        </button>
      </div>
    );
  }

  const stats = dashboard?.stats;
  const program = dashboard?.program;
  const availableBalance = stats?.available_balance_etb ?? 0;
  const minWithdrawal = program?.min_withdrawal_etb ?? 100;
  const canWithdraw = Boolean(program?.is_active) && availableBalance >= minWithdrawal;

  return (
    <div className="space-y-6 pb-16">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E4D9B] mb-1">
            <Gift size={14} className="text-[#C9A84C]" />
            <span>Eagle Pathway Ambassador Program</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Refer &amp; Earn
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Share Eagle Pathway with tutors, schools, and families. Track clicks, qualified conversions, milestones, and Telebirr payouts.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            fetchDashboard(true);
            if (activeTab === 'leaderboard') {
              fetchLeaderboard(leaderboardPeriod);
            }
          }}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs self-start sm:self-auto cursor-pointer disabled:opacity-60"
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin text-[#1E4D9B]' : ''} />
          <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      </div>

      {/* Hero Share Banner */}
      <ReferralShareCard
        referralCode={dashboard?.referral_code || ''}
        shareUrl={dashboard?.share_url}
        rewardEtb={program?.default_reward_etb ?? 100}
        badgeLabel={dashboard?.badge_label}
        isProgramActive={program?.is_active ?? true}
      />

      {/* KPI Summary Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Link Clicks
            </span>
            <MousePointerClick size={15} className="text-[#1E4D9B]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tracking-tight">
            {(stats?.clicks ?? 0).toLocaleString()}
          </p>
          <span className="text-[11px] text-slate-400">Unique visits</span>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Signups
            </span>
            <UserPlus size={15} className="text-[#1E4D9B]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tracking-tight">
            {(stats?.registrations ?? 0).toLocaleString()}
          </p>
          <span className="text-[11px] text-slate-400">Accounts created</span>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Qualified
            </span>
            <UserCheck size={15} className="text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-700 tracking-tight">
            {(stats?.qualified_conversions ?? 0).toLocaleString()}
          </p>
          <span className="text-[11px] text-slate-400">Verified referrals</span>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Pending
            </span>
            <Clock size={15} className="text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-amber-700 tracking-tight">
            {(stats?.pending_etb ?? 0).toLocaleString()}
          </p>
          <span className="text-[11px] text-slate-400">ETB in review</span>
        </div>

        <div className="rounded-2xl border border-[#1E4D9B]/20 bg-blue-50/40 p-4 shadow-2xs hover:border-[#1E4D9B]/40 transition-colors">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#1E4D9B]">
              Available
            </span>
            <Wallet size={15} className="text-[#1E4D9B]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#0B2A5B] tracking-tight">
            {availableBalance.toLocaleString()}
          </p>
          <span className="text-[11px] text-[#1E4D9B]/80 font-medium">ETB withdrawable</span>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Total Paid
            </span>
            <Banknote size={15} className="text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tracking-tight">
            {(stats?.paid_etb ?? 0).toLocaleString()}
          </p>
          <span className="text-[11px] text-slate-400">ETB via Telebirr</span>
        </div>
      </div>

      {/* Milestone Progress + Telebirr Withdrawal Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Milestone Progress Card */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200/80 bg-white p-5 md:p-6 shadow-2xs flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200/70 text-[#9A7B2C] flex items-center justify-center">
                  <Award size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Ambassador Milestone Progress</h3>
                  <p className="text-[11px] text-slate-500">
                    {milestoneProgress.nextMilestone
                      ? `${milestoneProgress.remainingToNext} more qualified referral${
                          milestoneProgress.remainingToNext === 1 ? '' : 's'
                        } to reach ${milestoneProgress.nextMilestone.label}`
                      : 'Top Ambassador milestone unlocked!'}
                  </p>
                </div>
              </div>

              <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF8EC] border border-[#C9A84C]/40 px-2.5 py-1 text-[11px] font-bold text-[#9A7B2C]">
                <Sparkles size={12} />
                <span>{dashboard?.badge_label || 'Eagle Referrer'}</span>
              </span>
            </div>

            {/* Progress Bar */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-700">
                  {stats?.qualified_conversions ?? 0} Qualified Conversions
                </span>
                <span className="text-[#1E4D9B]">
                  {milestoneProgress.nextMilestone
                    ? `${stats?.qualified_conversions ?? 0} / ${milestoneProgress.nextMilestone.count}`
                    : `${milestoneProgress.progressPct}%`}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#1E4D9B] to-[#C9A84C] transition-all duration-500"
                  style={{ width: `${milestoneProgress.progressPct}%` }}
                />
              </div>
            </div>

            {/* Milestones Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              {milestonesList.map((m) => {
                const reached = (stats?.qualified_conversions ?? 0) >= m.count;
                return (
                  <div
                    key={m.count}
                    className={`rounded-xl border p-3 transition-colors ${
                      reached
                        ? 'border-emerald-200 bg-emerald-50/70'
                        : 'border-slate-200/80 bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-bold ${
                          reached ? 'text-emerald-800' : 'text-slate-800'
                        }`}
                      >
                        {m.count} Referrals
                      </span>
                      {reached && <CheckCircle2 size={14} className="text-emerald-600" />}
                    </div>
                    <p className="mt-1 text-sm font-extrabold text-[#0B2A5B]">
                      {m.total_etb.toLocaleString()} ETB
                    </p>
                    <p className="text-[10px] font-medium text-slate-500 truncate mt-0.5">
                      {m.label}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3 flex items-start gap-2.5 text-[11px] text-slate-600 leading-relaxed">
            <Info size={14} className="text-[#1E4D9B] flex-shrink-0 mt-0.5" />
            <span>
              Illustrated milestone totals show your cumulative earnings at{' '}
              <strong className="text-slate-800">
                {(program?.default_reward_etb ?? 100).toLocaleString()} ETB
              </strong>{' '}
              per qualified referral (no separate double bonus). Free student signups without a qualifying activation do not generate a cash payout.
            </span>
          </div>
        </div>

        {/* Telebirr Withdrawal Card */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200/80 bg-white p-5 md:p-6 shadow-2xs space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#1E4D9B] flex items-center justify-center">
                <Wallet size={18} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Withdraw via Telebirr</h3>
                <p className="text-[11px] text-slate-500">
                  Minimum withdrawal: {minWithdrawal.toLocaleString()} ETB
                </p>
              </div>
            </div>
            <div className="text-right">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Withdrawable
              </span>
              <span className="text-base font-extrabold text-[#0B2A5B]">
                {availableBalance.toLocaleString()} ETB
              </span>
            </div>
          </div>

          {(stats?.pending_payout_etb ?? 0) > 0 && (
            <div className="rounded-xl bg-amber-50 border border-amber-200/80 px-3 py-2 text-[11px] text-amber-800 font-medium flex items-center justify-between">
              <span>Reserved in pending payout requests</span>
              <span className="font-bold">{stats?.pending_payout_etb.toLocaleString()} ETB</span>
            </div>
          )}

          {payoutError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200/80 p-3 flex items-start gap-2 text-xs text-rose-700 font-medium">
              <AlertCircle size={15} className="flex-shrink-0 mt-0.5 text-rose-500" />
              <span>{payoutError}</span>
            </div>
          )}

          {payoutSuccess && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200/80 p-3 flex items-start gap-2 text-xs text-emerald-800 font-medium">
              <CheckCircle2 size={15} className="flex-shrink-0 mt-0.5 text-emerald-600" />
              <span>{payoutSuccess}</span>
            </div>
          )}

          <form onSubmit={handleWithdrawSubmit} className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider">
                  Amount (ETB)
                </label>
                {availableBalance >= minWithdrawal && (
                  <button
                    type="button"
                    onClick={() => setWithdrawAmount(String(availableBalance))}
                    className="text-[11px] font-semibold text-[#1E4D9B] hover:underline cursor-pointer"
                  >
                    Use Max ({availableBalance.toLocaleString()} ETB)
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  type="number"
                  min={minWithdrawal}
                  step="1"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  placeholder={`Min ${minWithdrawal}`}
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-3.5 pr-12 py-2.5 text-xs font-bold text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E4D9B]/20 focus:border-[#1E4D9B]"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">
                  ETB
                </span>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Telebirr Phone Number
              </label>
              <div className="relative">
                <Phone size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="tel"
                  value={telebirrPhone}
                  onChange={(e) => setTelebirrPhone(e.target.value)}
                  placeholder="0911223344"
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2.5 text-xs font-medium text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E4D9B]/20 focus:border-[#1E4D9B]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Telebirr Account Name
              </label>
              <input
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="Full name registered on Telebirr"
                required
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E4D9B]/20 focus:border-[#1E4D9B]"
              />
            </div>

            <button
              type="submit"
              disabled={payoutSubmitting || !canWithdraw}
              className="w-full rounded-xl bg-[#0B2A5B] hover:bg-[#1E4D9B] py-2.5 px-4 text-xs font-bold text-white shadow-xs transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {payoutSubmitting ? (
                <>
                  <Loader2 size={15} className="animate-spin text-[#C9A84C]" />
                  <span>Submitting Request...</span>
                </>
              ) : (
                <>
                  <ShieldCheck size={15} className="text-[#C9A84C]" />
                  <span>
                    {canWithdraw
                      ? 'Request Telebirr Withdrawal'
                      : `Need ${minWithdrawal.toLocaleString()} ETB Approved Balance`}
                  </span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>

      {/* Activity Tabs Section */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-2xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 pt-4 pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('referrals')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'referrals'
                  ? 'bg-[#0B2A5B] text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Users size={14} />
              <span>My Referrals</span>
              <span
                className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  activeTab === 'referrals'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {dashboard?.recent_activity.length ?? 0}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('leaderboard')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'leaderboard'
                  ? 'bg-[#0B2A5B] text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Trophy size={14} className={activeTab === 'leaderboard' ? 'text-[#C9A84C]' : ''} />
              <span>Leaderboard</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('payouts')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'payouts'
                  ? 'bg-[#0B2A5B] text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <History size={14} />
              <span>Payout History</span>
              <span
                className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  activeTab === 'payouts'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {dashboard?.payout_requests.length ?? 0}
              </span>
            </button>
          </div>

          {activeTab === 'leaderboard' && (
            <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
              {PERIOD_LABELS.map((period) => (
                <button
                  key={period.id}
                  type="button"
                  onClick={() => setLeaderboardPeriod(period.id)}
                  className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
                    leaderboardPeriod === period.id
                      ? 'bg-white text-[#0B2A5B] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {period.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Tab 1: My Referrals */}
        {activeTab === 'referrals' && (
          <div className="p-5">
            {!dashboard?.recent_activity.length ? (
              <div className="py-12 text-center space-y-2.5">
                <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <Users size={20} />
                </div>
                <p className="text-xs font-bold text-slate-800">No Referrals Yet</p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Share your link or QR code above. Once someone registers using your referral code, their masked status and reward progress appear here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="bg-slate-50/80 border-b border-slate-200 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-3 px-4">Referred User</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Qualification</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Reward</th>
                      <th className="py-3 px-4 text-right">Dates</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dashboard.recent_activity.map((item) => {
                      const statusMeta = getReferralStatusMeta(item.status);
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3.5 px-4 font-semibold text-slate-900">
                            {item.referred_name}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                              {formatRoleLabel(item.referred_role)}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-600">
                            {formatQualifyingEvent(item.qualifying_event)}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              title={statusMeta.description}
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${TONE_BADGE_CLASSES[statusMeta.tone]}`}
                            >
                              {statusMeta.label}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 font-bold text-slate-900">
                            {item.reward_amount_etb > 0
                              ? `${item.reward_amount_etb.toLocaleString()} ETB`
                              : '—'}
                          </td>
                          <td className="py-3.5 px-4 text-right text-[11px] text-slate-500">
                            <div>
                              Joined {item.registered_at ? formatDate(item.registered_at) : 'Recently'}
                            </div>
                            {item.qualified_at && (
                              <div className="text-emerald-700 font-medium">
                                Qualified {formatDate(item.qualified_at)}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Leaderboard */}
        {activeTab === 'leaderboard' && (
          <div className="p-5 space-y-4">
            <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3.5 py-2.5 flex items-center gap-2 text-[11px] text-slate-600">
              <Trophy size={14} className="text-[#C9A84C] flex-shrink-0" />
              <span>
                Rankings count verified <strong className="text-slate-800">qualified conversions only</strong> (never link clicks or free registrations).
              </span>
            </div>

            {leaderboardLoading ? (
              <div className="space-y-2.5 py-4 animate-pulse">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-12 rounded-xl bg-slate-100" />
                ))}
              </div>
            ) : leaderboardError ? (
              <div className="py-10 text-center space-y-3">
                <AlertCircle size={24} className="mx-auto text-rose-500" />
                <p className="text-xs text-slate-600">{leaderboardError}</p>
                <button
                  type="button"
                  onClick={() => fetchLeaderboard(leaderboardPeriod)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>Retry</span>
                </button>
              </div>
            ) : !leaderboard?.entries.length ? (
              <div className="py-12 text-center space-y-2">
                <Trophy size={28} className="mx-auto text-slate-300" />
                <p className="text-xs font-bold text-slate-800">No Qualified Conversions Yet</p>
                <p className="text-xs text-slate-500">
                  Be the first ambassador on the {PERIOD_LABELS.find((p) => p.id === leaderboardPeriod)?.label.toLowerCase()} leaderboard!
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {leaderboard.current_user_entry &&
                  !leaderboard.entries.some((e) => e.is_current_user) && (
                    <div className="rounded-xl border border-[#1E4D9B]/30 bg-blue-50/50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-[#0B2A5B] px-2 text-xs font-bold text-white">
                          #{leaderboard.current_user_entry.rank}
                        </span>
                        <div>
                          <p className="text-xs font-bold text-[#0B2A5B]">
                            Your Current Standing ({leaderboard.current_user_entry.full_name})
                          </p>
                          <p className="text-[11px] text-slate-600">
                            {leaderboard.current_user_entry.badge_label || 'Eagle Referrer'}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs font-bold text-slate-900">
                          {leaderboard.current_user_entry.qualified_conversions} Conversions
                        </p>
                        <p className="text-[11px] font-semibold text-emerald-700">
                          {leaderboard.current_user_entry.total_earned_etb.toLocaleString()} ETB Earned
                        </p>
                      </div>
                    </div>
                  )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-600">
                    <thead className="bg-slate-50/80 border-b border-slate-200 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="py-3 px-4">Rank</th>
                        <th className="py-3 px-4">Ambassador</th>
                        <th className="py-3 px-4">Badge</th>
                        <th className="py-3 px-4 text-right">Qualified Conversions</th>
                        <th className="py-3 px-4 text-right">ETB Earned</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {leaderboard.entries.map((entry) => (
                        <tr
                          key={`${entry.user_id}-${entry.rank}`}
                          className={
                            entry.is_current_user
                              ? 'bg-blue-50/60 font-semibold'
                              : 'hover:bg-slate-50/70 transition-colors'
                          }
                        >
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-[11px] font-bold ${
                                entry.rank === 1
                                  ? 'bg-[#C9A84C] text-[#0B2A5B]'
                                  : entry.rank === 2
                                  ? 'bg-slate-200 text-slate-800'
                                  : entry.rank === 3
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              #{entry.rank}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-900">
                                {entry.full_name}
                              </span>
                              {entry.is_current_user && (
                                <span className="rounded-full bg-[#0B2A5B] px-2 py-0.5 text-[10px] font-bold text-white">
                                  You
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF8EC] border border-[#C9A84C]/30 px-2.5 py-0.5 text-[10px] font-semibold text-[#9A7B2C]">
                              <Award size={11} />
                              <span>{entry.badge_label || 'Eagle Referrer'}</span>
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-bold text-slate-900">
                            {entry.qualified_conversions.toLocaleString()}
                          </td>
                          <td className="py-3.5 px-4 text-right font-bold text-emerald-700">
                            {entry.total_earned_etb.toLocaleString()} ETB
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Payout History */}
        {activeTab === 'payouts' && (
          <div className="p-5">
            {!dashboard?.payout_requests.length ? (
              <div className="py-12 text-center space-y-2.5">
                <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <Wallet size={20} />
                </div>
                <p className="text-xs font-bold text-slate-800">No Telebirr Withdrawals Yet</p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Once your approved rewards reach {minWithdrawal.toLocaleString()} ETB, submit a withdrawal request above to receive funds via Telebirr.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="bg-slate-50/80 border-b border-slate-200 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-3 px-4">Requested</th>
                      <th className="py-3 px-4">Telebirr Account</th>
                      <th className="py-3 px-4">Amount</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Reference / Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dashboard.payout_requests.map((payout) => {
                      const meta = getReferralPayoutStatusMeta(payout.status);
                      return (
                        <tr key={payout.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3.5 px-4 text-slate-600">
                            <div>{payout.created_at ? formatDate(payout.created_at) : 'Recent'}</div>
                            {payout.paid_at && (
                              <div className="text-[11px] text-emerald-700 font-medium">
                                Paid {formatDate(payout.paid_at)}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-900">
                              {payout.account_name || 'Telebirr Account'}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {payout.telebirr_phone}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-bold text-slate-900">
                            {payout.amount_etb.toLocaleString()} ETB
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              title={meta.description}
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${TONE_BADGE_CLASSES[meta.tone]}`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-[11px] text-slate-600">
                            {payout.transaction_ref ? (
                              <span className="font-mono font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded">
                                Ref: {payout.transaction_ref}
                              </span>
                            ) : payout.rejection_reason ? (
                              <span className="text-rose-700 font-medium">
                                {payout.rejection_reason}
                              </span>
                            ) : (
                              <span className="text-slate-400">In finance queue</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

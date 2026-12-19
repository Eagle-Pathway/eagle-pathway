'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useToast, useConfirm } from '@/components/ui/Feedback';
import { TableSkeleton } from '@/components/ui/TableSkeleton';
import { getErrorMessage } from '@/utils/errorHandler';
import {
  Gift,
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  ShieldAlert,
  Wallet,
  Search,
  RefreshCw,
  RotateCcw,
  Banknote,
  TrendingUp,
  History,
  Settings2,
  Award,
  MousePointerClick,
  Send,
  X,
  Loader2,
  ShieldCheck,
} from 'lucide-react';

interface UserSummary {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  role: string | null;
}

interface ReferralProgramSettings {
  default_reward_etb: number;
  min_withdrawal_etb: number;
  min_qualifying_payment_etb: number;
  qualify_tutor_listing: boolean;
  qualify_company_listing: boolean;
  qualify_parent_job_post: boolean;
  require_profile_approval_for_tutor: boolean;
  require_profile_approval_for_company: boolean;
  require_admin_reward_approval: boolean;
  payout_method: 'telebirr';
  is_active: boolean;
  updated_at?: string | null;
}

interface ReferralRow {
  id: string;
  referrer_user_id: string;
  referred_user_id: string;
  referral_code: string;
  referred_role: string | null;
  status: string;
  attribution_source: string | null;
  fraud_flag: boolean;
  fraud_reason: string | null;
  qualifying_event_type: string | null;
  qualified_at: string | null;
  created_at: string;
  referrer: UserSummary | null;
  referred_user: UserSummary | null;
  reward?: {
    id: string;
    status: string;
    amount_etb: number;
    fraud_flag: boolean;
  } | null;
}

interface RewardRow {
  id: string;
  referral_id: string;
  referrer_user_id: string;
  referred_user_id: string;
  qualifying_payment_id: string;
  qualifying_event_type: string;
  amount_etb: number;
  status: 'pending' | 'approved' | 'rejected' | 'reversed' | 'paid';
  fraud_flag: boolean;
  fraud_reason: string | null;
  review_notes: string | null;
  reviewed_at: string | null;
  paid_at: string | null;
  created_at: string;
  referrer: UserSummary | null;
  referred_user: UserSummary | null;
  reviewer: UserSummary | null;
  referral_code: string | null;
  referral_status: string | null;
}

interface PayoutRow {
  id: string;
  user_id: string;
  amount_etb: number;
  payout_method: string;
  telebirr_phone: string;
  telebirr_account_name: string;
  status: 'pending' | 'approved' | 'rejected' | 'paid';
  payout_reference: string | null;
  admin_notes: string | null;
  rejection_reason: string | null;
  reviewed_at: string | null;
  paid_at: string | null;
  created_at: string;
  user: UserSummary | null;
  reviewer: UserSummary | null;
  paid_by_user: UserSummary | null;
  server_total_earned_etb: number;
  server_available_balance_etb: number;
}

interface AuditLogRow {
  id: string;
  entity_type: string;
  entity_id: string;
  actor_user_id: string | null;
  action: string;
  previous_status: string | null;
  new_status: string | null;
  amount_etb: number | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  actor: UserSummary | null;
}

interface TopReferrerRow {
  user_id: string;
  user: UserSummary | null;
  referral_code: string | null;
  clicks_count: number;
  total_referrals: number;
  qualified_conversions: number;
  pending_etb: number;
  total_earned_etb: number;
  available_balance_etb: number;
  paid_out_etb: number;
}

interface ReferralAnalytics {
  total_clicks: number;
  active_codes_count: number;
  total_referrals: number;
  registered_referrals: number;
  qualified_conversions: number;
  conversion_rate_pct: number;
  pending_rewards_count: number;
  pending_rewards_etb: number;
  approved_rewards_count: number;
  approved_rewards_etb: number;
  paid_rewards_count: number;
  paid_rewards_etb: number;
  reversed_rewards_count: number;
  reversed_rewards_etb: number;
  rejected_rewards_count: number;
  pending_payouts_count: number;
  pending_payouts_etb: number;
  approved_payouts_count: number;
  approved_payouts_etb: number;
  actionable_payouts_count: number;
  actionable_payouts_etb: number;
  paid_payouts_count: number;
  total_paid_out_etb: number;
  flagged_fraud_count: number;
  by_event: {
    tutor_listing: number;
    company_listing: number;
    job_post_fee: number;
  };
  funnel: {
    clicks: number;
    registered: number;
    qualified: number;
    reward_pending: number;
    reward_approved: number;
    reward_paid: number;
    rejected: number;
    reversed: number;
  };
  top_referrers: TopReferrerRow[];
}

type MainTab = 'rewards' | 'payouts' | 'analytics' | 'audit' | 'rules';
type RewardFilter = 'all' | 'pending' | 'flagged' | 'approved' | 'paid' | 'reversed' | 'rejected';
type PayoutFilter = 'all' | 'pending' | 'approved' | 'paid' | 'rejected';
type AuditEntityFilter = 'all' | 'reward' | 'payout' | 'referral' | 'settings' | 'code';

const EVENT_LABELS: Record<string, string> = {
  tutor_listing: 'Tutor Listing (999 ETB)',
  company_listing: 'Company Listing (999 ETB)',
  job_post_fee: 'Parent Job Post (999 ETB)',
};

const REWARD_BADGE: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  paid: 'bg-blue-50 text-blue-700 border-blue-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  reversed: 'bg-rose-50 text-rose-700 border-rose-200',
};

const PAYOUT_BADGE: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  approved: 'bg-blue-50 text-blue-700 border-blue-200',
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

const REFERRAL_BADGE: Record<string, string> = {
  registered: 'bg-slate-100 text-slate-700 border-slate-200',
  qualified: 'bg-blue-50 text-blue-700 border-blue-200',
  reward_pending: 'bg-amber-50 text-amber-700 border-amber-200',
  reward_approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  reward_paid: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  reversed: 'bg-rose-50 text-rose-700 border-rose-200',
};

function formatEtb(amount: number | null | undefined): string {
  const num = Number(amount) || 0;
  return `${num.toLocaleString('en-US', { maximumFractionDigits: 2 })} ETB`;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (sessionData.session?.access_token) {
    headers['Authorization'] = `Bearer ${sessionData.session.access_token}`;
  }
  return headers;
}

export default function AdminReferralsPage() {
  const toast = useToast();
  const confirm = useConfirm();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [activeTab, setActiveTab] = useState<MainTab>('rewards');
  const [analytics, setAnalytics] = useState<ReferralAnalytics | null>(null);
  const [referrals, setReferrals] = useState<ReferralRow[]>([]);
  const [rewards, setRewards] = useState<RewardRow[]>([]);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [settingsForm, setSettingsForm] = useState<ReferralProgramSettings>({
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
  });

  // Filters & search
  const [rewardFilter, setRewardFilter] = useState<RewardFilter>('all');
  const [rewardSearch, setRewardSearch] = useState('');

  const [payoutFilter, setPayoutFilter] = useState<PayoutFilter>('all');
  const [payoutSearch, setPayoutSearch] = useState('');

  const [referralFilter, setReferralFilter] = useState<string>('all');
  const [referralEventFilter, setReferralEventFilter] = useState<string>('all');
  const [referralSearch, setReferralSearch] = useState('');

  const [auditEntityFilter, setAuditEntityFilter] = useState<AuditEntityFilter>('all');
  const [auditSearch, setAuditSearch] = useState('');

  // Action modals & busy states
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rewardModal, setRewardModal] = useState<{
    reward: RewardRow;
    action: 'reject' | 'reverse';
  } | null>(null);
  const [rewardModalNotes, setRewardModalNotes] = useState('');

  const [payoutModal, setPayoutModal] = useState<{
    payout: PayoutRow;
    action: 'reject' | 'mark_paid';
  } | null>(null);
  const [payoutRefInput, setPayoutRefInput] = useState('');
  const [payoutNotesInput, setPayoutNotesInput] = useState('');

  const [savingSettings, setSavingSettings] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/admin/referrals', {
          method: 'GET',
          headers,
          cache: 'no-store',
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || 'Unable to load referral data.');
        }

        if (json.settings) {
          setSettingsForm({
            default_reward_etb: Number(json.settings.default_reward_etb ?? 100),
            min_withdrawal_etb: Number(json.settings.min_withdrawal_etb ?? 100),
            min_qualifying_payment_etb: Number(json.settings.min_qualifying_payment_etb ?? 999),
            qualify_tutor_listing: Boolean(json.settings.qualify_tutor_listing),
            qualify_company_listing: Boolean(json.settings.qualify_company_listing),
            qualify_parent_job_post: Boolean(json.settings.qualify_parent_job_post),
            require_profile_approval_for_tutor: Boolean(json.settings.require_profile_approval_for_tutor),
            require_profile_approval_for_company: Boolean(json.settings.require_profile_approval_for_company),
            require_admin_reward_approval: Boolean(json.settings.require_admin_reward_approval),
            payout_method: 'telebirr',
            is_active: Boolean(json.settings.is_active),
            updated_at: json.settings.updated_at || null,
          });
        }

        setAnalytics(json.analytics || null);
        setReferrals(json.referrals || []);
        setRewards(json.rewards || []);
        setPayouts(json.payoutRequests || []);
        setAuditLogs(json.auditLogs || []);
      } catch (err) {
        toast('error', getErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // Reward Actions
  const handleApproveReward = async (rw: RewardRow) => {
    const ok = await confirm({
      title: 'Approve Referral Reward?',
      message: `Credit ${formatEtb(rw.amount_etb)} to ${
        rw.referrer?.full_name || 'this referrer'
      } for referring ${rw.referred_user?.full_name || 'a user'}?${
        rw.fraud_flag ? ' Note: This entry has a fraud flag — verify carefully before approving.' : ''
      }`,
      confirmLabel: 'Approve Reward',
    });
    if (!ok) return;

    setBusyId(rw.id);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/referrals/rewards', {
        method: 'POST',
        headers,
        body: JSON.stringify({ rewardId: rw.id, action: 'approve' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Could not approve reward.');

      toast(
        json?.outcome === 'already_approved' ? 'info' : 'success',
        json?.outcome === 'already_approved'
          ? 'This referral reward was already approved.'
          : 'Referral reward approved and credited to the referrer wallet.'
      );
      window.dispatchEvent(new Event('referral_count_updated'));
      await loadData(true);
    } catch (err) {
      toast('error', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitRewardModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rewardModal) return;
    const cleanNotes = rewardModalNotes.trim();
    if (!cleanNotes) {
      toast('error', 'Please enter a clear reason before submitting.');
      return;
    }

    setBusyId(rewardModal.reward.id);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/referrals/rewards', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          rewardId: rewardModal.reward.id,
          action: rewardModal.action,
          notes: cleanNotes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Could not update referral reward.');

      toast(
        'success',
        rewardModal.action === 'reject'
          ? 'Referral reward rejected and logged.'
          : 'Referral reward reversed and audit trail recorded.'
      );
      setRewardModal(null);
      setRewardModalNotes('');
      window.dispatchEvent(new Event('referral_count_updated'));
      await loadData(true);
    } catch (err) {
      toast('error', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  // Payout Actions
  const handleApprovePayout = async (p: PayoutRow) => {
    const ok = await confirm({
      title: 'Approve Telebirr Payout Request?',
      message: `Approve ${formatEtb(p.amount_etb)} withdrawal for ${
        p.telebirr_account_name
      } (${p.telebirr_phone})? You can mark it paid once the Telebirr transfer is completed.`,
      confirmLabel: 'Approve Request',
    });
    if (!ok) return;

    setBusyId(p.id);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/referrals/payouts', {
        method: 'POST',
        headers,
        body: JSON.stringify({ payoutId: p.id, action: 'approve' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Could not approve payout request.');

      toast(
        json?.outcome === 'already_approved' ? 'info' : 'success',
        json?.outcome === 'already_approved'
          ? 'This payout request is already approved.'
          : 'Payout request approved and queued for Telebirr transfer.'
      );
      window.dispatchEvent(new Event('referral_count_updated'));
      await loadData(true);
    } catch (err) {
      toast('error', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitPayoutModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoutModal) return;

    const cleanNotes = payoutNotesInput.trim();
    const cleanRef = payoutRefInput.trim();

    if (payoutModal.action === 'reject' && !cleanNotes) {
      toast('error', 'Please enter a rejection reason.');
      return;
    }

    if (payoutModal.action === 'mark_paid' && !cleanRef) {
      toast('error', 'Please enter the Telebirr transaction reference.');
      return;
    }

    setBusyId(payoutModal.payout.id);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/referrals/payouts', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          payoutId: payoutModal.payout.id,
          action: payoutModal.action,
          payoutReference: payoutModal.action === 'mark_paid' ? cleanRef : undefined,
          notes: cleanNotes || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Could not process payout request.');

      toast(
        'success',
        payoutModal.action === 'mark_paid'
          ? 'Telebirr payout marked as paid and user notified.'
          : 'Payout request declined; funds remain in the referrer balance.'
      );
      setPayoutModal(null);
      setPayoutRefInput('');
      setPayoutNotesInput('');
      window.dispatchEvent(new Event('referral_count_updated'));
      await loadData(true);
    } catch (err) {
      toast('error', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  // Program Settings Submit
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!Number.isFinite(settingsForm.default_reward_etb) || settingsForm.default_reward_etb < 0) {
      toast('error', 'Default reward must be 0 ETB or greater.');
      return;
    }
    if (!Number.isFinite(settingsForm.min_withdrawal_etb) || settingsForm.min_withdrawal_etb < 1) {
      toast('error', 'Minimum Telebirr withdrawal must be at least 1 ETB.');
      return;
    }
    if (!Number.isFinite(settingsForm.min_qualifying_payment_etb) || settingsForm.min_qualifying_payment_etb < 1) {
      toast('error', 'Minimum qualifying payment must be at least 1 ETB.');
      return;
    }

    setSavingSettings(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/referrals/settings', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          default_reward_etb: Number(settingsForm.default_reward_etb),
          min_withdrawal_etb: Number(settingsForm.min_withdrawal_etb),
          min_qualifying_payment_etb: Number(settingsForm.min_qualifying_payment_etb),
          qualify_tutor_listing: settingsForm.qualify_tutor_listing,
          qualify_company_listing: settingsForm.qualify_company_listing,
          qualify_parent_job_post: settingsForm.qualify_parent_job_post,
          require_profile_approval_for_tutor: settingsForm.require_profile_approval_for_tutor,
          require_profile_approval_for_company: settingsForm.require_profile_approval_for_company,
          require_admin_reward_approval: settingsForm.require_admin_reward_approval,
          is_active: settingsForm.is_active,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to update program rules.');

      toast('success', 'Referral program rules updated and logged.');
      await loadData(true);
    } catch (err) {
      toast('error', getErrorMessage(err));
    } finally {
      setSavingSettings(false);
    }
  };

  // Filtered datasets
  const rewardCounts = useMemo(() => {
    return {
      all: rewards.length,
      pending: rewards.filter((r) => r.status === 'pending').length,
      flagged: rewards.filter((r) => r.fraud_flag).length,
      approved: rewards.filter((r) => r.status === 'approved').length,
      paid: rewards.filter((r) => r.status === 'paid').length,
      reversed: rewards.filter((r) => r.status === 'reversed').length,
      rejected: rewards.filter((r) => r.status === 'rejected').length,
    };
  }, [rewards]);

  const filteredRewards = useMemo(() => {
    const q = rewardSearch.trim().toLowerCase();
    return rewards.filter((rw) => {
      const matchesStatus =
        rewardFilter === 'all' ||
        (rewardFilter === 'flagged' ? rw.fraud_flag : rw.status === rewardFilter);
      if (!matchesStatus) return false;
      if (!q) return true;
      return (
        (rw.referrer?.full_name || '').toLowerCase().includes(q) ||
        (rw.referrer?.email || '').toLowerCase().includes(q) ||
        (rw.referrer?.phone || '').toLowerCase().includes(q) ||
        (rw.referred_user?.full_name || '').toLowerCase().includes(q) ||
        (rw.referred_user?.email || '').toLowerCase().includes(q) ||
        (rw.referral_code || '').toLowerCase().includes(q) ||
        (rw.qualifying_event_type || '').toLowerCase().includes(q)
      );
    });
  }, [rewards, rewardFilter, rewardSearch]);

  const payoutCounts = useMemo(() => {
    return {
      all: payouts.length,
      pending: payouts.filter((p) => p.status === 'pending').length,
      approved: payouts.filter((p) => p.status === 'approved').length,
      paid: payouts.filter((p) => p.status === 'paid').length,
      rejected: payouts.filter((p) => p.status === 'rejected').length,
    };
  }, [payouts]);

  const filteredPayouts = useMemo(() => {
    const q = payoutSearch.trim().toLowerCase();
    return payouts.filter((p) => {
      if (payoutFilter !== 'all' && p.status !== payoutFilter) return false;
      if (!q) return true;
      return (
        (p.user?.full_name || '').toLowerCase().includes(q) ||
        (p.user?.email || '').toLowerCase().includes(q) ||
        p.telebirr_phone.toLowerCase().includes(q) ||
        p.telebirr_account_name.toLowerCase().includes(q) ||
        (p.payout_reference || '').toLowerCase().includes(q)
      );
    });
  }, [payouts, payoutFilter, payoutSearch]);

  const filteredReferrals = useMemo(() => {
    const q = referralSearch.trim().toLowerCase();
    return referrals.filter((r) => {
      if (referralFilter === 'flagged' && !r.fraud_flag) return false;
      else if (referralFilter !== 'all' && referralFilter !== 'flagged' && r.status !== referralFilter) {
        return false;
      }
      if (referralEventFilter !== 'all' && r.qualifying_event_type !== referralEventFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (r.referrer?.full_name || '').toLowerCase().includes(q) ||
        (r.referrer?.email || '').toLowerCase().includes(q) ||
        (r.referred_user?.full_name || '').toLowerCase().includes(q) ||
        (r.referred_user?.email || '').toLowerCase().includes(q) ||
        (r.referred_user?.phone || '').toLowerCase().includes(q) ||
        r.referral_code.toLowerCase().includes(q)
      );
    });
  }, [referrals, referralFilter, referralEventFilter, referralSearch]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditEntityFilter !== 'all' && log.entity_type !== auditEntityFilter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.entity_type.toLowerCase().includes(q) ||
        log.entity_id.toLowerCase().includes(q) ||
        (log.reason || '').toLowerCase().includes(q) ||
        (log.actor?.full_name || '').toLowerCase().includes(q) ||
        (log.actor?.email || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditEntityFilter, auditSearch]);

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center">
              <Gift className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Referral Growth Engine
              </h1>
              <p className="text-sm text-slate-500">
                Approve rewards, process Telebirr payouts, inspect anti-abuse alerts, and govern program rules.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              settingsForm.is_active
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                settingsForm.is_active ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            />
            {settingsForm.is_active ? 'Program Active' : 'Program Paused'}
          </span>

          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 shadow-xs transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Overview KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Referrals & Clicks
            </span>
            <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <MousePointerClick className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="text-2xl font-bold text-slate-900">
              {loading ? '—' : analytics?.total_referrals ?? 0}
            </span>
            <span className="text-xs font-medium text-slate-500">
              signups · {analytics?.total_clicks ?? 0} clicks
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            {analytics?.active_codes_count ?? 0} active referral codes issued
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Qualified Conversions
            </span>
            <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="text-2xl font-bold text-slate-900">
              {loading ? '—' : analytics?.qualified_conversions ?? 0}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
              {analytics?.conversion_rate_pct ?? 0}% conv.
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            Tutors {analytics?.by_event.tutor_listing ?? 0} · Companies {analytics?.by_event.company_listing ?? 0} · Jobs {analytics?.by_event.job_post_fee ?? 0}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Pending Reward Approvals
            </span>
            <div className="h-8 w-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="text-2xl font-bold text-slate-900">
              {loading ? '—' : analytics?.pending_rewards_count ?? 0}
            </span>
            <span className="text-xs font-semibold text-amber-700">
              {formatEtb(analytics?.pending_rewards_etb)}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            Approved wallet credit: {formatEtb(analytics?.approved_rewards_etb)}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Pending Telebirr Payouts
            </span>
            <div className="h-8 w-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="text-2xl font-bold text-slate-900">
              {loading ? '—' : analytics?.actionable_payouts_count ?? 0}
            </span>
            <span className="text-xs font-semibold text-indigo-700">
              {formatEtb(analytics?.actionable_payouts_etb)}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            {analytics?.pending_payouts_count ?? 0} pending review · {analytics?.approved_payouts_count ?? 0} awaiting transfer
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Paid Out (ETB)
            </span>
            <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <Banknote className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="text-2xl font-bold text-slate-900">
              {loading ? '—' : formatEtb(analytics?.total_paid_out_etb)}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            {analytics?.paid_payouts_count ?? 0} completed Telebirr transfers
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveTab('rewards');
            setRewardFilter('flagged');
          }}
          className={`text-left rounded-xl border shadow-xs p-5 transition-colors ${
            (analytics?.flagged_fraud_count ?? 0) > 0
              ? 'bg-rose-50/50 border-rose-200 hover:bg-rose-50'
              : 'bg-white border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Flagged / Fraud Alerts
            </span>
            <div
              className={`h-8 w-8 rounded-lg flex items-center justify-center ${
                (analytics?.flagged_fraud_count ?? 0) > 0
                  ? 'bg-rose-100 text-rose-600'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              <ShieldAlert className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span
              className={`text-2xl font-bold ${
                (analytics?.flagged_fraud_count ?? 0) > 0 ? 'text-rose-700' : 'text-slate-900'
              }`}
            >
              {loading ? '—' : analytics?.flagged_fraud_count ?? 0}
            </span>
            {(analytics?.flagged_fraud_count ?? 0) > 0 && (
              <span className="text-xs font-semibold text-rose-600">
                Click to inspect
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            Duplicate phone, receipt hash, or post-payout refund flags
          </p>
        </button>
      </div>

      {/* Segmented Navigation Tabs */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs p-1.5 flex flex-wrap gap-1">
        {(
          [
            {
              id: 'rewards',
              label: 'Reward Approvals',
              icon: CheckCircle2,
              badge: analytics?.pending_rewards_count || 0,
            },
            {
              id: 'payouts',
              label: 'Payout Requests',
              icon: Wallet,
              badge: analytics?.actionable_payouts_count || 0,
            },
            {
              id: 'analytics',
              label: 'Referrals & Analytics',
              icon: Users,
              badge: 0,
            },
            {
              id: 'audit',
              label: 'Audit Logs',
              icon: History,
              badge: 0,
            },
            {
              id: 'rules',
              label: 'Program Rules',
              icon: Settings2,
              badge: 0,
            },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
                isActive
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
              {t.badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: REWARD APPROVALS */}
      {activeTab === 'rewards' && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'All', count: rewardCounts.all },
                  { id: 'pending', label: 'Pending', count: rewardCounts.pending },
                  { id: 'flagged', label: 'Flagged', count: rewardCounts.flagged },
                  { id: 'approved', label: 'Approved', count: rewardCounts.approved },
                  { id: 'paid', label: 'Paid', count: rewardCounts.paid },
                  { id: 'reversed', label: 'Reversed', count: rewardCounts.reversed },
                  { id: 'rejected', label: 'Rejected', count: rewardCounts.rejected },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setRewardFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    rewardFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {f.label} ({f.count})
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={rewardSearch}
                onChange={(e) => setRewardSearch(e.target.value)}
                placeholder="Search referrer, referred, code..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200/80">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Referrer
                  </th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Referred Account
                  </th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Qualifying Event
                  </th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Amount
                  </th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Status & Fraud Check
                  </th>
                  <th className="px-5 py-3 text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 bg-white">
                {loading ? (
                  <TableSkeleton cols={6} rows={5} avatarCol={false} />
                ) : filteredRewards.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-sm text-slate-500">
                      No referral rewards match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredRewards.map((rw) => {
                    const isBusy = busyId === rw.id;
                    return (
                      <tr key={rw.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="px-5 py-4 align-top">
                          <div className="text-xs font-semibold text-slate-900">
                            {rw.referrer?.full_name || 'Unknown User'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {rw.referrer?.email || rw.referrer?.phone || rw.referrer_user_id}
                          </div>
                          {rw.referral_code && (
                            <span className="mt-1 inline-block px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-mono font-semibold text-slate-700">
                              {rw.referral_code}
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top">
                          <div className="text-xs font-semibold text-slate-900">
                            {rw.referred_user?.full_name || 'Unknown User'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {rw.referred_user?.email || rw.referred_user?.phone || rw.referred_user_id}
                          </div>
                          {rw.referred_user?.role && (
                            <span className="mt-1 inline-block px-1.5 py-0.5 rounded bg-blue-50 text-[10px] font-semibold text-blue-700 uppercase">
                              {rw.referred_user.role}
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top">
                          <div className="text-xs font-medium text-slate-800">
                            {EVENT_LABELS[rw.qualifying_event_type] || rw.qualifying_event_type}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {formatDateTime(rw.created_at)}
                          </div>
                        </td>

                        <td className="px-5 py-4 align-top whitespace-nowrap">
                          <span className="text-sm font-bold text-slate-900">
                            {formatEtb(rw.amount_etb)}
                          </span>
                        </td>

                        <td className="px-5 py-4 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border capitalize ${
                                REWARD_BADGE[rw.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {rw.status}
                            </span>
                            {rw.fraud_flag && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800 border border-rose-200">
                                <AlertTriangle className="h-3 w-3" />
                                Flagged
                              </span>
                            )}
                          </div>
                          {rw.fraud_reason && (
                            <p className="mt-1 text-[11px] text-rose-700 font-medium max-w-xs">
                              {rw.fraud_reason}
                            </p>
                          )}
                          {rw.review_notes && (
                            <p className="mt-1 text-[11px] text-slate-500 max-w-xs">
                              Note: {rw.review_notes}
                            </p>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {rw.status === 'pending' && (
                              <>
                                <button
                                  onClick={() => handleApproveReward(rw)}
                                  disabled={isBusy}
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1"
                                >
                                  {isBusy ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="h-3 w-3" />
                                  )}
                                  Approve
                                </button>
                                <button
                                  onClick={() => {
                                    setRewardModal({ reward: rw, action: 'reject' });
                                    setRewardModalNotes('');
                                  }}
                                  disabled={isBusy}
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 disabled:opacity-50 inline-flex items-center gap-1"
                                >
                                  <XCircle className="h-3 w-3" />
                                  Reject
                                </button>
                              </>
                            )}
                            {(rw.status === 'pending' || rw.status === 'approved') && (
                              <button
                                onClick={() => {
                                  setRewardModal({ reward: rw, action: 'reverse' });
                                  setRewardModalNotes('');
                                }}
                                disabled={isBusy}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-50 inline-flex items-center gap-1"
                                title="Reverse reward with immutable audit reason"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Reverse
                              </button>
                            )}
                            {(rw.status === 'paid' || rw.status === 'rejected' || rw.status === 'reversed') && (
                              <span className="text-[11px] text-slate-400">
                                {rw.paid_at
                                  ? `Paid ${formatDateTime(rw.paid_at)}`
                                  : rw.reviewed_at
                                  ? formatDateTime(rw.reviewed_at)
                                  : 'Finalized'}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: PAYOUT REQUESTS */}
      {activeTab === 'payouts' && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'All', count: payoutCounts.all },
                  { id: 'pending', label: 'Pending', count: payoutCounts.pending },
                  { id: 'approved', label: 'Approved', count: payoutCounts.approved },
                  { id: 'paid', label: 'Paid', count: payoutCounts.paid },
                  { id: 'rejected', label: 'Rejected', count: payoutCounts.rejected },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setPayoutFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    payoutFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {f.label} ({f.count})
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={payoutSearch}
                onChange={(e) => setPayoutSearch(e.target.value)}
                placeholder="Search Telebirr phone, name, ref..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200/80">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Referrer & Server Balance
                  </th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Telebirr Destination
                  </th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Requested Amount
                  </th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Status & Reference
                  </th>
                  <th className="px-5 py-3 text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 bg-white">
                {loading ? (
                  <TableSkeleton cols={5} rows={5} avatarCol={false} />
                ) : filteredPayouts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-sm text-slate-500">
                      No Telebirr payout requests match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredPayouts.map((p) => {
                    const isBusy = busyId === p.id;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="px-5 py-4 align-top">
                          <div className="text-xs font-semibold text-slate-900">
                            {p.user?.full_name || 'Unknown User'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {p.user?.email || p.user?.phone || p.user_id}
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500">
                            Earned: <span className="font-semibold text-slate-700">{formatEtb(p.server_total_earned_etb)}</span> · Remaining:{' '}
                            <span className="font-semibold text-emerald-700">{formatEtb(p.server_available_balance_etb)}</span>
                          </div>
                        </td>

                        <td className="px-5 py-4 align-top">
                          <div className="text-xs font-semibold text-slate-900">
                            {p.telebirr_account_name}
                          </div>
                          <div className="text-xs font-mono text-slate-600 mt-0.5">
                            {p.telebirr_phone}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Requested {formatDateTime(p.created_at)}
                          </div>
                        </td>

                        <td className="px-5 py-4 align-top whitespace-nowrap">
                          <span className="text-sm font-bold text-slate-900">
                            {formatEtb(p.amount_etb)}
                          </span>
                        </td>

                        <td className="px-5 py-4 align-top">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border capitalize ${
                              PAYOUT_BADGE[p.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {p.status}
                          </span>
                          {p.payout_reference && (
                            <div className="mt-1 text-[11px] font-mono text-emerald-700 font-semibold">
                              Ref: {p.payout_reference}
                            </div>
                          )}
                          {p.rejection_reason && (
                            <div className="mt-1 text-[11px] text-rose-700 max-w-xs">
                              {p.rejection_reason}
                            </div>
                          )}
                          {p.admin_notes && !p.rejection_reason && (
                            <div className="mt-1 text-[11px] text-slate-500 max-w-xs">
                              Note: {p.admin_notes}
                            </div>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {p.status === 'pending' && (
                              <button
                                onClick={() => handleApprovePayout(p)}
                                disabled={isBusy}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Approve
                              </button>
                            )}
                            {(p.status === 'pending' || p.status === 'approved') && (
                              <>
                                <button
                                  onClick={() => {
                                    setPayoutModal({ payout: p, action: 'mark_paid' });
                                    setPayoutRefInput('');
                                    setPayoutNotesInput('');
                                  }}
                                  disabled={isBusy}
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1"
                                >
                                  <Send className="h-3 w-3" />
                                  Mark Paid
                                </button>
                                <button
                                  onClick={() => {
                                    setPayoutModal({ payout: p, action: 'reject' });
                                    setPayoutRefInput('');
                                    setPayoutNotesInput('');
                                  }}
                                  disabled={isBusy}
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 disabled:opacity-50 inline-flex items-center gap-1"
                                >
                                  <XCircle className="h-3 w-3" />
                                  Reject
                                </button>
                              </>
                            )}
                            {(p.status === 'paid' || p.status === 'rejected') && (
                              <span className="text-[11px] text-slate-400">
                                {p.paid_at
                                  ? `Paid ${formatDateTime(p.paid_at)}`
                                  : p.reviewed_at
                                  ? formatDateTime(p.reviewed_at)
                                  : 'Completed'}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: REFERRALS & ANALYTICS */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          {/* Funnel & Event Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs p-5">
              <h3 className="text-sm font-bold text-slate-900">Conversion Funnel Breakdown</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                End-to-end referral attribution and reward progression
              </p>
              <div className="mt-4 space-y-2.5">
                {[
                  { label: 'Referral Link Clicks', val: analytics?.funnel.clicks ?? 0, tone: 'bg-slate-600' },
                  { label: 'Signed Up (Registered)', val: analytics?.total_referrals ?? 0, tone: 'bg-blue-600' },
                  { label: 'Qualified Conversions', val: analytics?.qualified_conversions ?? 0, tone: 'bg-indigo-600' },
                  { label: 'Reward Pending Review', val: analytics?.funnel.reward_pending ?? 0, tone: 'bg-amber-500' },
                  { label: 'Reward Approved', val: analytics?.funnel.reward_approved ?? 0, tone: 'bg-emerald-500' },
                  { label: 'Reward Paid Out', val: analytics?.funnel.reward_paid ?? 0, tone: 'bg-emerald-700' },
                ].map((step) => {
                  const base = Math.max(1, analytics?.total_referrals || analytics?.funnel.clicks || 1);
                  const pct = Math.min(100, Math.round((step.val / base) * 100));
                  return (
                    <div key={step.label}>
                      <div className="flex justify-between text-xs font-medium text-slate-700 mb-1">
                        <span>{step.label}</span>
                        <span className="font-bold text-slate-900">{step.val}</span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className={`h-full ${step.tone} rounded-full`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
                <div className="pt-2 flex items-center justify-between text-xs text-slate-500 border-t border-slate-100">
                  <span>Rejected: {analytics?.funnel.rejected ?? 0}</span>
                  <span>Reversed: {analytics?.funnel.reversed ?? 0}</span>
                </div>
              </div>
            </div>

            {/* Top Referrers */}
            <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs p-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Top Referrers</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ranked by qualified conversions and server-verified earnings
                  </p>
                </div>
                <Award className="h-4 w-4 text-amber-500" />
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500 uppercase">
                      <th className="py-2 text-left font-semibold">Referrer</th>
                      <th className="py-2 text-right font-semibold">Signups</th>
                      <th className="py-2 text-right font-semibold">Qualified</th>
                      <th className="py-2 text-right font-semibold">Earned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(analytics?.top_referrers || []).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-slate-400">
                          No referral attributions recorded yet.
                        </td>
                      </tr>
                    ) : (
                      (analytics?.top_referrers || []).map((tr, idx) => (
                        <tr key={tr.user_id}>
                          <td className="py-2.5 pr-2">
                            <div className="font-semibold text-slate-900">
                              #{idx + 1} {tr.user?.full_name || 'Eagle User'}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {tr.referral_code || '—'} · {tr.clicks_count} clicks
                            </div>
                          </td>
                          <td className="py-2.5 text-right font-medium text-slate-700">
                            {tr.total_referrals}
                          </td>
                          <td className="py-2.5 text-right font-bold text-emerald-700">
                            {tr.qualified_conversions}
                          </td>
                          <td className="py-2.5 text-right font-semibold text-slate-900">
                            {formatEtb(tr.total_earned_etb)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Searchable Referrals Inspector */}
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={referralFilter}
                  onChange={(e) => setReferralFilter(e.target.value)}
                  className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  <option value="flagged">Flagged Only</option>
                  <option value="registered">Registered</option>
                  <option value="qualified">Qualified</option>
                  <option value="reward_pending">Reward Pending</option>
                  <option value="reward_approved">Reward Approved</option>
                  <option value="reward_paid">Reward Paid</option>
                  <option value="rejected">Rejected</option>
                  <option value="reversed">Reversed</option>
                </select>

                <select
                  value={referralEventFilter}
                  onChange={(e) => setReferralEventFilter(e.target.value)}
                  className="px-3 py-2 text-xs font-semibold border border-slate-200 rounded-lg bg-white text-slate-700"
                >
                  <option value="all">All Events</option>
                  <option value="tutor_listing">Tutor Listing</option>
                  <option value="company_listing">Company Listing</option>
                  <option value="job_post_fee">Parent Job Post</option>
                </select>
              </div>

              <div className="relative w-full lg:w-72">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={referralSearch}
                  onChange={(e) => setReferralSearch(e.target.value)}
                  placeholder="Search referrer, referred, phone, code..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200/80">
                <thead className="bg-slate-50/70">
                  <tr>
                    <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Referrer
                    </th>
                    <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Referred User
                    </th>
                    <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Code & Source
                    </th>
                    <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Qualifying Event
                    </th>
                    <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Status & Fraud Flags
                    </th>
                    <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Timeline
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 bg-white">
                  {loading ? (
                    <TableSkeleton cols={6} rows={5} avatarCol={false} />
                  ) : filteredReferrals.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-sm text-slate-500">
                        No referrals match your filters.
                      </td>
                    </tr>
                  ) : (
                    filteredReferrals.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-4 align-top">
                          <div className="text-xs font-semibold text-slate-900">
                            {r.referrer?.full_name || 'Unknown'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {r.referrer?.email || r.referrer?.phone || r.referrer_user_id}
                          </div>
                          {r.referrer?.role && (
                            <span className="mt-1 inline-block text-[10px] font-semibold uppercase text-slate-500">
                              {r.referrer.role}
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top">
                          <div className="text-xs font-semibold text-slate-900">
                            {r.referred_user?.full_name || 'Unknown'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {r.referred_user?.email || r.referred_user?.phone || r.referred_user_id}
                          </div>
                          <span className="mt-1 inline-block px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold uppercase text-slate-700">
                            {r.referred_user?.role || r.referred_role || 'student'}
                          </span>
                        </td>

                        <td className="px-5 py-4 align-top">
                          <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-xs font-mono font-semibold text-slate-800">
                            {r.referral_code}
                          </span>
                          <div className="text-[11px] text-slate-400 mt-1">
                            {r.attribution_source || 'signup_metadata'}
                          </div>
                        </td>

                        <td className="px-5 py-4 align-top">
                          <div className="text-xs text-slate-800 font-medium">
                            {r.qualifying_event_type
                              ? EVENT_LABELS[r.qualifying_event_type] || r.qualifying_event_type
                              : 'Awaiting qualification'}
                          </div>
                          {r.reward && (
                            <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                              Reward: {formatEtb(r.reward.amount_etb)} ({r.reward.status})
                            </div>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top">
                          <div className="flex flex-wrap gap-1.5">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                REFERRAL_BADGE[r.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {r.status.replace('_', ' ')}
                            </span>
                            {r.fraud_flag && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800 border border-rose-200">
                                <AlertTriangle className="h-3 w-3" />
                                Fraud Alert
                              </span>
                            )}
                          </div>
                          {r.fraud_reason && (
                            <p className="mt-1 text-[11px] text-rose-700 max-w-xs">
                              {r.fraud_reason}
                            </p>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top text-[11px] text-slate-500 whitespace-nowrap">
                          <div>Joined: {formatDateTime(r.created_at)}</div>
                          {r.qualified_at && (
                            <div className="text-emerald-700 mt-0.5">
                              Qualified: {formatDateTime(r.qualified_at)}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: AUDIT LOGS */}
      {activeTab === 'audit' && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Entities' },
                  { id: 'reward', label: 'Rewards' },
                  { id: 'payout', label: 'Payouts' },
                  { id: 'referral', label: 'Referrals' },
                  { id: 'settings', label: 'Settings' },
                  { id: 'code', label: 'Codes' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setAuditEntityFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    auditEntityFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Search action, actor, reason, ID..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200/80">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Timestamp
                  </th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Entity & Action
                  </th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Actor
                  </th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Transition & Amount
                  </th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Reason / Notes
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 bg-white">
                {loading ? (
                  <TableSkeleton cols={5} rows={5} avatarCol={false} />
                ) : filteredAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-sm text-slate-500">
                      No immutable audit log entries match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredAuditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3.5 text-[11px] text-slate-500 whitespace-nowrap align-top">
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="px-5 py-3.5 align-top">
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-bold uppercase text-slate-700">
                            {log.entity_type}
                          </span>
                          <span className="text-xs font-semibold text-slate-900">
                            {log.action.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                          {log.entity_id}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 align-top">
                        <div className="text-xs font-medium text-slate-800">
                          {log.actor?.full_name || 'System'}
                        </div>
                        {log.actor?.email && (
                          <div className="text-[11px] text-slate-400">{log.actor.email}</div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 align-top whitespace-nowrap">
                        <div className="text-xs text-slate-700 font-medium">
                          {log.previous_status ? `${log.previous_status} → ` : ''}
                          <span className="font-semibold text-slate-900">
                            {log.new_status || '—'}
                          </span>
                        </div>
                        {log.amount_etb !== null && (
                          <div className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                            {formatEtb(log.amount_etb)}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 align-top text-xs text-slate-600 max-w-sm">
                        {log.reason || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: PROGRAM RULES */}
      {activeTab === 'rules' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white rounded-xl border border-slate-200/80 shadow-xs p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200/80">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Referral Program Governance & Reward Rules
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                All updates are enforced server-side via PostgreSQL triggers and recorded in the immutable audit log.
              </p>
            </div>

            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50">
              <input
                type="checkbox"
                checked={settingsForm.is_active}
                onChange={(e) =>
                  setSettingsForm((prev) => ({ ...prev, is_active: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              <span className="text-xs font-bold text-slate-800">
                Referral Program Active
              </span>
            </label>
          </div>

          {/* Numeric Thresholds */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Default Reward Amount (ETB)
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={settingsForm.default_reward_etb}
                onChange={(e) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    default_reward_etb: Number(e.target.value),
                  }))
                }
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Standard reward credited per qualified referral (default: 100 ETB).
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Minimum Telebirr Withdrawal (ETB)
              </label>
              <input
                type="number"
                min={1}
                step={1}
                value={settingsForm.min_withdrawal_etb}
                onChange={(e) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    min_withdrawal_etb: Number(e.target.value),
                  }))
                }
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Minimum available wallet balance required to request Telebirr payout.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Minimum Qualifying Payment (ETB)
              </label>
              <input
                type="number"
                min={1}
                step={1}
                value={settingsForm.min_qualifying_payment_etb}
                onChange={(e) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    min_qualifying_payment_etb: Number(e.target.value),
                  }))
                }
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Verified fee threshold required to qualify (default: 999 ETB).
              </p>
            </div>
          </div>

          {/* Qualification Channels */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Qualifying Account Types
              </h4>
              {[
                {
                  key: 'qualify_tutor_listing' as const,
                  title: 'Qualify Tutor Listing Fee',
                  desc: 'Reward referrer when an invited tutor pays the 999 ETB listing fee.',
                },
                {
                  key: 'qualify_company_listing' as const,
                  title: 'Qualify Company Listing Fee',
                  desc: 'Reward referrer when an invited company pays the 999 ETB registration fee.',
                },
                {
                  key: 'qualify_parent_job_post' as const,
                  title: 'Qualify Parent Job Post Fee',
                  desc: 'Reward referrer when an invited parent pays the 999 ETB job posting fee.',
                },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200/80 hover:bg-slate-50/70 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={settingsForm[item.key]}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
                  />
                  <div>
                    <div className="text-xs font-semibold text-slate-900">{item.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{item.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Verification & Anti-Abuse Gates
              </h4>
              {[
                {
                  key: 'require_profile_approval_for_tutor' as const,
                  title: 'Require Tutor Profile Approval',
                  desc: 'Wait until the tutor profile is verified alongside the paid 999 ETB fee.',
                },
                {
                  key: 'require_profile_approval_for_company' as const,
                  title: 'Require Company Profile Approval',
                  desc: 'Wait until the company profile is approved alongside the paid 999 ETB fee.',
                },
                {
                  key: 'require_admin_reward_approval' as const,
                  title: 'Require Admin Reward Approval',
                  desc: 'Hold newly earned rewards in Pending status until reviewed by an administrator.',
                },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200/80 hover:bg-slate-50/70 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={settingsForm[item.key]}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
                  />
                  <div>
                    <div className="text-xs font-semibold text-slate-900">{item.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{item.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200/80">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>
                Payout channel locked to <strong>Telebirr</strong>
                {settingsForm.updated_at
                  ? ` · Last updated ${formatDateTime(settingsForm.updated_at)}`
                  : ''}
              </span>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              {savingSettings && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Program Rules
            </button>
          </div>
        </form>
      )}

      {/* REWARD REJECT / REVERSE MODAL */}
      {rewardModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setRewardModal(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-900">
                {rewardModal.action === 'reject'
                  ? 'Reject Referral Reward'
                  : 'Reverse Referral Reward'}
              </h3>
              <button
                onClick={() => setRewardModal(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed mb-4">
              {rewardModal.action === 'reject'
                ? `Rejecting this ${formatEtb(rewardModal.reward.amount_etb)} pending reward prevents it from being credited to ${
                    rewardModal.reward.referrer?.full_name || 'the referrer'
                  }.`
                : `Reversing this ${formatEtb(rewardModal.reward.amount_etb)} reward preserves the immutable financial ledger and automatically cancels any uncommitted payout requests if the balance drops below committed payouts.`}
            </p>

            <form onSubmit={handleSubmitRewardModal} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Required Reason <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={rewardModalNotes}
                  onChange={(e) => setRewardModalNotes(e.target.value)}
                  placeholder="Enter the reason for the audit log..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRewardModal(null)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === rewardModal.reward.id}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  {busyId === rewardModal.reward.id && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {rewardModal.action === 'reject' ? 'Confirm Rejection' : 'Confirm Reversal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PAYOUT MARK PAID / REJECT MODAL */}
      {payoutModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setPayoutModal(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-900">
                {payoutModal.action === 'mark_paid'
                  ? 'Confirm Telebirr Payout Sent'
                  : 'Decline Telebirr Payout Request'}
              </h3>
              <button
                onClick={() => setPayoutModal(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
              <div className="font-semibold text-slate-900">
                {payoutModal.payout.telebirr_account_name} · {payoutModal.payout.telebirr_phone}
              </div>
              <div className="text-slate-600">
                Amount: <strong className="text-slate-900">{formatEtb(payoutModal.payout.amount_etb)}</strong>
              </div>
            </div>

            <form onSubmit={handleSubmitPayoutModal} className="space-y-4">
              {payoutModal.action === 'mark_paid' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Telebirr Transaction Reference <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={payoutRefInput}
                    onChange={(e) => setPayoutRefInput(e.target.value)}
                    placeholder="e.g. TB982341205"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {payoutModal.action === 'reject' ? (
                    <>
                      Rejection Reason <span className="text-rose-600">*</span>
                    </>
                  ) : (
                    'Admin Notes (Optional)'
                  )}
                </label>
                <textarea
                  rows={3}
                  required={payoutModal.action === 'reject'}
                  value={payoutNotesInput}
                  onChange={(e) => setPayoutNotesInput(e.target.value)}
                  placeholder={
                    payoutModal.action === 'reject'
                      ? 'Explain why the payout request could not be processed...'
                      : 'Optional note for internal audit log...'
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPayoutModal(null)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === payoutModal.payout.id}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold text-white disabled:opacity-50 inline-flex items-center gap-1.5 ${
                    payoutModal.action === 'mark_paid'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {busyId === payoutModal.payout.id && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {payoutModal.action === 'mark_paid' ? 'Mark as Paid' : 'Decline Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

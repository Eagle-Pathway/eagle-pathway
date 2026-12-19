// ─── REFERRAL GROWTH ENGINE ──────────────────────────────────────────────────

export type ReferralStatus =
  | 'registered'
  | 'qualified'
  | 'reward_pending'
  | 'reward_approved'
  | 'reward_paid'
  | 'rejected'
  | 'reversed';

export type ReferralRewardStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'reversed'
  | 'paid';

export type ReferralPayoutStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'paid';

export type ReferralQualifyingEventType =
  | 'tutor_listing'
  | 'company_listing'
  | 'job_post_fee';

export interface ReferralMilestone {
  count: number;
  label: string;
  total_etb: number;
}

export interface ReferralProgramSettings {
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
  milestones: ReferralMilestone[];
  updated_at?: string | null;
}

export interface ReferralDashboardStats {
  clicks: number;
  registrations: number;
  qualified_conversions: number;
  pending_rewards_count: number;
  approved_rewards_count: number;
  paid_rewards_count: number;
  pending_etb: number;
  available_balance_etb: number;
  approved_total_etb: number;
  paid_etb: number;
  total_earned_etb: number;
  pending_payout_etb: number;
}

export interface ReferralActivityItem {
  id: string;
  referrer_id?: string;
  referred_user_id: string;
  referred_name: string;
  referred_role?: string | null;
  referred_avatar_url?: string | null;
  referral_code: string;
  status: ReferralStatus;
  reward_status?: ReferralRewardStatus | null;
  reward_amount_etb: number;
  qualifying_event?: ReferralQualifyingEventType | null;
  qualifying_payment_etb?: number | null;
  notes?: string | null;
  rejection_reason?: string | null;
  registered_at: string;
  qualified_at?: string | null;
  reward_approved_at?: string | null;
  paid_at?: string | null;
  created_at?: string;
  updated_at?: string | null;
}

export interface ReferralPayoutRequest {
  id: string;
  user_id: string;
  user_name?: string | null;
  user_email?: string | null;
  user_role?: string | null;
  amount_etb: number;
  payout_method: 'telebirr';
  telebirr_phone: string;
  account_name: string;
  status: ReferralPayoutStatus;
  transaction_ref?: string | null;
  admin_notes?: string | null;
  rejection_reason?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  paid_at?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface ReferralDashboardData {
  referral_code: string;
  share_url: string;
  program: ReferralProgramSettings;
  stats: ReferralDashboardStats;
  recent_activity: ReferralActivityItem[];
  payout_requests: ReferralPayoutRequest[];
  badge_label?: string | null;
  rank?: number | null;
}

export type ReferralLeaderboardPeriod = 'weekly' | 'monthly' | 'all';

export interface ReferralLeaderboardEntry {
  rank: number;
  user_id: string;
  full_name: string;
  avatar_url?: string | null;
  role?: string | null;
  referral_code?: string | null;
  badge_label?: string | null;
  qualified_conversions: number;
  registrations?: number;
  total_earned_etb: number;
  is_current_user?: boolean;
}

export interface ReferralLeaderboardData {
  period: ReferralLeaderboardPeriod;
  entries: ReferralLeaderboardEntry[];
  current_user_entry?: ReferralLeaderboardEntry | null;
  updated_at?: string | null;
}

export interface ReferralAuditLogItem {
  id: string;
  entity_type: 'referral' | 'reward' | 'payout' | 'program_settings';
  entity_id: string;
  action: string;
  actor_user_id?: string | null;
  actor_name?: string | null;
  reason?: string | null;
  previous_status?: string | null;
  new_status?: string | null;
  metadata?: Record<string, unknown> | null;
  created_at: string;
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_MIN_WITHDRAWAL_ETB,
  extractReferralCodeFromInput,
  mapRpcReferralDashboard,
  mapRpcReferralLeaderboard,
  normalizeReferralCode,
  validateTelebirrPayoutInput,
  type ReferralDashboardData,
  type ReferralLeaderboardData,
  type ReferralLeaderboardPeriod,
} from '@eagle-pathway/shared';
import { supabase } from './supabase';

export function sanitizeReferralError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
      ? error
      : typeof error === 'object' && error !== null && 'message' in error
      ? String((error as any).message)
      : '';

  const msg = (message || '').toLowerCase();

  if (msg.includes('network request failed') || msg.includes('fetch') || msg.includes('enotfound') || msg.includes('econnrefused')) {
    return 'No internet connection. Please check your network and try again.';
  }
  if (msg.includes('timeout') || msg.includes('timed out')) {
    return 'Connection timed out. Please check your internet connection and try again.';
  }
  if (msg.includes('row-level security') || msg.includes('permission denied')) {
    return 'You do not have permission to complete this action.';
  }
  if (msg.includes('authentication required') || msg.includes('unauthorized') || msg.includes('jwt expired') || msg.includes('session_not_found')) {
    return 'Your session has expired. Please sign in again.';
  }
  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'Too many attempts in a short time. Please wait a minute and try again.';
  }
  if (
    msg.includes('schema cache') ||
    msg.includes('column') ||
    msg.includes('could not find') ||
    msg.includes('constraint') ||
    msg.includes('violates') ||
    msg.includes('syntax') ||
    msg.includes('relation') ||
    msg.includes('pgrst') ||
    msg.includes('duplicate key') ||
    msg.includes('sql') ||
    msg.includes('uuid') ||
    msg.includes('undefined') ||
    msg.includes('typeerror')
  ) {
    return 'Something went wrong while saving your details. Please try again in a moment.';
  }
  if (
    message &&
    message.length < 95 &&
    !/[{}\[\]<>]/.test(message) &&
    !msg.includes('error:')
  ) {
    return message;
  }
  return 'Something went wrong. Please try again in a moment.';
}

export const PENDING_REFERRAL_CODE_KEY = 'eagle_pending_referral_code';

export interface RecordReferralClickResult {
  recorded: boolean;
  referral_code?: string;
  reason?: string | null;
}

export interface ClaimReferralAttributionResult {
  assigned: boolean;
  referral_id?: string;
  referral_code?: string;
  reason?: string | null;
}

export interface RequestReferralPayoutInput {
  amountEtb: number;
  telebirrPhone: string;
  telebirrAccountName: string;
  availableBalanceEtb?: number;
  minWithdrawalEtb?: number;
}

export function resolveReferralCodeInput(rawInput?: string | null): string | null {
  return extractReferralCodeFromInput(rawInput) ?? normalizeReferralCode(rawInput);
}

export const referralsService = {
  async savePendingReferralCode(rawInput?: string | null): Promise<string | null> {
    const code = resolveReferralCodeInput(rawInput);
    if (!code) return null;
    try {
      await AsyncStorage.setItem(PENDING_REFERRAL_CODE_KEY, code);
      return code;
    } catch {
      return code;
    }
  },

  async getPendingReferralCode(): Promise<string | null> {
    try {
      const stored = await AsyncStorage.getItem(PENDING_REFERRAL_CODE_KEY);
      return normalizeReferralCode(stored);
    } catch {
      return null;
    }
  },

  async clearPendingReferralCode(): Promise<void> {
    try {
      await AsyncStorage.removeItem(PENDING_REFERRAL_CODE_KEY);
    } catch {
      // Non-blocking storage cleanup
    }
  },

  async recordReferralClick(
    rawCode?: string | null,
    source = 'mobile_signup',
  ): Promise<RecordReferralClickResult> {
    const code = resolveReferralCodeInput(rawCode);
    if (!code) {
      return { recorded: false, reason: 'invalid_code' };
    }

    try {
      const { data, error } = await supabase.rpc('record_referral_click', {
        p_code: code,
        p_source: source,
      });

      if (error) {
        return { recorded: false, reason: 'rpc_error' };
      }

      const payload = (data && typeof data === 'object' ? data : {}) as Record<string, any>;
      return {
        recorded: Boolean(payload.recorded),
        referral_code: typeof payload.referral_code === 'string' ? payload.referral_code : code,
        reason: payload.reason ?? null,
      };
    } catch {
      return { recorded: false, reason: 'rpc_error' };
    }
  },

  async claimReferralAttribution(
    rawCode?: string | null,
    source = 'oauth_callback',
  ): Promise<ClaimReferralAttributionResult> {
    const code = resolveReferralCodeInput(rawCode);
    if (!code) {
      return { assigned: false, reason: 'invalid_code' };
    }

    try {
      const { data, error } = await supabase.rpc('claim_referral_attribution', {
        p_referral_code: code,
        p_source: source,
      });

      if (error) {
        return { assigned: false, reason: 'rpc_error' };
      }

      const payload = (data && typeof data === 'object' ? data : {}) as Record<string, any>;
      return {
        assigned: Boolean(payload.assigned),
        referral_id: typeof payload.referral_id === 'string' ? payload.referral_id : undefined,
        referral_code: typeof payload.referral_code === 'string' ? payload.referral_code : code,
        reason: payload.reason ?? null,
      };
    } catch {
      return { assigned: false, reason: 'rpc_error' };
    }
  },

  async getMyReferralDashboard(): Promise<ReferralDashboardData> {
    const { data, error } = await supabase.rpc('get_my_referral_dashboard');
    if (error) {
      throw new Error(sanitizeReferralError(error));
    }
    return mapRpcReferralDashboard(data);
  },

  async getReferralLeaderboard(
    period: ReferralLeaderboardPeriod = 'all',
    limit = 25,
  ): Promise<ReferralLeaderboardData> {
    const { data, error } = await supabase.rpc('get_referral_leaderboard', {
      p_period: period,
      p_limit: limit,
    });
    if (error) {
      throw new Error(sanitizeReferralError(error));
    }
    return mapRpcReferralLeaderboard(data);
  },

  async requestReferralPayout(input: RequestReferralPayoutInput): Promise<unknown> {
    const validation = validateTelebirrPayoutInput(
      input.amountEtb,
      input.availableBalanceEtb ?? Number.MAX_SAFE_INTEGER,
      input.minWithdrawalEtb ?? DEFAULT_MIN_WITHDRAWAL_ETB,
      input.telebirrPhone,
      input.telebirrAccountName,
    );

    if (!validation.valid) {
      throw new Error(validation.error || 'Please verify your Telebirr withdrawal details.');
    }

    const { data, error } = await supabase.rpc('request_referral_payout', {
      p_amount_etb: Number(input.amountEtb),
      p_telebirr_phone: validation.normalizedPhone || input.telebirrPhone.trim(),
      p_telebirr_account_name: input.telebirrAccountName.trim().replace(/\s+/g, ' '),
    });

    if (error) {
      throw new Error(sanitizeReferralError(error));
    }

    return data;
  },
};

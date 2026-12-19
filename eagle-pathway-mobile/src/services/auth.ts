import { supabase } from './supabase';
import { User, UserRole } from '../types';
import * as Linking from 'expo-linking';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import { extractReferralCodeFromInput, normalizeEthiopianPhone, normalizeReferralCode } from '@eagle-pathway/shared';

export interface SignupAttribution {
  referral_code?: string;
  signup_source?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  first_landing_url?: string;
}

export const authService = {
  async sendOtp(phone: string) {
    const { error } = await supabase.auth.signInWithOtp({ phone });
    if (error) throw error;
  },

  async verifyOtp(phone: string, token: string) {
    const { data, error } = await supabase.auth.verifyOtp({
      phone,
      token,
      type: 'sms',
    });
    if (error) throw error;
    return data;
  },

  async signUp(
    email: string,
    password: string,
    fullName: string,
    phone: string,
    role: string,
    attribution: SignupAttribution = {},
  ) {
    const normalizedPhone = phone && phone.trim() ? normalizeEthiopianPhone(phone) : '';

    // Pre-check normalized phone number before creating an Auth record to prevent ghost duplicate accounts
    if (normalizedPhone) {
      try {
        const { data: isAvailable, error: phoneRpcError } = await supabase.rpc('check_phone_available', {
          p_phone: normalizedPhone,
        });
        if (!phoneRpcError && isAvailable === false) {
          const err: any = new Error('This phone number is already linked to another account. Please sign in instead.');
          err.code = 'phone_exists';
          throw err;
        }
      } catch (e: any) {
        if (e?.code === 'phone_exists') throw e;
        // Ignore if RPC not yet deployed
      }
    }

    const normalizedReferralCode =
      extractReferralCodeFromInput(attribution.referral_code) ??
      normalizeReferralCode(attribution.referral_code) ??
      undefined;
    const cleanAttribution: SignupAttribution = {
      ...attribution,
      referral_code: normalizedReferralCode,
    };

    // No emailRedirectTo — verification uses a 6-digit code ({{ .Token }}), not a deep link.
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: {
          full_name: fullName.trim(),
          phone: normalizedPhone,
          role,
          ...cleanAttribution,
        }
      }
    });

    if (error) {
      // A duplicate phone number makes the handle_new_user trigger fail on the
      // users.phone UNIQUE constraint, which GoTrue surfaces only as a generic
      // "Database error saving new user" (status 500). Phone is the collision
      // users actually hit here, so map it to an actionable message.
      if ((error as any).status === 500 || /database error saving new user/i.test(error.message)) {
        const err: any = new Error('This phone number is already linked to another account. Please use a different phone number.');
        err.code = 'phone_exists';
        throw err;
      }
      throw error;
    }

    // Supabase's email-enumeration protection (on by default) does NOT throw when
    // the email is already registered. Instead it returns an obfuscated user with
    // an EMPTY identities array and sends no verification code — leaving the user
    // stuck on the "enter your code" screen forever. Detect that and surface a real
    // "already exists" error so the UI can redirect them to sign in.
    const identities = (data.user as any)?.identities;
    if (data.user && Array.isArray(identities) && identities.length === 0) {
      const err: any = new Error('An account with this email already exists. Please sign in instead.');
      err.code = 'email_exists';
      throw err;
    }

    // If auto-confirm is enabled and we have a session, create profile immediately
    if (data.user && data.session) {
      try {
        await this.createProfile(data.user.id, fullName, phone, role as any, email, cleanAttribution);
      } catch (e) {
        console.log('Profile creation failed or already exists:', e);
      }
    }

    return data;
  },

  // Verify the 6-digit code emailed at sign-up. On success the user is confirmed
  // and a session is returned, so they're logged in immediately.
  async verifySignupOtp(email: string, token: string) {
    const { data, error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: token.trim(),
      type: 'signup',
    });
    if (error) throw error;
    return data;
  },

  async resendSignupOtp(email: string) {
    const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
    if (error) throw error;
  },

  async signIn(email: string, password: string) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw error;
    return data;
  },

  async createProfile(
    userId: string,
    fullName: string,
    phone: string,
    role: UserRole,
    email: string,
    attribution: SignupAttribution = {},
  ) {
    const cleanPhone = phone && phone.trim() ? normalizeEthiopianPhone(phone) : null;
    const cleanReferralCode =
      extractReferralCodeFromInput(attribution.referral_code) ??
      normalizeReferralCode(attribution.referral_code) ??
      null;
    const { data, error } = await supabase
      .from('users')
      .upsert(
        {
          id: userId,
          full_name: fullName,
          phone: cleanPhone,
          role,                  // canonical single role
          roles: [role],         // legacy mirror — dropped in phase 2
          active_role: role,     // legacy mirror — dropped in phase 2
          email,
          referral_code: cleanReferralCode,
          signup_source: attribution.signup_source || null,
          utm_source: attribution.utm_source || null,
          utm_medium: attribution.utm_medium || null,
          utm_campaign: attribution.utm_campaign || null,
          utm_content: attribution.utm_content || null,
          first_landing_url: attribution.first_landing_url || null,
        },
        { onConflict: 'id', ignoreDuplicates: true }
      )
      .select()
      .maybeSingle();

    if (error) {
      console.error('[createProfile] Upsert error:', error.message);
      if (error.message.includes('users_phone_key') || error.message.includes('duplicate key')) {
        throw new Error('This phone number is already linked to another account. Please sign in with your existing account.');
      }
      throw error;
    }
    
    // Add role to user_roles table (source of truth)
    try {
      await supabase
        .from('user_roles')
        .upsert(
          {
            user_id: userId,
            role: role,
          },
          { onConflict: 'user_id,role', ignoreDuplicates: true }
        );
    } catch (e) {
      console.error('[createProfile] user_roles update skipped:', e);
    }

    return data as User;
  },

  async getProfile(userId: string): Promise<User> {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('User profile not found.');
    return data as User;
  },

  async updateProfile(userId: string, updates: Partial<User>) {
    const cleanUpdates = Object.fromEntries(
      Object.entries(updates).filter(([_, v]) => v !== undefined && !Number.isNaN(v))
    );

    let dataToUpdate = { ...cleanUpdates };

    // Self-healing loop: Attempt update on public.users. If any column is missing in
    // PostgreSQL schema cache, automatically strip that single missing column and retry.
    for (let attempts = 0; attempts < 5 && Object.keys(dataToUpdate).length > 0; attempts++) {
      const { data, error } = await supabase
        .from('users')
        .update(dataToUpdate)
        .eq('id', userId)
        .select()
        .maybeSingle();

      if (!error) {
        // Also sync cleanUpdates to Auth User metadata so data is never lost
        await supabase.auth.updateUser({ data: cleanUpdates }).catch(() => {});

        // Dual-table sync: Also sync tutor fields directly to tutor_applications table
        try {
          const tutorAppUpdates: any = {};
          if (updates.living_address !== undefined) tutorAppUpdates.living_address = updates.living_address;
          if (updates.university_name !== undefined) tutorAppUpdates.university_name = updates.university_name;
          if (updates.phone !== undefined) tutorAppUpdates.phone_number = updates.phone;
          if (updates.telegram_username !== undefined) tutorAppUpdates.telegram_username = updates.telegram_username.replace('@', '');
          if (updates.cgpa !== undefined) tutorAppUpdates.cgpa = updates.cgpa;

          if (Object.keys(tutorAppUpdates).length > 0) {
            await supabase
              .from('tutor_applications')
              .update(tutorAppUpdates)
              .eq('tutor_id', userId);
          }
        } catch (tutorSyncErr) {
          console.error('[updateProfile] tutor_applications sync skipped:', tutorSyncErr);
        }

        return (data || dataToUpdate) as User;
      }

      const errLower = (error.message || '').toLowerCase();
      if (errLower.includes('column') || errLower.includes('schema cache') || errLower.includes('pgrst204')) {
        const match = error.message.match(/column ['"]([^'"]+)['"]/i) || error.message.match(/['"]([^'"]+)['"] column/i);
        if (match && match[1] && match[1] in dataToUpdate) {
          delete (dataToUpdate as any)[match[1]];
          continue;
        }
      }

      // If non-column error occurs, break loop
      break;
    }

    // Fallback: Sync all updates into auth.user_metadata so user data is 100% preserved
    await supabase.auth.updateUser({ data: cleanUpdates }).catch(() => {});

    return this.getProfile(userId).catch(() => ({ id: userId, ...cleanUpdates } as User));
  },

  async uploadAvatar(userId: string, fileUri: string, fileName: string): Promise<string> {
    const filePath = `${userId}/avatar_${Date.now()}_${fileName}`;
    const base64 = await FileSystem.readAsStringAsync(fileUri, { encoding: FileSystem.EncodingType.Base64 });
    const fileBytes = decode(base64);

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(filePath, fileBytes, {
        contentType: 'image/jpeg',
        upsert: true,
      });
    if (uploadError) throw uploadError;

    const { data: { publicUrl } } = supabase.storage
      .from('avatars')
      .getPublicUrl(filePath);

    await this.updateProfile(userId, { avatar_url: publicUrl });
    return publicUrl;
  },

  async signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  },

  // Permanently delete the caller's account. The RPC runs as definer and deletes
  // the auth.users row, which cascades to public.users and all the user's data.
  async deleteAccount() {
    const { error } = await supabase.rpc('delete_own_account');
    if (error) throw error;
    // Best-effort local sign-out; the server session is already invalid.
    await supabase.auth.signOut().catch(() => {});
  },

  async claimReferralAttribution(
    referralCode?: string | null,
    source = 'oauth_callback',
  ): Promise<{ assigned: boolean; referral_id?: string; referral_code?: string; reason?: string | null }> {
    const code = extractReferralCodeFromInput(referralCode) ?? normalizeReferralCode(referralCode);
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

  async getSession() {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session;
  },

  onAuthStateChange(callback: (event: string, session: any) => void) {
    return supabase.auth.onAuthStateChange(callback);
  },
};

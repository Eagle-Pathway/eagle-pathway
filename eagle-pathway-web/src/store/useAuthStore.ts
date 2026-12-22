import { create } from 'zustand';
import { supabase } from '@/lib/supabase';
import type { User, UserRole } from '@eagle-pathway/shared';
import { extractReferralCodeFromInput, normalizeEthiopianPhone, normalizeReferralCode } from '@eagle-pathway/shared';

export interface SignUpAttribution {
  referralCode?: string | null;
  signupSource?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  firstLandingUrl?: string | null;
}

const REFERRAL_CODE_STORAGE_KEY = 'eagle_referral_code';
const REFERRAL_SOURCE_STORAGE_KEY = 'eagle_referral_source';
const REFERRAL_UTMS_STORAGE_KEY = 'eagle_referral_utms';

function readStoredUtms(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(REFERRAL_UTMS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'first_landing_url']) {
      const val = (parsed as Record<string, unknown>)[key];
      if (typeof val === 'string' && val.trim()) {
        out[key] = val.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

interface AuthState {
  user: User | null;
  session: any | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  initAuth: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: (role?: UserRole) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    phone: string,
    role: UserRole,
    attribution?: SignUpAttribution
  ) => Promise<{ requiresEmailVerification: boolean }>;
  claimPendingReferralAttribution: (explicitCode?: string | null, source?: string) => Promise<void>;
  signOut: () => Promise<void>;
  loadProfile: (userId: string) => Promise<void>;
  updateProfile: (updates: Partial<User>) => Promise<void>;
}

let authInitialized = false;
const inFlightProfiles = new Map<string, Promise<void>>();

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  session: null,
  isLoading: true,
  isAuthenticated: false,

  initAuth: async () => {
    if (authInitialized) {
      set({ isLoading: false });
      return;
    }
    authInitialized = true;

    let initialSessionUserId: string | null = null;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      set({ session, isAuthenticated: !!session });
      if (session?.user?.id) {
        initialSessionUserId = session.user.id;
        await get().loadProfile(session.user.id);
      }
    } catch (e) {
      console.warn('Init auth failed:', e);
    } finally {
      set({ isLoading: false });
    }

    supabase.auth.onAuthStateChange(async (event, session) => {
      set({ session, isAuthenticated: !!session });
      if (event === 'INITIAL_SESSION' && session?.user?.id && session.user.id === initialSessionUserId) {
        return;
      }
      if (session?.user?.id) {
        await get().loadProfile(session.user.id);
      } else {
        set({ user: null, isAuthenticated: false });
      }
    });
  },

  loadProfile: async (userId: string) => {
    const existing = inFlightProfiles.get(userId);
    if (existing) return existing;

    const promise = (async () => {
      try {
        const { data, error } = await supabase
          .from('users')
          .select('*')
          .eq('id', userId)
          .maybeSingle();

        if (error) throw error;
        if (data) {
        // Apply OAuth-selected role if user just signed up via Google OAuth
        if (typeof window !== 'undefined') {
          try {
            const oauthRole = localStorage.getItem('eagle_oauth_role') as UserRole | null;
            if (oauthRole) {
              localStorage.removeItem('eagle_oauth_role');
              const createdAtMs = data.created_at ? new Date(data.created_at).getTime() : 0;
              const isFreshAccount = createdAtMs > 0 && Date.now() - createdAtMs < 10 * 60 * 1000;
              if (isFreshAccount && oauthRole !== data.role && (oauthRole === 'tutor' || oauthRole === 'parent' || oauthRole === 'student' || oauthRole === 'company')) {
                const { data: updatedUser, error: roleErr } = await supabase
                  .from('users')
                  .update({ role: oauthRole, active_role: oauthRole, roles: [oauthRole] })
                  .eq('id', userId)
                  .select()
                  .maybeSingle();
                if (!roleErr && updatedUser) {
                  Object.assign(data, updatedUser);
                } else {
                  data.role = oauthRole;
                  data.active_role = oauthRole;
                }
                try {
                  await supabase.from('user_roles').upsert(
                    { user_id: userId, role: oauthRole },
                    { onConflict: 'user_id,role', ignoreDuplicates: true }
                  );
                } catch {}
              }
            }
          } catch {}
        }

        // Sync Google avatar if profile has none
        const { session } = get();
        const googleAvatar = session?.user?.user_metadata?.avatar_url || session?.user?.user_metadata?.picture;
        if (googleAvatar && !data.avatar_url) {
          try {
            await supabase.from('users').update({ avatar_url: googleAvatar }).eq('id', userId);
          } catch {}
          data.avatar_url = googleAvatar;
        }
        set({ user: data as User, isAuthenticated: true });
        if (typeof window !== 'undefined') {
          const createdAtMs = data.created_at ? new Date(data.created_at).getTime() : 0;
          const isWithinAttributionWindow =
            createdAtMs > 0 && Date.now() - createdAtMs < 30 * 60 * 1000;
          if (isWithinAttributionWindow && localStorage.getItem(REFERRAL_CODE_STORAGE_KEY)) {
            await get().claimPendingReferralAttribution(undefined, data.signup_source || 'web_oauth');
          }
        }
        return;
      }

      // If user profile is missing in public.users, initialize from session user metadata (Google OAuth sign-in)
      const currentSession = get().session || (await supabase.auth.getSession()).data.session;
      if (currentSession?.user) {
        const u = currentSession.user;
        const metadata = u.user_metadata || {};

        let storedRole: UserRole = 'student';
        if (typeof window !== 'undefined') {
          try {
            const r = localStorage.getItem('eagle_oauth_role') as UserRole;
            if (r) {
              storedRole = r;
              localStorage.removeItem('eagle_oauth_role');
            }
          } catch {}
        }

        const validOAuthRoles: UserRole[] = ['student', 'tutor', 'parent', 'company'];
        const metaRole = validOAuthRoles.includes(metadata.role as UserRole) ? (metadata.role as UserRole) : null;
        const role: UserRole = metaRole || (storedRole && validOAuthRoles.includes(storedRole) ? storedRole : 'student');
        const fullName = metadata.full_name || metadata.name || u.email?.split('@')[0] || 'Eagle User';
        const avatarUrl = metadata.avatar_url || metadata.picture || null;
        const storedUtms = readStoredUtms();

        const newProfile = {
          id: userId,
          full_name: fullName,
          email: u.email || '',
          phone: metadata.phone || null,
          role,
          roles: [role],
          active_role: role,
          avatar_url: avatarUrl,
          signup_source: 'google_oauth',
          ...storedUtms,
        };

        const { data: created, error: createError } = await supabase
          .from('users')
          .upsert(newProfile, { onConflict: 'id', ignoreDuplicates: true })
          .select()
          .maybeSingle();

        if (!createError && created) {
          // Record in user_roles as well
          try {
            await supabase.from('user_roles').upsert(
              { user_id: userId, role },
              { onConflict: 'user_id,role', ignoreDuplicates: true }
            );
          } catch {}

          set({ user: created as User, isAuthenticated: true });
        } else {
          set({ user: newProfile as unknown as User, isAuthenticated: true });
        }

        await get().claimPendingReferralAttribution(undefined, 'google_oauth');
      }
      } catch (e) {
        console.warn('Load profile error:', e);
      } finally {
        inFlightProfiles.delete(userId);
      }
    })();

    inFlightProfiles.set(userId, promise);
    return promise;
  },

  signInWithGoogle: async (role?: UserRole) => {
    set({ isLoading: true });
    try {
      if (typeof window !== 'undefined' && role) {
        try {
          localStorage.setItem('eagle_oauth_role', role);
        } catch {}
      }
      const redirectTo = typeof window !== 'undefined'
        ? `${window.location.origin}/auth/callback`
        : undefined;

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          queryParams: {
            access_type: 'offline',
            prompt: 'select_account',
          },
        },
      });

      if (error) throw error;
      if (data?.url && typeof window !== 'undefined') {
        window.location.href = data.url;
      }
    } finally {
      set({ isLoading: false });
    }
  },

  signIn: async (email: string, password: string) => {
    set({ isLoading: true });
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) throw error;
      set({ session: data.session, isAuthenticated: true });
      if (data.user?.id) {
        await get().loadProfile(data.user.id);
      }
    } finally {
      set({ isLoading: false });
    }
  },

  claimPendingReferralAttribution: async (explicitCode?: string | null, source?: string) => {
    if (typeof window === 'undefined') return;
    try {
      const rawCode = explicitCode ?? localStorage.getItem(REFERRAL_CODE_STORAGE_KEY);
      if (!rawCode) return;

      const normalizedCode =
        extractReferralCodeFromInput(rawCode) ?? normalizeReferralCode(rawCode);
      if (!normalizedCode) {
        localStorage.removeItem(REFERRAL_CODE_STORAGE_KEY);
        localStorage.removeItem(REFERRAL_SOURCE_STORAGE_KEY);
        return;
      }

      const activeSession =
        get().session || (await supabase.auth.getSession()).data.session;
      if (!activeSession?.user?.id) return;

      const storedSource = localStorage.getItem(REFERRAL_SOURCE_STORAGE_KEY);
      const resolvedSource = (source || storedSource || 'oauth_callback').trim();

      const { error } = await supabase.rpc('claim_referral_attribution', {
        p_referral_code: normalizedCode,
        p_source: resolvedSource,
      });

      if (!error) {
        localStorage.removeItem(REFERRAL_CODE_STORAGE_KEY);
        localStorage.removeItem(REFERRAL_SOURCE_STORAGE_KEY);
      }
    } catch {
      // Non-blocking fallback so auth flow never breaks
    }
  },

  signUp: async (
    email: string,
    password: string,
    fullName: string,
    phone: string,
    role: UserRole,
    attribution?: SignUpAttribution
  ) => {
    set({ isLoading: true });
    try {
      const normalizedPhone = normalizeEthiopianPhone(phone);
      try {
        const { data: isAvailable, error: phoneRpcError } = await supabase.rpc('check_phone_available', {
          p_phone: normalizedPhone,
        });
        if (!phoneRpcError && isAvailable === false) {
          throw new Error('This phone number is already linked to another account. Please sign in instead.');
        }
      } catch (rpcErr: any) {
        if (rpcErr?.message?.includes('phone number is already')) throw rpcErr;
      }

      let rawCode = attribution?.referralCode ?? null;
      let storedSource: string | null = null;
      if (!rawCode && typeof window !== 'undefined') {
        try {
          rawCode = localStorage.getItem(REFERRAL_CODE_STORAGE_KEY);
          storedSource = localStorage.getItem(REFERRAL_SOURCE_STORAGE_KEY);
        } catch {}
      }

      const normalizedReferralCode =
        extractReferralCodeFromInput(rawCode) ?? normalizeReferralCode(rawCode);
      const storedUtms = readStoredUtms();

      const metadataPayload: Record<string, string> = {
        full_name: fullName.trim(),
        phone: normalizedPhone,
        role,
        signup_source: attribution?.signupSource || storedSource || 'web_email',
      };

      if (normalizedReferralCode) {
        metadataPayload.referral_code = normalizedReferralCode;
      }
      const utmSource = attribution?.utmSource || storedUtms.utm_source;
      const utmMedium = attribution?.utmMedium || storedUtms.utm_medium;
      const utmCampaign = attribution?.utmCampaign || storedUtms.utm_campaign;
      const utmContent = attribution?.utmContent || storedUtms.utm_content;
      const firstLandingUrl = attribution?.firstLandingUrl || storedUtms.first_landing_url;

      if (utmSource) metadataPayload.utm_source = utmSource;
      if (utmMedium) metadataPayload.utm_medium = utmMedium;
      if (utmCampaign) metadataPayload.utm_campaign = utmCampaign;
      if (utmContent) metadataPayload.utm_content = utmContent;
      if (firstLandingUrl) metadataPayload.first_landing_url = firstLandingUrl;

      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: metadataPayload,
        },
      });
      if (error) throw error;
      if (data.session) {
        set({ session: data.session, isAuthenticated: true });
        if (data.user?.id) {
          await get().loadProfile(data.user.id);
          await get().claimPendingReferralAttribution(
            normalizedReferralCode,
            attribution?.signupSource || storedSource || 'web_email'
          );
        }
        return { requiresEmailVerification: false };
      }
      return { requiresEmailVerification: true };
    } finally {
      set({ isLoading: false });
    }
  },

  signOut: async () => {
    try {
      await supabase.auth.signOut();
    } finally {
      set({ user: null, session: null, isAuthenticated: false });
    }
  },

  updateProfile: async (updates: Partial<User>) => {
    const { user } = get();
    if (!user) {
      throw new Error('You must be signed in to update your profile.');
    }

    // Clean payload: strip undefined, null, and NaN
    const cleanUpdates = Object.fromEntries(
      Object.entries(updates).filter(([_, v]) => v !== undefined && v !== null && !Number.isNaN(v))
    );

    let dataToUpdate: Record<string, any> = { ...cleanUpdates };

    // Self-healing loop: strip unknown columns if PostgREST schema cache complains
    let lastError: any = null;
    for (let attempts = 0; attempts < 4 && Object.keys(dataToUpdate).length > 0; attempts++) {
      const { data, error } = await supabase
        .from('users')
        .update(dataToUpdate)
        .eq('id', user.id)
        .select()
        .maybeSingle();

      if (!error) {
        // Sync clean updates to Auth User metadata so data is never lost across sessions
        await supabase.auth.updateUser({ data: cleanUpdates }).catch(() => {});

        if (data) {
          set({ user: data as User });
        } else {
          set({ user: { ...user, ...cleanUpdates } });
        }
        return;
      }

      lastError = error;
      const errLower = (error.message || '').toLowerCase();
      if (errLower.includes('column') || errLower.includes('schema cache') || errLower.includes('pgrst204')) {
        const match = error.message.match(/column ['"]([^'"]+)['"]/i) || error.message.match(/['"]([^'"]+)['"] column/i);
        if (match && match[1] && match[1] in dataToUpdate) {
          delete dataToUpdate[match[1]];
          continue;
        }
      }
      break;
    }

    if (lastError) throw lastError;

    // Fallback: sync to auth metadata and update store
    await supabase.auth.updateUser({ data: cleanUpdates }).catch(() => {});
    set({ user: { ...user, ...cleanUpdates } });
  },
}));


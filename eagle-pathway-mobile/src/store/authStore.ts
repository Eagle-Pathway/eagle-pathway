import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { User, UserRole } from '../types';
import { SignupAttribution, authService } from '../services/auth';
import { notificationsService } from '../services/notifications';
import { supabase } from '../services/supabase';
import { withTimeout } from '../utils/asyncUtils';

const BYPASS_PHONE_VERIFY =
  __DEV__ && process.env.EXPO_PUBLIC_BYPASS_PHONE_VERIFY === 'true';

import { googleAuthService } from '../services/googleAuthService';

interface AuthState {
  user: User | null;
  session: any | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  pendingSignup: { fullName: string; phone: string; role: UserRole; email: string } | null;

  // Actions
  setUser: (user: User | null) => void;
  setSession: (session: any | null) => void;
  setLoading: (loading: boolean) => void;
  setPendingSignup: (data: AuthState['pendingSignup']) => void;
  signUp: (email: string, password: string, fullName: string, phone: string, role: UserRole, attribution?: SignupAttribution) => Promise<void>;
  verifySignup: (email: string, token: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: (role?: UserRole) => Promise<any>;
  loadProfile: () => Promise<void>;
  updateProfile: (updates: Partial<User>) => Promise<void>;
  uploadAvatar: (fileUri: string, fileName: string) => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

// Deduplication mutex for profile loading across onAuthStateChange, callback screen, and OAuth returns
let inFlightProfileLoad: Promise<void> | null = null;

// Guard push token registration so it runs once per signed-in user session
let registeredPushUserId: string | null = null;
let inFlightPushRegistration: Promise<void> | null = null;

function registerPushTokenOnce(userId?: string | null) {
  if (!userId || registeredPushUserId === userId || inFlightPushRegistration) return;
  registeredPushUserId = userId;
  inFlightPushRegistration = notificationsService
    .requestPermission()
    .then((granted) => {
      if (granted) return notificationsService.registerPushToken(userId);
    })
    .catch((e) => {
      console.error('Push registration skipped:', e);
    })
    .finally(() => {
      inFlightPushRegistration = null;
    });
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  session: null,
  // Start in the loading state: on cold start the root layout is still
  // restoring the persisted session, and the router's index gate must wait on
  // this. If it defaulted to false, a returning logged-in user would be routed
  // to the auth splash before the session resolves.
  isLoading: true,
  isAuthenticated: false,
  pendingSignup: null,

  setUser: (user) => set({ user, isAuthenticated: !!user }),
  setSession: (session) => set({ session }),
  setLoading: (loading) => set({ isLoading: loading }),
  setPendingSignup: (data) => set({ pendingSignup: data }),

  signUp: async (email, password, fullName, phone, role, attribution) => {
    set({ isLoading: true });
    try {
      const data = await withTimeout(authService.signUp(email, password, fullName, phone, role, attribution));
      if (data.session) {
        set({ session: data.session, user: data.user as any, isAuthenticated: true });
      }
    } finally {
      set({ isLoading: false });
    }
  },

  verifySignup: async (email, token) => {
    set({ isLoading: true });
    try {
      const data = await withTimeout(authService.verifySignupOtp(email, token));
      if (data.session) {
        set({ session: data.session });
        const u = data.session.user;

        let profile: User | null = null;
        try {
          profile = await authService.getProfile(u.id);
        } catch (e) {
          console.error('[verifySignup] getProfile failed, attempting fallback profile creation:', e);
          try {
            const metadata = u.user_metadata || {};
            profile = await authService.createProfile(
              u.id,
              metadata.full_name || 'User',
              metadata.phone || u.phone || '',
              metadata.role || 'student',
              u.email || '',
              {
                referral_code: metadata.referral_code,
                signup_source: metadata.signup_source,
                utm_source: metadata.utm_source,
                utm_medium: metadata.utm_medium,
                utm_campaign: metadata.utm_campaign,
                utm_content: metadata.utm_content,
                first_landing_url: metadata.first_landing_url,
              },
            );
          } catch (createErr) {
            console.error('[verifySignup] createProfile failed silently:', createErr);
          }
        }

        const finalUser: User = profile || {
          id: u.id,
          email: u.email || email,
          full_name: u.user_metadata?.full_name || 'User',
          phone: u.phone || '',
          role: u.user_metadata?.role || 'student',
          roles: [u.user_metadata?.role || 'student'],
          active_role: u.user_metadata?.role || 'student',
          created_at: new Date().toISOString(),
        };

        set({ user: finalUser, isAuthenticated: true });

        // Register push token once per session in the background (non-blocking)
        registerPushTokenOnce(u.id);
      }
    } finally {
      set({ isLoading: false });
    }
  },

  signIn: async (email, password) => {
    set({ isLoading: true });
    try {
      const data = await withTimeout(authService.signIn(email, password));
      if (data.session) {
        set({ session: data.session });
        
        let profile: User | null = null;
        try {
          profile = await authService.getProfile(data.session.user.id);
        } catch (e) {
          console.error('[signIn] getProfile failed, attempting fallback profile creation:', e);
          try {
            const metadata = data.session.user.user_metadata || {};
            profile = await authService.createProfile(
              data.session.user.id,
              metadata.full_name || 'User',
              metadata.phone || data.session.user.phone || '',
              metadata.role || 'student',
              data.session.user.email || '',
              {
                referral_code: metadata.referral_code,
                signup_source: metadata.signup_source,
                utm_source: metadata.utm_source,
                utm_medium: metadata.utm_medium,
                utm_campaign: metadata.utm_campaign,
                utm_content: metadata.utm_content,
                first_landing_url: metadata.first_landing_url,
              }
            );
          } catch (createErr) {
            console.error('[signIn] createProfile failed silently:', createErr);
          }
        }

        const finalUser: User = profile || {
          id: data.session.user.id,
          email: data.session.user.email || email,
          full_name: data.session.user.user_metadata?.full_name || 'User',
          phone: data.session.user.phone || '',
          role: data.session.user.user_metadata?.role || 'student',
          roles: [data.session.user.user_metadata?.role || 'student'],
          active_role: data.session.user.user_metadata?.role || 'student',
          created_at: new Date().toISOString(),
        };

        set({ user: finalUser, isAuthenticated: true });

        // Register push token once per session in the background (non-blocking)
        registerPushTokenOnce(data.session.user.id);
      }
    } finally {
      set({ isLoading: false });
    }
  },

  signInWithGoogle: async (selectedRole?: UserRole) => {
    try {
      if (selectedRole) {
        await AsyncStorage.setItem('eagle_oauth_role', selectedRole).catch(() => {});
      }
      const res = await googleAuthService.signInWithGoogle();
      if (res?.session) {
        set({ session: res.session });
        await get().loadProfile();
      }
      return res;
    } catch (err) {
      throw err;
    }
  },

  loadProfile: async () => {
    if (inFlightProfileLoad) {
      return inFlightProfileLoad;
    }

    inFlightProfileLoad = (async () => {
      const { session, user } = get();

      // Dev bypass: don’t let “no session” kick you out
      if (BYPASS_PHONE_VERIFY) {
        if (!user) {
          set({
            user: {
              id: '00000000-0000-0000-0000-000000000000',
              full_name: 'Dev User',
              phone: '+10000000000',
              role: 'STUDENT' as UserRole,
              email: 'dev@test.com',
            } as unknown as User,
            isAuthenticated: true,
          });
        }
        return;
      }

      if (!session?.user?.id) return;

      set({ isLoading: true });
      try {
        let profile = await authService.getProfile(session.user.id);

        // Apply role chosen on SignupScreen prior to Google OAuth for fresh accounts
        try {
          const oauthRole = (await AsyncStorage.getItem('eagle_oauth_role')) as UserRole | null;
          if (oauthRole) {
            await AsyncStorage.removeItem('eagle_oauth_role');
            const createdAtMs = profile.created_at ? new Date(profile.created_at).getTime() : 0;
            const isFreshAccount = createdAtMs > 0 && Date.now() - createdAtMs < 10 * 60 * 1000;
            if (isFreshAccount && oauthRole !== profile.role && (oauthRole === 'tutor' || oauthRole === 'parent' || oauthRole === 'student' || oauthRole === 'company')) {
              const updated = await authService.updateProfile(session.user.id, {
                role: oauthRole,
                active_role: oauthRole,
                roles: [oauthRole],
              });
              await supabase.from('user_roles').upsert(
                { user_id: session.user.id, role: oauthRole },
                { onConflict: 'user_id,role', ignoreDuplicates: true }
              );
              profile = { ...profile, ...updated, role: oauthRole, active_role: oauthRole };
            }
          }
        } catch {}

        // If user profile has no avatar but Google provided one in auth metadata, sync it
        const googleAvatar = session.user.user_metadata?.avatar_url || session.user.user_metadata?.picture;
        if (googleAvatar && !profile.avatar_url) {
          authService.updateProfile(session.user.id, { avatar_url: googleAvatar }).catch(() => {});
          profile = { ...profile, avatar_url: googleAvatar };
        }

        set({ user: profile, isAuthenticated: true });
      } catch {
        // Profile missing in public.users - create profile from session metadata
        const u = session.user;
        const metadata = u.user_metadata || {};
        const fullName = metadata.full_name || metadata.name || u.email?.split('@')[0] || 'Eagle User';
        const email = u.email || '';
        let storedOauthRole: UserRole | null = null;
        try {
          storedOauthRole = (await AsyncStorage.getItem('eagle_oauth_role')) as UserRole | null;
          if (storedOauthRole) await AsyncStorage.removeItem('eagle_oauth_role');
        } catch {}
        const role = (metadata.role as UserRole) || storedOauthRole || 'student';
        const avatarUrl = metadata.avatar_url || metadata.picture || null;

        try {
          const profile = await authService.createProfile(
            u.id,
            fullName,
            metadata.phone || u.phone || '',
            role,
            email,
            {
              referral_code: metadata.referral_code,
              signup_source: metadata.signup_source || 'google_oauth',
              utm_source: metadata.utm_source,
              utm_medium: metadata.utm_medium,
              utm_campaign: metadata.utm_campaign,
              utm_content: metadata.utm_content,
              first_landing_url: metadata.first_landing_url,
            }
          );
          if (avatarUrl && profile && !profile.avatar_url) {
            authService.updateProfile(u.id, { avatar_url: avatarUrl }).catch(() => {});
          }
          const finalUser: User = profile || {
            id: u.id,
            email,
            full_name: fullName,
            avatar_url: avatarUrl,
            phone: '',
            role,
            roles: [role],
            active_role: role,
            created_at: new Date().toISOString(),
          };
          set({ user: finalUser, isAuthenticated: true });
        } catch (createErr) {
          console.error('[loadProfile] createProfile failed, checking if created concurrently or fallback:', createErr);
          // If created concurrently by another listener, fetch it now
          try {
            const recheck = await authService.getProfile(u.id);
            if (recheck) {
              set({ user: recheck, isAuthenticated: true });
              return;
            }
          } catch {
            // Fallback user from session metadata
          }

          const fallbackUser: User = {
            id: u.id,
            email,
            full_name: fullName,
            avatar_url: avatarUrl,
            phone: '',
            role,
            roles: [role],
            active_role: role,
            created_at: new Date().toISOString(),
          };
          set({ user: fallbackUser, isAuthenticated: true });
        }
      } finally {
        set({ isLoading: false });

        // Register / refresh push token once per user session
        registerPushTokenOnce(session?.user?.id);
      }
    })();

    try {
      await inFlightProfileLoad;
    } finally {
      inFlightProfileLoad = null;
    }
  },

  updateProfile: async (updates) => {
    const { user } = get();
    if (!user) return;
    set({ isLoading: true });
    try {
      const updatedRow = await authService.updateProfile(user.id, updates);
      const freshUser: User =
        updatedRow && typeof updatedRow === 'object'
          ? { ...user, ...updatedRow }
          : { ...user, ...updates };
      set({ user: freshUser });
    } finally {
      set({ isLoading: false });
    }
  },

  uploadAvatar: async (fileUri, fileName) => {
    const { user } = get();
    if (!user) return;
    set({ isLoading: true });
    try {
      const publicUrl = await authService.uploadAvatar(user.id, fileUri, fileName);
      set({ user: { ...user, avatar_url: publicUrl } });
    } finally {
      set({ isLoading: false });
    }
  },

  signOut: async () => {
    if (!BYPASS_PHONE_VERIFY) {
      await authService.signOut();
    }
    registeredPushUserId = null;
    set({ user: null, session: null, isAuthenticated: false, pendingSignup: null });
  },

  deleteAccount: async () => {
    await authService.deleteAccount();
    registeredPushUserId = null;
    set({ user: null, session: null, isAuthenticated: false, pendingSignup: null });
  },
}));

'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { getErrorMessage } from '@/utils/errorHandler';
import { extractReferralCodeFromInput, normalizeReferralCode } from '@eagle-pathway/shared';
import { Loader2, AlertCircle } from 'lucide-react';
import Link from 'next/link';

export default function AuthCallbackPage() {
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    let handledUserId: string | null = null;

    async function claimReferralIfPending() {
      if (typeof window === 'undefined') return;
      try {
        const rawCode = localStorage.getItem('eagle_referral_code');
        if (!rawCode) return;
        const normalizedCode =
          extractReferralCodeFromInput(rawCode) ?? normalizeReferralCode(rawCode);
        if (!normalizedCode) {
          localStorage.removeItem('eagle_referral_code');
          localStorage.removeItem('eagle_referral_source');
          return;
        }
        const source = localStorage.getItem('eagle_referral_source') || 'google_oauth';
        const { error } = await supabase.rpc('claim_referral_attribution', {
          p_referral_code: normalizedCode,
          p_source: source,
        });
        if (!error) {
          localStorage.removeItem('eagle_referral_code');
          localStorage.removeItem('eagle_referral_source');
        }
      } catch {
        // Non-blocking fallback
      }
    }

    async function finalizeSessionAndRedirect(userId: string) {
      if (handledUserId === userId) return;
      handledUserId = userId;

      await useAuthStore.getState().loadProfile(userId);
      await claimReferralIfPending();

      if (!isMounted) return;
      const authedRole = (useAuthStore.getState().user?.role || '').toLowerCase();
      if (authedRole === 'company') {
        const { data: compRow } = await supabase
          .from('companies')
          .select('id, company_name')
          .eq('user_id', useAuthStore.getState().user!.id)
          .maybeSingle();
        router.replace(!compRow?.company_name ? '/company-profile' : '/dashboard');
      } else {
        router.replace('/dashboard');
      }
    }

    async function handleAuthCallback() {
      try {
        // 1. If code is in URL search params (PKCE flow), exchange it
        if (typeof window !== 'undefined' && window.location.search) {
          const urlParams = new URLSearchParams(window.location.search);
          const code = urlParams.get('code');
          const error = urlParams.get('error_description') || urlParams.get('error');

          if (error) {
            throw new Error(error);
          }

          if (code) {
            try {
              const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
              if (!exchangeError && data?.session?.user) {
                await finalizeSessionAndRedirect(data.session.user.id);
                return;
              }
            } catch (exchangeErr) {
              console.warn('[AuthCallback] Code exchange warning:', exchangeErr);
            }
          }
        }

        // 2. Check if session already exists or was set
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) throw error;

        if (session?.user) {
          await finalizeSessionAndRedirect(session.user.id);
          return;
        }

        // 3. Listen for incoming auth state change if exchange is in flight
        const { data: authListener } = supabase.auth.onAuthStateChange(async (_event, newSession) => {
          if (newSession?.user) {
            authListener.subscription.unsubscribe();
            await finalizeSessionAndRedirect(newSession.user.id);
          }
        });

        // 4. Timeout fallback
        setTimeout(() => {
          if (isMounted && !useAuthStore.getState().isAuthenticated) {
            setErrorMsg('Sign-in took longer than expected. Please try signing in again.');
          }
        }, 7000);
      } catch (err: unknown) {
        if (isMounted) {
          setErrorMsg(
            getErrorMessage(err, 'Could not complete Google sign-in. Please try again.')
          );
        }
      }
    }

    handleAuthCallback();

    return () => {
      isMounted = false;
    };
  }, [router]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200/80 shadow-md p-8 text-center space-y-4">
        {errorMsg ? (
          <>
            <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              <AlertCircle size={24} />
            </div>
            <h2 className="text-lg font-bold text-slate-900">Sign-In Failed</h2>
            <p className="text-xs text-slate-500 leading-relaxed">{errorMsg}</p>
            <div className="pt-2">
              <Link
                href="/login"
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#0B2A5B] hover:bg-[#1E4D9B] text-white text-xs font-bold transition-all shadow-xs"
              >
                Back to Sign In
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="w-12 h-12 rounded-full bg-blue-50 text-[#0B2A5B] flex items-center justify-center mx-auto">
              <Loader2 size={24} className="animate-spin text-[#0B2A5B]" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">Completing Sign-In</h2>
            <p className="text-xs text-slate-500">
              Verifying your Google credentials and preparing your Eagle Pathway portal...
            </p>
          </>
        )}
      </div>
    </div>
  );
}

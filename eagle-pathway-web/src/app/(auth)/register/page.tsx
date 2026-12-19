'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { getErrorMessage } from '@/utils/errorHandler';
import type { UserRole } from '@eagle-pathway/shared';
import {
  validatePhone,
  normalizeEthiopianPhone,
  validateEmail,
  detectEmailTypo,
  validatePasswordStrength,
  extractReferralCodeFromInput,
  normalizeReferralCode,
} from '@eagle-pathway/shared';
import { PasswordStrengthMeter } from '@/components/ui/PasswordStrengthMeter';
import {
  User,
  Mail,
  Phone,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  Loader2,
  GraduationCap,
  BookOpen,
  HeartHandshake,
  Building2,
  Gift,
  CheckCircle2,
} from 'lucide-react';

export default function RegisterPage() {
  const router = useRouter();
  const signUp = useAuthStore((state) => state.signUp);
  const signInWithGoogle = useAuthStore((state) => state.signInWithGoogle);

  const [role, setRole] = useState<UserRole>('student');
  const [referralInput, setReferralInput] = useState('');
  const [referralFromLink, setReferralFromLink] = useState(false);
  const [utmData, setUtmData] = useState<{
    signupSource?: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmContent?: string;
    firstLandingUrl?: string;
  }>({});

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paramRole = params.get('role');
    if (
      paramRole === 'tutor' ||
      paramRole === 'parent' ||
      paramRole === 'student' ||
      paramRole === 'company'
    ) {
      setRole(paramRole);
    }

    const utmSource = params.get('utm_source')?.trim() || undefined;
    const utmMedium = params.get('utm_medium')?.trim() || undefined;
    const utmCampaign = params.get('utm_campaign')?.trim() || undefined;
    const utmContent = params.get('utm_content')?.trim() || undefined;
    const explicitSource = params.get('source')?.trim() || undefined;
    const firstLandingUrl = window.location.href;

    if (utmSource || utmMedium || utmCampaign || utmContent) {
      const utmPayload = {
        utm_source: utmSource || '',
        utm_medium: utmMedium || '',
        utm_campaign: utmCampaign || '',
        utm_content: utmContent || '',
        first_landing_url: firstLandingUrl,
      };
      try {
        localStorage.setItem('eagle_referral_utms', JSON.stringify(utmPayload));
      } catch {}
    }

    const rawRef = params.get('ref') || params.get('referral_code');
    const urlCode = extractReferralCodeFromInput(rawRef);
    const clickSource = explicitSource || utmSource || 'link';

    setUtmData({
      signupSource: explicitSource || (urlCode ? 'referral_link' : undefined),
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      firstLandingUrl,
    });

    if (urlCode) {
      setReferralInput(urlCode);
      setReferralFromLink(true);
      try {
        localStorage.setItem('eagle_referral_code', urlCode);
        localStorage.setItem('eagle_referral_source', clickSource);
      } catch {}

      const dedupeKey = `eagle_ref_click_${urlCode}`;
      let alreadyRecorded = false;
      try {
        alreadyRecorded = sessionStorage.getItem(dedupeKey) === '1';
      } catch {}

      if (!alreadyRecorded) {
        try {
          sessionStorage.setItem(dedupeKey, '1');
        } catch {}
        void Promise.resolve(
          supabase.rpc('record_referral_click', {
            p_code: urlCode,
            p_source: clickSource,
          })
        ).catch(() => {});
      }
    } else {
      try {
        const storedCode = normalizeReferralCode(localStorage.getItem('eagle_referral_code'));
        if (storedCode) {
          setReferralInput(storedCode);
        }
      } catch {}
    }
  }, []);

  const resolvedReferralCode =
    extractReferralCodeFromInput(referralInput) ?? normalizeReferralCode(referralInput);

  const handleReferralInputChange = (value: string) => {
    setReferralInput(value);
    setReferralFromLink(false);
    if (typeof window === 'undefined') return;
    try {
      const trimmed = value.trim();
      if (!trimmed) {
        localStorage.removeItem('eagle_referral_code');
        localStorage.removeItem('eagle_referral_source');
        return;
      }
      const extracted = extractReferralCodeFromInput(trimmed) ?? normalizeReferralCode(trimmed);
      if (extracted) {
        localStorage.setItem('eagle_referral_code', extracted);
        localStorage.setItem('eagle_referral_source', 'manual');
      }
    } catch {}
  };
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [suggestedEmail, setSuggestedEmail] = useState<string | null>(null);
  const [awaitingOtp, setAwaitingOtp] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpCode.trim().length < 6) {
      setErrorMsg('Please enter the 6-digit verification code sent to your email.');
      return;
    }
    setVerifyingOtp(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: otpCode.trim(),
        type: 'signup',
      });
      if (error) throw error;
      if (data.session?.user?.id) {
        await useAuthStore.getState().loadProfile(data.session.user.id);
        await useAuthStore
          .getState()
          .claimPendingReferralAttribution(resolvedReferralCode, 'email_otp');
      }
      router.push(
        role === 'tutor'
          ? '/profile#tutor-details'
          : role === 'company'
          ? '/company-profile'
          : '/dashboard'
      );
    } catch (err: unknown) {
      setErrorMsg(
        getErrorMessage(err, 'Verification failed. Please check the code and try again.')
      );
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuggestedEmail(null);

    if (!fullName.trim() || !email.trim() || !phone.trim() || !password) {
      setErrorMsg('Please fill out all required fields.');
      return;
    }

    if (!validateEmail(email)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    const emailTypo = detectEmailTypo(email);
    if (emailTypo) {
      setSuggestedEmail(emailTypo.suggestedEmail);
      setErrorMsg(emailTypo.message);
      return;
    }

    if (!validatePhone(phone)) {
      setErrorMsg('Please enter a valid Ethiopian phone number (e.g. 0911234567).');
      return;
    }

    const pwStrength = validatePasswordStrength(password);
    if (!pwStrength.isValid) {
      setErrorMsg(
        pwStrength.errors[0]
          ? `Password security requirement not met: ${pwStrength.errors[0]}.`
          : 'Please meet all password security requirements (8+ chars, upper & lowercase, number, and special char).'
      );
      return;
    }

    if (referralInput.trim() && !resolvedReferralCode) {
      setErrorMsg(
        'Please enter a valid referral code (4-16 letters/numbers) or leave the referral field blank.'
      );
      return;
    }

    const normalizedPhone = normalizeEthiopianPhone(phone);

    setLoading(true);
    try {
      const res = await signUp(email, password, fullName, normalizedPhone, role, {
        referralCode: resolvedReferralCode,
        signupSource:
          utmData.signupSource || (resolvedReferralCode ? 'referral_manual' : 'web_email'),
        utmSource: utmData.utmSource,
        utmMedium: utmData.utmMedium,
        utmCampaign: utmData.utmCampaign,
        utmContent: utmData.utmContent,
        firstLandingUrl: utmData.firstLandingUrl,
      });
      if (res?.requiresEmailVerification) {
        setAwaitingOtp(true);
      } else {
        router.push(role === 'tutor' ? '/profile#tutor-details' : role === 'company' ? '/company-profile' : '/dashboard');
      }
    } catch (err: any) {
      const msg = err?.message?.toLowerCase() || '';
      if (msg.includes('already registered') || msg.includes('unique constraint') || msg.includes('user already exists')) {
        setErrorMsg('An account with this email address already exists. Please sign in instead.');
      } else if (msg.includes('phone number is already')) {
        setErrorMsg('This phone number is already registered to another account. Please sign in instead.');
      } else {
        setErrorMsg('Could not complete registration. Please check your information and try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const roleCards = [
    {
      id: 'student' as UserRole,
      title: 'Student',
      desc: 'Scholarships & tutoring',
      icon: GraduationCap,
    },
    {
      id: 'tutor' as UserRole,
      title: 'Tutor',
      desc: 'Teach & earn',
      icon: BookOpen,
    },
    {
      id: 'parent' as UserRole,
      title: 'Parent',
      desc: 'Track student progress',
      icon: HeartHandshake,
    },
    {
      id: 'company' as UserRole,
      title: 'Company / Agency',
      desc: 'Post tutoring vacancies',
      icon: Building2,
    },
  ];

  return (
    <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-xl border border-gray-100 animate-in fade-in zoom-in-95 duration-200">
      <div className="mb-3">
        <h2 className="text-xl sm:text-2xl font-extrabold text-[#0B2A5B] tracking-tight">
          Create Account
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          Join Eagle Pathway for scholarships, tutoring, and education opportunities.
        </p>
        {role === 'company' && (
          <div className="mt-2 px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-200/80 text-indigo-900 text-[11px] leading-snug">
            <strong>Separate Company Login:</strong> Creates an independent organization account without changing any existing personal account.
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200/80 flex items-start gap-2.5 text-red-700 text-xs font-medium leading-snug">
          <AlertCircle size={16} className="text-red-500 flex-shrink-0 mt-0.5" />
          <div className="space-y-2 flex-1">
            <span>{errorMsg}</span>
            {suggestedEmail && (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setEmail(suggestedEmail);
                    setSuggestedEmail(null);
                    setErrorMsg(null);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-red-700 text-white font-semibold text-[11px] hover:bg-red-800 transition-colors cursor-pointer"
                >
                  Use {suggestedEmail}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {awaitingOtp ? (
        <form onSubmit={handleVerifyOtp} className="space-y-4">
          <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-slate-700 leading-relaxed">
            We sent a 6-digit verification code to <strong className="text-slate-900">{email}</strong>. Enter it below to activate your account.
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Verification Code
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="123456"
              required
              className="w-full px-4 py-3 text-center tracking-[0.4em] font-bold text-lg bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B2A5B]/20 focus:border-[#0B2A5B]"
            />
          </div>
          <button
            type="submit"
            disabled={verifyingOtp}
            className="w-full py-3.5 px-4 rounded-xl bg-[#0B2A5B] hover:bg-[#1E4D9B] text-white text-sm font-bold shadow-lg flex items-center justify-center gap-2 transition-all disabled:opacity-50"
          >
            {verifyingOtp ? <Loader2 size={18} className="animate-spin text-[#C9A84C]" /> : 'Verify & Continue'}
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                await supabase.auth.resend({ type: 'signup', email: email.trim().toLowerCase() });
              } catch {}
            }}
            className="w-full text-xs font-semibold text-[#0B2A5B] hover:underline"
          >
            Resend code
          </button>
        </form>
      ) : (
        <>
      {/* Role Selection Tabs */}
      <div className="mb-3">
        <label className="block text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
          I want to register as:
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {roleCards.map((r) => {
            const isSelected = role === r.id;
            const Icon = r.icon;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setRole(r.id)}
                className={`p-2 rounded-xl border text-center transition-all ${isSelected
                  ? 'border-[#0B2A5B] bg-[#0B2A5B]/5 ring-2 ring-[#0B2A5B]/20 text-[#0B2A5B]'
                  : 'border-slate-200 hover:border-slate-300 text-slate-600'
                  }`}
              >
                <Icon
                  size={16}
                  className={`mx-auto mb-1 ${isSelected ? 'text-[#0B2A5B]' : 'text-slate-400'}`}
                />
                <p className="text-[11px] font-bold leading-tight">{r.title}</p>
                <p className="text-[10px] text-slate-500 truncate mt-0.5">{r.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Continue with Google */}
      <div className="mb-3 space-y-2.5">
        <button
          type="button"
          onClick={async () => {
            if (isGoogleLoading || loading) return;
            setIsGoogleLoading(true);
            setErrorMsg(null);
            try {
              await signInWithGoogle(role);
            } catch (err: any) {
              const msg = err?.message || '';
              if (!/cancelled|closed/i.test(msg)) {
                setErrorMsg('Could not connect to Google. Please try again or sign up with email.');
              }
              setIsGoogleLoading(false);
            }
          }}
          disabled={isGoogleLoading || loading}
          className="w-full py-2 px-4 rounded-xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold shadow-xs flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isGoogleLoading ? (
            <>
              <Loader2 size={18} className="animate-spin text-slate-500" />
              <span>Connecting to Google...</span>
            </>
          ) : (
            <>
              <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span>Continue with Google</span>
            </>
          )}
        </button>

        <div className="flex items-center gap-3">
          <div className="flex-1 h-px bg-slate-200" />
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            OR SIGN UP WITH EMAIL
          </span>
          <div className="flex-1 h-px bg-slate-200" />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-1">
              {role === 'company' ? 'Company / Agency Name' : 'Full Name'}
            </label>
            <div className="relative">
              {role === 'company' ? (
                <Building2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              ) : (
                <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              )}
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={role === 'company' ? 'Horizon Tutoring Agency' : 'Abebe Kebede'}
                required
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B2A5B]/20 focus:border-[#0B2A5B] transition-all"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-1">
              {role === 'company' ? 'Company Email Address' : 'Email Address'}
            </label>
            <div className="relative">
              <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={role === 'company' ? 'company@gmail.com' : 'you@example.com'}
                required
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B2A5B]/20 focus:border-[#0B2A5B] transition-all"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-1">
              {role === 'company' ? 'Company / Office Phone' : 'Phone Number'}
            </label>
            <div className="relative">
              <Phone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+251 91 234 5678"
                required
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B2A5B]/20 focus:border-[#0B2A5B] transition-all"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Password
            </label>
            <div className="relative">
              <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 chars, A-z, 0-9 & symbol"
                required
                minLength={8}
                className="w-full pl-9 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B2A5B]/20 focus:border-[#0B2A5B] transition-all"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>
        </div>

        <PasswordStrengthMeter password={password} />

        {/* Optional Referral Code */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-[11px] font-semibold text-slate-700 uppercase tracking-wider">
              Referral Code <span className="font-normal text-slate-400">(Optional)</span>
            </label>
            {resolvedReferralCode && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                <CheckCircle2 size={11} />
                <span>{referralFromLink ? 'Invite Link Applied' : 'Code Ready'}: {resolvedReferralCode}</span>
              </span>
            )}
          </div>
          <div className="relative">
            <Gift size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#C9A84C]" />
            <input
              type="text"
              value={referralInput}
              onChange={(e) => handleReferralInputChange(e.target.value)}
              placeholder="Enter code or paste invite link (optional)"
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B2A5B]/20 focus:border-[#0B2A5B] transition-all uppercase"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full mt-1 py-2.5 px-4 rounded-xl bg-[#0B2A5B] hover:bg-[#1E4D9B] text-white text-xs sm:text-sm font-bold shadow-lg shadow-[#0B2A5B]/20 flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
        >
          {loading ? (
            <Loader2 size={18} className="animate-spin text-[#C9A84C]" />
          ) : (
            <>
              <span>Complete Registration</span>
              <ArrowRight size={16} className="text-[#C9A84C] group-hover:translate-x-0.5 transition-transform" />
            </>
          )}
        </button>
      </form>

      <div className="mt-3 pt-3 border-t border-slate-100 text-center">
        <p className="text-xs text-slate-500">
          Already registered?{' '}
          <Link
            href="/login"
            className="font-bold text-[#0B2A5B] hover:text-[#C9A84C] transition-colors"
          >
            Sign In
          </Link>
        </p>
      </div>
        </>
      )}
    </div>
  );
}


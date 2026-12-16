'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Share2, Send, CheckCircle2, UserPlus, ArrowRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getTutorJobShareUrl } from '@eagle-pathway/shared';

interface PublicJobActionsProps {
  jobId: string;
  status: string;
  hiredStatusLabel?: string | null;
}

export function PublicJobActions({ jobId, status, hiredStatusLabel }: PublicJobActionsProps) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [sessionState, setSessionState] = useState<'loading' | 'anon' | 'tutor' | 'other'>('loading');

  useEffect(() => {
    let mounted = true;
    const checkAuth = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) {
          if (mounted) setSessionState('anon');
          return;
        }
        const { data: profile } = await supabase
          .from('users')
          .select('role, active_role')
          .eq('id', session.user.id)
          .maybeSingle();

        const role = (profile?.role || '').toLowerCase();
        const activeRole = (profile?.active_role || '').toLowerCase();
        const isTutor = role === 'tutor' || activeRole === 'tutor';
        if (mounted) setSessionState(isTutor ? 'tutor' : 'other');
      } catch {
        if (mounted) setSessionState('anon');
      }
    };
    checkAuth();
    return () => {
      mounted = false;
    };
  }, []);

  const shareUrl = getTutorJobShareUrl(jobId);
  const targetApplyPath = `/tutor-jobs?jobId=${encodeURIComponent(jobId)}`;
  const loginRedirectUrl = `/login?redirect=${encodeURIComponent(targetApplyPath)}`;
  const isOpen = (status || '').toLowerCase() === 'open';

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const handleApplyClick = () => {
    if (sessionState === 'tutor') {
      router.push(targetApplyPath);
    } else if (sessionState === 'other') {
      router.push('/dashboard');
    } else {
      router.push(loginRedirectUrl);
    }
  };

  if (!isOpen) {
    return (
      <div className="space-y-4">
        <div className="p-4 rounded-2xl bg-slate-100 border border-slate-200 flex items-start gap-3">
          <CheckCircle2 size={20} className="text-slate-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-slate-900">
              {hiredStatusLabel || (status === 'hired' ? 'Position Filled — A Tutor Has Been Hired' : 'Position Closed')}
            </p>
            <p className="text-xs text-slate-600 mt-1">
              This tutoring request is no longer accepting new applications. Browse other active tutoring opportunities on Eagle Pathway.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <Link
            href={sessionState === 'tutor' ? '/tutor-jobs' : '/login?redirect=%2Ftutor-jobs'}
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0B2A5B] hover:bg-[#1E4D9B] text-white text-sm font-bold transition-colors"
          >
            <span>Browse Active Open Jobs</span>
            <ArrowRight size={16} />
          </Link>
          <button
            type="button"
            onClick={handleCopyShareLink}
            className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors cursor-pointer"
          >
            {copied ? <Check size={16} className="text-emerald-600" /> : <Share2 size={16} />}
            <span>{copied ? 'Link Copied' : 'Copy Link'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          onClick={handleApplyClick}
          disabled={sessionState === 'loading'}
          className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#0B2A5B] hover:bg-[#1E4D9B] text-white text-sm font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
        >
          <Send size={16} />
          <span>
            {sessionState === 'tutor'
              ? 'Apply Now via Eagle Pathway'
              : sessionState === 'other'
              ? 'Go to Your Portal'
              : 'Sign In as Tutor & Apply'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleCopyShareLink}
          className="inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors cursor-pointer"
        >
          {copied ? <Check size={16} className="text-emerald-600" /> : <Share2 size={16} />}
          <span>{copied ? 'Link Copied!' : 'Share / Copy Link'}</span>
        </button>
      </div>

      {sessionState === 'anon' && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-600">
          <span>New tutor at Eagle Tutorials Services?</span>
          <Link
            href="/register?role=tutor"
            className="inline-flex items-center gap-1.5 font-bold text-[#0B2A5B] hover:underline"
          >
            <UserPlus size={14} />
            <span>Register as a Tutor</span>
          </Link>
        </div>
      )}

      {sessionState === 'other' && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
          You are currently signed in with a non-tutor account. Sign in with your verified Tutor account to apply for tutoring requests.
        </p>
      )}
    </div>
  );
}

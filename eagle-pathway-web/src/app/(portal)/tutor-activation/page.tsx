'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import {
  TUTOR_LISTING_FEE_ETB,
  EAGLE_OFFICIAL_PAYMENT_CHANNELS,
  getTutorMissingFields,
  isTutorListingActive,
  getTutorActivationDisplayState,
} from '@eagle-pathway/shared';
import { getErrorMessage } from '@/utils/errorHandler';
import { formatDate } from '@/lib/date';
import {
  ShieldCheck,
  Wallet,
  CheckCircle2,
  Clock,
  AlertCircle,
  Copy,
  Check,
  Send,
  Upload,
  RefreshCw,
  ArrowRight,
  Loader2,
  FileCheck2,
  XCircle,
} from 'lucide-react';

interface PaymentRecord {
  id: string;
  method: 'telebirr' | 'cbe';
  amount: number;
  transaction_id: string;
  status: string;
  verification_status: string;
  admin_notes?: string | null;
  created_at: string;
}

interface TutorRecord {
  id: string;
  is_verified: boolean;
  hourly_rate?: number | null;
  subjects?: string[] | null;
  listing_payment_status?: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';
  listing_fee_amount?: number | null;
  listing_paid_at?: string | null;
}

async function computeFileSha256(file: File): Promise<string | null> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback if subtle crypto unavailable
  }
  return null;
}

export default function TutorActivationPage() {
  const { user, loadProfile } = useAuthStore();
  const role = (user?.role || '').toLowerCase();
  const activeRole = ((user as any)?.active_role || '').toLowerCase();
  const isTutor = role === 'tutor' || activeRole === 'tutor';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tutor, setTutor] = useState<TutorRecord | null>(null);
  const [tutorApp, setTutorApp] = useState<any | null>(null);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);

  // Form state
  const [method, setMethod] = useState<'telebirr' | 'cbe'>('telebirr');
  const [transactionRef, setTransactionRef] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchActivationState = useCallback(
    async (silent = false) => {
      if (!user?.id) return;
      if (!silent) setLoading(true);
      else setRefreshing(true);

      try {
        const [{ data: tutorRow }, { data: appRow }, { data: paymentRows }] = await Promise.all([
          supabase
            .from('tutors')
            .select('id, is_verified, hourly_rate, subjects, listing_payment_status, listing_fee_amount, listing_paid_at')
            .eq('user_id', user.id)
            .maybeSingle(),
          supabase
            .from('tutor_applications')
            .select('*')
            .eq('tutor_id', user.id)
            .maybeSingle(),
          supabase
            .from('payments')
            .select('id, method, amount, transaction_id, status, verification_status, admin_notes, created_at')
            .eq('user_id', user.id)
            .eq('payment_type', 'tutor_listing')
            .order('created_at', { ascending: false }),
        ]);

        setTutor((tutorRow as TutorRecord) || null);
        setTutorApp(appRow || null);
        setPayments((paymentRows as PaymentRecord[]) || []);
      } catch (err: any) {
        setErrorMsg(getErrorMessage(err, 'Unable to load your activation status right now.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.id]
  );

  useEffect(() => {
    fetchActivationState();
  }, [fetchActivationState]);

  // Real-time listener for instant backend verification / Telegram fast-activation updates
  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel(`tutor-activation-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tutors', filter: `user_id=eq.${user.id}` },
        () => {
          fetchActivationState(true);
          loadProfile(user.id).catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payments', filter: `user_id=eq.${user.id}` },
        () => {
          fetchActivationState(true);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tutor_applications', filter: `tutor_id=eq.${user.id}` },
        () => {
          fetchActivationState(true);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, fetchActivationState, loadProfile]);

  const missingProfileFields = isTutor
    ? getTutorMissingFields(user as any, tutorApp, tutor)
    : [];

  const latestPayment = payments[0] || null;
  const activationState = getTutorActivationDisplayState(tutor, latestPayment);
  const effectiveStatus: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded' | 'revoked' =
    activationState === 'active' ? 'paid' : activationState;

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {}
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id || submitting) return;

    setErrorMsg(null);
    setStatusMessage(null);

    if (missingProfileFields.length > 0) {
      setErrorMsg('Please complete your tutor profile and hourly rate before submitting your listing payment.');
      return;
    }

    if (effectiveStatus === 'revoked') {
      setErrorMsg('Your 999 ETB listing fee is already paid, but your verification is currently paused or under review. Please contact @eagle_tutorials_services on Telegram instead of paying again.');
      return;
    }

    if (effectiveStatus === 'paid') {
      setStatusMessage('Your tutor listing is already active and paid.');
      return;
    }

    if (effectiveStatus === 'pending') {
      setErrorMsg('You already have a payment awaiting verification. Please wait for confirmation or send your screenshot to @eagle_tutorials_services on Telegram.');
      return;
    }

    const trimmedRef = transactionRef.trim();
    if (!trimmedRef && !receiptFile) {
      setErrorMsg('Please enter your Telebirr/CBE Transaction ID or upload your receipt screenshot.');
      return;
    }

    setSubmitting(true);
    try {
      let filePath: string | null = null;
      let signedUrl: string | null = null;
      let receiptHash: string | null = null;

      if (receiptFile) {
        receiptHash = await computeFileSha256(receiptFile);
        const ext = receiptFile.name.split('.').pop()?.toLowerCase() || 'png';
        filePath = `${user.id}/tutor_listing_${Date.now()}.${ext}`;

        const { error: uploadErr } = await supabase.storage
          .from('receipts')
          .upload(filePath, receiptFile, {
            contentType: receiptFile.type || 'image/jpeg',
            upsert: true,
          });
        if (uploadErr) {
          throw new Error('Could not upload your receipt image. Please try again.');
        }

        const { data: signedData } = await supabase.storage
          .from('receipts')
          .createSignedUrl(filePath, 60 * 60 * 24 * 7);
        signedUrl = signedData?.signedUrl || null;
      }

      const finalTxnId = trimmedRef || `SCREENSHOT_${Date.now()}_${user.id.slice(0, 6)}`;

      const { error: insertErr } = await supabase
        .from('payments')
        .insert({
          user_id: user.id,
          payment_type: 'tutor_listing',
          method,
          amount: TUTOR_LISTING_FEE_ETB,
          transaction_id: finalTxnId,
          receipt_path: filePath,
          receipt_url: signedUrl,
          receipt_hash: receiptHash,
          status: 'pending',
          verification_status: 'pending_verification',
        })
        .select()
        .single();

      if (insertErr) {
        const msg = (insertErr.message || '').toLowerCase();
        if (msg.includes('idx_payments_receipt_hash')) {
          throw new Error('This exact receipt screenshot has already been submitted. Please upload a valid new receipt.');
        }
        if (msg.includes('idx_payments_one_active_tutor_listing')) {
          throw new Error('A tutor listing payment is already pending or completed for your account.');
        }
        if (insertErr.code === '23505' || msg.includes('transaction_id') || msg.includes('unique')) {
          throw new Error('This transaction reference ID has already been used. Please check your receipt.');
        }
        throw insertErr;
      }

      setStatusMessage('Receipt submitted for manual verification! Please send your screenshot on Telegram to @eagle_tutorials_services for fastest activation.');

      setTransactionRef('');
      setReceiptFile(null);
      await fetchActivationState(true);
      await loadProfile(user.id).catch(() => {});
    } catch (err: any) {
      setErrorMsg(getErrorMessage(err, 'Could not submit payment verification. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (user && !isTutor) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4 shadow-xs">
          <AlertCircle size={32} className="mx-auto text-slate-400" />
          <h1 className="text-lg font-bold text-slate-900">Tutor Account Required</h1>
          <p className="text-xs text-slate-600">
            Tutor listing activation is only for educator accounts.
          </p>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-blue text-white text-xs font-semibold"
          >
            Back to Dashboard <ArrowRight size={13} />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-16 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue mb-1">
            <ShieldCheck size={14} />
            <span>Educator Listing Activation</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Tutor Registration &amp; Listing Fee ({TUTOR_LISTING_FEE_ETB} ETB)
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            One-time registration fee to publish your verified profile to students &amp; unlock all tutoring job proposals.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchActivationState(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shadow-xs self-start sm:self-auto"
        >
          <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
          <span>Refresh Status</span>
        </button>
      </div>

      {loading ? (
        <div className="py-16 text-center text-xs text-slate-500">
          Checking your tutor profile and activation status…
        </div>
      ) : (
        <>
          {/* Current Status Banner */}
          {effectiveStatus === 'paid' && (
            <div className="rounded-2xl bg-emerald-50 border-2 border-emerald-300 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-100 text-emerald-700 shrink-0">
                  <CheckCircle2 size={22} />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-emerald-950">
                    Your Tutor Listing Is Active! 🎉
                  </h2>
                  <p className="text-xs text-emerald-900 leading-relaxed">
                    Your {TUTOR_LISTING_FEE_ETB} ETB registration fee is verified. Your profile is visible to students and you can apply to open tutoring jobs immediately.
                  </p>
                </div>
              </div>
              <Link
                href="/tutor-jobs"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shrink-0 shadow-xs"
              >
                <span>Browse Tutoring Jobs</span>
                <ArrowRight size={14} />
              </Link>
            </div>
          )}

          {effectiveStatus === 'revoked' && (
            <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-5 sm:p-6 space-y-2 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-amber-100 text-amber-800 shrink-0">
                  <AlertCircle size={22} />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-amber-950">
                    Verification Paused / Under Admin Review
                  </h2>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    Your {TUTOR_LISTING_FEE_ETB} ETB registration fee is already on file—you do not need to pay again. Your tutor verification is currently paused or revoked by an administrator. Contact{' '}
                    <a
                      href={EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold underline text-brand-blue"
                    >
                      {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}
                    </a>{' '}
                    on Telegram to restore your listing.
                  </p>
                </div>
              </div>
            </div>
          )}

          {effectiveStatus === 'pending' && (
            <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-5 sm:p-6 space-y-3 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                  <Clock size={22} />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-amber-950">
                    Payment Submitted — Verification Pending
                  </h2>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    We received your {TUTOR_LISTING_FEE_ETB} ETB payment submission ({latestPayment?.transaction_id}). Your account will activate as soon as verification completes. For fastest activation, send your receipt screenshot on Telegram to{' '}
                    <a
                      href={EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold underline text-brand-blue"
                    >
                      {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}
                    </a>.
                  </p>
                </div>
              </div>
            </div>
          )}

          {effectiveStatus !== 'paid' && tutorApp?.status === 'rejected' && (
            <div className="rounded-2xl bg-rose-50 border-2 border-rose-200 p-5 sm:p-6 space-y-2 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-rose-100 text-rose-700 shrink-0">
                  <XCircle size={20} />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-rose-950">
                    Tutor Application Not Approved
                  </h2>
                  <p className="text-xs text-rose-900 leading-relaxed">
                    <strong>Reason:</strong>{' '}
                    {tutorApp.rejection_reason ||
                      tutorApp.rejection_reason_category ||
                      'Your tutor application requires updates before approval.'}
                  </p>
                  <p className="text-[11px] text-rose-700 leading-relaxed">
                    Once resolved (including completing the {TUTOR_LISTING_FEE_ETB} ETB transfer and sending your screenshot to{' '}
                    <a
                      href={EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold underline"
                    >
                      {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}
                    </a>
                    ), our team will activate your profile.
                  </p>
                </div>
              </div>
            </div>
          )}

          {effectiveStatus === 'failed' && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-5 space-y-2 shadow-xs">
              <div className="flex items-start gap-3">
                <XCircle size={20} className="text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-bold text-rose-900">Payment Verification Failed — Please Retry</h2>
                  <p className="text-xs text-rose-800 mt-1">
                    {latestPayment?.admin_notes || 'We could not verify your previous submission. Please check your transaction reference or upload a clear screenshot below.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {effectiveStatus === 'refunded' && (
            <div className="rounded-2xl bg-slate-100 border border-slate-300 p-5 space-y-1 shadow-xs">
              <h2 className="text-sm font-bold text-slate-900">Listing Refunded / Inactive</h2>
              <p className="text-xs text-slate-600">
                Your previous listing fee was refunded and your tutor listing is inactive. Submit a new {TUTOR_LISTING_FEE_ETB} ETB payment below to reactivate.
              </p>
            </div>
          )}

          {/* Step 1: Profile Prerequisite Check */}
          {missingProfileFields.length > 0 && effectiveStatus !== 'paid' && (
            <div className="rounded-2xl bg-white border-2 border-amber-300 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                  Step 1 Required Before Payment
                </p>
                <h3 className="text-sm font-bold text-slate-900">
                  Complete Your Tutor Profile &amp; Hourly Rate First
                </h3>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {missingProfileFields.map((field) => (
                    <span
                      key={field}
                      className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200"
                    >
                      • {field}
                    </span>
                  ))}
                </div>
              </div>
              <Link
                href="/profile#tutor-details"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0"
              >
                <span>Complete Profile</span>
                <ArrowRight size={14} />
              </Link>
            </div>
          )}

          {/* Alerts */}
          {errorMsg && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {statusMessage && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold flex items-start gap-2">
              <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-600" />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Fee Disclosure + Official Payment Instructions + Upload Form */}
          {effectiveStatus !== 'paid' && effectiveStatus !== 'revoked' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: Fee Summary & Official Accounts */}
              <div className="lg:col-span-5 space-y-4">
                <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      One-Time Fee
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-brand-blue text-[11px] font-bold border border-blue-200/70">
                      Lifetime Activation
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-black text-[#0B2A5B]">
                      {TUTOR_LISTING_FEE_ETB} ETB
                    </span>
                    <span className="text-xs text-slate-500 font-medium">one-time listing fee</span>
                  </div>
                  <ul className="space-y-2 text-xs text-slate-600 pt-2 border-t border-slate-100">
                    <li className="flex items-center gap-2">
                      <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                      <span>Public verified profile in Student Tutor Directory</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                      <span>Submit unlimited proposals on Tutor Job Board</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                      <span>Fast payouts via CBE &amp; Telebirr</span>
                    </li>
                  </ul>
                </div>

                {/* Official Payment Channels */}
                <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Wallet size={14} className="text-brand-blue" />
                    <span>Official Payment Accounts</span>
                  </h3>

                  {/* Telebirr */}
                  <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase text-emerald-800">
                        Telebirr
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy('telebirr', EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:underline"
                      >
                        {copiedKey === 'telebirr' ? <Check size={12} /> : <Copy size={12} />}
                        {copiedKey === 'telebirr' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="text-sm font-black text-slate-900 tracking-wide">
                      {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Account Name: <strong>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.name}</strong>
                    </p>
                  </div>

                  {/* CBE */}
                  <div className="p-3.5 rounded-xl bg-purple-50/70 border border-purple-200/80 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase text-purple-900">
                        Commercial Bank of Ethiopia (CBE)
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy('cbe', EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.accountNumber)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-900 hover:underline"
                      >
                        {copiedKey === 'cbe' ? <Check size={12} /> : <Copy size={12} />}
                        {copiedKey === 'cbe' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="text-sm font-black text-slate-900 tracking-wide">
                      {EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.accountNumber}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Account Name: <strong>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.name}</strong>
                    </p>
                  </div>

                  {/* Telegram Fast-Activation Box */}
                  <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 space-y-2">
                    <p className="text-xs font-bold text-sky-950">
                      Fast Activation via Telegram
                    </p>
                    <p className="text-[11px] text-sky-900 leading-relaxed">
                      After paying {TUTOR_LISTING_FEE_ETB} ETB via Telebirr or CBE, send your screenshot to{' '}
                      <strong>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}</strong> on Telegram (with your account phone/email) for manual verification &amp; activation.
                    </p>
                    <a
                      href={EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                    >
                      <Send size={13} />
                      <span>Send Screenshot to {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}</span>
                    </a>
                  </div>
                </div>
              </div>

              {/* Right: Receipt & Reference Submission Form */}
              <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-5">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Submit Payment Verification
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Send your payment screenshot on Telegram to {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} for manual verification, and optionally attach your receipt or reference ID below.
                  </p>
                </div>

                <form onSubmit={handleSubmitPayment} className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                      Payment Method *
                    </label>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setMethod('telebirr')}
                        className={`p-3 rounded-xl border text-xs font-bold transition-all ${
                          method === 'telebirr'
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600/30'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        Telebirr (0932508910)
                      </button>
                      <button
                        type="button"
                        onClick={() => setMethod('cbe')}
                        className={`p-3 rounded-xl border text-xs font-bold transition-all ${
                          method === 'cbe'
                            ? 'border-purple-600 bg-purple-50 text-purple-900 ring-1 ring-purple-600/30'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        CBE (1000272681353)
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                      Transaction Reference ID or Receipt Link
                    </label>
                    <input
                      type="text"
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value)}
                      placeholder={
                        method === 'telebirr'
                          ? 'e.g. DHB2P3E7LW or transactioninfo.ethiotelecom.et link'
                          : 'e.g. FT26222VM9M4 or mbreciept.cbe.com.et link'
                      }
                      disabled={effectiveStatus === 'pending' || missingProfileFields.length > 0}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-blue/20 disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                      Upload Payment Screenshot (Recommended)
                    </label>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={effectiveStatus === 'pending' || missingProfileFields.length > 0}
                      className="w-full p-4 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50/70 hover:border-brand-blue text-xs text-slate-600 flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                    >
                      <Upload size={16} className="text-brand-blue" />
                      <span>
                        {receiptFile
                          ? `Selected: ${receiptFile.name}`
                          : 'Choose Telebirr or CBE receipt screenshot (PNG/JPG)'}
                      </span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      effectiveStatus === 'pending' ||
                      missingProfileFields.length > 0
                    }
                    className="w-full py-3 px-4 rounded-xl bg-[#0B2A5B] hover:bg-[#1E4D9B] text-white text-xs font-bold shadow-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submitting ? (
                      <>
                        <Loader2 size={15} className="animate-spin text-[#C9A84C]" />
                        <span>Verifying Payment…</span>
                      </>
                    ) : effectiveStatus === 'pending' ? (
                      <span>Verification In Progress…</span>
                    ) : (
                      <>
                        <FileCheck2 size={15} className="text-[#C9A84C]" />
                        <span>
                          {effectiveStatus === 'failed'
                            ? `Retry Payment Verification (${TUTOR_LISTING_FEE_ETB} ETB)`
                            : `Submit ${TUTOR_LISTING_FEE_ETB} ETB Payment for Activation`}
                        </span>
                      </>
                    )}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* Auditable Payment History */}
          {payments.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Tutor Listing Payment History
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-[11px] uppercase">
                      <th className="py-2 pr-4 font-semibold">Date</th>
                      <th className="py-2 pr-4 font-semibold">Method</th>
                      <th className="py-2 pr-4 font-semibold">Amount</th>
                      <th className="py-2 pr-4 font-semibold">Reference</th>
                      <th className="py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 pr-4 text-slate-600">{formatDate(p.created_at)}</td>
                        <td className="py-2.5 pr-4 font-semibold uppercase text-slate-800">{p.method}</td>
                        <td className="py-2.5 pr-4 font-bold text-slate-900">{p.amount} ETB</td>
                        <td className="py-2.5 pr-4 font-mono text-[11px] text-slate-600 max-w-[180px] truncate">
                          {p.transaction_id}
                        </td>
                        <td className="py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                              p.verification_status === 'verified'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : p.verification_status === 'rejected' || p.status === 'failed'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {p.verification_status === 'verified'
                              ? 'Verified'
                              : p.verification_status === 'rejected' || p.status === 'failed'
                              ? 'Failed'
                              : 'Pending'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

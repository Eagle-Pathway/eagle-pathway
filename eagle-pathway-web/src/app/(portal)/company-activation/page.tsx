'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { getErrorMessage } from '@/utils/errorHandler';
import {
  COMPANY_LISTING_FEE_ETB,
  EAGLE_OFFICIAL_PAYMENT_CHANNELS,
  getCompanyActivationMeta,
  getCompanyMissingFields,
  isCompanyActive,
} from '@eagle-pathway/shared';
import type { Company } from '@eagle-pathway/shared';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  Send,
  ShieldCheck,
} from 'lucide-react';

export default function CompanyActivationPage() {
  const { user } = useAuthStore();
  const role = (user?.role || '').toLowerCase();
  const isCompany = role === 'company';

  const [loading, setLoading] = useState(true);
  const [company, setCompany] = useState<Company | null>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.id || !isCompany) {
      setLoading(false);
      return;
    }
    let active = true;

    async function loadData() {
      try {
        const [compRes, payRes] = await Promise.all([
          supabase.from('companies').select('*').eq('user_id', user!.id).maybeSingle(),
          supabase
            .from('payments')
            .select('id, amount, method, transaction_id, status, admin_notes, created_at')
            .eq('user_id', user!.id)
            .eq('payment_type', 'company_listing')
            .order('created_at', { ascending: false }),
        ]);
        if (compRes.error) throw compRes.error;
        if (!active) return;
        setCompany((compRes.data as Company) || null);
        setPayments(payRes.data || []);
      } catch (err) {
        if (active) setErrorMsg(getErrorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    }

    loadData();
    return () => {
      active = false;
    };
  }, [user?.id, isCompany]);

  const handleCopy = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  if (!isCompany) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-xs space-y-3">
          <Building2 className="w-10 h-10 text-slate-400 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Company Account Required</h1>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-blue text-white text-xs font-bold"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-[320px] flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-brand-blue" />
      </div>
    );
  }

  const missingFields = getCompanyMissingFields(company);
  const activation = getCompanyActivationMeta(company, payments[0] || null);
  const activeReady = isCompanyActive(company);
  const isPaid = company?.listing_payment_status === 'paid';

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-16">
      <div className="border-b border-slate-200/80 pb-4">
        <p className="text-[11px] font-semibold text-indigo-700 uppercase tracking-wider">
          One-Time Company Activation
        </p>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Company Activation ({COMPANY_LISTING_FEE_ETB} ETB One-Time)
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Once both your 999 ETB payment and Admin company profile verification are approved manually, you can publish unlimited vacancies with zero recurring or per-post fees.
        </p>
      </div>

      {/* Decoupled Two-Step Status Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <CreditCard size={15} className="text-brand-blue" />
              Step 1: Finance Fee Status
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border capitalize ${
                company?.listing_payment_status === 'paid'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : company?.listing_payment_status === 'pending'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {company?.listing_payment_status || 'unpaid'}
            </span>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            {isPaid
              ? 'Your one-time 999 ETB fee is approved. No renewal or extra vacancy fees apply.'
              : 'Pay 999 ETB using Telebirr (0932508910) or CBE (1000272681353) and send your screenshot to @eagle_tutorials_services on Telegram.'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <ShieldCheck size={15} className="text-indigo-700" />
              Step 2: Admin Profile Verification
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border capitalize ${
                company?.verification_status === 'approved' && company?.is_verified
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : company?.verification_status === 'rejected' || company?.verification_status === 'suspended'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {company ? company.verification_status : 'Not Submitted'}
            </span>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            {company?.admin_notes
              ? `Admin note: ${company.admin_notes}`
              : activation.description}
          </p>
          <Link
            href="/company-profile"
            className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:underline pt-1"
          >
            <span>{company ? 'Edit Company Profile' : 'Complete Company Profile First'}</span>
            <ArrowRight size={13} />
          </Link>
        </div>
      </div>

      {activeReady && (
        <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold">Your Company Account Is Fully Activated!</h3>
              <p className="text-xs text-emerald-800 mt-0.5">
                Both Finance fee approval and Admin profile verification are complete. You can now post vacancies and browse verified tutors.
              </p>
            </div>
          </div>
          <Link
            href="/company-vacancies"
            className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 shrink-0"
          >
            Create a Vacancy
          </Link>
        </div>
      )}

      {missingFields.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-3">
          <span>
            Please complete your mandatory Company Profile fields before Admin can approve your organization:{' '}
            <strong>{missingFields.join(', ')}</strong>.
          </span>
          <Link
            href="/company-profile"
            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold shrink-0"
          >
            Go to Profile
          </Link>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2.5">
          <AlertCircle size={16} className="shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Official Payment Channels & Telegram Manual Activation Instructions */}
      {!isPaid && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">
              Official Payment Accounts ({COMPANY_LISTING_FEE_ETB} ETB One-Time)
            </h2>

            <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200/80 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase text-brand-blue">
                  {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.label}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy('telebirr', EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber)}
                  className="text-[11px] font-bold text-brand-blue inline-flex items-center gap-1"
                >
                  {copiedKey === 'telebirr' ? <Check size={12} /> : <Copy size={12} />}
                  {copiedKey === 'telebirr' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-lg font-extrabold text-slate-900 font-mono">
                {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber}
              </p>
              <p className="text-[11px] text-slate-600">
                Account Holder: <strong>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.name}</strong>
              </p>
            </div>

            <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase text-emerald-800">
                  {EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.bankName}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy('cbe', EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.accountNumber)}
                  className="text-[11px] font-bold text-emerald-800 inline-flex items-center gap-1"
                >
                  {copiedKey === 'cbe' ? <Check size={12} /> : <Copy size={12} />}
                  {copiedKey === 'cbe' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-lg font-extrabold text-slate-900 font-mono">
                {EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.accountNumber}
              </p>
              <p className="text-[11px] text-slate-600">
                Account Holder: <strong>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.name}</strong>
              </p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-slate-900">
                Send Payment Screenshot on Telegram for Activation
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                All company activation payments are verified manually by our team. You do not need to upload any file here.
              </p>
              <ol className="space-y-2 text-xs text-slate-700 list-decimal pl-4">
                <li>
                  Transfer <strong>{COMPANY_LISTING_FEE_ETB} ETB</strong> to Telebirr (<strong>0932508910</strong>) or CBE (<strong>1000272681353</strong>).
                </li>
                <li>
                  Send your transfer screenshot along with your registered <strong>Company Name</strong> and{' '}
                  <strong>{company?.contact_email || user?.email || 'Company Email'}</strong> to{' '}
                  <strong>@eagle_tutorials_services</strong> on Telegram.
                </li>
                <li>
                  Our team confirms your payment and completes your company verification so you can start posting vacancies.
                </li>
              </ol>
            </div>

            <a
              href={EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
            >
              <Send size={14} />
              <span>Send Screenshot to {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}</span>
              <ExternalLink size={12} />
            </a>
          </div>
        </div>
      )}

      {/* Recorded Payment History (when approved/refunded by Admin) */}
      {payments.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Recorded Activation Payments</h3>
          <div className="divide-y divide-slate-100">
            {payments.map((p) => (
              <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-bold text-slate-900">
                    {p.amount} ETB · {(p.method || 'telebirr').toUpperCase()} ·{' '}
                    <span className="font-mono">{p.transaction_id}</span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Recorded {new Date(p.created_at).toLocaleString()}
                    {p.admin_notes ? ` · Note: ${p.admin_notes}` : ''}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border capitalize ${
                    p.status === 'approved'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : p.status === 'pending'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {p.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import {
  getCompanyActivationMeta,
  getCompanyMissingFields,
  isCompanyActive,
  TUTOR_LISTING_FEE_ETB,
} from '@eagle-pathway/shared';
import type { Company } from '@eagle-pathway/shared';
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  Building2,
  CheckCircle2,
  CreditCard,
  FileCheck,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';

interface CompanyDashboardPanelProps {
  userId?: string;
  fullName?: string | null;
  timeGreeting: string;
}

export default function CompanyDashboardPanel({
  userId,
  fullName,
  timeGreeting,
}: CompanyDashboardPanelProps) {
  const [company, setCompany] = useState<Company | null>(null);
  const [vacancies, setVacancies] = useState<any[]>([]);
  const [applicantCount, setApplicantCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;
    let active = true;

    async function loadCompanyDashboard() {
      try {
        const { data: comp } = await supabase
          .from('companies')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle();

        if (!active) return;
        setCompany((comp as Company) || null);

        const { data: jobs } = await supabase
          .from('tutor_job_posts')
          .select('id, status, positions_count, vacancy_title, grade, place, created_at')
          .eq('posted_by', userId)
          .eq('poster_type', 'company')
          .order('created_at', { ascending: false });

        if (!active) return;
        const jobList = (jobs as any[]) || [];
        setVacancies(jobList);

        if (jobList.length > 0) {
          const jobIds = jobList.map((j) => j.id);
          const { count } = await supabase
            .from('tutor_job_applications')
            .select('id', { count: 'exact', head: true })
            .in('job_post_id', jobIds);
          if (active) setApplicantCount(count || 0);
        }
      } catch (err) {
        console.warn('Company dashboard load error:', err);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadCompanyDashboard();
    return () => {
      active = false;
    };
  }, [userId]);

  if (loading) {
    return (
      <div className="min-h-[320px] flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-brand-blue" />
      </div>
    );
  }

  const missingFields = getCompanyMissingFields(company);
  const activation = getCompanyActivationMeta(company);
  const activeReady = isCompanyActive(company);
  const openCount = vacancies.filter((v) => v.status === 'open').length;
  const pendingCount = vacancies.filter((v) => v.status === 'submitted').length;

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 mb-1">
            <Building2 size={14} />
            <span>Company &amp; Agency Workspace</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            {timeGreeting}, {company?.company_name || fullName || 'Partner'}!
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Manage your organization profile, 999 ETB activation, tutoring vacancies, and tutor applicants.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/company-vacancies"
            className="px-3.5 py-2 rounded-xl bg-brand-blue text-white text-xs font-semibold hover:bg-brand-blue/90 shadow-xs transition-colors"
          >
            Manage Vacancies
          </Link>
          <Link
            href="/tutors"
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-50 shadow-xs transition-colors"
          >
            Browse Tutors
          </Link>
        </div>
      </div>

      {/* Missing Company Profile Notice */}
      {missingFields.length > 0 && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-4 md:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-amber-100 text-amber-700 shrink-0 mt-0.5">
              <AlertCircle size={18} />
            </div>
            <div>
              <h3 className="text-xs font-bold text-amber-950 uppercase tracking-wider">
                Complete Your Organization Profile
              </h3>
              <p className="text-xs text-amber-900 mt-0.5">
                Missing required details: <span className="font-semibold">{missingFields.join(', ')}</span>.
              </p>
            </div>
          </div>
          <Link
            href="/company-profile"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 shrink-0"
          >
            <span>Complete Profile</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      )}

      {/* Two-Key Activation Lock Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <CreditCard size={14} className="text-brand-blue" />
              1. Finance Payment ({TUTOR_LISTING_FEE_ETB} ETB One-Time)
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                company?.listing_payment_status === 'paid'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : company?.listing_payment_status === 'pending'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {company?.listing_payment_status === 'paid'
                ? 'Approved'
                : company?.listing_payment_status === 'pending'
                ? 'Under Review'
                : company?.listing_payment_status === 'failed'
                ? 'Declined'
                : company?.listing_payment_status === 'refunded'
                ? 'Refunded'
                : 'Unpaid'}
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {company?.listing_payment_status === 'paid'
              ? 'Your one-time 999 ETB company listing fee is approved. You will not be charged again for vacancies.'
              : 'Pay 999 ETB via Telebirr (0932508910) or CBE (1000272681353) and send your screenshot on Telegram (@eagle_tutorials_services).'}
          </p>
          <Link
            href="/company-activation"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-blue hover:underline"
          >
            <span>{company?.listing_payment_status === 'paid' ? 'View Payment Status' : 'View Payment Instructions'}</span>
            <ArrowRight size={13} />
          </Link>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <FileCheck size={14} className="text-indigo-700" />
              2. Admin Organization Verification
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                company?.verification_status === 'approved' && company?.is_verified
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : company?.verification_status === 'suspended' || company?.verification_status === 'rejected'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {company?.verification_status === 'approved' && company?.is_verified
                ? 'Verified'
                : company?.verification_status === 'suspended'
                ? 'Suspended'
                : company?.verification_status === 'rejected'
                ? 'Rejected'
                : 'Pending Admin Review'}
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {activation.description}
          </p>
          <Link
            href="/company-profile"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700 hover:underline"
          >
            <span>Review Organization Details</span>
            <ArrowRight size={13} />
          </Link>
        </div>
      </div>

      {/* Combined Activation Banner */}
      <div
        className={`rounded-2xl p-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          activeReady
            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
            : 'bg-slate-50 border-slate-200 text-slate-800'
        }`}
      >
        <div className="flex items-start gap-3">
          {activeReady ? (
            <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
          )}
          <div>
            <h3 className="text-sm font-bold">{activation.label}</h3>
            <p className="text-xs opacity-85 mt-0.5">
              {activeReady
                ? 'Both Finance fee approval and Admin profile verification are complete. You can publish vacancies and browse verified tutors.'
                : 'Both Finance 999 ETB payment approval and Admin profile verification must be approved before publishing vacancies.'}
            </p>
          </div>
        </div>
        {!activeReady && (
          <Link
            href={company?.listing_payment_status !== 'paid' ? '/company-activation' : '/company-profile'}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 shrink-0 self-start sm:self-auto"
          >
            Check Activation Steps
          </Link>
        )}
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Open Vacancies</span>
            <Briefcase size={16} className="text-brand-blue" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{openCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">{pendingCount} pending admin approval</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Tutor Applicants</span>
            <Users size={16} className="text-indigo-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{applicantCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Across {vacancies.length} total vacancies</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Publishing Mode</span>
            <CheckCircle2 size={16} className="text-emerald-600" />
          </div>
          <p className="text-base font-bold text-slate-900 mt-2">
            {company?.can_direct_publish ? 'Direct Publish Trusted' : 'Admin Moderated'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {company?.can_direct_publish
              ? 'New vacancies publish immediately'
              : 'New vacancies go live after Admin review'}
          </p>
        </div>
      </div>
    </div>
  );
}

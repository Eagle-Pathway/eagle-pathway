'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import {
  Building2,
  Search,
  CheckCircle2,
  XCircle,
  Ban,
  RotateCcw,
  FileText,
  ExternalLink,
  Phone,
  Mail,
  Send,
  ShieldCheck,
  DollarSign,
  History,
  X,
  Download,
  Sparkles,
} from 'lucide-react';
import {
  COMPANY_LISTING_FEE_ETB,
  COMPANY_ORGANIZATION_TYPE_LABELS,
  getCompanyActivationDisplayState,
  isCompanyActive,
  type Company,
  type CompanyAuditLog,
} from '@eagle-pathway/shared';
import { TableSkeleton } from '@/components/ui/TableSkeleton';
import { useToast } from '@/components/ui/Feedback';

export default function AdminCompaniesPage() {
  const showToast = useToast();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'pending' | 'active' | 'rejected' | 'all'>('pending');

  const [selected, setSelected] = useState<Company | null>(null);
  const [auditLogs, setAuditLogs] = useState<CompanyAuditLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [reasonInput, setReasonInput] = useState('');
  const [docViewer, setDocViewer] = useState<{ url: string; label: string; isPdf: boolean } | null>(null);

  async function fetchCompanies() {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('companies')
        .select('*, user:users!companies_user_id_fkey(id, full_name, email, phone, is_suspended, is_archived)')
        .order('created_at', { ascending: false });

      if (error) {
        const { data: fallback } = await supabase
          .from('companies')
          .select('*')
          .order('created_at', { ascending: false });
        setCompanies((fallback as Company[]) || []);
      } else {
        setCompanies((data as unknown as Company[]) || []);
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to load companies.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchCompanies();
  }, []);

  async function openCompanyDossier(company: Company) {
    setSelected(company);
    setReasonInput(company.admin_notes || '');
    setLoadingAudit(true);
    try {
      const { data } = await supabase
        .from('company_audit_logs')
        .select('*, actor:users!company_audit_logs_actor_user_id_fkey(id, full_name, email)')
        .eq('company_id', company.id)
        .order('created_at', { ascending: false });
      setAuditLogs((data as unknown as CompanyAuditLog[]) || []);
    } catch {
      setAuditLogs([]);
    } finally {
      setLoadingAudit(false);
    }
  }

  async function getAuthHeaders(): Promise<Record<string, string>> {
    const { data: { session } } = await supabase.auth.getSession();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;
    return headers;
  }

  async function handleVerifyAction(
    company: Company,
    action: 'approve' | 'reject' | 'suspend' | 'reinstate' | 'toggle_direct_publish'
  ) {
    if ((action === 'reject' || action === 'suspend') && !reasonInput.trim()) {
      showToast('error', 'Please enter a reason before rejecting or suspending.');
      return;
    }

    setActionLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/companies/verify', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          companyId: company.id,
          action,
          reason: reasonInput.trim() || undefined,
          canDirectPublish: action === 'toggle_direct_publish' ? !company.can_direct_publish : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Action failed.');

      if (action === 'approve' || action === 'reinstate') {
        showToast(
          'success',
          json.activatedNow
            ? `${company.company_name} profile verified & fully activated!`
            : `${company.company_name} profile approved (awaiting Finance 999 ETB payment confirmation).`
        );
      } else if (action === 'toggle_direct_publish') {
        showToast('success', `Direct vacancy publishing ${json.can_direct_publish ? 'enabled' : 'disabled'}.`);
      } else {
        showToast('success', `Company marked ${action === 'reject' ? 'rejected' : 'suspended'}.`);
      }

      await fetchCompanies();
      const { data: refreshed } = await supabase
        .from('companies')
        .select('*, user:users!companies_user_id_fkey(id, full_name, email, phone, is_suspended, is_archived)')
        .eq('id', company.id)
        .maybeSingle();
      if (refreshed) {
        await openCompanyDossier(refreshed as unknown as Company);
      } else {
        setSelected(null);
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to update company.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleViewCompanyDoc(path: string | null | undefined, label: string) {
    if (!path) {
      showToast('error', `${label} was not uploaded.`);
      return;
    }
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/companies/sign-doc', {
        method: 'POST',
        headers,
        body: JSON.stringify({ path }),
      });
      const json = await res.json();
      if (!res.ok || !json.url) throw new Error(json.error || 'Failed to open document.');
      const lower = String(json.url).toLowerCase();
      const isPdf = lower.includes('.pdf') && !lower.includes('.png') && !lower.includes('.jpg') && !lower.includes('.jpeg');
      setDocViewer({ url: json.url, label, isPdf });
    } catch (err: any) {
      showToast('error', err?.message || `Could not open ${label}.`);
    }
  }

  const counts = useMemo(() => {
    const pending = companies.filter((c) => c.verification_status === 'pending').length;
    const active = companies.filter((c) => isCompanyActive(c, c.user)).length;
    const rejected = companies.filter(
      (c) => c.verification_status === 'rejected' || c.verification_status === 'suspended'
    ).length;
    return { pending, active, rejected, all: companies.length };
  }, [companies]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      const matchesTab =
        tab === 'all' ||
        (tab === 'pending' && c.verification_status === 'pending') ||
        (tab === 'active' && isCompanyActive(c, c.user)) ||
        (tab === 'rejected' && (c.verification_status === 'rejected' || c.verification_status === 'suspended'));
      if (!matchesTab) return false;
      if (!q) return true;
      return (
        c.company_name.toLowerCase().includes(q) ||
        c.representative_name.toLowerCase().includes(q) ||
        c.contact_email.toLowerCase().includes(q) ||
        c.contact_phone.toLowerCase().includes(q) ||
        c.city_location.toLowerCase().includes(q)
      );
    });
  }, [companies, search, tab]);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Organization Network</p>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
            Company Verification &amp; Governance
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Admin verifies company profiles independently while Finance verifies the {COMPANY_LISTING_FEE_ETB} ETB fee on Receipts. Activation requires both.
          </p>
        </div>

        <Link
          href="/finance"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shadow-xs"
        >
          <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
          <span>Go to Finance Receipts</span>
        </Link>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Pending Verification</p>
          <p className="text-2xl font-bold text-amber-700 mt-1">{counts.pending}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Fully Active</p>
          <p className="text-2xl font-bold text-emerald-700 mt-1">{counts.active}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Rejected / Suspended</p>
          <p className="text-2xl font-bold text-rose-700 mt-1">{counts.rejected}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Total Companies</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">{counts.all}</p>
        </div>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/70 w-max">
          {([
            ['pending', `Pending (${counts.pending})`],
            ['active', `Active (${counts.active})`],
            ['rejected', `Rejected / Suspended (${counts.rejected})`],
            ['all', `All (${counts.all})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                tab === key ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, rep, phone, city..."
            className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
          />
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
          <table className="w-full">
            <tbody>
              <TableSkeleton cols={5} rows={6} />
            </tbody>
          </table>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200/80 p-12 text-center text-xs text-slate-500">
          <Building2 className="w-9 h-9 text-slate-300 mx-auto mb-2" />
          No companies found in this category.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200/70 text-xs">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold text-slate-500 uppercase text-[11px]">Organization</th>
                  <th className="px-4 py-3 text-left font-semibold text-slate-500 uppercase text-[11px]">Representative</th>
                  <th className="px-4 py-3 text-left font-semibold text-slate-500 uppercase text-[11px]">Profile Review</th>
                  <th className="px-4 py-3 text-left font-semibold text-slate-500 uppercase text-[11px]">999 ETB Fee</th>
                  <th className="px-4 py-3 text-left font-semibold text-slate-500 uppercase text-[11px]">Overall</th>
                  <th className="px-4 py-3 text-right font-semibold text-slate-500 uppercase text-[11px]">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((c) => {
                  const active = isCompanyActive(c, c.user);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/50">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{c.company_name}</div>
                        <div className="text-[11px] text-slate-500">
                          {COMPANY_ORGANIZATION_TYPE_LABELS[c.organization_type] || c.organization_type} · {c.city_location}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">{c.representative_name}</div>
                        <div className="text-[11px] text-slate-500">{c.contact_phone} · {c.contact_email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border capitalize ${
                            c.verification_status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : c.verification_status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {c.verification_status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border capitalize ${
                            c.listing_payment_status === 'paid'
                              ? 'bg-blue-50 text-brand-blue border-blue-200'
                              : c.listing_payment_status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : c.listing_payment_status === 'failed' || c.listing_payment_status === 'refunded'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {c.listing_payment_status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {active ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            <ShieldCheck className="w-3 h-3" /> Active
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-slate-500 capitalize">
                            {getCompanyActivationDisplayState(c).replace(/_/g, ' ')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openCompanyDossier(c)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold"
                        >
                          Inspect &amp; Verify
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Company Inspection & Verification Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-brand-blue">
                  {COMPANY_ORGANIZATION_TYPE_LABELS[selected.organization_type] || selected.organization_type}
                </p>
                <h2 className="text-lg font-bold text-slate-900">{selected.company_name}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {/* Two Independent Status Indicators */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                  <p className="text-[10px] font-bold uppercase text-slate-400">1. Admin Profile Verification</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5 capitalize">{selected.verification_status}</p>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                  <p className="text-[10px] font-bold uppercase text-slate-400">2. Finance 999 ETB Fee Verification</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5 capitalize">
                    {selected.listing_payment_status}{' '}
                    <Link
                      href={`/finance?tab=receipts&search=${encodeURIComponent(selected.company_name)}`}
                      className="text-brand-blue text-[11px] underline ml-1"
                    >
                      Review in Finance
                    </Link>
                  </p>
                </div>
              </div>

              {/* Organization & Rep Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white border border-slate-200 rounded-xl p-4">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Representative</span>
                  <p className="font-bold text-slate-900">
                    {selected.representative_name}
                    {selected.representative_title ? ` (${selected.representative_title})` : ''}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">City / Location</span>
                  <p className="font-bold text-slate-900">{selected.city_location}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Contact Phone &amp; Email</span>
                  <div className="flex flex-wrap gap-3 mt-0.5">
                    <a href={`tel:${selected.contact_phone}`} className="font-bold text-emerald-700 inline-flex items-center gap-1 hover:underline">
                      <Phone className="w-3 h-3" /> {selected.contact_phone}
                    </a>
                    <a href={`mailto:${selected.contact_email}`} className="font-bold text-slate-700 inline-flex items-center gap-1 hover:underline">
                      <Mail className="w-3 h-3" /> {selected.contact_email}
                    </a>
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Telegram (Optional)</span>
                  <div className="flex flex-wrap gap-3 mt-0.5">
                    {selected.telegram_username ? (
                      <a
                        href={`https://t.me/${selected.telegram_username.replace('@', '')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-bold text-brand-blue inline-flex items-center gap-1 hover:underline"
                      >
                        <Send className="w-3 h-3" /> @{selected.telegram_username.replace('@', '')}
                      </a>
                    ) : (
                      <span className="text-slate-400">No handle</span>
                    )}
                    {selected.telegram_channel_url && (
                      <a
                        href={selected.telegram_channel_url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-bold text-brand-blue inline-flex items-center gap-1 hover:underline"
                      >
                        Channel/Group <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                <p className="text-[10px] font-bold uppercase text-slate-500">Overview</p>
                <p className="text-slate-700 leading-relaxed">{selected.overview}</p>
                {selected.focus_subjects?.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {selected.focus_subjects.map((s) => (
                      <span key={s} className="px-2 py-0.5 rounded bg-blue-50 text-brand-blue text-[10px] font-semibold">
                        {s}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Optional Legal Documents */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                <p className="text-[10px] font-bold uppercase text-slate-500">
                  Registration &amp; Documents ({selected.has_formal_registration ? 'Formal Registration' : 'Independent Telegram Agency'})
                </p>
                {selected.tin_number && (
                  <p className="text-slate-700">TIN: <strong>{selected.tin_number}</strong></p>
                )}
                <div className="flex flex-wrap gap-2">
                  {selected.business_license_url && (
                    <button
                      type="button"
                      onClick={() => handleViewCompanyDoc(selected.business_license_url, 'Business License')}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5 text-brand-blue" /> View Business License
                    </button>
                  )}
                  {selected.tin_certificate_url && (
                    <button
                      type="button"
                      onClick={() => handleViewCompanyDoc(selected.tin_certificate_url, 'TIN Certificate')}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5 text-brand-blue" /> View TIN Certificate
                    </button>
                  )}
                  {!selected.business_license_url && !selected.tin_certificate_url && (
                    <span className="text-slate-400 italic">No optional formal documents uploaded (eligible for manual Telegram verification).</span>
                  )}
                </div>
              </div>

              {/* Direct Publish Flag & Reason */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-brand-blue" />
                      Trusted Direct Vacancy Publishing
                    </p>
                    <p className="text-[11px] text-slate-500">
                      When disabled (default), new vacancies wait for Admin approval before going public.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleVerifyAction(selected, 'toggle_direct_publish')}
                    className={`px-3 py-1.5 rounded-xl font-bold text-xs border ${
                      selected.can_direct_publish
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                        : 'bg-slate-100 text-slate-700 border-slate-300'
                    }`}
                  >
                    {selected.can_direct_publish ? 'Direct Publish: ON' : 'Direct Publish: OFF'}
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Admin Review Reason / Notes (required for Reject or Suspend)
                  </label>
                  <input
                    type="text"
                    value={reasonInput}
                    onChange={(e) => setReasonInput(e.target.value)}
                    placeholder="e.g. Verified Telegram agency via @eagle_tutorials_services"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {selected.verification_status !== 'approved' && selected.verification_status !== 'suspended' && (
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => handleVerifyAction(selected, 'approve')}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve Company Profile
                    </button>
                  )}
                  {selected.verification_status === 'suspended' && (
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => handleVerifyAction(selected, 'reinstate')}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Reinstate Company
                    </button>
                  )}
                  {selected.verification_status !== 'rejected' && (
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => handleVerifyAction(selected, 'reject')}
                      className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold inline-flex items-center gap-1.5"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject Profile
                    </button>
                  )}
                  {selected.verification_status !== 'suspended' && (
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => handleVerifyAction(selected, 'suspend')}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5"
                    >
                      <Ban className="w-3.5 h-3.5" /> Suspend Company
                    </button>
                  )}
                </div>
              </div>

              {/* Immutable Audit Trail */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" /> Governance Audit Trail
                </p>
                {loadingAudit ? (
                  <p className="text-slate-400">Loading audit history…</p>
                ) : auditLogs.length === 0 ? (
                  <p className="text-slate-400 italic">No audit events recorded yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {auditLogs.map((log) => (
                      <div key={log.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 flex items-start justify-between gap-2">
                        <div>
                          <span className="font-bold text-slate-800">{log.action.replace(/_/g, ' ')}</span>
                          {log.reason && <p className="text-slate-600 mt-0.5">{log.reason}</p>}
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            By {log.actor?.full_name || log.actor?.email || 'System / Company'}
                          </p>
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {new Date(log.created_at).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Document Viewer Modal */}
      {docViewer && (
        <div className="fixed inset-0 z-[60] bg-slate-900/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">{docViewer.label}</h3>
              <div className="flex items-center gap-2">
                <a
                  href={docViewer.url}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Open Original
                </a>
                <button type="button" onClick={() => setDocViewer(null)} className="p-2 rounded-full hover:bg-slate-100">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100 p-4 overflow-auto flex items-center justify-center min-h-[400px]">
              {docViewer.isPdf ? (
                <iframe src={docViewer.url} title={docViewer.label} className="w-full h-[70vh] rounded-xl bg-white" />
              ) : (
                <img src={docViewer.url} alt={docViewer.label} className="max-w-full max-h-[70vh] object-contain rounded-xl bg-white" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

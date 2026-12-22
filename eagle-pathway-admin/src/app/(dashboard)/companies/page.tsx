'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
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
  Briefcase,
  PauseCircle,
  Users,
  MessageSquare,
  Link2,
  Check,
  Copy,
  UserCheck,
  MapPin,
  Clock,
  Loader2,
} from 'lucide-react';
import {
  COMPANY_LISTING_FEE_ETB,
  COMPANY_ORGANIZATION_TYPE_LABELS,
  getCompanyActivationDisplayState,
  isCompanyActive,
  getTutorJobShareUrl,
  formatJobStartTime,
  getApplicationStatusMeta,
  type Company,
  type CompanyAuditLog,
  type JobApplicantDossier,
} from '@eagle-pathway/shared';
import { TableSkeleton } from '@/components/ui/TableSkeleton';
import { useToast } from '@/components/ui/Feedback';

interface CompanyVacancyRow {
  id: string;
  created_at: string;
  place: string;
  grade: string;
  mode?: string;
  subjects: string[];
  session_hours: number;
  days_per_week: number;
  start_time: string;
  hourly_rate: number;
  gender_preference?: string;
  status: 'submitted' | 'verified' | 'open' | 'paused' | 'hired' | 'closed';
  company_id?: string | null;
  posted_by?: string | null;
  poster_type?: string | null;
  vacancy_title?: string | null;
  employment_type?: string | null;
  positions_count?: number | null;
  application_deadline?: string | null;
  notes?: string | null;
  verified_at?: string | null;
  applicant_count?: number;
  hired_count?: number;
  company?: Company | null;
}

function AdminCompaniesContent() {
  const showToast = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [mainView, setMainView] = useState<'profiles' | 'vacancies'>(
    searchParams.get('view') === 'vacancies' ? 'vacancies' : 'profiles'
  );
  const [companyFilterId, setCompanyFilterId] = useState<string>(
    searchParams.get('companyId') || ''
  );

  const [companies, setCompanies] = useState<Company[]>([]);
  const [vacancies, setVacancies] = useState<CompanyVacancyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'pending' | 'active' | 'rejected' | 'all'>('pending');
  const [vacancyTab, setVacancyTab] = useState<'pending' | 'open' | 'paused' | 'closed' | 'all'>('pending');

  const [selected, setSelected] = useState<Company | null>(null);
  const [auditLogs, setAuditLogs] = useState<CompanyAuditLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [reasonInput, setReasonInput] = useState('');
  const [docViewer, setDocViewer] = useState<{ url: string; label: string; isPdf: boolean } | null>(null);

  // Company Vacancy Applicants Modal
  const [selectedVacancy, setSelectedVacancy] = useState<CompanyVacancyRow | null>(null);
  const [vacancyApplicants, setVacancyApplicants] = useState<JobApplicantDossier[]>([]);
  const [loadingApplicants, setLoadingApplicants] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  useEffect(() => {
    const viewParam = searchParams.get('view');
    const cidParam = searchParams.get('companyId');
    if (viewParam === 'vacancies') setMainView('vacancies');
    else if (viewParam === 'profiles') setMainView('profiles');
    if (cidParam !== null) setCompanyFilterId(cidParam);
  }, [searchParams]);

  async function fetchCompanies() {
    setLoading(true);
    try {
      const COMPANY_COLS =
        'id, user_id, company_name, organization_type, representative_name, representative_title, city_location, contact_phone, contact_email, telegram_username, telegram_channel_url, overview, focus_subjects, has_formal_registration, tin_number, business_license_url, tin_certificate_url, verification_status, is_verified, listing_payment_status, can_direct_publish, admin_notes, verified_at, created_at, updated_at';

      const [compRes, vacRes] = await Promise.all([
        supabase
          .from('companies')
          .select(`${COMPANY_COLS}, user:users!companies_user_id_fkey(id, full_name, email, phone, is_suspended, is_archived)`)
          .order('created_at', { ascending: false })
          .limit(200),
        supabase
          .from('tutor_job_posts')
          .select(
            `id, created_at, place, grade, mode, subjects, session_hours, days_per_week, start_time, hourly_rate, gender_preference, status, company_id, posted_by, poster_type, vacancy_title, employment_type, positions_count, application_deadline, notes, verified_at, company:companies(${COMPANY_COLS})`
          )
          .eq('poster_type', 'company')
          .order('created_at', { ascending: false })
          .limit(200),
      ]);

      if (compRes.error) {
        const { data: fallback } = await supabase
          .from('companies')
          .select(COMPANY_COLS)
          .order('created_at', { ascending: false })
          .limit(200);
        setCompanies((fallback as Company[]) || []);
      } else {
        setCompanies((compRes.data as unknown as Company[]) || []);
      }

      if (!vacRes.error && vacRes.data) {
        const rawVacancies = vacRes.data as unknown as CompanyVacancyRow[];
        const jobIds = rawVacancies.map((v) => v.id).filter(Boolean);
        const countByJob = new Map<string, number>();
        const hiredByJob = new Map<string, number>();

        if (jobIds.length > 0) {
          const { data: rpcCounts, error: rpcErr } = await supabase.rpc('get_job_applicant_counts', {
            p_job_ids: jobIds,
          });

          if (!rpcErr && Array.isArray(rpcCounts)) {
            for (const row of rpcCounts as Array<{
              job_post_id: string;
              applicant_count?: number;
              total_count?: number;
              hired_count?: number;
            }>) {
              countByJob.set(row.job_post_id, Number(row.applicant_count ?? row.total_count ?? 0));
              hiredByJob.set(row.job_post_id, Number(row.hired_count ?? 0));
            }
          } else {
            const batches: string[][] = [];
            for (let i = 0; i < jobIds.length; i += 200) {
              batches.push(jobIds.slice(i, i + 200));
            }
            const batchResults = await Promise.all(
              batches.map((batch) =>
                supabase
                  .from('tutor_job_applications')
                  .select('job_post_id, status')
                  .in('job_post_id', batch)
                  .limit(1000)
              )
            );
            for (const res of batchResults) {
              for (const app of (res.data || []) as { job_post_id: string; status: string }[]) {
                countByJob.set(app.job_post_id, (countByJob.get(app.job_post_id) || 0) + 1);
                if (app.status === 'hired') {
                  hiredByJob.set(app.job_post_id, (hiredByJob.get(app.job_post_id) || 0) + 1);
                }
              }
            }
          }
        }

        const enrichedVacancies = rawVacancies.map((v) => ({
          ...v,
          applicant_count: countByJob.get(v.id) || 0,
          hired_count: hiredByJob.get(v.id) || 0,
        }));
        setVacancies(enrichedVacancies);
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
      window.dispatchEvent(new Event('company_count_updated'));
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

  const vacancyStatsByCompany = useMemo(() => {
    const map = new Map<string, { total: number; pending: number; open: number }>();
    for (const v of vacancies) {
      if (!v.company_id) continue;
      const cur = map.get(v.company_id) || { total: 0, pending: 0, open: 0 };
      cur.total += 1;
      if (v.status === 'submitted' || v.status === 'verified') cur.pending += 1;
      if (v.status === 'open') cur.open += 1;
      map.set(v.company_id, cur);
    }
    return map;
  }, [vacancies]);

  const vacancyCounts = useMemo(() => {
    const scoped = companyFilterId
      ? vacancies.filter((v) => v.company_id === companyFilterId)
      : vacancies;
    const pending = scoped.filter((v) => v.status === 'submitted' || v.status === 'verified').length;
    const open = scoped.filter((v) => v.status === 'open').length;
    const paused = scoped.filter((v) => v.status === 'paused').length;
    const closed = scoped.filter((v) => v.status === 'hired' || v.status === 'closed').length;
    return { pending, open, paused, closed, all: scoped.length };
  }, [vacancies, companyFilterId]);

  const filteredVacancies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vacancies.filter((v) => {
      if (companyFilterId && v.company_id !== companyFilterId) return false;
      const matchesTab =
        vacancyTab === 'all' ||
        (vacancyTab === 'pending' && (v.status === 'submitted' || v.status === 'verified')) ||
        (vacancyTab === 'open' && v.status === 'open') ||
        (vacancyTab === 'paused' && v.status === 'paused') ||
        (vacancyTab === 'closed' && (v.status === 'hired' || v.status === 'closed'));
      if (!matchesTab) return false;
      if (!q) return true;
      return (
        (v.vacancy_title || '').toLowerCase().includes(q) ||
        (v.company?.company_name || '').toLowerCase().includes(q) ||
        (v.place || '').toLowerCase().includes(q) ||
        (v.grade || '').toLowerCase().includes(q) ||
        (v.subjects || []).some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [vacancies, companyFilterId, vacancyTab, search]);

  async function fetchVacancyApplicants(vacancy: CompanyVacancyRow) {
    setSelectedVacancy(vacancy);
    setLoadingApplicants(true);
    try {
      const { data, error } = await supabase.rpc('get_job_applicants_for_poster', {
        p_job_id: vacancy.id,
      });
      if (error) throw error;
      setVacancyApplicants((data as JobApplicantDossier[]) || []);
    } catch (err: any) {
      showToast('error', err?.message || 'Could not load applicants for this vacancy.');
      setVacancyApplicants([]);
    } finally {
      setLoadingApplicants(false);
    }
  }

  function generateTelegramBlock(job: CompanyVacancyRow): string {
    const isClosed = job.status === 'hired' || job.status === 'closed';
    const headerTag = isClosed ? '#Closed' : '#Open';
    const modeTag = job.mode ? `[${job.mode.toUpperCase()}]` : '[HYBRID]';
    const subjectsStr = (job.subjects || []).join(', ') || 'General Subjects';
    const genderStr =
      job.gender_preference === 'female'
        ? 'Female tutors only'
        : job.gender_preference === 'male'
        ? 'Male tutors only'
        : 'Both Female and Male can apply';
    const shareUrl = getTutorJobShareUrl(job.id);

    return `${headerTag}${job.vacancy_title ? ` — ${job.vacancy_title}` : ''}

- Organization: ${job.company?.company_name || 'Verified Education Organization'}
- Place: ${job.place || 'Addis Ababa'}
- Grade: ${job.grade || 'Any'} Level
- Mode: Online or in-person ${modeTag}
- Subject: ${subjectsStr}
- Session: ${job.session_hours || 2}hr/day
- Days: ${job.days_per_week || 3} days/week
- Start Time: ${formatJobStartTime(job.start_time)}
- Hourly amount: ${job.hourly_rate || 500} birr / hr
- Positions: ${job.positions_count || 1}
- Who can apply: ${genderStr}

Available to start immediately

View & Apply: ${shareUrl}
To Apply, Contact @eagle_tutorials_services
Join Our Channel: https://t.me/EagleTutorialsServices`;
  }

  async function handleCopyTelegram(job: CompanyVacancyRow) {
    try {
      await navigator.clipboard.writeText(generateTelegramBlock(job));
      setCopiedId(job.id);
      showToast('success', 'Telegram vacancy post & link copied!');
      setTimeout(() => setCopiedId((prev) => (prev === job.id ? null : prev)), 2500);
    } catch {
      showToast('error', 'Could not copy to clipboard.');
    }
  }

  async function handleCopyShareLink(jobId: string) {
    try {
      await navigator.clipboard.writeText(getTutorJobShareUrl(jobId));
      setCopiedLinkId(jobId);
      showToast('success', 'Public vacancy link copied!');
      setTimeout(() => setCopiedLinkId((prev) => (prev === jobId ? null : prev)), 2500);
    } catch {
      showToast('error', 'Could not copy link.');
    }
  }

  async function handleApproveVacancy(job: CompanyVacancyRow) {
    if (job.company && !isCompanyActive(job.company, job.company.user)) {
      showToast('error', 'Cannot publish this vacancy while the company is unverified, suspended, or unpaid.');
      return;
    }
    setActionLoading(true);
    try {
      const { error } = await supabase
        .from('tutor_job_posts')
        .update({ status: 'open', verified_at: new Date().toISOString() })
        .eq('id', job.id);
      if (error) throw error;

      if (job.posted_by) {
        await supabase.from('notifications').insert({
          user_id: job.posted_by,
          title: 'Vacancy Approved & Published',
          body: `Your vacancy "${job.vacancy_title || `Grade ${job.grade}`}" is now live for verified tutors.`,
          type: 'company_vacancy_approved',
          data: { url: '/company-vacancies', job_post_id: job.id, company_id: job.company_id },
          is_read: false,
        });
      }

      const headers = await getAuthHeaders();
      fetch('/api/notify-new-job', {
        method: 'POST',
        headers,
        body: JSON.stringify({ job_post_id: job.id }),
      }).catch(console.error);

      showToast('success', 'Company vacancy approved & published!');
      await fetchCompanies();
      window.dispatchEvent(new Event('company_count_updated'));
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to publish vacancy.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleModerateVacancy(job: CompanyVacancyRow, nextStatus: 'paused' | 'closed' | 'open') {
    const label = nextStatus === 'paused' ? 'Pause' : nextStatus === 'closed' ? 'Close' : 'Re-open';
    if (!confirm(`${label} this vacancy (${job.vacancy_title || `Grade ${job.grade}`})?`)) return;
    setActionLoading(true);
    try {
      const { error } = await supabase
        .from('tutor_job_posts')
        .update({ status: nextStatus })
        .eq('id', job.id);
      if (error) throw error;
      showToast('success', `Vacancy updated to ${nextStatus}.`);
      await fetchCompanies();
      window.dispatchEvent(new Event('company_count_updated'));
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to update vacancy.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleVacancyApplicantAction(
    app: JobApplicantDossier,
    action: 'chat' | 'shortlist' | 'reject' | 'hire'
  ) {
    if (!selectedVacancy) return;
    if (action === 'reject' && !confirm(`Decline application from ${app.full_name}?`)) return;
    if (action === 'hire' && !confirm(`Hire ${app.full_name} for "${selectedVacancy.vacancy_title || `Grade ${selectedVacancy.grade}`}"?`)) return;

    setActionLoading(true);
    try {
      if (action === 'chat') {
        const { data: convData, error } = await supabase.rpc('open_job_discussion', {
          p_application_id: app.id,
          p_shortlist_if_pending: app.status === 'pending',
        });
        if (error) throw error;
        const convId = (convData as { conversation_id?: string } | null)?.conversation_id;
        if (convId) {
          router.push(`/chat?conversationId=${encodeURIComponent(convId)}`);
          return;
        }
      } else if (action === 'shortlist' || action === 'reject') {
        const nextStatus = action === 'shortlist' ? 'contacted' : 'rejected';
        const { error } = await supabase.rpc('poster_update_application_status', {
          p_application_id: app.id,
          p_next_status: nextStatus,
        });
        if (error) throw error;
        showToast('success', action === 'shortlist' ? `${app.full_name} shortlisted.` : 'Application declined.');
      } else if (action === 'hire') {
        const { data, error } = await supabase.rpc('company_hire_applicant', {
          p_job_id: selectedVacancy.id,
          p_application_id: app.id,
        });
        if (error) throw error;
        const res = data as { hiredCount?: number; positionsCount?: number; vacancyClosed?: boolean } | null;
        showToast(
          'success',
          res?.vacancyClosed
            ? `Hired ${app.full_name}! All ${res.positionsCount || 1} seats filled.`
            : `Hired ${app.full_name}! Seat ${res?.hiredCount || 1} of ${res?.positionsCount || 1} filled.`
        );
      }

      await fetchCompanies();
      await fetchVacancyApplicants(selectedVacancy);
      window.dispatchEvent(new Event('company_count_updated'));
    } catch (err: any) {
      showToast('error', err?.message || 'Action failed.');
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Organization Network</p>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
            Companies, Verification &amp; Vacancies
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Verify company profiles, moderate company vacancies, oversee applicants, and join recruitment discussions in one place.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/70">
            <button
              type="button"
              onClick={() => setMainView('profiles')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1.5 ${
                mainView === 'profiles' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Profiles ({companies.length})
            </button>
            <button
              type="button"
              onClick={() => setMainView('vacancies')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1.5 ${
                mainView === 'vacancies' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Briefcase className="w-3.5 h-3.5" />
              Vacancies ({vacancies.length})
              {vacancyCounts.pending > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white">
                  {vacancyCounts.pending}
                </span>
              )}
            </button>
          </div>

          <Link
            href="/finance"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shadow-xs"
          >
            <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
            <span>Finance Receipts</span>
          </Link>
        </div>
      </div>

      {mainView === 'vacancies' ? (
        <div className="space-y-5">
          {/* Vacancy KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Pending Approval</p>
              <p className="text-2xl font-bold text-amber-700 mt-1">{vacancyCounts.pending}</p>
            </div>
            <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Open Live</p>
              <p className="text-2xl font-bold text-emerald-700 mt-1">{vacancyCounts.open}</p>
            </div>
            <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Paused</p>
              <p className="text-2xl font-bold text-slate-700 mt-1">{vacancyCounts.paused}</p>
            </div>
            <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Hired &amp; Closed</p>
              <p className="text-2xl font-bold text-brand-blue mt-1">{vacancyCounts.closed}</p>
            </div>
          </div>

          {/* Sub-tabs + Company filter + Search */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/70 w-max">
                {([
                  ['pending', `Needs Approval (${vacancyCounts.pending})`],
                  ['open', `Open (${vacancyCounts.open})`],
                  ['paused', `Paused (${vacancyCounts.paused})`],
                  ['closed', `Closed (${vacancyCounts.closed})`],
                  ['all', `All (${vacancyCounts.all})`],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setVacancyTab(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      vacancyTab === key ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {companyFilterId && (
                <button
                  type="button"
                  onClick={() => setCompanyFilterId('')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold"
                >
                  <span>
                    Filtered: {companies.find((c) => c.id === companyFilterId)?.company_name || 'Company'}
                  </span>
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="relative w-full lg:max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search role, company, location..."
                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>
          </div>

          {loading ? (
            <div className="bg-white rounded-xl border border-slate-200/80 p-12 text-center text-xs text-slate-500">
              Loading company vacancies...
            </div>
          ) : filteredVacancies.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200/80 p-12 text-center text-xs text-slate-500">
              <Briefcase className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              No company vacancies found in this tab.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredVacancies.map((job) => {
                const isPending = job.status === 'submitted' || job.status === 'verified';
                const isOpen = job.status === 'open';
                const isPaused = job.status === 'paused';
                const isClosed = job.status === 'hired' || job.status === 'closed';
                const compActive = job.company ? isCompanyActive(job.company, job.company.user) : true;
                const canReopen = (job.hired_count || 0) < (job.positions_count || 1);

                return (
                  <div
                    key={job.id}
                    className="bg-white rounded-xl border border-slate-200/80 shadow-xs p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                              isPending
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : isOpen
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : isPaused
                                ? 'bg-slate-100 text-slate-700 border border-slate-300'
                                : 'bg-gray-100 text-gray-600 border border-gray-200'
                            }`}
                          >
                            {isPending ? 'Needs Approval' : job.status}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                            {job.hired_count || 0}/{job.positions_count || 1} Hired
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {new Date(job.created_at).toLocaleDateString()}
                        </span>
                      </div>

                      <h3 className="text-base font-bold text-slate-900">
                        {job.vacancy_title || `Grade ${job.grade} Tutor`}
                      </h3>

                      {job.company && (
                        <button
                          type="button"
                          onClick={() => openCompanyDossier(job.company!)}
                          className="mt-1 text-xs font-bold text-indigo-700 hover:underline inline-flex items-center gap-1"
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          <span>{job.company.company_name}</span>
                          {!compActive && (
                            <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 text-[10px]">
                              Unverified/Unpaid
                            </span>
                          )}
                        </button>
                      )}

                      <p className="text-xs text-slate-600 mt-1 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {job.place} · Grade {job.grade} ({job.mode || 'Hybrid'})
                      </p>

                      <div className="mt-3 flex flex-wrap gap-1">
                        {(job.subjects || []).map((subj) => (
                          <span
                            key={subj}
                            className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-brand-blue"
                          >
                            {subj}
                          </span>
                        ))}
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs text-slate-600">
                        <div>
                          <span className="text-[10px] text-slate-400 block font-semibold">Schedule</span>
                          <span className="font-bold">
                            {job.session_hours}h · {job.days_per_week}d/wk
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block font-semibold">Rate</span>
                          <span className="font-bold text-emerald-600">{job.hourly_rate} ETB/hr</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block font-semibold">Applicants</span>
                          <span className="font-bold text-brand-blue">{job.applicant_count || 0} Applied</span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex flex-col gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopyTelegram(job)}
                          className="flex-1 flex items-center justify-center px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                        >
                          {copiedId === job.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
                              Copied!
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 mr-1.5" />
                              Telegram Post
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyShareLink(job.id)}
                          title="Copy public share link"
                          className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
                        >
                          {copiedLinkId === job.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Link2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      {isPending && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handleModerateVacancy(job, 'closed')}
                            className="px-3 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handleApproveVacancy(job)}
                            className="flex-1 py-2 px-3 text-xs font-bold text-white bg-brand-blue hover:bg-blue-800 rounded-xl inline-flex items-center justify-center gap-1.5"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Approve &amp; Publish
                          </button>
                        </div>
                      )}

                      {isOpen && (
                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() => fetchVacancyApplicants(job)}
                            className="w-full py-2 px-3 text-xs font-bold rounded-xl bg-brand-blue text-white hover:bg-blue-800 inline-flex items-center justify-center gap-1.5"
                          >
                            <Users className="w-3.5 h-3.5" />
                            Review Applicants ({job.applicant_count || 0})
                          </button>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => handleModerateVacancy(job, 'paused')}
                              className="flex-1 py-1.5 px-2.5 text-[11px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center justify-center gap-1"
                            >
                              <PauseCircle className="w-3.5 h-3.5" /> Pause
                            </button>
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => handleModerateVacancy(job, 'closed')}
                              className="flex-1 py-1.5 px-2.5 text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg inline-flex items-center justify-center gap-1"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Close
                            </button>
                          </div>
                        </div>
                      )}

                      {isPaused && (
                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() => fetchVacancyApplicants(job)}
                            className="w-full py-2 px-3 text-xs font-bold rounded-xl bg-blue-50 text-brand-blue hover:bg-blue-100 inline-flex items-center justify-center gap-1.5"
                          >
                            <Users className="w-3.5 h-3.5" />
                            Applicants ({job.applicant_count || 0})
                          </button>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => handleModerateVacancy(job, 'open')}
                              className="flex-1 py-1.5 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold"
                            >
                              Resume
                            </button>
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => handleModerateVacancy(job, 'closed')}
                              className="flex-1 py-1.5 px-2.5 bg-rose-50 text-rose-700 rounded-lg text-[11px] font-bold"
                            >
                              Close
                            </button>
                          </div>
                        </div>
                      )}

                      {isClosed && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => fetchVacancyApplicants(job)}
                            className="flex-1 py-2 px-3 text-xs font-bold rounded-xl bg-slate-100 text-slate-800 hover:bg-slate-200 inline-flex items-center justify-center gap-1.5"
                          >
                            <Users className="w-3.5 h-3.5" />
                            View Applicants ({job.applicant_count || 0})
                          </button>
                          {canReopen && (
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => handleModerateVacancy(job, 'open')}
                              className="px-3 py-2 text-xs font-bold rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200"
                            >
                              Re-open
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>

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
                        <div className="inline-flex items-center gap-1.5">
                          {(vacancyStatsByCompany.get(c.id)?.total || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setCompanyFilterId(c.id);
                                setMainView('vacancies');
                                setVacancyTab('all');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold"
                            >
                              {vacancyStatsByCompany.get(c.id)?.total} Vacancies
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openCompanyDossier(c)}
                            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold"
                          >
                            Inspect &amp; Verify
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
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

      {/* Vacancy Applicants Modal */}
      {selectedVacancy && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                  {selectedVacancy.company?.company_name || 'Company Vacancy'} · {selectedVacancy.hired_count || 0}/{selectedVacancy.positions_count || 1} Hired
                </p>
                <h2 className="text-lg font-bold text-slate-900">
                  {selectedVacancy.vacancy_title || `Grade ${selectedVacancy.grade}`} ({vacancyApplicants.length} Applicants)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVacancy(null)}
                className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {loadingApplicants ? (
                <div className="py-12 flex items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
                </div>
              ) : vacancyApplicants.length === 0 ? (
                <div className="py-12 text-center text-slate-500">
                  <Users className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                  No tutor applications submitted yet for this vacancy.
                </div>
              ) : (
                vacancyApplicants.map((app) => {
                  const statusMeta = getApplicationStatusMeta(app.status);
                  const canDecide =
                    (selectedVacancy.status === 'open' || selectedVacancy.status === 'paused') &&
                    app.status !== 'hired' &&
                    app.status !== 'rejected';
                  const cleanTg = app.telegram_username ? app.telegram_username.replace('@', '') : '';

                  return (
                    <div key={app.id} className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">{app.full_name}</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-brand-blue border border-blue-200">
                              {statusMeta.label}
                            </span>
                            {app.is_verified && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Verified Tutor
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {app.university_name || 'Verified Tutor'}
                            {app.cgpa ? ` · CGPA ${app.cgpa}` : ''}
                            {app.proposed_hourly_rate ? ` · ${app.proposed_hourly_rate} ETB/hr` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handleVacancyApplicantAction(app, 'chat')}
                            className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold inline-flex items-center gap-1"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            {app.conversation_id ? 'Join Discussion' : 'Shortlist & Chat'}
                          </button>

                          {canDecide && app.status === 'pending' && (
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => handleVacancyApplicantAction(app, 'shortlist')}
                              className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-brand-blue font-bold"
                            >
                              Shortlist
                            </button>
                          )}

                          {canDecide && (
                            <>
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => handleVacancyApplicantAction(app, 'reject')}
                                className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold"
                              >
                                Decline
                              </button>
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => handleVacancyApplicantAction(app, 'hire')}
                                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                Hire
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-4 text-[11px] bg-slate-50 p-2.5 rounded-xl">
                        {app.phone_number && (
                          <a href={`tel:${app.phone_number}`} className="font-bold text-emerald-700 inline-flex items-center gap-1 hover:underline">
                            <Phone className="w-3 h-3" /> {app.phone_number}
                          </a>
                        )}
                        {cleanTg && (
                          <a href={`https://t.me/${cleanTg}`} target="_blank" rel="noreferrer" className="font-bold text-brand-blue inline-flex items-center gap-1 hover:underline">
                            <Send className="w-3 h-3" /> @{cleanTg}
                          </a>
                        )}
                        {app.subjects?.length > 0 && (
                          <span className="text-slate-600">Subjects: {app.subjects.join(', ')}</span>
                        )}
                      </div>

                      {app.cover_letter && (
                        <p className="text-xs text-slate-700 italic bg-blue-50/40 p-2.5 rounded-xl border border-blue-100">
                          &ldquo;{app.cover_letter}&rdquo;
                        </p>
                      )}
                    </div>
                  );
                })
              )}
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

export default function AdminCompaniesPage() {
  return (
    <Suspense
      fallback={
        <div className="bg-white rounded-xl border border-slate-200/80 p-12 text-center text-xs text-slate-500">
          Loading companies workspace...
        </div>
      }
    >
      <AdminCompaniesContent />
    </Suspense>
  );
}

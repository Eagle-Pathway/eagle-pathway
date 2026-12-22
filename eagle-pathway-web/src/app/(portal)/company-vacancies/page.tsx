'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { getErrorMessage } from '@/utils/errorHandler';
import {
  formatJobStartTime,
  getApplicationStatusMeta,
  getCompanyActivationMeta,
  getTutorJobShareUrl,
  isCompanyActive,
} from '@eagle-pathway/shared';
import type { Company, CompanyApplicantDossier } from '@eagle-pathway/shared';
import {
  AlertCircle,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  MessageSquare,
  PauseCircle,
  Phone,
  Plus,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';

const DEFAULT_SUBJECTS = [
  'All Subjects',
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'English',
  'Amharic',
  'SAT Prep',
  'IELTS / TOEFL',
  'ICT & Programming',
  'Economics',
];

interface CompanyVacancyRow {
  id: string;
  created_at: string;
  vacancy_title?: string | null;
  employment_type?: string | null;
  positions_count?: number | null;
  application_deadline?: string | null;
  place: string;
  grade: string;
  mode?: string | null;
  subjects: string[];
  session_hours: number;
  days_per_week: number;
  start_time: string;
  hourly_rate: number;
  gender_preference?: string | null;
  notes?: string | null;
  status: 'submitted' | 'verified' | 'open' | 'paused' | 'hired' | 'closed';
  applicant_count?: number;
  hired_count?: number;
}

export default function CompanyVacanciesPage() {
  const router = useRouter();
  const { user } = useAuthStore();
  const role = (user?.role || '').toLowerCase();
  const isCompany = role === 'company';

  const [loading, setLoading] = useState(true);
  const [company, setCompany] = useState<Company | null>(null);
  const [vacancies, setVacancies] = useState<CompanyVacancyRow[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create / Edit Vacancy Modal
  const [showModal, setShowModal] = useState(false);
  const [editingJob, setEditingJob] = useState<CompanyVacancyRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [customSubject, setCustomSubject] = useState('');
  const [formData, setFormData] = useState({
    vacancy_title: '',
    employment_type: 'part_time',
    positions_count: '1',
    place: 'Addis Ababa',
    grade: 'Grades 9–12',
    mode: 'Hybrid',
    subjects: [] as string[],
    session_hours: '2',
    days_per_week: '3',
    start_time: '4:00 PM',
    hourly_rate: '500',
    gender_preference: 'both' as 'both' | 'female' | 'male',
    application_deadline: '',
    notes: '',
  });

  // Applicants Modal
  const [selectedJob, setSelectedJob] = useState<CompanyVacancyRow | null>(null);
  const [applicants, setApplicants] = useState<CompanyApplicantDossier[]>([]);
  const [loadingApplicants, setLoadingApplicants] = useState(false);
  const [applicantActionLoading, setApplicantActionLoading] = useState(false);

  const loadAll = useCallback(async () => {
    if (!user?.id || !isCompany) {
      setLoading(false);
      return;
    }
    try {
      const [compRes, jobsRes] = await Promise.all([
        supabase.from('companies').select('id, user_id, company_name, verification_status, listing_payment_status, is_verified, can_direct_publish, contact_phone, contact_email').eq('user_id', user.id).maybeSingle(),
        supabase
          .from('tutor_job_posts')
          .select('id, posted_by, company_id, poster_type, vacancy_title, employment_type, positions_count, application_deadline, place, grade, mode, subjects, session_hours, days_per_week, start_time, hourly_rate, gender_preference, notes, status, created_at')
          .eq('posted_by', user.id)
          .eq('poster_type', 'company')
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      if (compRes.error) throw compRes.error;
      if (jobsRes.error) throw jobsRes.error;
      setCompany((compRes.data as Company) || null);

      const rawJobs = (jobsRes.data as CompanyVacancyRow[]) || [];
      if (rawJobs.length > 0) {
        const jobIds = rawJobs.map((j) => j.id);
        const totalMap = new Map<string, number>();
        const hiredMap = new Map<string, number>();

        const { data: rpcCounts, error: rpcErr } = await supabase.rpc('get_job_applicant_counts', {
          p_job_ids: jobIds,
        });
        if (!rpcErr && Array.isArray(rpcCounts)) {
          for (const row of rpcCounts as Array<{ job_post_id: string; applicant_count: number; hired_count: number }>) {
            totalMap.set(row.job_post_id, Number(row.applicant_count || 0));
            hiredMap.set(row.job_post_id, Number(row.hired_count || 0));
          }
        } else {
          const { data: appRows } = await supabase
            .from('tutor_job_applications')
            .select('id, job_post_id, status')
            .in('job_post_id', jobIds)
            .limit(500);
          for (const a of appRows || []) {
            totalMap.set(a.job_post_id, (totalMap.get(a.job_post_id) || 0) + 1);
            if (a.status === 'hired') {
              hiredMap.set(a.job_post_id, (hiredMap.get(a.job_post_id) || 0) + 1);
            }
          }
        }
        setVacancies(
          rawJobs.map((j) => ({
            ...j,
            applicant_count: totalMap.get(j.id) || 0,
            hired_count: hiredMap.get(j.id) || 0,
          }))
        );
      } else {
        setVacancies([]);
      }
    } catch (err) {
      setErrorMsg(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [user?.id, isCompany]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openCreateModal = () => {
    setEditingJob(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    setFormData({
      vacancy_title: '',
      employment_type: 'part_time',
      positions_count: '1',
      place: company?.city_location || 'Addis Ababa',
      grade: 'Grades 9–12',
      mode: 'Hybrid',
      subjects: [],
      session_hours: '2',
      days_per_week: '3',
      start_time: '4:00 PM',
      hourly_rate: '500',
      gender_preference: 'both',
      application_deadline: '',
      notes: '',
    });
    setCustomSubject('');
    setShowModal(true);
  };

  const openEditModal = (job: CompanyVacancyRow) => {
    setEditingJob(job);
    setErrorMsg(null);
    setSuccessMsg(null);
    const gPref =
      job.gender_preference === 'female' || job.gender_preference === 'male'
        ? job.gender_preference
        : 'both';
    setFormData({
      vacancy_title: job.vacancy_title || '',
      employment_type: job.employment_type || 'part_time',
      positions_count: String(job.positions_count || 1),
      place: job.place || '',
      grade: job.grade || '',
      mode: job.mode || 'Hybrid',
      subjects: job.subjects || [],
      session_hours: String(job.session_hours || 2),
      days_per_week: String(job.days_per_week || 3),
      start_time: job.start_time || '4:00 PM',
      hourly_rate: String(job.hourly_rate || 500),
      gender_preference: gPref,
      application_deadline: job.application_deadline ? job.application_deadline.slice(0, 10) : '',
      notes: job.notes || '',
    });
    setCustomSubject('');
    setShowModal(true);
  };

  const toggleSubject = (subject: string) => {
    setErrorMsg(null);
    setFormData((prev) => ({
      ...prev,
      subjects: prev.subjects.includes(subject)
        ? prev.subjects.filter((s) => s !== subject)
        : [...prev.subjects, subject],
    }));
  };

  const addCustomSubject = () => {
    const clean = customSubject.trim();
    if (!clean) return;
    setErrorMsg(null);
    if (!formData.subjects.includes(clean)) {
      setFormData((prev) => ({ ...prev, subjects: [...prev.subjects, clean] }));
    }
    setCustomSubject('');
  };

  const handleSaveVacancy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id || !company) {
      setErrorMsg('Unable to verify your company profile. Please refresh the page and try again.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);

    const pendingCustom = customSubject.trim();
    const effectiveSubjects =
      pendingCustom && !formData.subjects.includes(pendingCustom)
        ? [...formData.subjects, pendingCustom]
        : formData.subjects;
    if (pendingCustom) {
      setFormData((prev) => ({ ...prev, subjects: effectiveSubjects }));
      setCustomSubject('');
    }

    if (!formData.vacancy_title.trim() || !formData.place.trim() || !formData.grade.trim() || effectiveSubjects.length === 0) {
      setErrorMsg('Please enter Vacancy Title, City/Location, Grade Level, and at least one Subject.');
      return;
    }

    const parsedPositions = parseInt(formData.positions_count, 10);
    const minHired = editingJob?.hired_count || 0;
    if (Number.isNaN(parsedPositions) || parsedPositions < 1) {
      setErrorMsg('Positions to hire must be at least 1.');
      return;
    }
    if (parsedPositions < minHired) {
      setErrorMsg(`Positions count cannot be lower than the ${minHired} already hired tutor(s).`);
      return;
    }
    if (parsedPositions > 50) {
      setErrorMsg('Positions count cannot exceed 50 per vacancy.');
      return;
    }

    const hourlyRate = parseFloat(formData.hourly_rate);
    if (Number.isNaN(hourlyRate) || hourlyRate < 100) {
      setErrorMsg('Hourly rate must be at least 100 ETB/hr.');
      return;
    }

    const daysPerWeek = parseInt(formData.days_per_week, 10);
    if (Number.isNaN(daysPerWeek) || daysPerWeek < 1 || daysPerWeek > 7) {
      setErrorMsg('Days per week must be between 1 and 7.');
      return;
    }

    const sessionHours = parseFloat(formData.session_hours);
    if (Number.isNaN(sessionHours) || sessionHours < 0.5 || sessionHours > 12) {
      setErrorMsg('Hours per session must be between 0.5 and 12.');
      return;
    }

    let parsedDeadline: string | null = null;
    if (formData.application_deadline) {
      const m = formData.application_deadline.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const d = m
        ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59))
        : new Date(formData.application_deadline);
      if (Number.isNaN(d.getTime())) {
        setErrorMsg('Please enter a valid Application Deadline date.');
        return;
      }
      parsedDeadline = d.toISOString();
    }

    setSaving(true);
    try {
      const payload = {
        poster_type: 'company',
        company_id: company.id,
        posted_by: user.id,
        vacancy_title: formData.vacancy_title.trim(),
        employment_type: formData.employment_type,
        positions_count: parsedPositions,
        place: formData.place.trim(),
        grade: formData.grade.trim(),
        mode: formData.mode,
        subjects: effectiveSubjects,
        session_hours: sessionHours,
        days_per_week: daysPerWeek,
        start_time: formData.start_time.trim() || 'Flexible',
        hourly_rate: hourlyRate,
        gender_preference: formData.gender_preference || 'both',
        application_deadline: parsedDeadline,
        notes: formData.notes.trim() || null,
      };

      if (editingJob) {
        const { error } = await supabase
          .from('tutor_job_posts')
          .update(payload)
          .eq('id', editingJob.id);
        if (error) throw error;
        setSuccessMsg('Vacancy updated successfully.');
      } else {
        const { data: created, error } = await supabase
          .from('tutor_job_posts')
          .insert({
            ...payload,
            status: company.can_direct_publish ? 'open' : 'submitted',
          })
          .select('id, status')
          .single();

        if (error) throw error;

        if (created?.status === 'open') {
          supabase.functions
            .invoke('notify-open-job', { body: { job_post_id: created.id } })
            .catch(console.warn);
          setSuccessMsg('Vacancy published live and verified tutors are being notified!');
        } else {
          setSuccessMsg('Vacancy submitted! An administrator will review and publish it shortly.');
        }
      }

      setShowModal(false);
      await loadAll();
    } catch (err) {
      console.error('Save company vacancy error:', err);
      setErrorMsg(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (job: CompanyVacancyRow, nextStatus: 'paused' | 'open' | 'closed') => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const { error } = await supabase
        .from('tutor_job_posts')
        .update({ status: nextStatus })
        .eq('id', job.id);
      if (error) throw error;

      if (nextStatus === 'open' && (job.status === 'hired' || job.status === 'closed')) {
        supabase.functions
          .invoke('notify-open-job', { body: { job_post_id: job.id } })
          .catch(console.warn);
      }

      setSuccessMsg(`Vacancy moved to "${nextStatus}".`);
      await loadAll();
    } catch (err) {
      setErrorMsg(getErrorMessage(err));
    }
  };

  const handleOpenApplicants = useCallback(async (job: CompanyVacancyRow) => {
    setErrorMsg(null);
    setSelectedJob(job);
    setLoadingApplicants(true);
    try {
      const rpcPrimary = await supabase.rpc('get_job_applicants_for_poster', {
        p_job_id: job.id,
      });
      if (!rpcPrimary.error) {
        setApplicants((rpcPrimary.data as CompanyApplicantDossier[]) || []);
      } else {
        const { data, error } = await supabase.rpc('get_company_vacancy_applicants', {
          p_job_id: job.id,
        });
        if (error) throw error;
        setApplicants((data as CompanyApplicantDossier[]) || []);
      }
    } catch (err) {
      setErrorMsg(getErrorMessage(err));
      setApplicants([]);
    } finally {
      setLoadingApplicants(false);
    }
  }, []);

  useEffect(() => {
    if (loading || vacancies.length === 0 || selectedJob || typeof window === 'undefined') return;
    const jobIdParam = new URLSearchParams(window.location.search).get('jobId');
    if (!jobIdParam) return;
    const matched = vacancies.find((v) => v.id === jobIdParam);
    if (matched) {
      handleOpenApplicants(matched);
    }
  }, [loading, vacancies, selectedJob, handleOpenApplicants]);

  const handleOpenDiscussion = async (app: CompanyApplicantDossier) => {
    setApplicantActionLoading(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.rpc('open_job_discussion', {
        p_application_id: app.id,
        p_shortlist_if_pending: true,
      });
      if (error) throw error;
      const convId = (data as any)?.conversation_id;
      if (convId) {
        router.push(`/chat?conversationId=${encodeURIComponent(String(convId))}`);
      } else {
        router.push(`/chat?userId=${encodeURIComponent(app.applicant_id)}`);
      }
    } catch (err) {
      setErrorMsg(getErrorMessage(err));
    } finally {
      setApplicantActionLoading(false);
    }
  };

  const handleApplicantDecision = async (appId: string, nextStatus: 'contacted' | 'rejected') => {
    if (!selectedJob) return;
    setApplicantActionLoading(true);
    setErrorMsg(null);
    try {
      const primary = await supabase.rpc('poster_update_application_status', {
        p_application_id: appId,
        p_next_status: nextStatus,
      });
      if (primary.error) {
        const fallback = await supabase.rpc('company_update_application_status', {
          p_application_id: appId,
          p_next_status: nextStatus,
        });
        if (fallback.error) throw fallback.error;
      }
      setSuccessMsg(
        nextStatus === 'contacted'
          ? 'Tutor marked as Shortlisted · In Discussion and notified.'
          : 'Application declined and tutor notified.'
      );
      await handleOpenApplicants(selectedJob);
      await loadAll();
    } catch (err) {
      setErrorMsg(getErrorMessage(err));
    } finally {
      setApplicantActionLoading(false);
    }
  };

  const handleHireApplicant = async (app: CompanyApplicantDossier) => {
    if (!selectedJob) return;
    if (!confirm(`Confirm hiring ${app.full_name} for "${selectedJob.vacancy_title || selectedJob.grade}"?`)) {
      return;
    }
    setApplicantActionLoading(true);
    setErrorMsg(null);
    try {
      let rpcResult = await supabase.rpc('poster_hire_applicant', {
        p_job_id: selectedJob.id,
        p_application_id: app.id,
      });
      if (rpcResult.error) {
        rpcResult = await supabase.rpc('company_hire_applicant', {
          p_job_id: selectedJob.id,
          p_application_id: app.id,
        });
      }
      if (rpcResult.error) throw rpcResult.error;

      const res = rpcResult.data as { hiredCount?: number; positionsCount?: number; vacancyClosed?: boolean } | null;
      setSuccessMsg(
        res?.vacancyClosed
          ? `Hired ${app.full_name}! All ${res.positionsCount || 1} seats are now filled.`
          : `Hired ${app.full_name}! Seat ${res?.hiredCount || 1} of ${res?.positionsCount || 1} filled.`
      );
      await handleOpenApplicants(selectedJob);
      await loadAll();
    } catch (err) {
      setErrorMsg(getErrorMessage(err));
    } finally {
      setApplicantActionLoading(false);
    }
  };

  const handleCopyShareLink = async (jobId: string) => {
    try {
      await navigator.clipboard.writeText(getTutorJobShareUrl(jobId));
      setCopiedId(jobId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setErrorMsg('Could not copy link automatically. Please copy it from the address bar.');
    }
  };

  if (!isCompany) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-xs space-y-3">
          <Building2 className="w-10 h-10 text-slate-400 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Company Account Required</h1>
          <Link href="/dashboard" className="inline-flex px-4 py-2 rounded-xl bg-brand-blue text-white text-xs font-bold">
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

  const activeReady = isCompanyActive(company);
  const activation = getCompanyActivationMeta(company);

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <p className="text-[11px] font-semibold text-indigo-700 uppercase tracking-wider">
            Recruitment &amp; Vacancy Management
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Vacancies &amp; Applicants
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Publish tutoring roles, track open positions, shortlist candidates, and manage multi-tutor hires.
          </p>
        </div>

        <button
          type="button"
          disabled={!activeReady}
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-blue text-white text-xs font-bold hover:bg-brand-blue/90 disabled:opacity-50 shadow-xs self-start sm:self-auto"
        >
          <Plus size={15} />
          <span>Post New Vacancy</span>
        </button>
      </div>

      {!activeReady && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div>
            <strong>Activation Required ({activation.label}):</strong> {activation.description}
          </div>
          <Link
            href={company?.listing_payment_status !== 'paid' ? '/company-activation' : '/company-profile'}
            className="px-3.5 py-2 rounded-xl bg-amber-600 text-white font-bold shrink-0 self-start sm:self-auto"
          >
            Complete Activation
          </Link>
        </div>
      )}

      {errorMsg && !showModal && !selectedJob && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 size={16} />
          <span>{successMsg}</span>
        </div>
      )}

      {vacancies.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
          <Briefcase className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">No Tutoring Vacancies Yet</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {activeReady
              ? 'Publish your first tutoring vacancy to receive applications from verified tutors.'
              : 'Complete your 999 ETB activation and Admin organization verification to publish your first vacancy.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {vacancies.map((job) => {
            const seats = job.positions_count || 1;
            const hired = job.hired_count || 0;
            const isFilled = hired >= seats || job.status === 'hired';
            return (
              <div
                key={job.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between space-y-4 shadow-xs"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase border ${
                        job.status === 'open'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : job.status === 'submitted'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : job.status === 'paused'
                          ? 'bg-slate-100 text-slate-700 border-slate-300'
                          : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                      }`}
                    >
                      {job.status === 'submitted' ? 'Pending Admin Review' : job.status}
                    </span>

                    <span className="text-xs font-bold text-slate-700">
                      {hired} / {seats} Hired
                    </span>
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {job.vacancy_title || `Grade ${job.grade} Tutor`}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                      <MapPin size={13} />
                      <span>
                        {job.place} · {job.mode || 'Hybrid'} · Grade {job.grade}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(job.subjects || []).map((s) => (
                      <span
                        key={s}
                        className="px-2 py-0.5 rounded-md bg-blue-50 text-brand-blue text-[10px] font-bold"
                      >
                        {s}
                      </span>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-xs">
                    <div>
                      <span className="text-[10px] text-slate-400 block font-semibold">Rate</span>
                      <span className="font-bold text-emerald-700">{job.hourly_rate} ETB/hr</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-semibold">Schedule</span>
                      <span className="font-bold text-slate-700">
                        {job.session_hours}h · {job.days_per_week}d/wk
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block font-semibold">Start</span>
                      <span className="font-bold text-slate-700">{formatJobStartTime(job.start_time)}</span>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenApplicants(job)}
                      className="flex-1 py-2 px-3 rounded-xl bg-brand-blue text-white text-xs font-bold hover:bg-brand-blue/90 inline-flex items-center justify-center gap-1.5"
                    >
                      <Users size={14} />
                      <span>Applicants ({job.applicant_count || 0})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(job)}
                      disabled={!activeReady}
                      className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                      title="Edit Vacancy"
                    >
                      <Edit3 size={15} />
                    </button>

                    {job.status === 'open' && (
                      <button
                        type="button"
                        onClick={() => handleCopyShareLink(job.id)}
                        className="p-2 rounded-xl border border-blue-200 bg-blue-50 text-brand-blue hover:bg-blue-100"
                        title="Copy Share Link"
                      >
                        {copiedId === job.id ? <Check size={15} className="text-emerald-600" /> : <Link2 size={15} />}
                      </button>
                    )}
                  </div>

                  {activeReady && (
                    <div className="flex flex-wrap gap-2">
                      {job.status === 'open' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(job, 'paused')}
                          className="flex-1 py-1.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center justify-center gap-1"
                        >
                          <PauseCircle size={13} />
                          <span>Pause</span>
                        </button>
                      )}
                      {job.status === 'paused' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(job, 'open')}
                          className="flex-1 py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1"
                        >
                          <RotateCcw size={13} />
                          <span>Resume</span>
                        </button>
                      )}
                      {(job.status === 'open' || job.status === 'paused' || job.status === 'submitted') && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(job, 'closed')}
                          className="flex-1 py-1.5 px-3 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold inline-flex items-center justify-center gap-1"
                        >
                          <XCircle size={13} />
                          <span>Close Vacancy</span>
                        </button>
                      )}
                      {(job.status === 'closed' || job.status === 'hired') && !isFilled && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(job, 'open')}
                          className="flex-1 py-1.5 px-3 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold inline-flex items-center justify-center gap-1"
                        >
                          <RotateCcw size={13} />
                          <span>Re-Open ({seats - hired} seat left)</span>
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

      {/* Create / Edit Vacancy Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5 border border-slate-100">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                {editingJob ? 'Edit Tutoring Vacancy' : 'Create Tutoring Vacancy'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  setErrorMsg(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveVacancy} noValidate className="space-y-4">
              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vacancy Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.vacancy_title}
                    onChange={(e) => setFormData((p) => ({ ...p, vacancy_title: e.target.value }))}
                    placeholder="e.g., High School Physics Instructor"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Engagement Type
                  </label>
                  <select
                    value={formData.employment_type}
                    onChange={(e) => setFormData((p) => ({ ...p, employment_type: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  >
                    <option value="part_time">Part-Time Tutoring</option>
                    <option value="full_time">Full-Time Instructor</option>
                    <option value="contract">Contract / Cohort</option>
                    <option value="per_session">Per Session / Flexible</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    City / Sub-city Location *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.place}
                    onChange={(e) => setFormData((p) => ({ ...p, place: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Target Grade / Level *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.grade}
                    onChange={(e) => setFormData((p) => ({ ...p, grade: e.target.value }))}
                    placeholder="e.g., Grades 9–12 / SAT"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Positions to Hire (1–50) *
                  </label>
                  <input
                    type="number"
                    min={Math.max(1, editingJob?.hired_count || 1)}
                    max={50}
                    required
                    value={formData.positions_count}
                    onChange={(e) => setFormData((p) => ({ ...p, positions_count: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Hourly Rate (ETB/hr) *
                  </label>
                  <input
                    type="number"
                    min={100}
                    step="any"
                    required
                    value={formData.hourly_rate}
                    onChange={(e) => setFormData((p) => ({ ...p, hourly_rate: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Session Mode
                  </label>
                  <select
                    value={formData.mode}
                    onChange={(e) => setFormData((p) => ({ ...p, mode: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  >
                    <option value="Hybrid">Hybrid</option>
                    <option value="In-Person">In-Person</option>
                    <option value="Online">Online</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Application Deadline (Optional)
                  </label>
                  <input
                    type="date"
                    value={formData.application_deadline}
                    onChange={(e) => setFormData((p) => ({ ...p, application_deadline: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tutor Gender Preference
                  </label>
                  <select
                    value={formData.gender_preference}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        gender_preference: e.target.value as 'both' | 'female' | 'male',
                      }))
                    }
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  >
                    <option value="both">Any Gender</option>
                    <option value="female">Female Tutors Only</option>
                    <option value="male">Male Tutors Only</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Days per Week
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={7}
                    value={formData.days_per_week}
                    onChange={(e) => setFormData((p) => ({ ...p, days_per_week: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Hours per Session
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    step="any"
                    max={12}
                    value={formData.session_hours}
                    onChange={(e) => setFormData((p) => ({ ...p, session_hours: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Preferred Start Time
                  </label>
                  <input
                    type="text"
                    value={formData.start_time}
                    onChange={(e) => setFormData((p) => ({ ...p, start_time: e.target.value }))}
                    placeholder="e.g., 4:00 PM or Flexible"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Subjects Needed *
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {DEFAULT_SUBJECTS.map((subj) => {
                    const active = formData.subjects.includes(subj);
                    return (
                      <button
                        key={subj}
                        type="button"
                        onClick={() => toggleSubject(subj)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                          active
                            ? 'bg-brand-blue text-white border-brand-blue'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {subj}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customSubject}
                    onChange={(e) => setCustomSubject(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomSubject();
                      }
                    }}
                    placeholder="Add custom subject..."
                    className="flex-1 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  />
                  <button
                    type="button"
                    onClick={addCustomSubject}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold"
                  >
                    Add
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Role Requirements &amp; Schedule Notes
                </label>
                <textarea
                  rows={3}
                  value={formData.notes}
                  onChange={(e) => setFormData((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Describe qualifications, preferred schedule, or curriculum expectations."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    setErrorMsg(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-brand-blue text-white text-xs font-bold hover:bg-brand-blue/90 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  {saving && <Loader2 size={14} className="animate-spin" />}
                  <span>{editingJob ? 'Save Changes' : company?.can_direct_publish ? 'Publish Vacancy' : 'Submit for Admin Approval'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Privacy-Safe Applicants Modal */}
      {selectedJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-100">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Applicants — {selectedJob.vacancy_title || `Grade ${selectedJob.grade}`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Showing verified recruitment credentials, Phone, and Telegram only. Private applicant documents &amp; emails remain protected.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedJob(null);
                  setErrorMsg(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
              {loadingApplicants ? (
                <div className="py-12 flex items-center justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-brand-blue" />
                </div>
              ) : applicants.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  No tutors have applied to this vacancy yet.
                </div>
              ) : (
                applicants.map((app) => {
                  const tg = (app.telegram_username || '').replace(/^@/, '').trim();
                  const seats = selectedJob.positions_count || 1;
                  const hiredCount = selectedJob.hired_count || 0;
                  const canHireMore = hiredCount < seats && activeReady;

                  return (
                    <div key={app.id} className="rounded-2xl border border-slate-200 p-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-bold text-slate-900">{app.full_name}</h4>
                            {app.is_verified && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                                <ShieldCheck size={11} />
                                Verified Tutor
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                app.status === 'hired'
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                  : app.status === 'contacted'
                                  ? 'bg-blue-50 text-brand-blue border-blue-200'
                                  : app.status === 'rejected'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {getApplicationStatusMeta(app.status).label}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {app.university_name || 'University N/A'} · CGPA {app.cgpa || 'N/A'} · {app.city || 'Addis Ababa'}
                          </p>
                        </div>

                        {app.proposed_hourly_rate && (
                          <span className="text-xs font-bold text-emerald-700">
                            Proposed: {app.proposed_hourly_rate} ETB/hr
                          </span>
                        )}
                      </div>

                      {app.subjects && app.subjects.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {app.subjects.map((s) => (
                            <span key={s} className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                              {s}
                            </span>
                          ))}
                        </div>
                      )}

                      {app.cover_letter && (
                        <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-100 italic">
                          &ldquo;{app.cover_letter}&rdquo;
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                        <div className="flex flex-wrap items-center gap-3">
                          {app.phone_number && (
                            <a href={`tel:${app.phone_number}`} className="font-bold text-emerald-700 inline-flex items-center gap-1 hover:underline">
                              <Phone size={13} />
                              {app.phone_number}
                            </a>
                          )}
                          {tg && (
                            <a
                              href={`https://t.me/${tg}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-bold text-brand-blue inline-flex items-center gap-1 hover:underline"
                            >
                              <ExternalLink size={13} />
                              @{tg}
                            </a>
                          )}
                        </div>

                        {activeReady && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={applicantActionLoading}
                              onClick={() => handleOpenDiscussion(app)}
                              className="px-3 py-1.5 rounded-xl bg-blue-50 text-brand-blue border border-blue-200 text-xs font-bold inline-flex items-center gap-1 hover:bg-blue-100"
                            >
                              <MessageSquare size={12} />
                              <span>
                                {app.status === 'pending'
                                  ? 'Shortlist & Chat'
                                  : app.conversation_id
                                  ? `Open Chat${app.unread_count ? ` (${app.unread_count})` : ''}`
                                  : 'Open Chat'}
                              </span>
                            </button>
                            {app.status !== 'hired' &&
                              app.status !== 'rejected' &&
                              (selectedJob.status === 'open' || selectedJob.status === 'paused') && (
                                <>
                                  <button
                                    type="button"
                                    disabled={applicantActionLoading}
                                    onClick={() => handleApplicantDecision(app.id, 'rejected')}
                                    className="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1"
                                  >
                                    <XCircle size={12} />
                                    Decline
                                  </button>
                                  {canHireMore && (
                                    <button
                                      type="button"
                                      disabled={applicantActionLoading}
                                      onClick={() => handleHireApplicant(app)}
                                      className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 inline-flex items-center gap-1"
                                    >
                                      <UserCheck size={12} />
                                      Hire
                                    </button>
                                  )}
                                </>
                              )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

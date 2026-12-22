'use client';

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import {
  getTutorMissingFields,
  getTutorActivationDisplayState,
  isTutorListingActive,
  TUTOR_LISTING_FEE_ETB,
  formatJobStartTime,
  getTutorJobShareUrl,
  getApplicationStatusMeta,
} from '@eagle-pathway/shared';
import {
  ClipboardList,
  MapPin,
  Clock,
  Send,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  Briefcase,
  XCircle,
  MessageSquare,
  Share2,
  Check,
  Building2,
} from 'lucide-react';
import { formatDate } from '@/lib/date';
import { TutorJobSkeleton } from '@/components/ui/Skeletons';
import { getErrorMessage } from '@/utils/errorHandler';

interface TutorJob {
  id: string;
  student_id?: string;
  subject?: string;
  subjects?: string[];
  grade?: string;
  grade_level?: string;
  place?: string;
  location?: string;
  session_hours?: number;
  days_per_week?: number;
  start_time?: string;
  schedule_details?: string;
  budget_range?: string;
  hourly_rate?: number;
  description?: string;
  notes?: string;
  status: string;
  created_at: string;
  poster_type?: string | null;
  vacancy_title?: string | null;
  employment_type?: string | null;
  positions_count?: number | null;
  company?: {
    id: string;
    company_name: string;
    organization_type: string;
    logo_url?: string | null;
    is_verified?: boolean;
  } | null;
}

interface MyJobApplication {
  id: string;
  job_post_id: string;
  applicant_id: string;
  status: string;
  cover_letter?: string | null;
  proposed_hourly_rate?: number | null;
  created_at: string;
  job_post?: TutorJob | null;
}

const APP_STATUS_STYLES: Record<string, { label: string; badgeClass: string }> = {
  pending: { label: getApplicationStatusMeta('pending').label, badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  contacted: { label: getApplicationStatusMeta('contacted').label, badgeClass: 'bg-blue-50 text-brand-blue border-blue-200' },
  hired: { label: getApplicationStatusMeta('hired').label, badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  rejected: { label: getApplicationStatusMeta('rejected').label, badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' },
};

function TutorJobsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuthStore();
  const role = (user?.role || '').toLowerCase();
  const activeRole = ((user as any)?.active_role || '').toLowerCase();
  const isTutor = role === 'tutor' || activeRole === 'tutor';

  useEffect(() => {
    if (user && !isTutor) {
      router.replace('/dashboard');
    }
  }, [user, isTutor, router]);

  const initialTab = searchParams.get('tab') === 'applications' ? 'applications' : 'jobs';
  const [activeTab, setActiveTab] = useState<'jobs' | 'applications'>(initialTab);
  const [jobs, setJobs] = useState<TutorJob[]>([]);
  const [myApplications, setMyApplications] = useState<MyJobApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [applyingJobId, setApplyingJobId] = useState<string | null>(null);
  const [proposalNotes, setProposalNotes] = useState('');
  const [proposedRate, setProposedRate] = useState('');
  const [applySuccess, setApplySuccess] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applyLoading, setApplyLoading] = useState(false);
  const [tutorProfile, setTutorProfile] = useState<{
    hourly_rate?: number | null;
    subjects?: string[] | null;
    is_verified?: boolean | null;
    listing_payment_status?: string | null;
  } | null>(null);
  const [tutorApp, setTutorApp] = useState<any | null>(null);
  const [showProfileGateModal, setShowProfileGateModal] = useState(false);
  const [showPaymentGateModal, setShowPaymentGateModal] = useState(false);
  const [copiedJobId, setCopiedJobId] = useState<string | null>(null);
  const [highlightedJobId, setHighlightedJobId] = useState<string | null>(null);
  const [missingSharedJobNotice, setMissingSharedJobNotice] = useState(false);
  const handledDeepLinkJobId = useRef<string | null>(null);

  const loadJobsAndApplications = useCallback(async () => {
    try {
      const jobsPromise = supabase
        .from('tutor_job_posts')
        .select('id, grade, place, mode, subjects, session_hours, days_per_week, start_time, hourly_rate, gender_preference, notes, status, created_at, poster_type, company_id, vacancy_title, employment_type, positions_count, company:companies(id, company_name, organization_type, logo_url, is_verified)')
        .eq('status', 'open')
        .order('created_at', { ascending: false })
        .limit(50);

      const profilePromise =
        user?.id && isTutor
          ? Promise.all([
              supabase
                .from('tutors')
                .select('hourly_rate, subjects, is_verified, listing_payment_status')
                .eq('user_id', user.id)
                .maybeSingle(),
              supabase
                .from('tutor_applications')
                .select('id, tutor_id, status, rejection_reason, rejection_reason_category, university_name, living_address, phone_number, telegram_username, cgpa, grade10_result_url, grade12_result_url, transcript_url, created_at')
                .eq('tutor_id', user.id)
                .maybeSingle(),
              supabase
                .from('tutor_job_applications')
                .select('id, job_post_id, applicant_id, status, cover_letter, proposed_hourly_rate, created_at, job_post:tutor_job_posts(id, grade, place, subjects, hourly_rate, status, created_at, poster_type, vacancy_title, company_id)')
                .eq('applicant_id', user.id)
                .order('created_at', { ascending: false })
                .limit(50),
            ])
          : Promise.resolve([null, null, null] as const);

      const [jobsRes, profileRes] = await Promise.all([jobsPromise, profilePromise]);

      if (jobsRes.error) throw jobsRes.error;
      let loadedJobs = (jobsRes.data as any[]) || [];
      const missingBrandIds = Array.from(
        new Set(
          loadedJobs
            .filter((j) => j.poster_type === 'company' && j.company_id && !j.company)
            .map((j) => j.company_id as string)
        )
      );
      if (missingBrandIds.length > 0) {
        const { data: branding } = await supabase.rpc('get_open_company_branding', {
          p_company_ids: missingBrandIds,
        });
        if (Array.isArray(branding)) {
          const brandMap = new Map(branding.map((b: any) => [b.id, b]));
          loadedJobs = loadedJobs.map((j) =>
            j.poster_type === 'company' && j.company_id && !j.company
              ? { ...j, company: brandMap.get(j.company_id) || null }
              : j
          );
        }
      }
      setJobs(loadedJobs);
      if (profileRes[0]?.data) setTutorProfile(profileRes[0].data);
      if (profileRes[1]?.data) setTutorApp(profileRes[1].data);
      if (profileRes[2]?.data) setMyApplications((profileRes[2].data as any) || []);
    } catch (err) {
      console.warn('Fetch tutor jobs error:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id, isTutor]);

  useEffect(() => {
    loadJobsAndApplications();
  }, [loadJobsAndApplications]);

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'applications') setActiveTab('applications');
  }, [searchParams]);

  const targetJobIdParam = searchParams.get('jobId');

  const handleCopyShareLink = async (jobId: string) => {
    try {
      await navigator.clipboard.writeText(getTutorJobShareUrl(jobId));
      setCopiedJobId(jobId);
      setTimeout(() => setCopiedJobId((prev) => (prev === jobId ? null : prev)), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  const missingProfileFields = isTutor
    ? getTutorMissingFields(user as any, tutorApp, tutorProfile)
    : [];
  const listingActive = isTutor ? isTutorListingActive(tutorProfile) : true;
  const activationState = getTutorActivationDisplayState(tutorProfile);

  if (user && !isTutor) {
    return null;
  }

  const applicationsByJobId = new Map<string, MyJobApplication>();
  for (const app of myApplications) {
    if (app.job_post_id && !applicationsByJobId.has(app.job_post_id)) {
      applicationsByJobId.set(app.job_post_id, app);
    }
  }

  const handleOpenApply = (job: TutorJob) => {
    if (applicationsByJobId.has(job.id)) {
      setActiveTab('applications');
      return;
    }
    if (missingProfileFields.length > 0) {
      setShowProfileGateModal(true);
      return;
    }
    if (!listingActive) {
      setShowPaymentGateModal(true);
      return;
    }
    const defaultRate = tutorProfile?.hourly_rate || job.hourly_rate || '';
    setProposedRate(defaultRate ? String(defaultRate) : '');
    setApplyError(null);
    setApplyingJobId(job.id);
  };

  useEffect(() => {
    if (loading || !targetJobIdParam || handledDeepLinkJobId.current === targetJobIdParam) return;
    handledDeepLinkJobId.current = targetJobIdParam;

    const match = jobs.find((j) => j.id === targetJobIdParam);
    if (!match) {
      setMissingSharedJobNotice(true);
      return;
    }

    setMissingSharedJobNotice(false);
    setActiveTab('jobs');
    setHighlightedJobId(match.id);
    setTimeout(() => {
      const el = document.getElementById(`job-${match.id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);

    if (!myApplications.some((a) => a.job_post_id === match.id)) {
      if (missingProfileFields.length > 0) {
        setShowProfileGateModal(true);
      } else if (!listingActive) {
        setShowPaymentGateModal(true);
      } else {
        const defaultRate = tutorProfile?.hourly_rate || match.hourly_rate || '';
        setProposedRate(defaultRate ? String(defaultRate) : '');
        setApplyError(null);
        setApplyingJobId(match.id);
      }
    }
  }, [loading, targetJobIdParam, jobs, myApplications, missingProfileFields.length, listingActive, tutorProfile?.hourly_rate]);

  const handleApplyProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyingJobId || !user) return;

    if (applicationsByJobId.has(applyingJobId)) {
      setApplyError('You have already applied to this tutoring request.');
      return;
    }

    setApplyLoading(true);
    setApplyError(null);
    setApplySuccess(null);

    try {
      const parsedProposedRate = proposedRate.trim() ? Math.round(Number(proposedRate)) : tutorProfile?.hourly_rate || null;
      const phone = ((user as any)?.phone_number || user.phone || tutorApp?.phone_number || '').trim();
      const address = ((user as any)?.living_address || tutorApp?.living_address || '').trim();
      const uni = ((user as any)?.university_name || tutorApp?.university_name || '').trim();
      const cgpaRaw = (user as any)?.cgpa ?? tutorApp?.cgpa;
      const cgpa = cgpaRaw !== undefined && cgpaRaw !== null ? String(cgpaRaw).trim() : '';
      const tg = ((user as any)?.telegram_username || tutorApp?.telegram_username || '').replace('@', '').trim();
      const educationStatus = (user.academic_summary || tutorApp?.education_status || '').trim();

      const payload: Record<string, any> = {
        job_post_id: applyingJobId,
        applicant_id: user.id,
        status: 'pending',
        cover_letter: proposalNotes.trim() || 'I am interested in taking on this tutoring request.',
        proposed_hourly_rate: parsedProposedRate && parsedProposedRate > 0 ? parsedProposedRate : null,
        education_status: educationStatus || null,
        living_address: address || null,
        university_name: uni || null,
        phone_number: phone || null,
        telegram_username: tg || null,
        cgpa: cgpa || null,
        grade10_result_url: tutorApp?.grade10_result_url || null,
        grade12_result_url: tutorApp?.grade12_result_url || null,
        transcript_url: tutorApp?.transcript_url || null,
        policy_agreed: true,
        policy_agreed_at: new Date().toISOString(),
      };

      let { error } = await supabase.from('tutor_job_applications').insert(payload);
      if (error && (error.code === 'PGRST204' || error.message?.includes('column'))) {
        // Fallback if optional newly added columns are awaiting migration
        const { cover_letter: _c, proposed_hourly_rate: _r, ...basePayload } = payload;
        const retry = await supabase.from('tutor_job_applications').insert(basePayload);
        error = retry.error;
      }

      if (error) {
        if (error.code === '23505') {
          setApplyError('You have already submitted an application for this request.');
          await loadJobsAndApplications();
          return;
        }
        throw error;
      }

      setApplySuccess('Your tutoring proposal has been submitted for review! You can track its status in My Applications.');
      setApplyingJobId(null);
      setProposalNotes('');
      await loadJobsAndApplications();
      setTimeout(() => setApplySuccess(null), 5000);
    } catch (err: any) {
      console.warn('Apply proposal error:', err);
      setApplyError(getErrorMessage(err, 'Failed to submit proposal. Please try again.'));
    } finally {
      setApplyLoading(false);
    }
  };

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue mb-1">
            <ClipboardList size={14} />
            <span>Marketplace Dispatch</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Tutor Job Opportunities
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Browse verified student tutoring requests through Eagle Tutorials Services and track your submitted proposals.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200/70">
            <button
              type="button"
              onClick={() => setActiveTab('jobs')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'jobs' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Open Requests ({jobs.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('applications')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'applications' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              My Applications ({myApplications.length})
            </button>
          </div>
        </div>
      </div>

      {missingProfileFields.length > 0 && !loading && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertCircle size={18} className="text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-xs font-bold text-amber-950 uppercase tracking-wider">
                Complete Your Tutor Profile &amp; Hourly Rate Before Applying
              </h3>
              <p className="text-xs text-amber-900">
                Missing required fields: <strong>{missingProfileFields.join(', ')}</strong>.
              </p>
            </div>
          </div>
          <Link
            href="/profile#tutor-details"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-xs shrink-0 transition-colors"
          >
            <span>Fill Profile &amp; Set Rate</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      )}

      {missingProfileFields.length === 0 && !listingActive && !loading && (
        <div className="bg-blue-50 border-2 border-blue-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertCircle size={18} className="text-brand-blue shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                {activationState === 'revoked'
                  ? 'Tutor Verification Paused / Under Review'
                  : activationState === 'pending'
                  ? `Tutor Listing Activation Pending Verification (${TUTOR_LISTING_FEE_ETB} ETB)`
                  : `Activate Your Tutor Listing (${TUTOR_LISTING_FEE_ETB} ETB One-Time Fee)`}
              </h3>
              <p className="text-xs text-slate-700">
                {activationState === 'revoked'
                  ? 'Your 999 ETB registration fee is already paid. Contact @eagle_tutorials_services on Telegram to resolve verification status—you do not need to pay again.'
                  : activationState === 'pending'
                  ? `Your ${TUTOR_LISTING_FEE_ETB} ETB payment is being verified. Send your screenshot to @eagle_tutorials_services on Telegram for fast activation.`
                  : `Complete your one-time ${TUTOR_LISTING_FEE_ETB} ETB registration fee to submit tutoring proposals and appear in the Tutor Directory.`}
              </p>
            </div>
          </div>
          <Link
            href="/tutor-activation"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B2A5B] hover:bg-[#1E4D9B] text-white text-xs font-semibold shadow-xs shrink-0 transition-colors"
          >
            <span>
              {activationState === 'revoked'
                ? 'View Verification Notice'
                : activationState === 'pending'
                ? 'View Activation Status'
                : `Activate Now (${TUTOR_LISTING_FEE_ETB} ETB)`}
            </span>
            <ArrowRight size={14} />
          </Link>
        </div>
      )}

      {applySuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200/60 flex items-center gap-2.5 text-emerald-800 text-xs font-semibold animate-in fade-in duration-150">
          <CheckCircle2 size={16} className="text-emerald-600 flex-shrink-0" />
          <span>{applySuccess}</span>
        </div>
      )}

      {missingSharedJobNotice && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-amber-900 text-xs font-medium">
          <span>This shared tutoring job has already been filled or closed, and is no longer accepting applications.</span>
          <button
            type="button"
            onClick={() => setMissingSharedJobNotice(false)}
            className="text-amber-700 hover:text-amber-950 font-bold shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <TutorJobSkeleton />
      ) : activeTab === 'applications' ? (
        myApplications.length === 0 ? (
          <div className="py-16 text-center bg-white rounded-xl border border-slate-200/80 p-8 space-y-3 shadow-xs">
            <Briefcase size={36} className="mx-auto text-slate-300" />
            <h3 className="text-sm font-bold text-slate-800">No Applications Submitted Yet</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Switch to Open Requests to apply for verified student tutoring jobs through Eagle Tutorials Services.
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('jobs')}
              className="mt-2 px-4 py-2 rounded-xl bg-brand-blue text-white text-xs font-semibold hover:bg-brand-blue/90"
            >
              Browse Open Requests
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {myApplications.map((app) => {
              const job = app.job_post;
              const statusMeta = APP_STATUS_STYLES[app.status] || APP_STATUS_STYLES.pending;
              const subjectLabel =
                job?.poster_type === 'company' && job.vacancy_title
                  ? job.vacancy_title
                  : job
                  ? job.subject || (Array.isArray(job.subjects) ? job.subjects.join(', ') : 'Tutoring Request')
                  : 'Tutoring Request';
              const canOpenDiscussion = app.status === 'contacted' || app.status === 'hired';
              return (
                <div
                  key={app.id}
                  className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-semibold text-slate-400">
                        Applied {app.created_at ? formatDate(app.created_at, 'MMM d, yyyy') : 'Recently'}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 mt-0.5">{subjectLabel}</h3>
                      {job && (
                        <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                          <MapPin size={12} /> {job.place || 'Addis Ababa'} • {job.grade || 'Grade Level'}
                          {job.poster_type === 'company' ? ' • Organization Vacancy' : ''}
                        </p>
                      )}
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusMeta.badgeClass}`}>
                      {statusMeta.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-3 text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                    {job?.hourly_rate ? (
                      <span>
                        Client Rate: <strong className="text-slate-900">{job.hourly_rate} ETB/hr</strong>
                      </span>
                    ) : null}
                    {app.proposed_hourly_rate ? (
                      <span>
                        Your Proposed Rate: <strong className="text-emerald-700">{app.proposed_hourly_rate} ETB/hr</strong>
                      </span>
                    ) : null}
                  </div>

                  {app.cover_letter && (
                    <p className="text-xs text-slate-600 bg-blue-50/40 border border-blue-100 p-2.5 rounded-lg italic">
                      &ldquo;{app.cover_letter}&rdquo;
                    </p>
                  )}

                  {canOpenDiscussion && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={async () => {
                          const { data, error } = await supabase.rpc('open_job_discussion', {
                            p_application_id: app.id,
                            p_shortlist_if_pending: false,
                          });
                          if (!error && (data as any)?.conversation_id) {
                            router.push(`/chat?conversationId=${encodeURIComponent(String((data as any).conversation_id))}`);
                          }
                        }}
                        className="w-full py-2 px-3 rounded-xl bg-blue-50 text-brand-blue border border-blue-200 hover:bg-blue-100 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageSquare size={14} />
                        <span>Open Job Discussion</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : jobs.length === 0 ? (
        <div className="py-16 text-center bg-white rounded-xl border border-slate-200/80 p-8 space-y-3 shadow-xs">
          <ClipboardList size={36} className="mx-auto text-slate-300" />
          <h3 className="text-sm font-bold text-slate-800">No Open Student Requests</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            New tutoring job posts are published here as students submit requests. Check back soon!
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {jobs.map((job) => {
            const subjectLabel = job.subject || (Array.isArray(job.subjects) ? job.subjects.join(', ') : 'STEM Tutoring');
            const placeLabel = job.location || job.place || 'Addis Ababa';
            const rateLabel = job.hourly_rate || job.budget_range;
            const existingApp = applicationsByJobId.get(job.id);
            const appBadge = existingApp ? APP_STATUS_STYLES[existingApp.status] || APP_STATUS_STYLES.pending : null;

            return (
              <div
                key={job.id}
                id={`job-${job.id}`}
                className={`bg-white rounded-xl p-4 md:p-5 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between space-y-3.5 ${
                  highlightedJobId === job.id
                    ? 'border-2 border-brand-blue ring-2 ring-brand-blue/20'
                    : 'border border-slate-200/80'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/60">
                        {job.grade_level || job.grade || 'Grade 11/12'}
                      </span>
                      {job.poster_type === 'company' && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200/70 inline-flex items-center gap-1">
                          <Building2 size={10} />
                          Company{job.positions_count && job.positions_count > 1 ? ` · ${job.positions_count} Seats` : ''}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {appBadge && (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${appBadge.badgeClass}`}>
                          Applied · {appBadge.label}
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400 font-medium">
                        {job.created_at ? formatDate(job.created_at, 'MMM d') : 'Recent'}
                      </span>
                    </div>
                  </div>

                  <div>
                    <h3 className="font-semibold text-sm text-slate-900 leading-snug">
                      {job.poster_type === 'company' && job.vacancy_title ? job.vacancy_title : subjectLabel}
                    </h3>
                    {job.poster_type === 'company' && job.company?.company_name && (
                      <p className="text-xs font-semibold text-indigo-700 mt-0.5">
                        {job.company.company_name} · {subjectLabel}
                      </p>
                    )}
                    {placeLabel && (
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
                        <MapPin size={13} className="text-slate-400" />
                        <span>{placeLabel}</span>
                      </div>
                    )}
                  </div>

                  {(job.description || job.notes) && (
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                      {job.description || job.notes}
                    </p>
                  )}

                  <div className="p-2.5 rounded-lg bg-slate-50/60 border border-slate-200/60 text-xs text-slate-600 space-y-1">
                    {(job.schedule_details || job.start_time || job.days_per_week || job.session_hours) && (
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <Clock size={12} className="text-slate-400 shrink-0" />
                        <span>
                          {job.schedule_details ||
                            `${job.days_per_week || 3}d/wk · ${job.session_hours || 2}h · ${formatJobStartTime(job.start_time)}`}
                        </span>
                      </div>
                    )}
                    {rateLabel && (
                      <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                        <span>Client Rate: {rateLabel} ETB/hr</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center gap-2">
                  <button
                    onClick={() => handleOpenApply(job)}
                    className={`flex-1 py-2 px-3.5 rounded-lg text-xs font-semibold shadow-xs transition-colors flex items-center justify-center gap-1.5 ${
                      existingApp
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                        : 'bg-brand-blue hover:bg-brand-blue/90 text-white'
                    }`}
                  >
                    {existingApp ? <CheckCircle2 size={13} /> : <Send size={13} />}
                    <span>
                      {existingApp
                        ? 'View Application Status'
                        : missingProfileFields.length > 0
                        ? 'Complete Profile to Apply'
                        : 'Apply via Eagle Services'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyShareLink(job.id)}
                    title="Copy public share link"
                    className="py-2 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-semibold flex items-center gap-1 transition-colors shrink-0"
                  >
                    {copiedJobId === job.id ? (
                      <>
                        <Check size={13} className="text-emerald-600" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <Share2 size={13} />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Apply Proposal Modal */}
      {applyingJobId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-xl p-6 max-w-md w-full shadow-xl border border-slate-200 space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Apply via Eagle Tutorials Services</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Introduce yourself, propose your hourly rate, and highlight your teaching experience. Our coordinator connects shortlisted tutors with the family.
              </p>
            </div>

            {applyError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                <AlertCircle size={14} className="flex-shrink-0" />
                <span>{applyError}</span>
              </div>
            )}

            <form onSubmit={handleApplyProposal} className="space-y-3.5 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Proposed Hourly Rate (ETB / hr)
                </label>
                <input
                  type="number"
                  min={50}
                  value={proposedRate}
                  onChange={(e) => setProposedRate(e.target.value)}
                  placeholder="e.g. 500"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Cover Note &amp; Experience
                </label>
                <textarea
                  value={proposalNotes}
                  onChange={(e) => setProposalNotes(e.target.value)}
                  placeholder="I have 3+ years teaching SAT Math and can meet on Tuesdays &amp; Thursdays..."
                  rows={4}
                  required
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setApplyingJobId(null)}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={applyLoading}
                  className="px-4 py-2 rounded-xl bg-brand-blue hover:bg-brand-blue/90 text-white text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors"
                >
                  {applyLoading ? <Loader2 size={14} className="animate-spin" /> : <Send size={13} />}
                  <span>Submit Application</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Profile Gate Modal */}
      {showProfileGateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-xl p-6 max-w-md w-full shadow-xl border border-amber-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-amber-100 text-amber-700 shrink-0">
                <AlertCircle size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Complete Your Tutor Profile First</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Before applying to student tutoring requests, please complete your profile and set your hourly tutoring rate:
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 bg-amber-50 p-3 rounded-lg border border-amber-200/70">
              {missingProfileFields.map((field) => (
                <span
                  key={field}
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-amber-900 border border-amber-200"
                >
                  • {field}
                </span>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowProfileGateModal(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors"
              >
                Later
              </button>
              <Link
                href="/profile#tutor-details"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-xs transition-colors"
              >
                <span>Go to Profile &amp; Set Rate</span>
                <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Payment / Revocation Gate Modal */}
      {showPaymentGateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-xl p-6 max-w-md w-full shadow-xl border border-blue-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-blue-50 text-brand-blue shrink-0">
                <AlertCircle size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {activationState === 'revoked'
                    ? 'Verification Paused / Under Review'
                    : activationState === 'pending'
                    ? 'Activation Pending Verification'
                    : `Activate Your Tutor Listing (${TUTOR_LISTING_FEE_ETB} ETB)`}
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {activationState === 'revoked'
                    ? 'Your 999 ETB listing fee is already paid, but your verification is currently paused by an administrator. Contact @eagle_tutorials_services on Telegram to restore access—no duplicate payment needed.'
                    : activationState === 'pending'
                    ? `Your ${TUTOR_LISTING_FEE_ETB} ETB listing payment is currently under review. Once verified, you can apply to all open student requests.`
                    : `A one-time registration fee of ${TUTOR_LISTING_FEE_ETB} ETB is required to activate your tutor listing and apply to student tutoring requests.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPaymentGateModal(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors"
              >
                Close
              </button>
              <Link
                href="/tutor-activation"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B2A5B] hover:bg-[#1E4D9B] text-white text-xs font-semibold shadow-xs transition-colors"
              >
                <span>
                  {activationState === 'revoked'
                    ? 'View Verification Notice'
                    : activationState === 'pending'
                    ? 'Check Status'
                    : `Pay ${TUTOR_LISTING_FEE_ETB} ETB & Activate`}
                </span>
                <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TutorJobsPage() {
  return (
    <Suspense fallback={<TutorJobSkeleton />}>
      <TutorJobsContent />
    </Suspense>
  );
}

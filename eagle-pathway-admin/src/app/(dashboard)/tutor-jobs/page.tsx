'use client';
import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import {
  Plus,
  Search,
  Eye,
  XCircle,
  Clock,
  MapPin,
  BookOpen,
  Users,
  DollarSign,
  Bell,
  Phone,
  CheckCircle,
  Copy,
  Edit3,
  Share2,
  Send,
  UserCheck,
  Check,
  ChevronRight,
  Sparkles,
  PhoneCall,
  Calendar,
  Layers,
  GraduationCap,
  X,
  Wallet,
  FileText,
  RotateCcw,
  Inbox,
  MessageSquare,
  ExternalLink,
  Download,
  Loader2,
  Link2,
  Building2,
  PauseCircle,
} from 'lucide-react';
import {
  JOB_POST_APPROVAL_FEE_ETB,
  getTutorJobShareUrl,
  formatJobStartTime,
  getApplicationStatusMeta,
} from '@eagle-pathway/shared';
import { TableSkeleton } from '@/components/ui/TableSkeleton';
import { useToast } from '@/components/ui/Feedback';

interface JobPost {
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
  payment_status?: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';
  posted_by?: string;
  company_id?: string | null;
  poster_type?: 'parent' | 'company' | 'admin';
  vacancy_title?: string | null;
  employment_type?: string | null;
  positions_count?: number | null;
  application_deadline?: string | null;
  hired_count?: number;
  requester_name?: string;
  requester_phone?: string;
  notes?: string;
  tutor_id?: string;
  hired_tutor_id?: string;
  verified_at?: string;
  // Joins
  requested_tutor?: {
    id: string;
    user?: {
      full_name: string;
      email: string;
      phone?: string;
    };
  };
  hired_tutor?: {
    id: string;
    hourly_rate?: number | null;
    user?: {
      full_name: string;
      email: string;
      phone?: string;
    };
  };
  applicant_count?: number;
  company?: {
    id: string;
    company_name: string;
    organization_type: string;
    contact_phone: string;
    is_verified: boolean;
    listing_payment_status: string;
  } | null;
}

interface TutorProfileSummary {
  id: string;
  user_id: string;
  bio?: string | null;
  subjects?: string[] | null;
  hourly_rate?: number | null;
  rating?: number | null;
  total_sessions?: number | null;
  is_verified?: boolean | null;
  listing_payment_status?: string | null;
}

interface JobApplication {
  id: string;
  job_post_id: string;
  applicant_id: string;
  status: 'pending' | 'contacted' | 'hired' | 'rejected' | 'applied' | 'shortlisted';
  education_status?: string;
  living_address?: string;
  university_name?: string;
  phone_number?: string;
  telegram_username?: string;
  cgpa?: string;
  cover_letter?: string;
  proposed_hourly_rate?: number | null;
  grade10_result_url?: string | null;
  grade12_result_url?: string | null;
  transcript_url?: string | null;
  created_at: string;
  applicant?: {
    full_name: string;
    phone: string;
    email: string;
  };
  tutor_profile?: TutorProfileSummary | null;
  job_post?: JobPost | null;
}

const DEFAULT_SUBJECTS = [
  'All Subjects', 'Math', 'Physics', 'Chemistry', 'Biology', 'English', 'Amharic',
  'History', 'Geography', 'Civics', 'Economics', 'Business', 'ICT/Computer',
  'SAT', 'IELTS', 'TOEFL', 'French', 'Arabic', 'Chinese',
  'Music', 'Art', 'Physical Education', 'General Tutoring',
];

const DAYS_LIST = [
  { full: 'Monday', short: 'Mon' },
  { full: 'Tuesday', short: 'Tue' },
  { full: 'Wednesday', short: 'Wed' },
  { full: 'Thursday', short: 'Thu' },
  { full: 'Friday', short: 'Fri' },
  { full: 'Saturday', short: 'Sat' },
  { full: 'Sunday', short: 'Sun' },
];

export default function TutorJobsPage() {
  const showToast = useToast();
  const router = useRouter();
  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [allApplications, setAllApplications] = useState<JobApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'open' | 'inbox' | 'submitted' | 'direct' | 'closed'>('open');
  const [showUnpaidDrafts, setShowUnpaidDrafts] = useState(false);

  // Modals & Panels
  const [showNewModal, setShowNewModal] = useState(false);
  const [editingJob, setEditingJob] = useState<JobPost | null>(null);
  const [selectedJob, setSelectedJob] = useState<JobPost | null>(null);
  const [applicants, setApplicants] = useState<JobApplication[]>([]);
  const [loadingApplicants, setLoadingApplicants] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [docViewer, setDocViewer] = useState<{ url: string; label: string; isPdf: boolean } | null>(null);
  const [docViewerLoading, setDocViewerLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [fastApproveJob, setFastApproveJob] = useState<JobPost | null>(null);
  const [fastApproveMethod, setFastApproveMethod] = useState<'telebirr'>('telebirr');
  const [fastApproveRef, setFastApproveRef] = useState('');
  const [fastApproving, setFastApproving] = useState(false);

  // New / Edit Job Form State
  const [formData, setFormData] = useState({
    place: '',
    grade: '',
    mode: 'Hybrid',
    subjects: [] as string[],
    selectedDays: [] as string[],
    session_hours: '2',
    days_per_week: '3',
    start_time: '4 LT',
    hourly_rate: '500',
    gender_preference: 'both',
    requester_name: '',
    requester_phone: '',
    notes: '',
  });

  const [customSubject, setCustomSubject] = useState('');

  async function enrichApplicationsWithTutors(apps: JobApplication[]): Promise<JobApplication[]> {
    const userIds = Array.from(new Set(apps.map(a => a.applicant_id).filter(Boolean)));
    if (userIds.length === 0) return apps;

    const batches: string[][] = [];
    for (let i = 0; i < userIds.length; i += 200) {
      batches.push(userIds.slice(i, i + 200));
    }

    const batchResults = await Promise.all(
      batches.map((batch) =>
        supabase
          .from('tutors')
          .select('id, user_id, bio, subjects, hourly_rate, rating, total_sessions, is_verified, listing_payment_status')
          .in('user_id', batch)
      )
    );

    const byUserId = new Map<string, TutorProfileSummary>();
    for (const res of batchResults) {
      for (const row of (res.data as TutorProfileSummary[]) || []) {
        if (row.user_id) byUserId.set(row.user_id, row);
      }
    }

    return apps.map(a => ({
      ...a,
      tutor_profile: byUserId.get(a.applicant_id) || null,
    }));
  }

  async function fetchJobs() {
    setLoading(true);
    try {
      const JOB_POST_COLS =
        'id, created_at, place, grade, mode, subjects, session_hours, days_per_week, start_time, hourly_rate, gender_preference, status, payment_status, posted_by, company_id, poster_type, vacancy_title, employment_type, positions_count, application_deadline, requester_name, requester_phone, notes, tutor_id, hired_tutor_id, verified_at';
      const JOB_APP_COLS =
        'id, job_post_id, applicant_id, status, education_status, living_address, university_name, phone_number, telegram_username, cgpa, cover_letter, proposed_hourly_rate, grade10_result_url, grade12_result_url, transcript_url, created_at';

      const [jobsRes, inboxAppsRes] = await Promise.all([
        supabase
          .from('tutor_job_posts')
          .select(`
            ${JOB_POST_COLS},
            requested_tutor:tutors!tutor_job_posts_tutor_id_fkey(id, user:users(full_name, email, phone)),
            hired_tutor:tutors!tutor_job_posts_hired_tutor_id_fkey(id, hourly_rate, user:users(full_name, email, phone))
          `)
          .or('poster_type.is.null,poster_type.neq.company')
          .order('created_at', { ascending: false })
          .limit(200),
        supabase
          .from('tutor_job_applications')
          .select(`${JOB_APP_COLS}, applicant:users(full_name, phone, email), job_post:tutor_job_posts(id, place, grade, hourly_rate, subjects, status, poster_type)`)
          .in('status', ['pending', 'contacted'])
          .order('created_at', { ascending: false })
          .limit(200),
      ]);

      let loadedJobs: JobPost[] = [];
      if (jobsRes.error) {
        const { data: fallbackData } = await supabase
          .from('tutor_job_posts')
          .select(JOB_POST_COLS)
          .or('poster_type.is.null,poster_type.neq.company')
          .order('created_at', { ascending: false })
          .limit(200);
        loadedJobs = (fallbackData as JobPost[]) || [];
      } else {
        loadedJobs = ((jobsRes.data as unknown as JobPost[]) || []).filter(j => j.poster_type !== 'company');
      }

      const loadedJobIds = loadedJobs.map(j => j.id).filter(Boolean);
      const countByJob = new Map<string, number>();
      const hiredByJob = new Map<string, number>();

      if (loadedJobIds.length > 0) {
        const { data: rpcCounts, error: rpcErr } = await supabase.rpc('get_job_applicant_counts', {
          p_job_ids: loadedJobIds,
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
          for (let i = 0; i < loadedJobIds.length; i += 200) {
            batches.push(loadedJobIds.slice(i, i + 200));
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

      if (!inboxAppsRes.error && inboxAppsRes.data) {
        const parentApps = (inboxAppsRes.data as unknown as JobApplication[]).filter(
          a => a.job_post?.poster_type !== 'company'
        );
        const enriched = await enrichApplicationsWithTutors(parentApps);
        setAllApplications(enriched);
      }

      loadedJobs = loadedJobs.map(j => ({
        ...j,
        applicant_count: countByJob.get(j.id) || 0,
        hired_count: hiredByJob.get(j.id) || 0,
      }));

      setJobs(loadedJobs);
    } catch (err) {
      console.error('Failed to load tutor jobs:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchJobs();
  }, []);

  async function fetchApplicants(jobId: string) {
    setLoadingApplicants(true);
    const { data, error } = await supabase
      .from('tutor_job_applications')
      .select('id, job_post_id, applicant_id, status, education_status, living_address, university_name, phone_number, telegram_username, cgpa, cover_letter, proposed_hourly_rate, grade10_result_url, grade12_result_url, transcript_url, created_at, applicant:users(full_name, phone, email)')
      .eq('job_post_id', jobId)
      .order('created_at', { ascending: false })
      .limit(200);

    if (!error && data) {
      const enriched = await enrichApplicationsWithTutors(data as unknown as JobApplication[]);
      setApplicants(enriched);
    }
    setLoadingApplicants(false);
  }

  async function handleViewApplicationDoc(rawUrlOrPath: string | null | undefined, label: string) {
    if (!rawUrlOrPath) {
      showToast('error', `${label} was not uploaded by this applicant.`);
      return;
    }

    setDocViewerLoading(true);
    try {
      let resolvedUrl = rawUrlOrPath.trim();
      if (!resolvedUrl.startsWith('http://') && !resolvedUrl.startsWith('https://')) {
        const cleanPath = resolvedUrl.replace(/^tutor-documents\//, '');
        const { data, error } = await supabase.storage
          .from('tutor-documents')
          .createSignedUrl(cleanPath, 3600);
        if (error || !data?.signedUrl) {
          throw error || new Error('Could not generate secure preview link.');
        }
        resolvedUrl = data.signedUrl;
      }

      const lower = resolvedUrl.toLowerCase();
      const isPdf = lower.includes('.pdf') && !lower.includes('.png') && !lower.includes('.jpg') && !lower.includes('.jpeg');
      setDocViewer({ url: resolvedUrl, label, isPdf });
    } catch (err: any) {
      showToast('error', err?.message || `Could not open ${label}.`);
    } finally {
      setDocViewerLoading(false);
    }
  }

  // Format Telegram Channel Post Block
  function generateTelegramBlock(job: JobPost): string {
    const isClosed = job.status === 'hired' || job.status === 'closed';
    const headerTag = isClosed ? '#Closed' : '#Open';
    const modeTag = job.mode ? `[${job.mode.toUpperCase()}]` : '[HYBRID]';
    const subjectsStr = (job.subjects || []).join(', ') || 'General Subjects';
    const genderStr = job.gender_preference === 'female'
      ? 'Female tutors only'
      : job.gender_preference === 'male'
        ? 'Male tutors only'
        : 'Both Female and Male can apply';
    const shareUrl = getTutorJobShareUrl(job.id);

    return `${headerTag}

- Place: ${job.place || 'Addis Ababa'}
- Grade: ${job.grade || 'Any'} Level
- Mode: Online or in-person ${modeTag}
- Subject: ${subjectsStr}
- Session: ${job.session_hours || 2}hr/day
- Days: ${job.days_per_week || 3} days/week
- Start Time: ${formatJobStartTime(job.start_time)}
- Hourly amount: ${job.hourly_rate || 500} birr / hr
- Who can apply: ${genderStr}

Available to start immediately

View & Apply: ${shareUrl}
To Apply, Contact @eagle_tutorials_services
Join Our Channel: https://t.me/EagleTutorialsServices`;
  }

  async function handleCopyTelegram(job: JobPost) {
    const text = generateTelegramBlock(job);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(job.id);
      showToast('success', 'Telegram post & share link copied!');
      setTimeout(() => setCopiedId(null), 2500);
    } catch {
      showToast('error', 'Could not copy to clipboard.');
    }
  }

  async function handleCopyShareLink(jobId: string) {
    const shareUrl = getTutorJobShareUrl(jobId);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLinkId(jobId);
      showToast('success', 'Public job share link copied!');
      setTimeout(() => setCopiedLinkId(prev => (prev === jobId ? null : prev)), 2500);
    } catch {
      showToast('error', 'Could not copy link.');
    }
  }

  // Approve & Publish Paid Job to Open Jobs
  async function handleApproveAndPublish(job: JobPost) {
    if (job.poster_type === 'company' && job.company && (!job.company.is_verified || job.company.listing_payment_status !== 'paid')) {
      showToast('error', 'Cannot publish this company vacancy while the company profile is unverified, suspended, or unpaid.');
      return;
    }

    if (job.poster_type !== 'company' && job.posted_by && job.payment_status !== 'paid') {
      setFastApproveJob(job);
      setFastApproveMethod('telebirr');
      setFastApproveRef('');
      return;
    }

    setActionLoading(true);
    try {
      const { error } = await supabase
        .from('tutor_job_posts')
        .update({
          status: 'open',
          verified_at: new Date().toISOString()
        })
        .eq('id', job.id);

      if (error) throw error;

      showToast('success', 'Job published to open jobs board!');
      fetchJobs();
      window.dispatchEvent(new Event('tutor_jobs_count_updated'));

      // Trigger push notifications to approved tutors in background
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      if (token) {
        fetch('/api/notify-new-job', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ job_post_id: job.id }),
        }).catch(console.error);
      }
    } catch (err: any) {
      showToast('error', err.message || 'Failed to publish job.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleConfirmPaymentAndApprove() {
    if (!fastApproveJob || fastApproving) return;
    setFastApproving(true);
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/admin/job-post-payments', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jobPostId: fastApproveJob.id,
          method: fastApproveMethod,
          transactionId: fastApproveRef.trim() || undefined,
          approveAndPublish: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to verify payment & publish job.');

      showToast('success', `${JOB_POST_APPROVAL_FEE_ETB} ETB verified & job request published!`);
      const publishedId = fastApproveJob.id;
      setFastApproveJob(null);
      setFastApproveRef('');
      fetchJobs();
      window.dispatchEvent(new Event('tutor_jobs_count_updated'));

      if (token) {
        fetch('/api/notify-new-job', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ job_post_id: publishedId }),
        }).catch(console.error);
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to verify job approval fee.');
    } finally {
      setFastApproving(false);
    }
  }

  // Add Custom Subject
  function handleAddCustomSubject() {
    const trimmed = customSubject.trim();
    if (!trimmed) return;
    if (!formData.subjects.includes(trimmed)) {
      setFormData(prev => ({
        ...prev,
        subjects: [...prev.subjects, trimmed],
      }));
    }
    setCustomSubject('');
  }

  // Toggle Day Selection
  function toggleDay(dayShort: string) {
    setFormData(prev => {
      const exists = prev.selectedDays.includes(dayShort);
      const nextDays = exists
        ? prev.selectedDays.filter(d => d !== dayShort)
        : [...prev.selectedDays, dayShort];

      return {
        ...prev,
        selectedDays: nextDays,
        days_per_week: nextDays.length > 0 ? nextDays.length.toString() : prev.days_per_week,
      };
    });
  }

  // Save / Update Job
  async function handleSaveJob(e: React.FormEvent) {
    e.preventDefault();
    if (!formData.place || !formData.grade || !formData.subjects.length) {
      showToast('error', 'Please fill in Place, Grade, and at least one Subject.');
      return;
    }

    setActionLoading(true);
    try {
      const daysInfo = formData.selectedDays.length > 0
        ? `${formData.selectedDays.join(', ')} (${formData.days_per_week} days/wk)`
        : `${formData.days_per_week} days/week`;

      const payload = {
        place: formData.place.trim(),
        grade: formData.grade.trim(),
        mode: formData.mode,
        subjects: formData.subjects,
        session_hours: parseFloat(formData.session_hours) || 2,
        days_per_week: parseInt(formData.days_per_week, 10) || (formData.selectedDays.length || 3),
        start_time: formData.start_time.trim() || '4 LT',
        hourly_rate: parseFloat(formData.hourly_rate) || 500,
        gender_preference: formData.gender_preference,
        requester_name: formData.requester_name.trim() || null,
        requester_phone: formData.requester_phone.trim() || null,
        notes: formData.selectedDays.length > 0
          ? (formData.notes ? `${formData.notes} | Preferred Days: ${formData.selectedDays.join(', ')}` : `Preferred Days: ${formData.selectedDays.join(', ')}`)
          : (formData.notes.trim() || null),
      };

      if (editingJob) {
        const { error } = await supabase
          .from('tutor_job_posts')
          .update(payload)
          .eq('id', editingJob.id);
        if (error) throw error;
        showToast('success', 'Job post updated successfully!');
      } else {
        const { data: { user } } = await supabase.auth.getUser();
        const { error } = await supabase
          .from('tutor_job_posts')
          .insert({
            ...payload,
            posted_by: user?.id,
            status: 'submitted',
          });
        if (error) throw error;
        showToast('success', 'New tutor request created!');
      }

      setShowNewModal(false);
      setEditingJob(null);
      fetchJobs();
    } catch (err: any) {
      showToast('error', err.message || 'Failed to save job post.');
    } finally {
      setActionLoading(false);
    }
  }

  // Shortlist / Mark Contacted or Reject an Applicant
  async function handleUpdateApplicationStatus(
    job: JobPost,
    application: JobApplication,
    nextStatus: 'contacted' | 'rejected'
  ) {
    if (nextStatus === 'rejected') {
      if (!confirm(`Reject application from ${application.applicant?.full_name || 'this tutor'}?`)) return;
    }

    setActionLoading(true);
    try {
      const { error } = await supabase
        .from('tutor_job_applications')
        .update({ status: nextStatus })
        .eq('id', application.id);
      if (error) throw error;

      const notifTitle =
        nextStatus === 'contacted' ? 'Application Shortlisted!' : 'Application Status Update';
      const notifBody =
        nextStatus === 'contacted'
          ? `Your application for Grade ${job.grade} (${job.place}) was shortlisted! Watch your phone or Telegram for coordination from Eagle Tutorials Services.`
          : `Thank you for applying for Grade ${job.grade} (${job.place}). Another tutor was selected for this request.`;

      await supabase.from('notifications').insert({
        user_id: application.applicant_id,
        title: notifTitle,
        body: notifBody,
        type: 'tutor_application_update',
        data: { url: '/my-applications', job_post_id: job.id, application_id: application.id },
        is_read: false,
      });

      showToast(
        'success',
        nextStatus === 'contacted'
          ? `${application.applicant?.full_name || 'Tutor'} marked as Shortlisted / Contacted.`
          : 'Application declined and applicant notified.'
      );
      await fetchJobs();
      if (selectedJob?.id === job.id) {
        await fetchApplicants(job.id);
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to update application status.');
    } finally {
      setActionLoading(false);
    }
  }

  // Re-Open a Filled / Closed Job
  async function handleReopenJob(job: JobPost) {
    if (!confirm(`Re-open this Grade ${job.grade} (${job.place}) job back to Active Open Jobs?`)) return;

    setActionLoading(true);
    try {
      const { error } = await supabase
        .from('tutor_job_posts')
        .update({ status: 'open', hired_tutor_id: null })
        .eq('id', job.id);
      if (error) throw error;

      showToast('success', 'Job moved back to Active Open Jobs.');
      await fetchJobs();
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to re-open job.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleModerateJobStatus(job: JobPost, nextStatus: 'paused' | 'closed' | 'open') {
    const label = nextStatus === 'paused' ? 'Pause' : nextStatus === 'closed' ? 'Close' : 'Resume';
    if (!confirm(`${label} this tutoring request (Grade ${job.grade} · ${job.place})?`)) return;
    setActionLoading(true);
    try {
      const { error } = await supabase
        .from('tutor_job_posts')
        .update({ status: nextStatus })
        .eq('id', job.id);
      if (error) throw error;
      showToast('success', `Job status updated to ${nextStatus}.`);
      await fetchJobs();
      window.dispatchEvent(new Event('tutor_jobs_count_updated'));
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to update job status.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleJoinDiscussion(application: JobApplication) {
    setActionLoading(true);
    try {
      const { data, error } = await supabase.rpc('open_job_discussion', {
        p_application_id: application.id,
        p_shortlist_if_pending: application.status === 'pending',
      });
      if (error) throw error;
      const convId = (data as { conversation_id?: string } | null)?.conversation_id;
      if (!convId) throw new Error('Could not resolve conversation thread.');
      router.push(`/chat?conversationId=${encodeURIComponent(convId)}`);
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to open job discussion.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleRejectPendingJob(job: JobPost) {
    if (!confirm(`Reject and close pending Grade ${job.grade} (${job.place}) request?`)) return;
    setActionLoading(true);
    try {
      const { error } = await supabase
        .from('tutor_job_posts')
        .update({ status: 'closed' })
        .eq('id', job.id);
      if (error) throw error;

      if (job.posted_by) {
        await supabase.from('notifications').insert({
          user_id: job.posted_by,
          title: 'Tutor Request Closed',
          body: `Your tutoring request for Grade ${job.grade} (${job.place}) was not approved or has been closed. Contact @eagle_tutorials_services for assistance.`,
          type: 'tutor_job_status',
          data: { url: '/request-tutor', job_post_id: job.id },
          is_read: false,
        });
      }

      showToast('success', 'Pending tutor request closed.');
      await fetchJobs();
      window.dispatchEvent(new Event('tutor_jobs_count_updated'));
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to reject request.');
    } finally {
      setActionLoading(false);
    }
  }

  // Hire Tutor & Exchange Contacts (uses atomic poster_hire_applicant RPC)
  async function handleHireTutor(job: JobPost, application: JobApplication) {
    if (!confirm(`Are you sure you want to hire ${application.applicant?.full_name || 'this tutor'} for Grade ${job.grade} (${job.place})? Competing open applications will be closed.`)) return;

    setActionLoading(true);
    try {
      const { error: rpcError } = await supabase.rpc('poster_hire_applicant', {
        p_job_id: job.id,
        p_application_id: application.id,
      });

      if (rpcError) throw rpcError;

      showToast('success', `Hired ${application.applicant?.full_name || 'Tutor'} and moved job to Hired!`);
      await fetchJobs();
      window.dispatchEvent(new Event('tutor_jobs_count_updated'));
      if (selectedJob?.id === job.id) {
        setSelectedJob((prev) => (prev ? { ...prev, status: 'hired' } : null));
        await fetchApplicants(job.id);
      }
    } catch (err: any) {
      showToast('error', err.message || 'Failed to complete hiring.');
    } finally {
      setActionLoading(false);
    }
  }

  const openEditModal = (job: JobPost) => {
    setEditingJob(job);
    setFormData({
      place: job.place || '',
      grade: job.grade || '',
      mode: job.mode || 'Hybrid',
      subjects: job.subjects || [],
      selectedDays: [],
      session_hours: (job.session_hours || 2).toString(),
      days_per_week: (job.days_per_week || 3).toString(),
      start_time: job.start_time || '4 LT',
      hourly_rate: (job.hourly_rate || 500).toString(),
      gender_preference: job.gender_preference || 'both',
      requester_name: job.requester_name || '',
      requester_phone: job.requester_phone || '',
      notes: job.notes || '',
    });
    setCustomSubject('');
    setShowNewModal(true);
  };

  function toggleSubject(subject: string) {
    setFormData(prev => ({
      ...prev,
      subjects: prev.subjects.includes(subject)
        ? prev.subjects.filter(s => s !== subject)
        : [...prev.subjects, subject],
    }));
  }

  // Filtered by Search & Tab
  const filteredJobs = useMemo(() => {
    return jobs.filter(j => {
      const matchesSearch =
        j.place?.toLowerCase().includes(search.toLowerCase()) ||
        j.grade?.toLowerCase().includes(search.toLowerCase()) ||
        j.vacancy_title?.toLowerCase().includes(search.toLowerCase()) ||
        j.company?.company_name?.toLowerCase().includes(search.toLowerCase()) ||
        j.requester_name?.toLowerCase().includes(search.toLowerCase()) ||
        j.requester_phone?.toLowerCase().includes(search.toLowerCase()) ||
        j.hired_tutor?.user?.full_name?.toLowerCase().includes(search.toLowerCase()) ||
        j.subjects?.some(s => s.toLowerCase().includes(search.toLowerCase()));

      if (!matchesSearch) return false;

      if (activeTab === 'open') return j.status === 'open' && !j.tutor_id;
      if (activeTab === 'inbox') return false;
      if (activeTab === 'submitted') {
        const isPending = j.status === 'submitted' || j.status === 'verified';
        if (!isPending) return false;
        return showUnpaidDrafts ? j.payment_status === 'unpaid' : j.payment_status !== 'unpaid';
      }
      if (activeTab === 'direct') return !!j.tutor_id && j.status !== 'hired' && j.status !== 'closed';
      if (activeTab === 'closed') return j.status === 'hired' || j.status === 'closed';
      return false;
    });
  }, [jobs, search, activeTab, showUnpaidDrafts]);

  // Chronological Applicant Inbox (pending / contacted across active open jobs)
  const inboxApplications = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allApplications.filter(app => {
      const appActive = ['pending', 'contacted'].includes((app.status || '').toLowerCase());
      const jobOpen = !app.job_post || app.job_post.status === 'open';
      if (!appActive || !jobOpen) return false;
      if (!q) return true;
      return (
        app.applicant?.full_name?.toLowerCase().includes(q) ||
        app.applicant?.email?.toLowerCase().includes(q) ||
        app.telegram_username?.toLowerCase().includes(q) ||
        app.job_post?.place?.toLowerCase().includes(q) ||
        app.job_post?.grade?.toLowerCase().includes(q) ||
        app.job_post?.subjects?.some(s => s.toLowerCase().includes(q))
      );
    });
  }, [allApplications, search]);

  // Tab Counts
  const counts = useMemo(() => {
    const open = jobs.filter(j => j.status === 'open' && !j.tutor_id).length;
    const inbox = allApplications.filter(a =>
      ['pending', 'contacted'].includes((a.status || '').toLowerCase()) &&
      (!a.job_post || a.job_post.status === 'open')
    ).length;
    const submitted = jobs.filter(
      j => (j.status === 'submitted' || j.status === 'verified') && j.payment_status !== 'unpaid'
    ).length;
    const unpaidDrafts = jobs.filter(
      j => (j.status === 'submitted' || j.status === 'verified') && j.payment_status === 'unpaid'
    ).length;
    const direct = jobs.filter(j => !!j.tutor_id && j.status !== 'hired' && j.status !== 'closed').length;
    const closed = jobs.filter(j => j.status === 'hired' || j.status === 'closed').length;
    return { open, inbox, submitted, unpaidDrafts, direct, closed };
  }, [jobs, allApplications]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Tutoring Opportunities</p>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">Tutor Job Board &amp; Matching</h1>
          <p className="text-xs text-slate-500 mt-1">Verify parent requests, broadcast jobs, review tutor applications, and coordinate discussions.</p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/companies?view=vacancies"
            className="flex items-center px-3.5 py-2 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition-all text-xs font-semibold"
          >
            <Building2 className="w-4 h-4 mr-1.5" />
            Company Vacancies
          </Link>
          <button
          onClick={() => {
            setEditingJob(null);
            setFormData({
              place: '',
              grade: '',
              mode: 'Hybrid',
              subjects: [],
              selectedDays: [],
              session_hours: '2',
              days_per_week: '3',
              start_time: '4 LT',
              hourly_rate: '500',
              gender_preference: 'both',
              requester_name: '',
              requester_phone: '',
              notes: '',
            });
            setCustomSubject('');
            setShowNewModal(true);
          }}
          className="flex items-center px-4 py-2 bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-all text-xs font-semibold shadow-xs"
        >
          <Plus className="w-4 h-4 mr-1.5" />
          Post New Request
        </button>
        </div>
      </div>

      {/* Overview-style KPI Metric Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setActiveTab('open')}
          className="text-left bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-brand-blue/40 transition-all"
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Active Open Jobs</p>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/60">Live</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{counts.open}</span>
            <span className="text-xs text-slate-400 font-medium">accepting tutors</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('inbox')}
          className="text-left bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-brand-blue/40 transition-all"
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Applicant Inbox</p>
            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${counts.inbox > 0 ? 'bg-blue-50 text-brand-blue border border-blue-200/60' : 'bg-slate-100 text-slate-600'}`}>
              {counts.inbox > 0 ? 'Review' : 'Empty'}
            </span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{counts.inbox}</span>
            <span className="text-xs text-slate-400 font-medium">active applications</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('submitted')}
          className="text-left bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-brand-blue/40 transition-all"
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Needs Approval</p>
            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${counts.submitted > 0 ? 'bg-amber-50 text-amber-700 border border-amber-200/60' : 'bg-slate-100 text-slate-600'}`}>
              {counts.submitted > 0 ? 'Action Req' : 'Clear'}
            </span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{counts.submitted}</span>
            <span className="text-xs text-slate-400 font-medium">pending verify</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('closed')}
          className="text-left bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-brand-blue/40 transition-all"
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Hired &amp; Closed</p>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/60">Matched</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{counts.closed}</span>
            <span className="text-xs text-slate-400 font-medium">completed</span>
          </div>
        </button>
      </div>

      {/* Tabs Switcher */}
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200/70 w-full max-w-full overflow-x-auto">
          <button
            onClick={() => setActiveTab('open')}
          className={`flex items-center px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${activeTab === 'open'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <Sparkles className="w-3.5 h-3.5 mr-1.5" />
            Active Open Jobs ({counts.open})
          </button>

          <button
            onClick={() => setActiveTab('inbox')}
          className={`flex items-center px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${activeTab === 'inbox'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <Inbox className="w-3.5 h-3.5 mr-1.5" />
            Applicant Inbox ({counts.inbox})
          </button>

          <button
            onClick={() => setActiveTab('submitted')}
          className={`flex items-center px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${activeTab === 'submitted'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <PhoneCall className="w-3.5 h-3.5 mr-1.5" />
            Pending Approval ({counts.submitted})
          </button>

          <button
            onClick={() => setActiveTab('direct')}
          className={`flex items-center px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${activeTab === 'direct'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <UserCheck className="w-3.5 h-3.5 mr-1.5" />
            Direct Requests ({counts.direct})
          </button>

          <button
            onClick={() => setActiveTab('closed')}
          className={`flex items-center px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${activeTab === 'closed'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <CheckCircle className="w-3.5 h-3.5 mr-1.5" />
            Hired ({counts.closed})
          </button>
        </div>

        {/* Search Bar */}
        <div className="bg-white rounded-xl shadow-xs border border-slate-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full max-w-md">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Search className="h-4 w-4 text-slate-400" />
            </div>
            <input
              type="text"
              placeholder={activeTab === 'inbox' ? 'Search applicant name, telegram, location, subject...' : 'Search by location, grade, phone, hired tutor, or subject...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="block w-full pl-9 pr-3 py-2 bg-slate-50/50 border border-slate-200 rounded-xl text-xs placeholder-slate-400 text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-all"
            />
          </div>

          {activeTab === 'submitted' && counts.unpaidDrafts > 0 && (
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200/70 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setShowUnpaidDrafts(false)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  !showUnpaidDrafts ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Paid / Pending Receipts ({counts.submitted})
              </button>
              <button
                type="button"
                onClick={() => setShowUnpaidDrafts(true)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  showUnpaidDrafts ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Legacy Unpaid Drafts ({counts.unpaidDrafts})
              </button>
            </div>
          )}
        </div>

        {/* Main Content Area */}
        {loading ? (
          <div className="bg-white rounded-xl border border-slate-200/80 p-12 text-center text-xs text-slate-500 shadow-xs">
            Loading tutor job requests...
          </div>
        ) : activeTab === 'inbox' ? (
          inboxApplications.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200/80 p-12 text-center text-xs text-slate-500 shadow-xs space-y-2">
              <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="font-semibold text-slate-700">No active tutor applications waiting for review</p>
              <p className="text-slate-400">New tutor applications on open jobs appear here chronologically.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {inboxApplications.map((app) => {
                const job = app.job_post;
                const cleanTg = app.telegram_username ? app.telegram_username.replace('@', '').trim() : '';
                const phone = app.phone_number || app.applicant?.phone || '';
                const pitchText = app.cover_letter || app.education_status;
                return (
                  <div
                    key={app.id}
                    className="bg-white rounded-xl border border-slate-200/80 p-4 md:p-5 shadow-xs hover:border-brand-blue/40 transition-all space-y-3"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-full bg-brand-blue/10 text-brand-blue font-bold flex items-center justify-center text-sm shrink-0">
                          {app.applicant?.full_name?.charAt(0).toUpperCase() || 'T'}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-bold text-slate-900">
                              {app.applicant?.full_name || 'Tutor Applicant'}
                            </h4>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border capitalize ${
                              app.status === 'contacted'
                                ? 'bg-blue-50 text-brand-blue border-blue-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}>
                              {getApplicationStatusMeta(app.status).label}
                            </span>
                            {app.tutor_profile?.is_verified && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Verified Tutor
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Applied {new Date(app.created_at).toLocaleString()} · For{' '}
                            <strong className="text-slate-700">
                              Grade {job?.grade || 'Any'} · {job?.place || 'Addis Ababa'}
                            </strong>{' '}
                            ({job?.hourly_rate || 500} ETB/hr client rate)
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {job && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedJob(job);
                                fetchApplicants(job.id);
                              }}
                              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Inspect Dossier
                            </button>
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => handleJoinDiscussion(app)}
                              className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold flex items-center gap-1"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              {app.status === 'pending' ? 'Shortlist & Chat' : 'Join Discussion'}
                            </button>
                            {app.status !== 'contacted' && (
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => handleUpdateApplicationStatus(job, app, 'contacted')}
                                className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-brand-blue border border-blue-200 text-xs font-bold flex items-center gap-1"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                                Shortlist
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => handleUpdateApplicationStatus(job, app, 'rejected')}
                              className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() => handleHireTutor(job, app)}
                              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 shadow-xs"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              Hire
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] bg-slate-50 p-3 rounded-xl border border-slate-100">
                      <div>
                        <span className="text-slate-400 block font-semibold">Phone</span>
                        {phone ? (
                          <a href={`tel:${phone}`} className="font-bold text-emerald-700 hover:underline">
                            {phone}
                          </a>
                        ) : (
                          <span className="font-bold text-slate-700">N/A</span>
                        )}
                      </div>
                      <div>
                        <span className="text-slate-400 block font-semibold">Telegram</span>
                        {cleanTg ? (
                          <a
                            href={`https://t.me/${cleanTg}`}
                            target="_blank"
                            rel="noreferrer"
                            className="font-bold text-brand-blue hover:underline inline-flex items-center gap-1"
                          >
                            @{cleanTg}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="font-bold text-slate-700">N/A</span>
                        )}
                      </div>
                      <div>
                        <span className="text-slate-400 block font-semibold">University / CGPA</span>
                        <span className="font-bold text-slate-800">
                          {app.university_name || 'N/A'} ({app.cgpa || 'N/A'})
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block font-semibold">Proposed vs Profile Rate</span>
                        <span className="font-bold text-emerald-700">
                          {app.proposed_hourly_rate ? `${app.proposed_hourly_rate} ETB/hr` : app.tutor_profile?.hourly_rate ? `${app.tutor_profile.hourly_rate} ETB/hr` : 'Client Rate'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block font-semibold">Documents</span>
                        <div className="flex flex-wrap gap-1.5 mt-0.5">
                          {app.grade10_result_url && (
                            <button
                              type="button"
                              onClick={() => handleViewApplicationDoc(app.grade10_result_url, 'Grade 10 Result')}
                              className="text-[10px] font-bold text-brand-blue hover:underline"
                            >
                              G10
                            </button>
                          )}
                          {app.grade12_result_url && (
                            <button
                              type="button"
                              onClick={() => handleViewApplicationDoc(app.grade12_result_url, 'Grade 12 Result')}
                              className="text-[10px] font-bold text-brand-blue hover:underline"
                            >
                              G12
                            </button>
                          )}
                          {app.transcript_url && (
                            <button
                              type="button"
                              onClick={() => handleViewApplicationDoc(app.transcript_url, 'University Transcript')}
                              className="text-[10px] font-bold text-brand-blue hover:underline"
                            >
                              Transcript
                            </button>
                          )}
                          {!app.grade10_result_url && !app.grade12_result_url && !app.transcript_url && (
                            <span className="text-slate-400">None</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {pitchText && (
                      <div className="text-xs text-slate-700 bg-blue-50/40 border border-blue-100 p-3 rounded-xl">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-brand-blue block mb-1">
                          Tutor Pitch / Note
                        </span>
                        <p className="italic">&ldquo;{pitchText}&rdquo;</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : filteredJobs.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200/80 p-12 text-center text-xs text-slate-500 shadow-xs">
            No job requests found in this section.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredJobs.map((job) => {
              const isPendingVerification = job.status === 'submitted' || job.status === 'verified';
              const isOpen = job.status === 'open';
              const isPaused = job.status === 'paused';
              const isHired = job.status === 'hired' || job.status === 'closed';
              const isCompanyPost = job.poster_type === 'company';

              return (
                <div
                  key={job.id}
                  className="bg-white rounded-xl border border-slate-200/80 shadow-xs hover:border-slate-300 transition-all p-5 flex flex-col justify-between"
                >
                  <div>
                    {/* Status & Payment Header */}
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${isPendingVerification
                          ? 'bg-amber-50 text-amber-700 border border-amber-200 animate-pulse'
                          : isOpen
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : isPaused
                              ? 'bg-slate-100 text-slate-700 border border-slate-300'
                              : 'bg-gray-100 text-gray-600 border border-gray-200'
                          }`}>
                          {job.status === 'submitted' ? 'Needs Approval' : job.status}
                        </span>

                        {isCompanyPost ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-indigo-50 text-indigo-800 border-indigo-200 inline-flex items-center gap-1">
                            <Building2 className="w-3 h-3" />
                            Company · {job.hired_count || 0}/{job.positions_count || 1} Hired
                          </span>
                        ) : job.posted_by ? (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            job.payment_status === 'paid'
                              ? 'bg-blue-50 text-brand-blue border-blue-200'
                              : job.payment_status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : job.payment_status === 'failed' || job.payment_status === 'refunded'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}>
                            {job.payment_status === 'paid'
                              ? `${JOB_POST_APPROVAL_FEE_ETB} ETB Paid`
                              : job.payment_status === 'pending'
                              ? 'Fee Pending'
                              : job.payment_status === 'failed'
                              ? 'Fee Failed'
                              : job.payment_status === 'refunded'
                              ? 'Refunded'
                              : 'Unpaid'}
                          </span>
                        ) : null}
                      </div>

                      <span className="text-[11px] text-gray-400">
                        {new Date(job.created_at).toLocaleDateString()}
                      </span>
                    </div>

                    {/* Title / Grade & Location */}
                    <div className="space-y-1">
                      <h3 className="text-base font-bold text-gray-900 flex items-center">
                        <GraduationCap className="w-4 h-4 mr-1.5 text-brand-blue" />
                        {isCompanyPost && job.vacancy_title ? job.vacancy_title : `Grade ${job.grade} Level`}
                      </h3>
                      {isCompanyPost && job.company?.company_name && (
                        <p className="text-xs font-bold text-indigo-700 flex items-center gap-1">
                          <Building2 className="w-3.5 h-3.5" />
                          {job.company.company_name} · Grade {job.grade}
                        </p>
                      )}
                      <p className="text-xs text-gray-600 flex items-center">
                        <MapPin className="w-3.5 h-3.5 mr-1 text-gray-400 flex-shrink-0" />
                        {job.place} {job.mode && <span className="ml-1 text-[10px] font-bold uppercase text-brand-blue">({job.mode})</span>}
                      </p>
                    </div>

                    {/* Requester Phone & Contact Bar */}
                    {job.requester_phone || job.requester_name ? (
                      <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[10px] font-bold text-gray-400 uppercase">Requester (Internal)</span>
                          {job.requester_phone ? (
                            <a
                              href={`tel:${job.requester_phone}`}
                              className="flex items-center text-xs font-bold text-brand-blue hover:underline"
                            >
                              <Phone className="w-3 h-3 mr-1 text-emerald-600" />
                              {job.requester_phone}
                            </a>
                          ) : null}
                        </div>
                        {job.requester_name && (
                          <p className="text-xs text-gray-700 font-medium">Name: {job.requester_name}</p>
                        )}
                      </div>
                    ) : (
                      <div className="mt-3 px-3 py-2 rounded-xl bg-slate-50/70 border border-slate-100 flex items-center justify-between text-[11px] text-gray-400 font-medium">
                        <span>Direct Admin Broadcast</span>
                      </div>
                    )}

                    {/* Subjects */}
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

                  {/* Logistics Strip */}
                    <div className="mt-4 pt-3 border-t border-gray-100 grid grid-cols-3 gap-2 text-xs text-gray-600">
                      <div>
                        <span className="text-[10px] text-gray-400 block font-semibold">Schedule</span>
                        <span className="font-bold">{job.session_hours}h/day · {job.days_per_week}d/wk</span>
                        <span className="text-[10px] text-gray-400 block">{formatJobStartTime(job.start_time)}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-gray-400 block font-semibold">Hourly Rate</span>
                        <span className="font-bold text-emerald-600">{job.hourly_rate} ETB/hr</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-gray-400 block font-semibold">Applicants</span>
                        <span className={`font-bold ${(job.applicant_count || 0) > 0 ? 'text-brand-blue' : 'text-gray-500'}`}>
                          {job.applicant_count || 0} Applied
                        </span>
                      </div>
                    </div>

                    {/* Hired Tutor Card Summary on Closed/Hired Jobs */}
                    {isHired && (
                      <div className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200/80 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
                          Hired Tutor
                        </span>
                        <p className="text-xs font-bold text-emerald-950">
                          {job.hired_tutor?.user?.full_name || 'Assigned Tutor'}
                        </p>
                        {job.hired_tutor?.user?.phone && (
                          <a
                            href={`tel:${job.hired_tutor.user.phone}`}
                            className="inline-flex items-center text-[11px] font-semibold text-emerald-800 hover:underline"
                          >
                            <Phone className="w-3 h-3 mr-1" />
                            {job.hired_tutor.user.phone}
                          </a>
                        )}
                      </div>
                    )}

                    {/* Notes */}
                    {job.notes && (
                      <p className="mt-2 text-xs text-gray-500 italic bg-gray-50/50 p-2 rounded-lg border border-gray-100">
                        &ldquo;{job.notes}&rdquo;
                      </p>
                    )}
                  </div>

                  {/* Actions Footer */}
                  <div className="mt-5 pt-3 border-t border-gray-100 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      {/* Copy Telegram Block Button */}
                      <button
                        onClick={() => handleCopyTelegram(job)}
                        className="flex-1 flex items-center justify-center px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                        title="Copy Telegram Channel Template"
                      >
                        {copiedId === job.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                            Copied!
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 mr-1 text-gray-500" />
                            Telegram Post
                          </>
                        )}
                      </button>

                      {/* Copy Public Share Link Button */}
                      <button
                        type="button"
                        onClick={() => handleCopyShareLink(job.id)}
                        className="flex items-center justify-center px-2.5 py-1.5 text-xs font-bold text-brand-blue bg-blue-50 hover:bg-blue-100 rounded-xl transition-colors"
                        title="Copy Shareable Job Link"
                      >
                        {copiedLinkId === job.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {/* Edit Job Button */}
                      <button
                        onClick={() => openEditModal(job)}
                        className="p-1.5 text-gray-400 hover:text-brand-blue hover:bg-blue-50 rounded-lg transition-colors"
                        title="Edit Job Logistics"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Primary Tab-Specific Actions */}
                    {isPendingVerification && (
                      <div className="flex gap-2">
                        {job.requester_phone ? (
                          <a
                            href={`tel:${job.requester_phone}`}
                            className="flex-1 flex items-center justify-center px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors shadow-sm"
                          >
                            <PhoneCall className="w-3.5 h-3.5 mr-1.5" />
                            Call Requester
                          </a>
                        ) : null}
                        <button
                          onClick={() => handleRejectPendingJob(job)}
                          disabled={actionLoading}
                          className="px-3 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition-colors disabled:opacity-50"
                        >
                          Reject
                        </button>
                        <button
                          onClick={() => handleApproveAndPublish(job)}
                          disabled={actionLoading}
                          className="flex-1 flex items-center justify-center px-3 py-2 text-xs font-bold text-white bg-brand-blue hover:bg-blue-800 rounded-xl transition-colors shadow-sm disabled:opacity-50"
                        >
                          {job.posted_by && job.poster_type !== 'company' && job.payment_status !== 'paid' ? (
                            <>
                              <Wallet className="w-3.5 h-3.5 mr-1.5" />
                              Confirm {JOB_POST_APPROVAL_FEE_ETB} &amp; Approve
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                              Approve &amp; Publish
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {isOpen && (
                      <div className="space-y-2">
                        <button
                          onClick={() => {
                            setSelectedJob(job);
                            fetchApplicants(job.id);
                          }}
                          className={`w-full flex items-center justify-center px-3 py-2 text-xs font-bold rounded-xl transition-colors ${
                            (job.applicant_count || 0) > 0
                              ? 'bg-brand-blue text-white hover:bg-blue-800 shadow-xs'
                              : 'text-brand-blue bg-blue-50 hover:bg-blue-100'
                          }`}
                        >
                          <Users className="w-3.5 h-3.5 mr-1.5" />
                          {(job.applicant_count || 0) > 0
                            ? `Review ${job.applicant_count} Applicant${job.applicant_count === 1 ? '' : 's'}`
                            : 'View Applicants (0)'}
                        </button>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handleModerateJobStatus(job, 'paused')}
                            className="flex-1 py-1.5 px-2.5 text-[11px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center justify-center gap-1"
                          >
                            <PauseCircle className="w-3.5 h-3.5" />
                            Pause
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handleModerateJobStatus(job, 'closed')}
                            className="flex-1 py-1.5 px-2.5 text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg inline-flex items-center justify-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Close
                          </button>
                        </div>
                      </div>
                    )}

                    {isPaused && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={() => handleModerateJobStatus(job, 'open')}
                          className="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold"
                        >
                          Resume Request
                        </button>
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={() => handleModerateJobStatus(job, 'closed')}
                          className="py-2 px-3 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-bold border border-rose-200"
                        >
                          Close
                        </button>
                      </div>
                    )}

                    {isHired && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedJob(job);
                            fetchApplicants(job.id);
                          }}
                          className="flex-1 py-2 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-xl text-xs font-bold border border-emerald-200 transition-colors"
                        >
                          View Matched Dossier
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReopenJob(job)}
                          disabled={actionLoading}
                          className="py-2 px-3 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold border border-slate-200 flex items-center gap-1 transition-colors"
                          title="Re-Open Job Back to Active"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Re-Open
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Applicants Review & Hire Drawer Modal */}
        {selectedJob && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden border border-gray-100">
              {/* Modal Header */}
              <div className="p-6 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
                <div>
                  <h3 className="text-lg font-bold text-gray-900">
                    Tutor Applicants for Grade {selectedJob.grade}
                  </h3>
                  <p className="text-xs text-gray-500">
                    {selectedJob.place} · {selectedJob.hourly_rate} ETB/hr · {applicants.length} Applicant(s)
                  </p>
                </div>
                <button
                  onClick={() => setSelectedJob(null)}
                  className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Applicants List */}
              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                {loadingApplicants ? (
                  <p className="text-center text-sm text-gray-400 py-8">Loading applicants...</p>
                ) : applicants.length === 0 ? (
                  <div className="text-center py-10">
                    <Users className="w-12 h-12 text-gray-300 mx-auto mb-2" />
                    <p className="text-sm font-bold text-gray-700">No applicants yet</p>
                    <p className="text-xs text-gray-400 mt-1">Make sure you copied the post to your Telegram channel and push notification was sent.</p>
                  </div>
                ) : (
                  applicants.map((app) => {
                    const cleanTg = app.telegram_username ? app.telegram_username.replace('@', '').trim() : '';
                    const phone = app.phone_number || app.applicant?.phone || '';
                    const hasAnyDoc = !!(app.grade10_result_url || app.grade12_result_url || app.transcript_url);
                    return (
                    <div
                      key={app.id}
                      className="p-4 rounded-2xl border border-gray-200 hover:border-brand-blue/40 transition-all space-y-3 bg-white"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="flex items-center space-x-3">
                          <div className="w-10 h-10 rounded-full bg-brand-blue/10 text-brand-blue font-bold flex items-center justify-center text-sm shrink-0">
                            {app.applicant?.full_name?.charAt(0).toUpperCase() || 'T'}
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h4 className="text-sm font-bold text-gray-900">{app.applicant?.full_name}</h4>
                              {app.tutor_profile?.is_verified && (
                                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  Verified Tutor
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-gray-500">
                              {app.applicant?.email} · Applied {new Date(app.created_at).toLocaleDateString()}
                            </p>
                          </div>
                        </div>

                        {app.status === 'hired' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 self-start">
                            <GraduationCap className="w-3.5 h-3.5" />
                            Hired
                          </span>
                        ) : app.status === 'rejected' ? (
                          <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-rose-50 text-rose-700 border border-rose-200 self-start">
                            Not Selected
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`px-2 py-0.5 text-[11px] font-semibold rounded-full border capitalize ${
                              app.status === 'contacted'
                                ? 'bg-blue-50 text-brand-blue border-blue-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}>
                              {getApplicationStatusMeta(app.status).label}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleJoinDiscussion(app)}
                              disabled={actionLoading}
                              className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1 transition-all"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              {app.status === 'pending' ? 'Shortlist & Chat' : 'Join Discussion'}
                            </button>
                            {app.status !== 'contacted' && selectedJob.status === 'open' && (
                              <button
                                type="button"
                                onClick={() => handleUpdateApplicationStatus(selectedJob, app, 'contacted')}
                                disabled={actionLoading}
                                className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-brand-blue border border-blue-200 rounded-xl text-xs font-bold flex items-center gap-1 transition-all"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                                Shortlist
                              </button>
                            )}
                            {selectedJob.status === 'open' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateApplicationStatus(selectedJob, app, 'rejected')}
                                  disabled={actionLoading}
                                  className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1 transition-all"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  Reject
                                </button>
                                <button
                                  onClick={() => handleHireTutor(selectedJob, app)}
                                  disabled={actionLoading}
                                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center"
                                >
                                  <UserCheck className="w-3.5 h-3.5 mr-1" />
                                  Hire This Tutor
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Meta Details */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-gray-50 p-2.5 rounded-xl">
                        <div>
                          <span className="text-gray-400 block font-semibold">Phone</span>
                          {phone ? (
                            <a href={`tel:${phone}`} className="font-bold text-emerald-700 hover:underline">
                              {phone}
                            </a>
                          ) : (
                            <span className="font-bold text-gray-800">N/A</span>
                          )}
                        </div>
                        <div>
                          <span className="text-gray-400 block font-semibold">Telegram</span>
                          {cleanTg ? (
                            <a
                              href={`https://t.me/${cleanTg}`}
                              target="_blank"
                              rel="noreferrer"
                              className="font-bold text-brand-blue hover:underline inline-flex items-center gap-1"
                            >
                              @{cleanTg}
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="font-bold text-gray-800">N/A</span>
                          )}
                        </div>
                        <div>
                          <span className="text-gray-400 block font-semibold">University/CGPA</span>
                          <span className="font-bold text-gray-800">{app.university_name || 'N/A'} ({app.cgpa || 'N/A'})</span>
                        </div>
                        <div>
                          <span className="text-gray-400 block font-semibold">Rate / Address</span>
                          <span className="font-bold text-emerald-700 block">
                            {app.proposed_hourly_rate
                              ? `Proposed ${app.proposed_hourly_rate} ETB/hr`
                              : app.tutor_profile?.hourly_rate
                              ? `Profile ${app.tutor_profile.hourly_rate} ETB/hr`
                              : 'Client Rate'}
                          </span>
                          <span className="text-[10px] text-gray-500">{app.living_address || 'Addis Ababa'}</span>
                        </div>
                      </div>

                      {/* Cover Letter / Pitch & Background Note */}
                      {(app.cover_letter || app.education_status) && (
                        <div className="space-y-2">
                          {app.cover_letter && (
                            <div className="text-xs text-gray-700 bg-blue-50/40 p-2.5 rounded-xl border border-blue-100">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-brand-blue block mb-0.5">
                                Cover Note / Pitch
                              </span>
                              <p className="italic">&ldquo;{app.cover_letter}&rdquo;</p>
                            </div>
                          )}
                          {app.education_status && (
                            <div className="text-xs text-gray-700 bg-slate-50 p-2.5 rounded-xl border border-slate-200/70">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-0.5">
                                Applicant Background / Note
                              </span>
                              <p>{app.education_status}</p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Tutor Profile Summary */}
                      {app.tutor_profile && (
                        <div className="text-xs text-gray-600 bg-slate-50/70 p-2.5 rounded-xl border border-slate-100 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-bold text-slate-700">
                              Profile Subjects: {(app.tutor_profile.subjects || []).join(', ') || 'General'}
                            </span>
                            <span className="text-slate-500">
                              Sessions: <strong>{app.tutor_profile.total_sessions || 0}</strong> · Rating:{' '}
                              <strong>{app.tutor_profile.rating ? `${app.tutor_profile.rating}/5` : 'New'}</strong>
                            </span>
                          </div>
                          {app.tutor_profile.bio && (
                            <p className="text-[11px] text-slate-500 leading-relaxed">{app.tutor_profile.bio}</p>
                          )}
                        </div>
                      )}

                      {/* Uploaded Credentials */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Credentials:</span>
                        {app.grade10_result_url && (
                          <button
                            type="button"
                            disabled={docViewerLoading}
                            onClick={() => handleViewApplicationDoc(app.grade10_result_url, 'Grade 10 Result')}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <FileText className="w-3 h-3 text-brand-blue" />
                            Grade 10 Result
                          </button>
                        )}
                        {app.grade12_result_url && (
                          <button
                            type="button"
                            disabled={docViewerLoading}
                            onClick={() => handleViewApplicationDoc(app.grade12_result_url, 'Grade 12 Result')}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <FileText className="w-3 h-3 text-brand-blue" />
                            Grade 12 Result
                          </button>
                        )}
                        {app.transcript_url && (
                          <button
                            type="button"
                            disabled={docViewerLoading}
                            onClick={() => handleViewApplicationDoc(app.transcript_url, 'University Transcript')}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <FileText className="w-3 h-3 text-brand-blue" />
                            Transcript
                          </button>
                        )}
                        {!hasAnyDoc && (
                          <span className="text-[11px] text-slate-400">No document files attached on this application</span>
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

        {/* New / Edit Job Request Modal */}
        {showNewModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden border border-gray-100 animate-in zoom-in-95 duration-200">
              {/* Modal Header */}
              <div className="p-6 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
                <h3 className="text-base font-bold text-gray-900">
                  {editingJob ? 'Edit Tutor Request Logistics' : 'Create New Tutor Job Request'}
                </h3>
                <button
                  onClick={() => setShowNewModal(false)}
                  className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Form */}
              <form onSubmit={handleSaveJob} className="flex-1 overflow-y-auto p-6 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">
                      Requester Phone <span className="text-[11px] font-normal text-gray-400">(Optional / Private)</span>
                    </label>
                    <input
                      type="tel"
                      placeholder="0911223344 (Optional)"
                      value={formData.requester_phone}
                      onChange={(e) => setFormData({ ...formData, requester_phone: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-brand-blue outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">
                      Requester Name <span className="text-[11px] font-normal text-gray-400">(Optional)</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Parent / Student Name (Optional)"
                      value={formData.requester_name}
                      onChange={(e) => setFormData({ ...formData, requester_name: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-brand-blue outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Place / Location *</label>
                    <input
                      type="text"
                      placeholder="E.g., Kality Maremiya/Gebriel"
                      value={formData.place}
                      onChange={(e) => setFormData({ ...formData, place: e.target.value })}
                      required
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-brand-blue outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Grade Level *</label>
                    <input
                      type="text"
                      placeholder="E.g., 11 Level, Grade 9, University"
                      value={formData.grade}
                      onChange={(e) => setFormData({ ...formData, grade: e.target.value })}
                      required
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-brand-blue outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Mode</label>
                    <select
                      value={formData.mode}
                      onChange={(e) => setFormData({ ...formData, mode: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-brand-blue outline-none"
                    >
                      <option value="Hybrid">Hybrid</option>
                      <option value="In-person">In-person</option>
                      <option value="Online">Online</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Hours / Day</label>
                    <input
                      type="number"
                      step="0.5"
                      value={formData.session_hours}
                      onChange={(e) => setFormData({ ...formData, session_hours: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-brand-blue outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Who can apply (Gender)</label>
                    <select
                      value={formData.gender_preference}
                      onChange={(e) => setFormData({ ...formData, gender_preference: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-brand-blue outline-none"
                    >
                      <option value="both">Both Female and Male can apply</option>
                      <option value="female">Female tutors only</option>
                      <option value="male">Male tutors only</option>
                    </select>
                  </div>
                </div>

                {/* Select Days of the Week */}
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1.5">
                    Select Days of Week {formData.selectedDays.length > 0 && `(${formData.selectedDays.length} days/week)`}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {DAYS_LIST.map((day) => {
                      const isSelected = formData.selectedDays.includes(day.short);
                      return (
                        <button
                          type="button"
                          key={day.short}
                          onClick={() => toggleDay(day.short)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${isSelected
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                            }`}
                        >
                          {day.short}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Start Time</label>
                    <input
                      type="text"
                      placeholder="E.g., 4 LT or 10:00 AM"
                      value={formData.start_time}
                      onChange={(e) => setFormData({ ...formData, start_time: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-brand-blue outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-gray-700 block mb-1">Hourly Rate (ETB) *</label>
                    <input
                      type="number"
                      placeholder="500"
                      value={formData.hourly_rate}
                      onChange={(e) => setFormData({ ...formData, hourly_rate: e.target.value })}
                      required
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-brand-blue outline-none"
                    />
                  </div>
                </div>

                {/* Subjects Picker + Custom Subject Input */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-gray-700 block">Subjects *</label>

                  {/* Custom Subject Write-in */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Write custom subject (if not listed below)..."
                      value={customSubject}
                      onChange={(e) => setCustomSubject(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomSubject();
                        }
                      }}
                      className="flex-1 px-3 py-1.5 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-brand-blue outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomSubject}
                      className="px-3 py-1.5 bg-gray-900 text-white text-xs font-bold rounded-xl hover:bg-black transition-colors"
                    >
                      + Add Subject
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2 border border-gray-200 rounded-xl bg-gray-50/50">
                    {/* Selected / Custom Subjects */}
                    {formData.subjects.map((s) => (
                      <button
                        type="button"
                        key={s}
                        onClick={() => toggleSubject(s)}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-brand-blue text-white shadow-sm flex items-center gap-1"
                      >
                        {s}
                        <X className="w-3 h-3 opacity-75" />
                      </button>
                    ))}

                    {/* Unselected Default Subjects */}
                    {DEFAULT_SUBJECTS.filter(s => !formData.subjects.includes(s)).map((s) => (
                      <button
                        type="button"
                        key={s}
                        onClick={() => toggleSubject(s)}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-white text-gray-700 border border-gray-200 hover:bg-gray-100"
                      >
                        + {s}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Notes */}
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Additional Notes</label>
                  <textarea
                    placeholder="Special requirements, student background, etc."
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    rows={2}
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-brand-blue outline-none"
                  />
                </div>

                {/* Submit Buttons */}
                <div className="pt-4 border-t border-gray-100 flex justify-end space-x-3">
                  <button
                    type="button"
                    onClick={() => setShowNewModal(false)}
                    className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={actionLoading}
                    className="px-5 py-2 text-xs font-bold text-white bg-brand-blue hover:bg-blue-800 rounded-xl shadow-sm transition-colors"
                  >
                    {editingJob ? 'Save Changes' : 'Create Request'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Confirm 999 ETB Job Approval Fee & Publish Modal */}
        {fastApproveJob && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-brand-blue">
                  Telegram / Bank Verification
                </p>
                <h3 className="text-base font-bold text-slate-900 mt-0.5">
                  Confirm {JOB_POST_APPROVAL_FEE_ETB} ETB &amp; Approve Job
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Requester: <strong className="text-slate-800">{fastApproveJob.requester_name || 'Parent'}</strong> ({fastApproveJob.requester_phone || fastApproveJob.place}) · Grade {fastApproveJob.grade}
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Channel</label>
                  <button
                    type="button"
                    onClick={() => setFastApproveMethod('telebirr')}
                    className="w-full py-2 rounded-xl border text-xs font-semibold border-emerald-600 bg-emerald-50 text-emerald-800"
                  >
                    Telebirr (0932508910 - Genene)
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Transaction Reference ID (Optional if verified on Telegram @eagle_tutorials_services)
                  </label>
                  <input
                    type="text"
                    value={fastApproveRef}
                    onChange={(e) => setFastApproveRef(e.target.value)}
                    placeholder="e.g. DHB2P3E7LW or FT26222VM9M4"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFastApproveJob(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPaymentAndApprove}
                  disabled={fastApproving}
                  className="px-4 py-2 rounded-xl bg-brand-blue hover:bg-brand-blue/90 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {fastApproving ? 'Publishing…' : `Verify ${JOB_POST_APPROVAL_FEE_ETB} ETB & Approve`}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Inline Credential Document Preview Modal */}
        {docViewer && (
          <div className="fixed inset-0 z-[60] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-brand-blue">Applicant Document</p>
                  <h3 className="text-base font-bold text-slate-900">{docViewer.label}</h3>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={docViewer.url}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Open Original
                  </a>
                  <button
                    type="button"
                    onClick={() => setDocViewer(null)}
                    className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="flex-1 bg-slate-100 p-4 overflow-auto flex items-center justify-center min-h-[400px]">
                {docViewer.isPdf ? (
                  <iframe
                    src={docViewer.url}
                    title={docViewer.label}
                    className="w-full h-[70vh] rounded-xl border border-slate-200 bg-white"
                  />
                ) : (
                  <img
                    src={docViewer.url}
                    alt={docViewer.label}
                    className="max-w-full max-h-[70vh] object-contain rounded-xl shadow-sm bg-white"
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      );
}

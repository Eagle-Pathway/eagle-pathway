'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import {
  JOB_POST_APPROVAL_FEE_ETB,
  EAGLE_OFFICIAL_PAYMENT_CHANNELS,
  getApplicationStatusMeta,
} from '@eagle-pathway/shared';
import type { JobApplicantDossier } from '@eagle-pathway/shared';
import {
  Sparkles,
  MapPin,
  Calendar,
  Clock,
  DollarSign,
  Phone,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ShieldCheck,
  ChevronLeft,
  Wallet,
  Copy,
  Check,
  Send,
  Upload,
  Loader2,
  RefreshCw,
  FileCheck2,
  XCircle,
  Users,
  MessageSquare,
  UserCheck,
  PauseCircle,
  RotateCcw,
  ExternalLink,
  X,
  Plus,
} from 'lucide-react';
import Link from 'next/link';
import { getErrorMessage } from '@/utils/errorHandler';

async function computeFileSha256(file: File): Promise<string | null> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {}
  return null;
}

interface ActiveJobRequest {
  id: string;
  requester_name?: string | null;
  requester_phone?: string | null;
  grade: string;
  mode?: string | null;
  place: string;
  subjects: string[];
  hourly_rate?: number | null;
  status: string;
  payment_status?: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';
  created_at: string;
  applicant_count?: number;
}

interface PendingJobDraft {
  requesterName: string;
  requesterPhone: string;
  grade: string;
  mode: 'in-person' | 'online' | 'hybrid';
  place: string;
  subjects: string[];
  sessionHours: number;
  daysPerWeek: number;
  startTime: string;
  hourlyRate: number;
  genderPreference: 'both' | 'female' | 'male';
  notes: string | null;
}

const POPULAR_SUBJECTS = [
  'Math (Algebra/Calculus)',
  'Physics',
  'Chemistry',
  'Biology',
  'English Grammar & Speaking',
  'SAT Prep',
  'IELTS Academic',
  'TOEFL iBT',
  'Amharic',
  'Computer & Coding (Python/Web)',
  'Economics & Business',
  'General Tutoring / Homework Help',
];

const GRADE_LEVELS = [
  'Grade 1 - 4 (Elementary)',
  'Grade 5 - 8 (Middle School)',
  'Grade 9 - 10 (Secondary)',
  'Grade 11 - 12 (Prep & University Entrance)',
  'University / College Degree',
  'Standardized Test Prep (SAT/IELTS/GRE)',
  'Adult & Professional Learner',
];

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function RequestTutorPage() {
  const router = useRouter();
  const { user } = useAuthStore();

  const [requesterName, setRequesterName] = useState(user?.full_name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [grade, setGrade] = useState('Grade 11 - 12 (Prep & University Entrance)');
  const [deliveryMode, setDeliveryMode] = useState<'In-person' | 'Online' | 'Hybrid'>('Hybrid');
  const [area, setArea] = useState('');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(['Math (Algebra/Calculus)']);
  const [customSubject, setCustomSubject] = useState('');
  const [selectedDays, setSelectedDays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [hoursPerSession, setHoursPerSession] = useState('2');
  const [startTime, setStartTime] = useState('4:00 PM (10:00 LT)');
  const [hourlyBudget, setHourlyBudget] = useState('500');
  const [genderPreference, setGenderPreference] = useState<'both' | 'female' | 'male'>('both');
  const [notes, setNotes] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Step 2: 999 ETB Job Approval Payment State
  const [activeJob, setActiveJob] = useState<ActiveJobRequest | null>(null);
  const [pendingDraft, setPendingDraft] = useState<PendingJobDraft | null>(null);
  const [creatingNewRequest, setCreatingNewRequest] = useState(false);
  const payMethod = 'telebirr' as const;
  const [transactionRef, setTransactionRef] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [refreshingJob, setRefreshingJob] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // My Posted Requests & Applicant Review / Discussion State
  const [viewMode, setViewMode] = useState<'new' | 'my_requests'>('new');
  const [myRequests, setMyRequests] = useState<ActiveJobRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [reviewJob, setReviewJob] = useState<ActiveJobRequest | null>(null);
  const [applicants, setApplicants] = useState<JobApplicantDossier[]>([]);
  const [loadingApplicants, setLoadingApplicants] = useState(false);
  const [applicantActionLoading, setApplicantActionLoading] = useState(false);
  const [requestNotice, setRequestNotice] = useState<string | null>(null);
  const handledJobParamRef = useRef(false);

  const loadMyRequests = useCallback(async () => {
    if (!user?.id) return;
    setLoadingRequests(true);
    try {
      const { data: rows } = await supabase
        .from('tutor_job_posts')
        .select('id, requester_name, requester_phone, grade, mode, place, subjects, hourly_rate, status, payment_status, created_at')
        .eq('posted_by', user.id)
        .neq('poster_type', 'company')
        .order('created_at', { ascending: false })
        .limit(30);

      const jobsList = (rows as ActiveJobRequest[]) || [];
      if (jobsList.length > 0) {
        const countTargets = jobsList
          .filter((j) => j.status === 'open' || j.status === 'paused' || j.status === 'hired' || j.status === 'closed')
          .map((j) => j.id);

        const countMap = new Map<string, number>();
        if (countTargets.length > 0) {
          const { data: rpcCounts, error: rpcErr } = await supabase.rpc('get_job_applicant_counts', {
            p_job_ids: countTargets,
          });
          if (!rpcErr && Array.isArray(rpcCounts)) {
            for (const row of rpcCounts as Array<{ job_post_id: string; applicant_count: number }>) {
              countMap.set(row.job_post_id, Number(row.applicant_count || 0));
            }
          }
        }
        setMyRequests(
          jobsList.map((j) => ({
            ...j,
            applicant_count: countMap.get(j.id) || 0,
          }))
        );
      } else {
        setMyRequests([]);
      }
    } catch {
      // Non-blocking
    } finally {
      setLoadingRequests(false);
    }
  }, [user?.id]);

  const handleOpenApplicants = useCallback(async (job: ActiveJobRequest) => {
    setReviewJob(job);
    setLoadingApplicants(true);
    setErrorMsg('');
    try {
      const { data, error } = await supabase.rpc('get_job_applicants_for_poster', {
        p_job_id: job.id,
      });
      if (error) throw error;
      setApplicants((data as JobApplicantDossier[]) || []);
    } catch (err) {
      setErrorMsg(getErrorMessage(err, 'Could not load applicants for this request.'));
      setApplicants([]);
    } finally {
      setLoadingApplicants(false);
    }
  }, []);

  const handleOpenDiscussion = async (app: JobApplicantDossier) => {
    setApplicantActionLoading(true);
    setErrorMsg('');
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
      setErrorMsg(getErrorMessage(err, 'Could not open chat discussion.'));
    } finally {
      setApplicantActionLoading(false);
    }
  };

  const handleParentDecision = async (appId: string, nextStatus: 'contacted' | 'rejected') => {
    if (!reviewJob) return;
    setApplicantActionLoading(true);
    setErrorMsg('');
    try {
      const { error } = await supabase.rpc('poster_update_application_status', {
        p_application_id: appId,
        p_next_status: nextStatus,
      });
      if (error) throw error;
      setRequestNotice(
        nextStatus === 'contacted'
          ? 'Tutor shortlisted! You can now chat directly to confirm schedule and rate.'
          : 'Application declined.'
      );
      await handleOpenApplicants(reviewJob);
      await loadMyRequests();
    } catch (err) {
      setErrorMsg(getErrorMessage(err, 'Could not update application status.'));
    } finally {
      setApplicantActionLoading(false);
    }
  };

  const handleParentHire = async (app: JobApplicantDossier) => {
    if (!reviewJob) return;
    if (!confirm(`Confirm hiring ${app.full_name} for Grade ${reviewJob.grade} (${reviewJob.place})?`)) {
      return;
    }
    setApplicantActionLoading(true);
    setErrorMsg('');
    try {
      const { error } = await supabase.rpc('poster_hire_applicant', {
        p_job_id: reviewJob.id,
        p_application_id: app.id,
      });
      if (error) throw error;
      setRequestNotice(`Hired ${app.full_name}! Direct contact details are unlocked and you can coordinate in Messages.`);
      setReviewJob((prev) => (prev ? { ...prev, status: 'hired' } : null));
      await handleOpenApplicants({ ...reviewJob, status: 'hired' });
      await loadMyRequests();
    } catch (err) {
      setErrorMsg(getErrorMessage(err, 'Unable to complete hire.'));
    } finally {
      setApplicantActionLoading(false);
    }
  };

  const handleToggleParentJobStatus = async (job: ActiveJobRequest, nextStatus: 'open' | 'paused' | 'closed') => {
    setErrorMsg('');
    setRequestNotice(null);
    try {
      const { error } = await supabase.rpc('poster_update_job_status', {
        p_job_id: job.id,
        p_next_status: nextStatus,
      });
      if (error) throw error;
      setRequestNotice(`Request moved to "${nextStatus}".`);
      await loadMyRequests();
    } catch (err) {
      setErrorMsg(getErrorMessage(err, 'Could not update request status.'));
    }
  };

  const loadLatestJobRequest = useCallback(
    async (targetJobId?: string) => {
      if (!user?.id) return;
      setRefreshingJob(true);
      try {
        let query = supabase
          .from('tutor_job_posts')
          .select('id, requester_name, requester_phone, grade, mode, place, subjects, hourly_rate, status, payment_status, created_at')
          .eq('posted_by', user.id);

        if (targetJobId) {
          query = query.eq('id', targetJobId);
        } else {
          query = query
            .in('status', ['submitted', 'verified'])
            .neq('payment_status', 'unpaid')
            .order('created_at', { ascending: false })
            .limit(1);
        }

        const { data } = await query.maybeSingle();
        if (data && (!creatingNewRequest || targetJobId)) {
          setActiveJob(data as ActiveJobRequest);
        }
      } finally {
        setRefreshingJob(false);
      }
    },
    [user?.id, creatingNewRequest]
  );

  useEffect(() => {
    if (user?.id) {
      loadMyRequests();
    }
  }, [user?.id, loadMyRequests]);

  useEffect(() => {
    if (handledJobParamRef.current || loadingRequests || myRequests.length === 0 || typeof window === 'undefined') {
      return;
    }
    const jobIdParam = new URLSearchParams(window.location.search).get('jobId');
    if (!jobIdParam) return;
    const match = myRequests.find((r) => r.id === jobIdParam);
    if (match) {
      handledJobParamRef.current = true;
      if (match.status === 'submitted' && match.payment_status !== 'paid') {
        setActiveJob(match);
      } else {
        setViewMode('my_requests');
        handleOpenApplicants(match);
      }
    }
  }, [loadingRequests, myRequests, handleOpenApplicants]);

  useEffect(() => {
    if (user?.id && !activeJob && !creatingNewRequest) {
      loadLatestJobRequest();
    }
  }, [user?.id, activeJob, creatingNewRequest, loadLatestJobRequest]);

  useEffect(() => {
    if (!user?.id || !activeJob?.id) return;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        loadLatestJobRequest(activeJob.id);
      }, 400);
    };

    const channel = supabase
      .channel(`job-post-payment-${activeJob.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tutor_job_posts', filter: `id=eq.${activeJob.id}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payments', filter: `reference_id=eq.${activeJob.id}` },
        scheduleRefresh
      )
      .subscribe();

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      supabase.removeChannel(channel);
    };
  }, [user?.id, activeJob?.id, loadLatestJobRequest]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {}
  };

  const toggleSubject = (subj: string) => {
    setSelectedSubjects((prev) =>
      prev.includes(subj) ? prev.filter((s) => s !== subj) : [...prev, subj]
    );
  };

  const handleAddCustomSubject = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = customSubject.trim();
    if (clean && !selectedSubjects.includes(clean)) {
      setSelectedSubjects((prev) => [...prev, clean]);
      setCustomSubject('');
    }
  };

  const toggleDay = (d: string) => {
    setSelectedDays((prev) =>
      prev.includes(d) ? prev.filter((day) => day !== d) : [...prev, d]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!requesterName.trim()) {
      setErrorMsg('Please enter the student or parent name.');
      return;
    }
    if (!phone.trim()) {
      setErrorMsg('Please provide a valid phone number for educator coordination.');
      return;
    }
    if (selectedSubjects.length === 0) {
      setErrorMsg('Please select at least one subject you require help with.');
      return;
    }
    if (deliveryMode !== 'Online' && !area.trim()) {
      setErrorMsg('Please indicate your neighborhood or area in Addis Ababa.');
      return;
    }

    const daysCount = selectedDays.length > 0 ? selectedDays.length : 3;
    const preferredDaysStr = selectedDays.length > 0 ? `Preferred Days: ${selectedDays.join(', ')}` : '';
    const combinedNotes = [notes.trim(), preferredDaysStr].filter(Boolean).join(' | ');

    setCreatingNewRequest(false);
    setActiveJob(null);
    setPaymentMessage(null);
    setPendingDraft({
      requesterName: requesterName.trim() || user?.full_name || 'Parent/Student',
      requesterPhone: phone.trim(),
      grade: grade.trim(),
      mode:
        deliveryMode.toLowerCase() === 'online'
          ? 'online'
          : deliveryMode.toLowerCase() === 'hybrid'
          ? 'hybrid'
          : 'in-person',
      place: deliveryMode === 'Online' ? 'Online' : area.trim() || 'Addis Ababa',
      subjects: selectedSubjects,
      sessionHours: Number(hoursPerSession) || 2,
      daysPerWeek: daysCount,
      startTime: startTime || '4:00 PM',
      hourlyRate: Number(hourlyBudget) || 500,
      genderPreference,
      notes: combinedNotes || null,
    });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSubmitJobFeePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id || (!activeJob && !pendingDraft) || submittingPayment) return;

    setErrorMsg('');
    setPaymentMessage(null);

    const jobPayStatus = activeJob ? activeJob.payment_status || 'unpaid' : 'unpaid';
    if (activeJob && jobPayStatus === 'paid') {
      setPaymentMessage('Your 999 ETB job posting payment is already verified.');
      return;
    }
    if (activeJob && jobPayStatus === 'pending') {
      setErrorMsg('Your payment receipt is already awaiting verification. You can also message @eagle_tutorials_services on Telegram for fast approval.');
      return;
    }

    const cleanRef = transactionRef.trim();
    if (!cleanRef && !receiptFile) {
      setErrorMsg('Please enter your Telebirr Transaction ID or upload your receipt screenshot before submitting your request.');
      return;
    }

    setSubmittingPayment(true);
    try {
      let filePath: string | null = null;
      let signedUrl: string | null = null;
      let receiptHash: string | null = null;

      if (receiptFile) {
        receiptHash = await computeFileSha256(receiptFile);
        const ext = receiptFile.name.split('.').pop()?.toLowerCase() || 'png';
        const tempRef = activeJob?.id || `draft_${Date.now()}`;
        filePath = `${user.id}/job_post_${tempRef}_${Date.now()}.${ext}`;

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

      if (pendingDraft && !activeJob) {
        const { data: submittedRow, error: rpcErr } = await supabase.rpc('submit_tutor_job_with_payment', {
          p_requester_name: pendingDraft.requesterName,
          p_requester_phone: pendingDraft.requesterPhone,
          p_grade: pendingDraft.grade,
          p_mode: pendingDraft.mode,
          p_place: pendingDraft.place,
          p_subjects: pendingDraft.subjects,
          p_session_hours: pendingDraft.sessionHours,
          p_days_per_week: pendingDraft.daysPerWeek,
          p_start_time: pendingDraft.startTime,
          p_hourly_rate: pendingDraft.hourlyRate,
          p_gender_preference: pendingDraft.genderPreference,
          p_notes: pendingDraft.notes,
          p_tutor_id: null,
          p_transaction_id: cleanRef || null,
          p_receipt_path: filePath,
          p_receipt_url: signedUrl,
          p_receipt_hash: receiptHash,
        });

        if (rpcErr) {
          const msg = (rpcErr.message || '').toLowerCase();
          if (msg.includes('idx_payments_receipt_hash')) {
            throw new Error('This exact receipt screenshot has already been submitted. Please upload a valid new receipt.');
          }
          if (rpcErr.code === '23505' || msg.includes('unique')) {
            throw new Error('This transaction reference ID has already been redeemed.');
          }
          throw rpcErr;
        }

        setPendingDraft(null);
        setActiveJob(submittedRow as ActiveJobRequest);
        setTransactionRef('');
        setReceiptFile(null);
        setPaymentMessage('Request and 999 ETB payment submitted for verification! Please send your screenshot on Telegram to @eagle_tutorials_services for fast approval.');
        await loadMyRequests();
        return;
      }

      if (!activeJob) return;
      const finalTxnId = cleanRef || `SCREENSHOT_${Date.now()}_${activeJob.id.slice(0, 6)}`;

      const { error: insertErr } = await supabase
        .from('payments')
        .insert({
          user_id: user.id,
          reference_id: activeJob.id,
          payment_type: 'job_post_fee',
          method: payMethod,
          amount: JOB_POST_APPROVAL_FEE_ETB,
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
        if (msg.includes('idx_payments_one_active_job_post')) {
          throw new Error('A job approval payment is already pending or completed for this request.');
        }
        if (insertErr.code === '23505' || msg.includes('unique')) {
          throw new Error('This transaction reference ID has already been redeemed.');
        }
        throw insertErr;
      }

      setPaymentMessage('Receipt saved for manual verification! Please send your screenshot on Telegram to @eagle_tutorials_services for approval.');

      setTransactionRef('');
      setReceiptFile(null);
      await loadLatestJobRequest(activeJob.id);
    } catch (err: any) {
      setErrorMsg(getErrorMessage(err, 'Could not submit payment verification. Please try again.'));
    } finally {
      setSubmittingPayment(false);
    }
  };

  if (activeJob || pendingDraft) {
    const isDraftPayment = Boolean(pendingDraft && !activeJob);
    const payStatus = activeJob ? activeJob.payment_status || 'unpaid' : 'unpaid';
    const isApprovedLive = activeJob?.status === 'open';
    const summaryGrade = activeJob?.grade || pendingDraft?.grade || '';
    const summaryPlace = activeJob?.place || pendingDraft?.place || '';
    const summaryPhone = activeJob?.requester_phone || pendingDraft?.requesterPhone || phone;

    return (
      <div className="max-w-4xl mx-auto py-6 space-y-6 pb-16 animate-in fade-in duration-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue mb-1">
              <ShieldCheck size={14} />
              <span>Step 2 · {isDraftPayment ? 'Pay 999 ETB to Submit Request' : 'Parent / Job Approval Payment'}</span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Complete {JOB_POST_APPROVAL_FEE_ETB} ETB Job Approval Fee
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              {activeJob ? (
                <>
                  Request ID: <span className="font-mono font-semibold text-slate-700">{activeJob.id.slice(0, 8)}</span> ·{' '}
                </>
              ) : (
                <>Draft Ready · </>
              )}
              Grade {summaryGrade} · {summaryPlace}
            </p>
          </div>
          {isDraftPayment ? (
            <button
              type="button"
              onClick={() => {
                setPendingDraft(null);
                setErrorMsg('');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shadow-xs self-start"
            >
              <ChevronLeft size={14} />
              <span>Edit Request Details</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => activeJob && loadLatestJobRequest(activeJob.id)}
              disabled={refreshingJob}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shadow-xs self-start"
            >
              <RefreshCw size={13} className={refreshingJob ? 'animate-spin' : ''} />
              <span>Refresh Status</span>
            </button>
          )}
        </div>

        {/* Live Status Banner */}
        {isDraftPayment ? (
          <div className="rounded-2xl bg-blue-50 border-2 border-blue-200 p-5 flex items-start gap-3">
            <Wallet size={22} className="text-brand-blue shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Payment Required Before Request Submission
              </h2>
              <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                Your tutoring request will only be sent for Admin approval after you pay {JOB_POST_APPROVAL_FEE_ETB} ETB via Telebirr and enter your Transaction Reference ID or attach your receipt screenshot below.
              </p>
            </div>
          </div>
        ) : isApprovedLive && payStatus === 'paid' ? (
          <div className="rounded-2xl bg-emerald-50 border-2 border-emerald-300 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 size={24} className="text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-bold text-emerald-950">
                  Payment Verified &amp; Tutor Request Published!
                </h2>
                <p className="text-xs text-emerald-900 mt-1 leading-relaxed">
                  Your {JOB_POST_APPROVAL_FEE_ETB} ETB payment is verified and your job request is now live for verified Eagle Pathway educators.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const current = activeJob;
                setActiveJob(null);
                setCreatingNewRequest(true);
                setViewMode('my_requests');
                loadMyRequests();
                if (current) {
                  handleOpenApplicants(current);
                }
              }}
              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shrink-0 text-center"
            >
              Review Applicants &amp; Manage Request
            </button>
          </div>
        ) : payStatus === 'paid' ? (
          <div className="rounded-2xl bg-emerald-50 border-2 border-emerald-300 p-5 flex items-start gap-3">
            <CheckCircle2 size={22} className="text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-emerald-950">
                {JOB_POST_APPROVAL_FEE_ETB} ETB Payment Verified — Pending Publication
              </h2>
              <p className="text-xs text-emerald-900 mt-1">
                Thank you! Your fee is confirmed and our academic coordinators are publishing your tutoring request shortly.
              </p>
            </div>
          </div>
        ) : payStatus === 'pending' ? (
          <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-5 flex items-start gap-3">
            <Clock size={22} className="text-amber-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-amber-950">
                Payment Receipt Submitted — Verification Pending
              </h2>
              <p className="text-xs text-amber-900 mt-1 leading-relaxed">
                For fastest approval, send your screenshot on Telegram to{' '}
                <a
                  href={EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold underline text-brand-blue"
                >
                  {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}
                </a>{' '}
                with your name/phone ({summaryPhone}).
              </p>
            </div>
          </div>
        ) : payStatus === 'failed' ? (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-5 flex items-start gap-3">
            <XCircle size={20} className="text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-rose-900">Previous Payment Verification Failed</h2>
              <p className="text-xs text-rose-800 mt-1">
                Please double-check your Telebirr receipt details or send your screenshot on Telegram to {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}.
              </p>
            </div>
          </div>
        ) : null}

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {paymentMessage && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />
            <span>{paymentMessage}</span>
          </div>
        )}

        {payStatus !== 'paid' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Official Accounts + Telegram */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Approval Fee</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-brand-blue text-[11px] font-bold">
                    Per Job Post
                  </span>
                </div>
                <p className="text-3xl font-black text-[#0B2A5B]">{JOB_POST_APPROVAL_FEE_ETB} ETB</p>
                <p className="text-xs text-slate-600">
                  Required before admin verification &amp; broadcasting your tutor job request to verified educators.
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Wallet size={14} className="text-brand-blue" />
                  <span>Pay via Telebirr</span>
                </h3>

                <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase text-emerald-800">Telebirr</span>
                    <button
                      type="button"
                      onClick={() => handleCopy('telebirr', EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:underline"
                    >
                      {copiedKey === 'telebirr' ? <Check size={12} /> : <Copy size={12} />}
                      {copiedKey === 'telebirr' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <p className="text-sm font-black text-slate-900">{EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber}</p>
                  <p className="text-[11px] text-slate-600">Name: <strong>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.name}</strong></p>
                </div>

                <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 space-y-2">
                  <p className="text-xs font-bold text-sky-950">Send Screenshot for Approval</p>
                  <p className="text-[11px] text-sky-900 leading-relaxed">
                    Send your {JOB_POST_APPROVAL_FEE_ETB} ETB transfer screenshot to <strong>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}</strong> on Telegram (mention {activeJob ? <>Request ID <span className="font-mono">{activeJob.id.slice(0, 8)}</span></> : <>phone <span className="font-mono">{summaryPhone}</span></>}).
                  </p>
                  <a
                    href={EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                  >
                    <Send size={13} />
                    <span>Open Telegram {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Receipt / Ref Submission */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Submit Payment Receipt</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Attach your Telebirr receipt screenshot or transaction ID here, or message {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} on Telegram for instant approval.
                </p>
              </div>

              <form onSubmit={handleSubmitJobFeePayment} className="space-y-4">
                <div className="p-3 rounded-xl border border-emerald-600 bg-emerald-50 text-emerald-900 text-xs font-bold flex items-center justify-between">
                  <span>
                    Telebirr ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber} — {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.name})
                  </span>
                  <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    Selected
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                    Telebirr Transaction Reference ID
                  </label>
                  <input
                    type="text"
                    value={transactionRef}
                    onChange={(e) => setTransactionRef(e.target.value)}
                    disabled={payStatus === 'pending'}
                    placeholder="e.g. DHB2P3E7LW"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                    Receipt Screenshot
                  </label>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={payStatus === 'pending'}
                    className="w-full p-4 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50/70 hover:border-brand-blue text-xs text-slate-600 flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <Upload size={16} className="text-brand-blue" />
                    <span>{receiptFile ? `Selected: ${receiptFile.name}` : 'Upload Receipt Screenshot (PNG/JPG)'}</span>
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
                  disabled={submittingPayment || payStatus === 'pending'}
                  className="w-full py-3 px-4 rounded-xl bg-[#0B2A5B] hover:bg-[#1E4D9B] text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {submittingPayment ? (
                    <>
                      <Loader2 size={15} className="animate-spin text-[#C9A84C]" />
                      <span>Submitting Receipt…</span>
                    </>
                  ) : payStatus === 'pending' ? (
                    <span>Verification Pending…</span>
                  ) : (
                    <>
                      <FileCheck2 size={15} className="text-[#C9A84C]" />
                      <span>
                        {isDraftPayment
                          ? `Pay & Submit Request (${JOB_POST_APPROVAL_FEE_ETB} ETB)`
                          : `Submit ${JOB_POST_APPROVAL_FEE_ETB} ETB Payment for Approval`}
                      </span>
                    </>
                  )}
                </button>
              </form>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={() => {
              setCreatingNewRequest(true);
              setActiveJob(null);
              setPendingDraft(null);
              setPaymentMessage(null);
              setErrorMsg('');
            }}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            + Post Another Job Request
          </button>
          <Link
            href="/dashboard"
            className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
        <div className="flex items-center gap-2">
          <Link
            href="/dashboard"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
          >
            <ChevronLeft size={18} />
          </Link>
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue mb-1">
              <Sparkles size={14} className="text-brand-gold" />
              <span>Parent &amp; Student Hiring Hub</span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <span>Hire a Verified 1-on-1 Tutor</span>
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Post a tutoring request, chat with applicants directly, shortlist, and confirm hire inside Eagle Pathway.
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/80 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('new')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              viewMode === 'new' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            + New Request
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('my_requests');
              loadMyRequests();
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              viewMode === 'my_requests' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            My Requests ({myRequests.length})
          </button>
        </div>
      </div>

      {viewMode === 'my_requests' ? (
        <div className="space-y-4">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          {requestNotice && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold flex items-center gap-2">
              <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />
              <span>{requestNotice}</span>
            </div>
          )}

          {loadingRequests ? (
            <div className="py-12 flex items-center justify-center text-slate-400 text-xs gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-brand-blue" />
              <span>Loading your posted requests...</span>
            </div>
          ) : myRequests.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
              <BookOpen className="w-9 h-9 text-slate-300 mx-auto" />
              <h3 className="text-sm font-bold text-slate-900">No Tutor Requests Yet</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Post your first request to let verified educators apply with their proposed hourly rates.
              </p>
              <button
                type="button"
                onClick={() => setViewMode('new')}
                className="px-4 py-2 rounded-xl bg-brand-blue text-white text-xs font-bold"
              >
                + Post New Tutor Request
              </button>
            </div>
          ) : (
            <div className="grid gap-4">
              {myRequests.map((req) => {
                const isPaid = req.payment_status === 'paid';
                const canReviewApps = req.status === 'open' || req.status === 'paused' || req.status === 'hired' || req.status === 'closed';
                return (
                  <div key={req.id} className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border uppercase ${
                            req.status === 'open'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : req.status === 'hired'
                              ? 'bg-blue-50 text-brand-blue border-blue-200'
                              : req.status === 'paused'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : req.status === 'closed'
                              ? 'bg-slate-100 text-slate-600 border-slate-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {req.status === 'submitted'
                            ? isPaid
                              ? 'Paid · Pending Approval'
                              : 'Payment Required (999 ETB)'
                            : req.status}
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono">#{req.id.slice(0, 8)}</span>
                      </div>
                      <span className="text-xs font-bold text-slate-800">
                        {req.hourly_rate || 500} ETB/hr
                      </span>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        {Array.isArray(req.subjects) && req.subjects.length > 0 ? req.subjects.join(', ') : 'Tutor Request'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {req.grade} · {req.place} · {req.mode || 'Hybrid'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      {!isPaid && req.status === 'submitted' && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveJob(req);
                            setCreatingNewRequest(false);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <Wallet size={13} />
                          <span>Complete {JOB_POST_APPROVAL_FEE_ETB} ETB Payment</span>
                        </button>
                      )}
                      {canReviewApps && (
                        <button
                          type="button"
                          onClick={() => handleOpenApplicants(req)}
                          className="px-4 py-2 rounded-xl bg-brand-blue hover:bg-brand-blue/90 text-white text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <Users size={13} />
                          <span>Review Applicants ({req.applicant_count || 0})</span>
                        </button>
                      )}
                      {req.status === 'open' && isPaid && (
                        <button
                          type="button"
                          onClick={() => handleToggleParentJobStatus(req, 'paused')}
                          className="px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <PauseCircle size={13} />
                          <span>Pause</span>
                        </button>
                      )}
                      {(req.status === 'paused' || req.status === 'closed') && isPaid && (
                        <button
                          type="button"
                          onClick={() => handleToggleParentJobStatus(req, 'open')}
                          className="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <RotateCcw size={13} />
                          <span>Re-Open</span>
                        </button>
                      )}
                      {(req.status === 'open' || req.status === 'paused') && isPaid && (
                        <button
                          type="button"
                          onClick={() => handleToggleParentJobStatus(req, 'closed')}
                          className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <XCircle size={13} />
                          <span>Close</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Parent Applicants & Discussion Modal */}
          {reviewJob && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
              <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-100">
                <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Tutor Applicants — {reviewJob.grade}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Shortlist candidates to open direct in-app chat and align on schedule &amp; rate before hiring.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReviewJob(null);
                      setErrorMsg('');
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  {errorMsg && (
                    <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                      <AlertCircle size={15} className="shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  )}
                  {loadingApplicants ? (
                    <div className="py-12 flex items-center justify-center">
                      <Loader2 className="w-6 h-6 animate-spin text-brand-blue" />
                    </div>
                  ) : applicants.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500">
                      No verified tutors have applied yet. Approved tutors are notified as soon as your request goes live.
                    </div>
                  ) : (
                    applicants.map((app) => {
                      const statusMeta = getApplicationStatusMeta(app.status);
                      const tg = (app.telegram_username || '').replace(/^@/, '').trim();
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
                                    statusMeta.tone === 'emerald'
                                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                      : statusMeta.tone === 'blue'
                                      ? 'bg-blue-50 text-brand-blue border-blue-200'
                                      : statusMeta.tone === 'rose'
                                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}
                                >
                                  {statusMeta.label}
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

                          {(app.phone_number || tg) && (
                            <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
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
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                            <button
                              type="button"
                              disabled={applicantActionLoading}
                              onClick={() => handleOpenDiscussion(app)}
                              className="px-3.5 py-2 rounded-xl bg-blue-50 text-brand-blue border border-blue-200 hover:bg-blue-100 text-xs font-bold inline-flex items-center gap-1.5"
                            >
                              <MessageSquare size={13} />
                              <span>
                                {app.status === 'pending'
                                  ? 'Shortlist & Chat'
                                  : app.conversation_id
                                  ? `Open Discussion${app.unread_count ? ` (${app.unread_count})` : ''}`
                                  : 'Open Discussion'}
                              </span>
                            </button>

                            {app.status !== 'hired' &&
                              app.status !== 'rejected' &&
                              (reviewJob.status === 'open' || reviewJob.status === 'paused') && (
                                <>
                                  <button
                                    type="button"
                                    disabled={applicantActionLoading}
                                    onClick={() => handleParentDecision(app.id, 'rejected')}
                                    className="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1"
                                  >
                                    <XCircle size={13} />
                                    <span>Decline</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={applicantActionLoading}
                                    onClick={() => handleParentHire(app)}
                                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 ml-auto"
                                  >
                                    <UserCheck size={13} />
                                    <span>Hire Tutor</span>
                                  </button>
                                </>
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
      ) : (
        <>

      {/* 999 ETB Job Request Approval Fee Disclosure */}
      <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-slate-800 flex items-start gap-2.5 shadow-xs">
        <ShieldCheck size={17} className="text-brand-blue flex-shrink-0 mt-0.5" />
        <div>
          <p className="font-bold text-[#0B2A5B]">
            Job Posting &amp; Verification Fee: {JOB_POST_APPROVAL_FEE_ETB} ETB
          </p>
          <p className="text-slate-600 mt-0.5">
            After submitting your request details below, complete the one-time {JOB_POST_APPROVAL_FEE_ETB} ETB payment via Telebirr ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber} — {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.name}) and send your screenshot on Telegram ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}) so our team can approve and broadcast your request.
          </p>
        </div>
      </div>

      {/* Educator / Tutor Redirection Notice */}
      <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start justify-between gap-3 shadow-xs">
        <div className="flex items-start gap-2.5">
          <BookOpen size={16} className="text-emerald-600 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-emerald-900">Are you a Tutor or Teacher looking to teach?</p>
            <p className="text-emerald-700 mt-0.5">
              This form is strictly for parents and students hiring a tutor. If you want to offer tutoring, please register as an instructor.
            </p>
          </div>
        </div>
        <Link
          href="/register?role=tutor"
          className="flex-shrink-0 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs transition-colors inline-flex items-center gap-1 shadow-xs"
        >
          <span>Apply to Teach</span>
          <ArrowRight size={12} />
        </Link>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
          <AlertCircle size={15} className="flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-slate-200/80 p-5 md:p-6 shadow-xs space-y-6">
        {/* Contact Info */}
        <div className="space-y-3.5 border-b border-slate-100 pb-5">
          <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <Phone size={14} className="text-brand-blue" />
            <span>1. Contact &amp; Student Details</span>
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Student or Parent Name *
              </label>
              <input
                type="text"
                value={requesterName}
                onChange={(e) => setRequesterName(e.target.value)}
                placeholder="e.g. Selamawit Bekele"
                required
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Phone Number (WhatsApp or Call) *
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 0911234567"
                required
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
              Current Grade / Educational Level *
            </label>
            <select
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800"
            >
              {GRADE_LEVELS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Subjects */}
        <div className="space-y-3.5 border-b border-slate-100 pb-5">
          <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <BookOpen size={14} className="text-brand-blue" />
            <span>2. Select Needed Subjects ({selectedSubjects.length} selected)</span>
          </h2>

          <div className="flex flex-wrap gap-1.5">
            {POPULAR_SUBJECTS.map((subj) => {
              const selected = selectedSubjects.includes(subj);
              return (
                <button
                  type="button"
                  key={subj}
                  onClick={() => toggleSubject(subj)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                    selected
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {selected ? <Check size={12} /> : <Plus size={12} />}
                  <span>{subj}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 max-w-md pt-1">
            <input
              type="text"
              value={customSubject}
              onChange={(e) => setCustomSubject(e.target.value)}
              placeholder="Other subject (e.g. French, Arabic, Civics)"
              className="flex-1 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddCustomSubject}
              className="px-3.5 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-semibold hover:bg-slate-700"
            >
              Add
            </button>
          </div>
        </div>

        {/* Delivery Mode & Location */}
        <div className="space-y-3.5 border-b border-slate-100 pb-5">
          <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <MapPin size={14} className="text-brand-blue" />
            <span>3. Delivery Mode &amp; Location</span>
          </h2>

          <div className="grid grid-cols-3 gap-2.5">
            {[
              { id: 'In-person', label: 'In-Person (Home)', desc: 'Tutor visits your home' },
              { id: 'Online', label: 'Online (Google Meet)', desc: 'Interactive digital classroom' },
              { id: 'Hybrid', label: 'Hybrid', desc: 'Mix of home & online' },
            ].map((m) => (
              <button
                type="button"
                key={m.id}
                onClick={() => setDeliveryMode(m.id as any)}
                className={`p-3 rounded-xl border text-left transition-all ${
                  deliveryMode === m.id
                    ? 'border-brand-blue bg-blue-50/50 ring-1 ring-brand-blue'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="font-semibold text-xs text-slate-900">{m.label}</div>
                <div className="text-[10px] text-slate-500 mt-0.5">{m.desc}</div>
              </button>
            ))}
          </div>

          {deliveryMode !== 'Online' && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Neighborhood / Subcity in Addis Ababa *
              </label>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="e.g. Bole Medhanialem, Kazanchis, Kality near Crown Hotel"
                required
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>
          )}
        </div>

        {/* Schedule & Budget */}
        <div className="space-y-3.5 border-b border-slate-100 pb-5">
          <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <Calendar size={14} className="text-brand-blue" />
            <span>4. Schedule &amp; Hourly Budget</span>
          </h2>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
              Preferred Days of the Week
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map((d) => {
                const selected = selectedDays.includes(d);
                return (
                  <button
                    type="button"
                    key={d}
                    onClick={() => toggleDay(d)}
                    className={`w-10 h-8 rounded-lg text-xs font-semibold transition-all ${
                      selected
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Hours Per Session
              </label>
              <select
                value={hoursPerSession}
                onChange={(e) => setHoursPerSession(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800"
              >
                <option value="1.5">1.5 Hours</option>
                <option value="2">2 Hours (Standard)</option>
                <option value="2.5">2.5 Hours</option>
                <option value="3">3 Hours</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Preferred Time
              </label>
              <input
                type="text"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                placeholder="e.g. 4:00 PM (10:00 LT)"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Budget (ETB / Hour)
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="200"
                  step="50"
                  value={hourlyBudget}
                  onChange={(e) => setHourlyBudget(e.target.value)}
                  className="w-full pl-3 pr-12 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400">
                  ETB/hr
                </span>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
              Gender Preference for Educator
            </label>
            <div className="flex gap-4">
              {[
                { id: 'both', label: 'No Preference' },
                { id: 'female', label: 'Female Educator' },
                { id: 'male', label: 'Male Educator' },
              ].map((g) => (
                <label key={g.id} className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="genderPref"
                    checked={genderPreference === g.id}
                    onChange={() => setGenderPreference(g.id as any)}
                    className="accent-slate-900"
                  />
                  <span>{g.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
              Special Learning Goals or Notes (Optional)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Preparing for upcoming Ethiopian national entrance exam in May, needs extra patience with Calculus integration..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* Submit Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <ShieldCheck size={15} className="text-emerald-600" />
            <span>100% verified educators &amp; satisfaction guaranteed.</span>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-brand-blue hover:bg-brand-blue/90 text-white text-xs font-semibold shadow-xs flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
          >
            {loading ? (
              <span>Submitting Request...</span>
            ) : (
              <>
                <span>Continue to {JOB_POST_APPROVAL_FEE_ETB} ETB Payment</span>
                <ArrowRight size={13} />
              </>
            )}
          </button>
        </div>
      </form>
        </>
      )}
    </div>
  );
}

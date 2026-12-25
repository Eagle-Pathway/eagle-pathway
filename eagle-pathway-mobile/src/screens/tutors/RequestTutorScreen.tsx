import React, { useState, useEffect, useCallback } from 'react';
import {
  ActivityIndicator, Alert, Modal, RefreshControl,
  View, Text, TouchableOpacity, StyleSheet,
  TextInput, ScrollView, Linking
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import {
  JOB_POST_APPROVAL_FEE_ETB,
  EAGLE_OFFICIAL_PAYMENT_CHANNELS,
  getApplicationStatusMeta,
  type JobApplicantDossier,
} from '@eagle-pathway/shared';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { Avatar, Button } from '@/components/common';
import { KeyboardAwareScreen } from '@/components/KeyboardAwareScreen';
import { toast } from '@/utils/toast';
import { showError } from '@/utils/errorHandler';
import { useAuthStore } from '@/store/authStore';
import { supabase } from '@/services/supabase';
import { tutorsService } from '@/services/tutors';
import { paymentsService } from '@/services/payments';
import { companyService } from '@/services/company';
import { Tutor } from '@/types';

interface ActiveMobileJobRequest {
  id: string;
  grade: string;
  place: string;
  requester_phone?: string | null;
  status: string;
  payment_status?: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';
  subjects?: string[] | null;
  hourly_rate?: number | null;
  mode?: string | null;
  positions_count?: number | null;
  hired_count?: number | null;
  created_at?: string | null;
  applications_count?: number;
}

interface PendingMobileJobDraft {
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
  tutorId: string | null;
  notes: string | null;
}

const DEFAULT_SUBJECTS = [
  'All Subjects', 'Math', 'Physics', 'Chemistry', 'Biology', 'English', 'Amharic',
  'History', 'Geography', 'Civics', 'Economics', 'Business', 'ICT/Computer',
  'SAT', 'IELTS', 'TOEFL', 'French', 'Arabic', 'Chinese',
  'Music', 'Art', 'Physical Education', 'General Tutoring'
];

const DAYS_LIST = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function RequestTutorScreen() {
  const { tutorId, jobId } = useLocalSearchParams<{ tutorId?: string; jobId?: string }>();
  const { user } = useAuthStore();
  const [targetTutor, setTargetTutor] = useState<Tutor | null>(null);

  const [viewMode, setViewMode] = useState<'new' | 'my_requests'>('new');
  const [myRequests, setMyRequests] = useState<ActiveMobileJobRequest[]>([]);
  const [loadingMyRequests, setLoadingMyRequests] = useState(false);
  const [selectedRequestForModal, setSelectedRequestForModal] = useState<ActiveMobileJobRequest | null>(null);
  const [applicants, setApplicants] = useState<JobApplicantDossier[]>([]);
  const [loadingApplicants, setLoadingApplicants] = useState(false);
  const [actingAppId, setActingAppId] = useState<string | null>(null);
  const [togglingJobId, setTogglingJobId] = useState<string | null>(null);

  const [place, setPlace] = useState('');
  const [grade, setGrade] = useState('');
  const [mode, setMode] = useState<'In-person' | 'Online' | 'Hybrid'>('Hybrid');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [customSubject, setCustomSubject] = useState('');
  const [selectedDays, setSelectedDays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [sessionHours, setSessionHours] = useState('2');
  const [startTime, setStartTime] = useState('4 LT');
  const [hourlyRate, setHourlyRate] = useState('500');
  const [phone, setPhone] = useState(user?.phone || '');
  const [requesterName, setRequesterName] = useState(user?.full_name || '');
  const [genderPreference, setGenderPreference] = useState<'both' | 'female' | 'male'>('both');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);

  // Step 2: 999 ETB Payment State
  const [activeJob, setActiveJob] = useState<ActiveMobileJobRequest | null>(null);
  const [pendingDraft, setPendingDraft] = useState<PendingMobileJobDraft | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const payMethod = 'telebirr' as const;
  const [transactionRef, setTransactionRef] = useState('');
  const [receiptFile, setReceiptFile] = useState<{ uri: string; name: string } | null>(null);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [refreshingJob, setRefreshingJob] = useState(false);

  const loadLatestJobRequest = useCallback(async (targetJobId?: string) => {
    if (!user?.id) return;
    setRefreshingJob(true);
    try {
      let query = supabase
        .from('tutor_job_posts')
        .select('id, grade, place, requester_phone, status, payment_status')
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
      if (data && (!creatingNew || targetJobId)) {
        setActiveJob(data as ActiveMobileJobRequest);
      }
    } finally {
      setRefreshingJob(false);
    }
  }, [user?.id, creatingNew]);

  const loadMyRequests = useCallback(async (openJobId?: string) => {
    if (!user?.id) return;
    setLoadingMyRequests(true);
    try {
      const { data: jobs, error } = await supabase
        .from('tutor_job_posts')
        .select('id, grade, place, requester_phone, status, payment_status, subjects, hourly_rate, mode, positions_count, hired_count, created_at')
        .eq('posted_by', user.id)
        .or('poster_type.is.null,poster_type.neq.company')
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;
      const jobRows = (jobs || []) as ActiveMobileJobRequest[];
      const jobIds = jobRows.map((j) => j.id);
      const countMap = new Map<string, number>();

      if (jobIds.length > 0) {
        const { data: rpcCounts, error: rpcErr } = await supabase.rpc('get_job_applicant_counts', {
          p_job_ids: jobIds,
        });
        if (!rpcErr && Array.isArray(rpcCounts)) {
          for (const row of rpcCounts as Array<{ job_post_id: string; applicant_count: number }>) {
            countMap.set(row.job_post_id, Number(row.applicant_count || 0));
          }
        } else {
          const { data: appRows } = await supabase
            .from('tutor_job_applications')
            .select('job_post_id')
            .in('job_post_id', jobIds)
            .limit(500);
          for (const r of appRows || []) {
            const id = (r as { job_post_id: string }).job_post_id;
            countMap.set(id, (countMap.get(id) || 0) + 1);
          }
        }
      }

      const enriched = jobRows.map((j) => ({
        ...j,
        applications_count: countMap.get(j.id) || 0,
      }));
      setMyRequests(enriched);

      if (openJobId) {
        const match = enriched.find((j) => j.id === openJobId);
        if (match) {
          if (match.status === 'submitted' && match.payment_status !== 'paid') {
            setActiveJob(match);
          } else {
            setActiveJob(null);
            setViewMode('my_requests');
            setSelectedRequestForModal(match);
            setLoadingApplicants(true);
            try {
              const { data: appDossiers, error: appErr } = await supabase.rpc('get_job_applicants_for_poster', {
                p_job_id: match.id,
              });
              if (appErr) throw appErr;
              setApplicants((appDossiers || []) as JobApplicantDossier[]);
            } catch (e) {
              showError(e, 'Could not load applicants');
            } finally {
              setLoadingApplicants(false);
            }
          }
        }
      }
    } catch (err) {
      showError(err, 'Could not load your requests');
    } finally {
      setLoadingMyRequests(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    loadMyRequests(jobId);
  }, [user?.id, jobId, loadMyRequests]);

  useEffect(() => {
    if (user?.id && !activeJob && !creatingNew && !tutorId && !jobId) {
      loadLatestJobRequest();
    }
  }, [user?.id, activeJob, creatingNew, tutorId, jobId, loadLatestJobRequest]);

  const openApplicantsModal = async (reqJob: ActiveMobileJobRequest) => {
    setSelectedRequestForModal(reqJob);
    setLoadingApplicants(true);
    try {
      const { data, error } = await supabase.rpc('get_job_applicants_for_poster', {
        p_job_id: reqJob.id,
      });
      if (error) throw error;
      setApplicants((data || []) as JobApplicantDossier[]);
    } catch (err) {
      showError(err, 'Unable to load applicants');
    } finally {
      setLoadingApplicants(false);
    }
  };

  const handleOpenDiscussion = async (app: JobApplicantDossier) => {
    if (!selectedRequestForModal) return;
    setActingAppId(app.id);
    try {
      const res = await companyService.openJobDiscussion(app.id, true);
      const jobTitle = `Grade ${selectedRequestForModal.grade} · ${selectedRequestForModal.place}`;
      setSelectedRequestForModal(null);
      router.push({
        pathname: '/chat/[id]',
        params: {
          id: res.conversation_id,
          fullName: app.full_name,
          isRoom: '1',
          jobTitle,
        },
      });
    } catch (err) {
      showError(err, 'Could not open discussion');
    } finally {
      setActingAppId(null);
    }
  };

  const handleDeclineApplicant = async (app: JobApplicantDossier) => {
    if (!selectedRequestForModal) return;
    setActingAppId(app.id);
    try {
      const { error } = await supabase.rpc('poster_update_application_status', {
        p_application_id: app.id,
        p_next_status: 'rejected',
      });
      if (error) throw error;
      toast.info('Updated', 'Applicant declined and notified.');
      await openApplicantsModal(selectedRequestForModal);
      await loadMyRequests();
    } catch (err) {
      showError(err, 'Could not update application');
    } finally {
      setActingAppId(null);
    }
  };

  const handleHireApplicant = (app: JobApplicantDossier) => {
    if (!selectedRequestForModal) return;
    Alert.alert(
      'Confirm Tutor Hire',
      `Hire ${app.full_name} for Grade ${selectedRequestForModal.grade}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm Hire',
          onPress: async () => {
            setActingAppId(app.id);
            try {
              const { error } = await supabase.rpc('poster_hire_applicant', {
                p_job_id: selectedRequestForModal.id,
                p_application_id: app.id,
              });
              if (error) throw error;
              toast.success('Tutor Hired!', `${app.full_name} has been hired and notified.`);
              await openApplicantsModal(selectedRequestForModal);
              await loadMyRequests();
            } catch (err) {
              showError(err, 'Could not complete hire');
            } finally {
              setActingAppId(null);
            }
          },
        },
      ]
    );
  };

  const handleToggleJobStatus = async (reqJob: ActiveMobileJobRequest, nextStatus: 'open' | 'paused' | 'closed') => {
    setTogglingJobId(reqJob.id);
    try {
      const { error } = await supabase.rpc('poster_update_job_status', {
        p_job_id: reqJob.id,
        p_next_status: nextStatus,
      });
      if (error) throw error;
      toast.success(
        'Request Updated',
        nextStatus === 'paused' ? 'Request paused.' : nextStatus === 'open' ? 'Request reopened to tutors.' : 'Request closed.'
      );
      await loadMyRequests();
    } catch (err) {
      showError(err, 'Could not update request status');
    } finally {
      setTogglingJobId(null);
    }
  };

  useEffect(() => {
    if (!activeJob?.id) return;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        loadLatestJobRequest(activeJob.id);
      }, 400);
    };

    const channel = supabase
      .channel(`mobile-job-payment-${activeJob.id}`)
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
  }, [activeJob?.id, loadLatestJobRequest]);

  useEffect(() => {
    if (tutorId) {
      tutorsService.getTutorById(tutorId).then(t => {
        if (t) {
          setTargetTutor(t);
          if (t.hourly_rate) setHourlyRate(t.hourly_rate.toString());
          if (t.subjects && t.subjects.length > 0) {
            setSelectedSubjects(t.subjects);
          }
        }
      }).catch(console.error);
    }
  }, [tutorId]);

  const toggleSubject = (sName: string) => {
    setSelectedSubjects(prev => 
      prev.includes(sName) ? prev.filter(x => x !== sName) : [...prev, sName]
    );
  };

  const handleAddCustomSubject = () => {
    const trimmed = customSubject.trim();
    if (!trimmed) return;
    if (!selectedSubjects.includes(trimmed)) {
      setSelectedSubjects(prev => [...prev, trimmed]);
    }
    setCustomSubject('');
  };

  const toggleDay = (d: string) => {
    setSelectedDays(prev => 
      prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d]
    );
  };

  const handleSubmit = async () => {
    if (!place.trim()) return toast.warning('Location Required', 'Please enter your area or location (e.g. Kality, Bole, etc.)');
    if (!grade.trim()) return toast.warning('Grade Required', 'Please enter the student grade level (e.g. Grade 11)');
    if (selectedSubjects.length === 0) return toast.warning('Subject Required', 'Please select at least one subject');
    if (!phone.trim()) return toast.warning('Phone Required', 'Please enter your phone number so our team can confirm your request.');

    const daysCount = selectedDays.length > 0 ? selectedDays.length : 3;
    const combinedNotes = selectedDays.length > 0
      ? (notes ? `${notes} | Preferred Days: ${selectedDays.join(', ')}` : `Preferred Days: ${selectedDays.join(', ')}`)
      : notes.trim() || null;

    setCreatingNew(false);
    setActiveJob(null);
    setPendingDraft({
      requesterName: requesterName.trim() || user?.full_name || 'Parent',
      requesterPhone: phone.trim(),
      place: place.trim(),
      grade: grade.trim(),
      mode: mode.toLowerCase() === 'online' ? 'online' : mode.toLowerCase() === 'hybrid' ? 'hybrid' : 'in-person',
      subjects: selectedSubjects,
      sessionHours: parseFloat(sessionHours) || 2,
      daysPerWeek: daysCount,
      startTime: startTime.trim() || '4 LT',
      hourlyRate: parseFloat(hourlyRate) || 500,
      genderPreference,
      tutorId: targetTutor?.id || null,
      notes: combinedNotes,
    });
    toast.info(
      'Step 2: 999 ETB Payment Required',
      `Complete the ${JOB_POST_APPROVAL_FEE_ETB} ETB Telebirr payment and attach your Ref ID or screenshot to submit your request.`
    );
  };

  const copyAccount = async (label: string, val: string) => {
    await Clipboard.setStringAsync(val);
    toast.success('Copied', `${label} copied.`);
  };

  const pickScreenshot = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (!res.canceled && res.assets?.[0]) {
      const asset = res.assets[0];
      setReceiptFile({ uri: asset.uri, name: asset.fileName || `job_receipt_${Date.now()}.jpg` });
    }
  };

  const handleSubmitJobFee = async () => {
    if (!user?.id || (!activeJob && !pendingDraft) || submittingPayment) return;
    const payStatus = activeJob ? activeJob.payment_status || 'unpaid' : 'unpaid';
    if (activeJob && payStatus === 'paid') {
      toast.success('Already Verified', `Your ${JOB_POST_APPROVAL_FEE_ETB} ETB fee is already verified.`);
      return;
    }
    if (activeJob && payStatus === 'pending') {
      toast.info('Verification Pending', 'Send your screenshot on Telegram (@eagle_tutorials_services) for fastest approval.');
      return;
    }

    const cleanRef = transactionRef.trim();
    if (!cleanRef && !receiptFile) {
      toast.warning('Payment Proof Required', 'Enter your Telebirr transaction reference ID or attach your receipt screenshot before submitting.');
      return;
    }

    setSubmittingPayment(true);
    try {
      if (pendingDraft && !activeJob) {
        let proof: { filePath: string; signedUrl: string; receiptHash: string } | null = null;
        if (receiptFile) {
          proof = await paymentsService.uploadReceiptProof({
            userId: user.id,
            fileUri: receiptFile.uri,
            fileName: receiptFile.name,
            pathPrefix: 'job_post',
          });
        }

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
          p_tutor_id: pendingDraft.tutorId,
          p_transaction_id: cleanRef || null,
          p_receipt_path: proof?.filePath || null,
          p_receipt_url: proof?.signedUrl || null,
          p_receipt_hash: proof?.receiptHash || null,
        });

        if (rpcErr) {
          const msg = (rpcErr.message || '').toLowerCase();
          if (msg.includes('idx_payments_receipt_hash')) {
            throw new Error('This exact receipt screenshot has already been submitted on Eagle Pathway.');
          }
          if (rpcErr.code === '23505' || msg.includes('unique')) {
            throw new Error('This transaction reference ID has already been redeemed.');
          }
          throw rpcErr;
        }

        setPendingDraft(null);
        setActiveJob(submittedRow as ActiveMobileJobRequest);
        setTransactionRef('');
        setReceiptFile(null);
        await loadMyRequests();
        toast.info(
          'Request & Payment Submitted',
          `Send your screenshot to ${EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} on Telegram for approval.`
        );
        return;
      }

      if (!activeJob) return;
      const finalTxnId = cleanRef || `SCREENSHOT_${Date.now()}_${activeJob.id.slice(0, 6)}`;
      await paymentsService.submitPaymentReceipt({
        userId: user.id,
        referenceId: activeJob.id,
        paymentType: 'job_post_fee',
        method: payMethod,
        amount: JOB_POST_APPROVAL_FEE_ETB,
        transactionId: finalTxnId,
        fileUri: receiptFile?.uri,
        fileName: receiptFile?.name,
      });

      toast.info(
        'Submitted for Manual Verification',
        `Send your screenshot to ${EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} on Telegram for job approval.`
      );

      setTransactionRef('');
      setReceiptFile(null);
      await loadLatestJobRequest(activeJob.id);
    } catch (err) {
      showError(err, 'Payment Submission Failed');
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
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => {
              if (isDraftPayment) {
                setPendingDraft(null);
              } else {
                router.back();
              }
            }}
            style={styles.backBtn}
          >
            <Ionicons name="arrow-back" size={24} color={Colors.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>
            {isDraftPayment ? `Pay ${JOB_POST_APPROVAL_FEE_ETB} ETB to Submit` : `Job Approval Fee (${JOB_POST_APPROVAL_FEE_ETB} ETB)`}
          </Text>
          {isDraftPayment ? (
            <View style={{ width: 40 }} />
          ) : (
            <TouchableOpacity onPress={() => activeJob && loadLatestJobRequest(activeJob.id)} disabled={refreshingJob} style={styles.backBtn}>
              <Ionicons name="refresh" size={20} color={Colors.blue} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {isDraftPayment ? (
            <View style={[styles.statusCard, { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}>
              <Text style={[styles.statusTitle, { color: '#1E3A8A' }]}>
                Payment Required Before Submission ({JOB_POST_APPROVAL_FEE_ETB} ETB)
              </Text>
              <Text style={[styles.statusBody, { color: '#1E40AF' }]}>
                Grade {summaryGrade} · {summaryPlace}. Pay {JOB_POST_APPROVAL_FEE_ETB} ETB via Telebirr below and attach your Ref ID or receipt screenshot to submit your request.
              </Text>
            </View>
          ) : isApprovedLive && payStatus === 'paid' ? (
            <View style={[styles.statusCard, { backgroundColor: '#ECFDF5', borderColor: '#6EE7B7' }]}>
              <Text style={[styles.statusTitle, { color: '#065F46' }]}>Approved &amp; Published!</Text>
              <Text style={[styles.statusBody, { color: '#047857' }]}>
                Your {JOB_POST_APPROVAL_FEE_ETB} ETB payment is verified and your Grade {summaryGrade} request is now live for verified tutors.
              </Text>
              <Button
                title="Review Applicants & Manage"
                onPress={() => {
                  const target = activeJob;
                  setActiveJob(null);
                  setViewMode('my_requests');
                  loadMyRequests(target?.id);
                }}
                style={{ marginTop: 12 }}
              />
            </View>
          ) : payStatus === 'paid' ? (
            <View style={[styles.statusCard, { backgroundColor: '#ECFDF5', borderColor: '#6EE7B7' }]}>
              <Text style={[styles.statusTitle, { color: '#065F46' }]}>Payment Verified — Pending Publish</Text>
              <Text style={[styles.statusBody, { color: '#047857' }]}>
                Your {JOB_POST_APPROVAL_FEE_ETB} ETB payment is confirmed. Our team will publish your request shortly.
              </Text>
            </View>
          ) : payStatus === 'pending' ? (
            <View style={[styles.statusCard, { backgroundColor: '#FFFBEB', borderColor: '#FCD34D' }]}>
              <Text style={[styles.statusTitle, { color: '#92400E' }]}>Verification Pending</Text>
              <Text style={[styles.statusBody, { color: '#B45309' }]}>
                Receipt received for Request {activeJob?.id.slice(0, 8)}. Message {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} on Telegram for fastest approval.
              </Text>
            </View>
          ) : (
            <View style={[styles.statusCard, { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}>
              <Text style={[styles.statusTitle, { color: '#1E3A8A' }]}>One-Time Fee: {JOB_POST_APPROVAL_FEE_ETB} ETB</Text>
              <Text style={[styles.statusBody, { color: '#1E40AF' }]}>
                Transfer {JOB_POST_APPROVAL_FEE_ETB} ETB via Telebirr below, then send your screenshot on Telegram ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}) or attach it below for job approval.
              </Text>
            </View>
          )}

          {payStatus !== 'paid' && (
            <>
              <View style={styles.card}>
                <Text style={styles.sectionHeader}>Official Payment Account</Text>
                <View style={styles.accountBox}>
                  <View style={styles.accountRow}>
                    <Text style={styles.accountLabel}>Telebirr ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.name})</Text>
                    <TouchableOpacity onPress={() => copyAccount('Telebirr number', EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber)}>
                      <Text style={styles.copyLink}>Copy</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.accountNum}>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber}</Text>
                </View>

                <TouchableOpacity
                  style={styles.telegramBtn}
                  onPress={() => Linking.openURL(EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url)}
                >
                  <Ionicons name="paper-plane" size={16} color={Colors.white} />
                  <Text style={styles.telegramBtnText}>
                    Send Screenshot on Telegram ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle})
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.card}>
                <Text style={styles.label}>
                  {isDraftPayment ? 'Attach Payment Proof to Submit' : 'Submit Receipt In-App'}
                </Text>
                <View style={[styles.modeRow, { marginBottom: 10 }]}>
                  <View style={[styles.modeBtn, styles.modeBtnActive]}>
                    <Text style={[styles.modeBtnText, styles.modeBtnTextActive]}>Telebirr</Text>
                  </View>
                </View>

                <TextInput
                  style={styles.input}
                  value={transactionRef}
                  onChangeText={setTransactionRef}
                  placeholder="Ref ID (e.g. DHB2P3E7LW)"
                  placeholderTextColor={Colors.textSecondary}
                  editable={payStatus !== 'pending'}
                />

                <TouchableOpacity
                  style={styles.uploadBox}
                  onPress={pickScreenshot}
                  disabled={payStatus === 'pending'}
                >
                  <Ionicons name="cloud-upload-outline" size={18} color={Colors.blue} />
                  <Text style={styles.uploadText}>
                    {receiptFile ? `Selected: ${receiptFile.name}` : 'Attach Receipt Screenshot'}
                  </Text>
                </TouchableOpacity>

                <Button
                  title={
                    payStatus === 'pending'
                      ? 'Verification Pending…'
                      : isDraftPayment
                      ? `Pay ${JOB_POST_APPROVAL_FEE_ETB} ETB & Submit Request`
                      : `Submit ${JOB_POST_APPROVAL_FEE_ETB} ETB Payment`
                  }
                  onPress={handleSubmitJobFee}
                  loading={submittingPayment}
                  disabled={submittingPayment || payStatus === 'pending'}
                />
              </View>
            </>
          )}

          <TouchableOpacity
            onPress={() => {
              setCreatingNew(true);
              setActiveJob(null);
              setPendingDraft(null);
              setViewMode('new');
            }}
            style={{ alignItems: 'center', paddingVertical: 14 }}
          >
            <Text style={{ color: Colors.blue, fontWeight: Typography.bold, fontSize: Typography.sm }}>
              {isDraftPayment ? 'Edit Request Form' : '+ Post Another Job Request'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              setActiveJob(null);
              setPendingDraft(null);
              setViewMode('my_requests');
              loadMyRequests();
            }}
            style={{ alignItems: 'center', paddingBottom: 20 }}
          >
            <Text style={{ color: Colors.textSecondary, fontWeight: Typography.semibold, fontSize: Typography.sm }}>
              View My Requests &amp; Applicants ({myRequests.length})
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={Colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {targetTutor ? `Request ${targetTutor.user?.full_name || 'Tutor'}` : 'Hire a Tutor'}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Top View Switcher */}
      <View style={styles.topTabRow}>
        <TouchableOpacity
          style={[styles.topTabBtn, viewMode === 'new' && styles.topTabBtnActive]}
          onPress={() => setViewMode('new')}
        >
          <Text style={[styles.topTabText, viewMode === 'new' && styles.topTabTextActive]}>
            New Request
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.topTabBtn, viewMode === 'my_requests' && styles.topTabBtnActive]}
          onPress={() => {
            setViewMode('my_requests');
            loadMyRequests();
          }}
        >
          <Text style={[styles.topTabText, viewMode === 'my_requests' && styles.topTabTextActive]}>
            My Requests ({myRequests.length})
          </Text>
        </TouchableOpacity>
      </View>

      {viewMode === 'my_requests' ? (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={loadingMyRequests} onRefresh={() => loadMyRequests()} />}
        >
          {loadingMyRequests && myRequests.length === 0 ? (
            <View style={{ paddingVertical: 40, alignItems: 'center' }}>
              <ActivityIndicator size="large" color={Colors.blue} />
            </View>
          ) : myRequests.length === 0 ? (
            <View style={[styles.card, { alignItems: 'center', paddingVertical: 32 }]}>
              <Ionicons name="briefcase-outline" size={38} color={Colors.textSecondary} />
              <Text style={[styles.headerTitle, { fontSize: Typography.lg, marginTop: 10 }]}>No Tutor Requests Yet</Text>
              <Text style={[styles.helperText, { textAlign: 'center', fontStyle: 'normal', marginTop: 6, marginBottom: 16 }]}>
                Submit a request to find verified tutors, shortlist applicants, and chat directly.
              </Text>
              <Button title="Create New Request" onPress={() => setViewMode('new')} />
            </View>
          ) : (
            myRequests.map((reqJob) => {
              const appCount = reqJob.applications_count || 0;
              const isPaid = reqJob.payment_status === 'paid';
              const isOpen = reqJob.status === 'open';
              const isPaused = reqJob.status === 'paused';
              const isClosed = reqJob.status === 'hired' || reqJob.status === 'closed';
              return (
                <View key={reqJob.id} style={styles.card}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.text }}>
                        Grade {reqJob.grade} · {reqJob.place}
                      </Text>
                      <Text style={{ fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 2 }}>
                        {reqJob.hourly_rate ? `${reqJob.hourly_rate} ETB/hr` : 'Negotiable'} · {reqJob.mode || 'Hybrid'}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: isOpen ? '#DCFCE7' : isPaused ? '#FEF3C7' : isClosed ? '#E2E8F0' : '#DBEAFE' }]}>
                      <Text style={{ fontSize: 11, fontWeight: Typography.bold, color: isOpen ? '#166534' : isPaused ? '#92400E' : isClosed ? '#334155' : '#1E40AF' }}>
                        {reqJob.status.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  {reqJob.subjects && reqJob.subjects.length > 0 && (
                    <Text style={{ fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 6 }} numberOfLines={2}>
                      Subjects: {reqJob.subjects.join(', ')}
                    </Text>
                  )}

                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                    {!isPaid && reqJob.status === 'submitted' ? (
                      <TouchableOpacity
                        style={[styles.reqActionBtn, { backgroundColor: Colors.blue }]}
                        onPress={() => setActiveJob(reqJob)}
                      >
                        <Ionicons name="card-outline" size={14} color={Colors.white} />
                        <Text style={{ color: Colors.white, fontSize: 12, fontWeight: Typography.bold }}>Complete 999 ETB Payment</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={[styles.reqActionBtn, { backgroundColor: Colors.blue }]}
                        onPress={() => openApplicantsModal(reqJob)}
                      >
                        <Ionicons name="people-outline" size={14} color={Colors.white} />
                        <Text style={{ color: Colors.white, fontSize: 12, fontWeight: Typography.bold }}>
                          Review Applicants ({appCount})
                        </Text>
                      </TouchableOpacity>
                    )}

                    {(isOpen || isPaused) && (
                      <TouchableOpacity
                        style={[styles.reqActionBtn, { backgroundColor: '#FEF3C7' }]}
                        disabled={togglingJobId === reqJob.id}
                        onPress={() => handleToggleJobStatus(reqJob, isPaused ? 'open' : 'paused')}
                      >
                        <Text style={{ color: '#92400E', fontSize: 12, fontWeight: Typography.bold }}>
                          {isPaused ? 'Re-open' : 'Pause'}
                        </Text>
                      </TouchableOpacity>
                    )}

                    {isPaid && !isClosed && (
                      <TouchableOpacity
                        style={[styles.reqActionBtn, { backgroundColor: '#FEE2E2' }]}
                        disabled={togglingJobId === reqJob.id}
                        onPress={() => handleToggleJobStatus(reqJob, 'closed')}
                      >
                        <Text style={{ color: '#991B1B', fontSize: 12, fontWeight: Typography.bold }}>Close</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      ) : (
        <KeyboardAwareScreen contentContainerStyle={styles.content}>
          {/* Educator / Tutor Redirection Notice */}
          <TouchableOpacity
            style={styles.tutorNotice}
            onPress={() => router.replace('/apply-job' as any)}
            activeOpacity={0.88}
          >
            <View style={styles.tutorNoticeIcon}>
              <Ionicons name="school" size={20} color="#059669" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.tutorNoticeTitle}>Are you a Tutor looking to teach?</Text>
              <Text style={styles.tutorNoticeSub}>
                This form is strictly for parents &amp; students hiring a tutor. Tutors should apply through our educator portal.
              </Text>
              <View style={styles.tutorNoticeLinkRow}>
                <Text style={styles.tutorNoticeLink}>Apply to Teach Here</Text>
                <Ionicons name="arrow-forward" size={13} color="#059669" />
              </View>
            </View>
          </TouchableOpacity>

          {targetTutor ? (
            <View style={styles.directCard}>
              <Ionicons name="person-circle" size={36} color={Colors.blue} />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={styles.directTitle}>Direct Request to {targetTutor.user?.full_name}</Text>
                <Text style={styles.directSub}>{targetTutor.user?.email} · {targetTutor.hourly_rate} ETB/hr</Text>
              </View>
            </View>
          ) : (
            <View style={styles.bannerCard}>
              <Ionicons name="sparkles" size={24} color={Colors.gold} />
              <View style={{ flex: 1, marginLeft: Spacing.sm }}>
                <Text style={styles.bannerHeader}>Parent &amp; Student Request Form ({JOB_POST_APPROVAL_FEE_ETB} ETB Approval Fee)</Text>
                <Text style={styles.bannerText}>
                  Submit your student&apos;s details below, then pay the one-time {JOB_POST_APPROVAL_FEE_ETB} ETB verification fee (Telebirr + Telegram {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}) for approval &amp; tutor matching.
                </Text>
              </View>
            </View>
          )}

          {/* Contact Details */}
          <Text style={styles.sectionHeader}>1. Parent / Student Contact</Text>
          <View style={styles.card}>
            <Text style={styles.label}>Phone Number (For Parent Verification Call) *</Text>
            <TextInput
              style={styles.input}
              placeholder="0911223344"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholderTextColor={Colors.textSecondary}
            />

            <Text style={[styles.label, { marginTop: 12 }]}>Parent / Student Full Name</Text>
            <TextInput
              style={styles.input}
              placeholder="E.g. Abebech Tadesse"
              value={requesterName}
              onChangeText={setRequesterName}
              placeholderTextColor={Colors.textSecondary}
            />
          </View>

          {/* Location & Grade */}
          <Text style={styles.sectionHeader}>2. Place &amp; Student Grade Level</Text>
          <View style={styles.card}>
            <Text style={styles.label}>Tutoring Location / Neighborhood *</Text>
            <TextInput
              style={styles.input}
              placeholder="E.g., Kality Maremiya/Gebriel, Bole, CMC, or Online"
              value={place}
              onChangeText={setPlace}
              placeholderTextColor={Colors.textSecondary}
            />

            <Text style={[styles.label, { marginTop: 12 }]}>Student's Current Grade Level *</Text>
            <TextInput
              style={styles.input}
              placeholder="E.g., Grade 9, Grade 11 Prep, University Freshman"
              value={grade}
              onChangeText={setGrade}
              placeholderTextColor={Colors.textSecondary}
            />
            <Text style={styles.helperText}>Enter the grade level of the student who needs tutoring.</Text>

            <Text style={[styles.label, { marginTop: 12 }]}>Delivery Mode</Text>
            <View style={styles.modeRow}>
              {(['Hybrid', 'In-person', 'Online'] as const).map(m => (
                <TouchableOpacity
                  key={m}
                  style={[styles.modeBtn, mode === m && styles.modeBtnActive]}
                  onPress={() => setMode(m)}
                >
                  <Text style={[styles.modeBtnText, mode === m && styles.modeBtnTextActive]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={[styles.label, { marginTop: 12 }]}>Preferred Tutor Gender</Text>
            <View style={styles.modeRow}>
              {([
                { id: 'both', label: 'No Preference' },
                { id: 'female', label: 'Female Preferred' },
                { id: 'male', label: 'Male Preferred' },
              ] as const).map(g => (
                <TouchableOpacity
                  key={g.id}
                  style={[styles.modeBtn, genderPreference === g.id && styles.modeBtnActive]}
                  onPress={() => setGenderPreference(g.id)}
                >
                  <Text style={[styles.modeBtnText, genderPreference === g.id && styles.modeBtnTextActive]}>{g.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Schedule & Rate */}
          <Text style={styles.sectionHeader}>3. Schedule &amp; Budget</Text>
          <View style={styles.card}>
            <Text style={styles.label}>
              Days of Week Student is Available {selectedDays.length > 0 && `(${selectedDays.length} days/week)`}
            </Text>
            <View style={styles.daysRow}>
              {DAYS_LIST.map(d => {
                const isSelected = selectedDays.includes(d);
                return (
                  <TouchableOpacity
                    key={d}
                    style={[styles.dayBtn, isSelected && styles.dayBtnActive]}
                    onPress={() => toggleDay(d)}
                  >
                    <Text style={[styles.dayBtnText, isSelected && styles.dayBtnTextActive]}>{d}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={[styles.row, { marginTop: 14 }]}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.label}>Hours / Day</Text>
                <TextInput
                  style={styles.input}
                  value={sessionHours}
                  onChangeText={setSessionHours}
                  keyboardType="numeric"
                  placeholderTextColor={Colors.textSecondary}
                />
              </View>
              <View style={{ flex: 1, marginLeft: 8 }}>
                <Text style={styles.label}>Start Time</Text>
                <TextInput
                  style={styles.input}
                  placeholder="4 LT or 10:00 AM"
                  value={startTime}
                  onChangeText={setStartTime}
                  placeholderTextColor={Colors.textSecondary}
                />
              </View>
            </View>

            <View style={{ marginTop: 12 }}>
              <Text style={styles.label}>Your Hourly Budget for Tutor (ETB/hr) *</Text>
              <TextInput
                style={styles.input}
                value={hourlyRate}
                onChangeText={setHourlyRate}
                keyboardType="numeric"
                placeholder="E.g., 500"
                placeholderTextColor={Colors.textSecondary}
              />
              <Text style={styles.helperText}>How much are you willing to pay per tutoring hour?</Text>
            </View>
          </View>

          {/* Subjects */}
          <Text style={styles.sectionHeader}>4. Subjects Student Needs Help In *</Text>
          <View style={styles.card}>
            {/* Custom Subject Write-in */}
            <View style={styles.customSubRow}>
              <TextInput
                style={[styles.input, { flex: 1, marginRight: 8 }]}
                placeholder="Write custom subject (e.g. Calculus 2)..."
                value={customSubject}
                onChangeText={setCustomSubject}
                onSubmitEditing={handleAddCustomSubject}
                placeholderTextColor={Colors.textSecondary}
              />
              <TouchableOpacity style={styles.addBtn} onPress={handleAddCustomSubject}>
                <Ionicons name="add" size={18} color={Colors.white} />
                <Text style={styles.addBtnText}>Add</Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.pillContainer, { marginTop: 10 }]}>
              {/* Selected / Custom Subjects */}
              {selectedSubjects.map(sName => (
                <TouchableOpacity
                  key={sName}
                  style={[styles.pill, styles.pillActive, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                  onPress={() => toggleSubject(sName)}
                >
                  <Text style={[styles.pillText, styles.pillTextActive]}>{sName}</Text>
                  <Ionicons name="close" size={13} color={Colors.white} />
                </TouchableOpacity>
              ))}

              {/* Unselected Default Subjects */}
              {DEFAULT_SUBJECTS.filter(s => !selectedSubjects.includes(s)).map(sName => (
                <TouchableOpacity
                  key={sName}
                  style={styles.pill}
                  onPress={() => toggleSubject(sName)}
                >
                  <Text style={styles.pillText}>+ {sName}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Additional Notes */}
          <Text style={styles.sectionHeader}>5. Additional Notes</Text>
          <View style={styles.card}>
            <TextInput
              style={[styles.input, { height: 80, textAlignVertical: 'top' }]}
              placeholder="Any specific focus topics, student preferences, or details..."
              value={notes}
              onChangeText={setNotes}
              multiline
              placeholderTextColor={Colors.textSecondary}
            />
          </View>

          {/* Submit Button */}
          <Button
            title={loading ? 'Submitting Request...' : `Continue to ${JOB_POST_APPROVAL_FEE_ETB} ETB Payment`}
            onPress={handleSubmit}
            disabled={loading}
            style={{ marginTop: Spacing.xl, marginBottom: Spacing['3xl'] }}
          />
        </KeyboardAwareScreen>
      )}

      {/* Applicants & Discussion Modal */}
      <Modal
        visible={!!selectedRequestForModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setSelectedRequestForModal(null)}
      >
        <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setSelectedRequestForModal(null)} style={styles.backBtn}>
              <Ionicons name="close" size={24} color={Colors.text} />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { fontSize: Typography.lg }]} numberOfLines={1}>
              {selectedRequestForModal ? `Grade ${selectedRequestForModal.grade} Applicants` : 'Applicants'}
            </Text>
            <View style={{ width: 40 }} />
          </View>

          {loadingApplicants ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator size="large" color={Colors.blue} />
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.content}>
              {applicants.length === 0 ? (
                <View style={[styles.card, { alignItems: 'center', paddingVertical: 36 }]}>
                  <Ionicons name="people-outline" size={38} color={Colors.textSecondary} />
                  <Text style={{ fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.text, marginTop: 10 }}>
                    No Applicants Yet
                  </Text>
                  <Text style={{ fontSize: Typography.xs, color: Colors.textSecondary, textAlign: 'center', marginTop: 4 }}>
                    Verified tutors who match your request will appear here once they apply.
                  </Text>
                </View>
              ) : (
                applicants.map((app) => {
                  const meta = getApplicationStatusMeta(app.status);
                  const isActing = actingAppId === app.id;
                  const canDecide =
                    selectedRequestForModal &&
                    (selectedRequestForModal.status === 'open' || selectedRequestForModal.status === 'paused') &&
                    app.status !== 'hired' &&
                    app.status !== 'rejected';
                  return (
                    <View key={app.id} style={styles.card}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <Avatar
                          initials={(app.full_name || 'T').split(' ').filter(Boolean).map(p => p[0]).join('').slice(0, 2).toUpperCase()}
                          imageUri={app.avatar_url || undefined}
                          size={42}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.text }}>
                            {app.full_name}
                          </Text>
                          <Text style={{ fontSize: 12, color: Colors.textSecondary }}>
                            {app.university_name || 'Verified Educator'}
                            {app.cgpa ? ` · CGPA ${app.cgpa}` : ''}
                            {app.proposed_hourly_rate ? ` · ${app.proposed_hourly_rate} ETB/hr` : ''}
                          </Text>
                        </View>
                        <View style={[styles.statusBadge, { backgroundColor: '#EFF6FF' }]}>
                          <Text style={{ fontSize: 11, fontWeight: Typography.bold, color: Colors.blue }}>
                            {meta.label}
                          </Text>
                        </View>
                      </View>

                      {app.cover_letter ? (
                        <View style={{ backgroundColor: '#F8FAFC', borderRadius: Radius.md, padding: 10, marginTop: 10 }}>
                          <Text style={{ fontSize: 12, color: Colors.text, lineHeight: 18 }}>
                            &ldquo;{app.cover_letter}&rdquo;
                          </Text>
                        </View>
                      ) : null}

                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                        {app.phone_number ? (
                          <TouchableOpacity
                            style={[styles.reqActionBtn, { backgroundColor: '#EFF6FF' }]}
                            onPress={() => Linking.openURL(`tel:${app.phone_number}`)}
                          >
                            <Ionicons name="call-outline" size={14} color={Colors.blue} />
                            <Text style={{ color: Colors.blue, fontSize: 12, fontWeight: Typography.bold }}>Call</Text>
                          </TouchableOpacity>
                        ) : null}

                        <TouchableOpacity
                          style={[styles.reqActionBtn, { backgroundColor: '#E0E7FF' }]}
                          disabled={isActing}
                          onPress={() => handleOpenDiscussion(app)}
                        >
                          <Ionicons name="chatbubble-ellipses-outline" size={14} color="#3730A3" />
                          <Text style={{ color: '#3730A3', fontSize: 12, fontWeight: Typography.bold }}>
                            {app.conversation_id ? 'Open Discussion' : 'Shortlist & Chat'}
                          </Text>
                        </TouchableOpacity>

                        {canDecide && (
                          <>
                            <TouchableOpacity
                              style={[styles.reqActionBtn, { backgroundColor: '#DCFCE7' }]}
                              disabled={isActing}
                              onPress={() => handleHireApplicant(app)}
                            >
                              <Ionicons name="checkmark-circle-outline" size={14} color="#166534" />
                              <Text style={{ color: '#166534', fontSize: 12, fontWeight: Typography.bold }}>Hire</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[styles.reqActionBtn, { backgroundColor: '#FEE2E2' }]}
                              disabled={isActing}
                              onPress={() => handleDeclineApplicant(app)}
                            >
                              <Text style={{ color: '#991B1B', fontSize: 12, fontWeight: Typography.bold }}>Decline</Text>
                            </TouchableOpacity>
                          </>
                        )}
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.white,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: Radius.md,
    backgroundColor: Colors.grayLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: Typography.xl,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  content: {
    padding: Spacing.lg,
  },
  tutorNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    padding: Spacing.md,
    borderRadius: Radius.lg,
    marginBottom: Spacing.md,
    borderWidth: 1.5,
    borderColor: '#A7F3D0',
    gap: Spacing.sm,
  },
  tutorNoticeIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#D1FAE5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tutorNoticeTitle: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: '#065F46',
  },
  tutorNoticeSub: {
    fontSize: 11,
    color: '#047857',
    marginTop: 2,
    lineHeight: 16,
  },
  tutorNoticeLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 5,
    gap: 4,
  },
  tutorNoticeLink: {
    fontSize: 12,
    fontWeight: Typography.bold,
    color: '#059669',
    textDecorationLine: 'underline',
  },
  bannerCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: Colors.blueLight,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    marginBottom: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.blue,
  },
  bannerHeader: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.text,
    marginBottom: 2,
  },
  bannerText: {
    fontSize: Typography.xs,
    color: Colors.text,
    lineHeight: 18,
  },
  helperText: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 4,
    fontStyle: 'italic',
  },
  directCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.goldLight,
    padding: Spacing.md,
    borderRadius: Radius.lg,
    marginBottom: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.gold,
  },
  directTitle: {
    fontSize: Typography.md,
    fontWeight: Typography.bold,
    color: Colors.goldDark,
  },
  directSub: {
    fontSize: Typography.sm,
    color: Colors.goldDark,
    marginTop: 2,
  },
  sectionHeader: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: Spacing.xs,
    marginTop: Spacing.sm,
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: Spacing.md,
  },
  label: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: Colors.text,
    marginBottom: Spacing.xs,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    fontSize: Typography.base,
    color: Colors.text,
    backgroundColor: Colors.grayLight,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modeRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    backgroundColor: Colors.grayLight,
  },
  modeBtnActive: {
    backgroundColor: Colors.blue,
    borderColor: Colors.blue,
  },
  modeBtnText: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: Colors.textSecondary,
  },
  modeBtnTextActive: {
    color: Colors.white,
  },
  daysRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginTop: 4,
  },
  dayBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.grayLight,
  },
  dayBtnActive: {
    backgroundColor: Colors.green,
    borderColor: Colors.green,
  },
  dayBtnText: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: Colors.textSecondary,
  },
  dayBtnTextActive: {
    color: Colors.white,
  },
  customSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.blue,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderRadius: Radius.md,
  },
  addBtnText: {
    color: Colors.white,
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    marginLeft: 2,
  },
  pillContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  pill: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.grayLight,
  },
  pillActive: {
    backgroundColor: Colors.blue,
    borderColor: Colors.blue,
  },
  pillText: {
    fontSize: Typography.sm,
    color: Colors.textSecondary,
    fontWeight: Typography.semibold,
  },
  pillTextActive: {
    color: Colors.white,
  },
  statusCard: {
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    marginBottom: Spacing.md,
  },
  statusTitle: {
    fontSize: Typography.base,
    fontWeight: Typography.bold,
    marginBottom: 4,
  },
  statusBody: {
    fontSize: Typography.xs,
    lineHeight: 18,
  },
  accountBox: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginTop: 8,
  },
  accountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  accountLabel: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: '#065F46',
  },
  copyLink: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: '#065F46',
    textDecorationLine: 'underline',
  },
  accountNum: {
    fontSize: Typography.md,
    fontWeight: Typography.bold,
    color: Colors.text,
    marginTop: 2,
  },
  telegramBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#0284C7',
    borderRadius: Radius.md,
    paddingVertical: 11,
    marginTop: 12,
  },
  telegramBtnText: {
    color: Colors.white,
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
  },
  uploadBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#93C5FD',
    borderRadius: Radius.md,
    paddingVertical: 12,
    marginTop: 10,
    marginBottom: 12,
    backgroundColor: '#F8FAFC',
  },
  uploadText: {
    fontSize: Typography.xs,
    color: Colors.blue,
    fontWeight: Typography.semibold,
  },
  topTabRow: {
    flexDirection: 'row',
    backgroundColor: Colors.white,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  topTabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: Radius.md,
    alignItems: 'center',
    backgroundColor: Colors.grayLight,
  },
  topTabBtnActive: {
    backgroundColor: Colors.blue,
  },
  topTabText: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: Colors.textSecondary,
  },
  topTabTextActive: {
    color: Colors.white,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  reqActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: Radius.md,
  },
});

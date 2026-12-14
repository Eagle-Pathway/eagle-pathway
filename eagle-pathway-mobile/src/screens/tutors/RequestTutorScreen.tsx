import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  TextInput, ScrollView, Linking
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { JOB_POST_APPROVAL_FEE_ETB, EAGLE_OFFICIAL_PAYMENT_CHANNELS } from '@eagle-pathway/shared';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { Button } from '@/components/common';
import { KeyboardAwareScreen } from '@/components/KeyboardAwareScreen';
import { toast } from '@/utils/toast';
import { showError } from '@/utils/errorHandler';
import { useAuthStore } from '@/store/authStore';
import { supabase } from '@/services/supabase';
import { tutorsService } from '@/services/tutors';
import { paymentsService } from '@/services/payments';
import { Tutor } from '@/types';

interface ActiveMobileJobRequest {
  id: string;
  grade: string;
  place: string;
  requester_phone?: string | null;
  status: string;
  payment_status?: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';
}

const DEFAULT_SUBJECTS = [
  'All Subjects', 'Math', 'Physics', 'Chemistry', 'Biology', 'English', 'Amharic',
  'History', 'Geography', 'Civics', 'Economics', 'Business', 'ICT/Computer',
  'SAT', 'IELTS', 'TOEFL', 'French', 'Arabic', 'Chinese',
  'Music', 'Art', 'Physical Education', 'General Tutoring'
];

const DAYS_LIST = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function RequestTutorScreen() {
  const { tutorId } = useLocalSearchParams<{ tutorId?: string }>();
  const { user } = useAuthStore();
  const [targetTutor, setTargetTutor] = useState<Tutor | null>(null);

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
  const [creatingNew, setCreatingNew] = useState(false);
  const [payMethod, setPayMethod] = useState<'telebirr' | 'cbe'>('telebirr');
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
        query = query.in('status', ['submitted', 'verified']).order('created_at', { ascending: false }).limit(1);
      }
      const { data } = await query.maybeSingle();
      if (data && (!creatingNew || targetJobId)) {
        setActiveJob(data as ActiveMobileJobRequest);
      }
    } finally {
      setRefreshingJob(false);
    }
  }, [user?.id, creatingNew]);

  useEffect(() => {
    if (user?.id && !activeJob && !creatingNew && !tutorId) {
      loadLatestJobRequest();
    }
  }, [user?.id, activeJob, creatingNew, tutorId, loadLatestJobRequest]);

  useEffect(() => {
    if (!activeJob?.id) return;
    const channel = supabase
      .channel(`mobile-job-payment-${activeJob.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tutor_job_posts', filter: `id=eq.${activeJob.id}` },
        () => {
          loadLatestJobRequest(activeJob.id);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payments', filter: `reference_id=eq.${activeJob.id}` },
        () => {
          loadLatestJobRequest(activeJob.id);
        }
      )
      .subscribe();

    return () => {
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

    setLoading(true);
    try {
      const daysCount = selectedDays.length > 0 ? selectedDays.length : 3;
      const combinedNotes = selectedDays.length > 0
        ? (notes ? `${notes} | Preferred Days: ${selectedDays.join(', ')}` : `Preferred Days: ${selectedDays.join(', ')}`)
        : notes.trim() || null;

      const { data: createdJob, error } = await supabase
        .from('tutor_job_posts')
        .insert({
          posted_by: user?.id,
          requester_name: requesterName.trim() || user?.full_name || 'Parent',
          requester_phone: phone.trim(),
          place: place.trim(),
          grade: grade.trim(),
          mode,
          subjects: selectedSubjects,
          session_hours: parseFloat(sessionHours) || 2,
          days_per_week: daysCount,
          start_time: startTime.trim() || '4 LT',
          hourly_rate: parseFloat(hourlyRate) || 500,
          gender_preference: genderPreference,
          tutor_id: targetTutor?.id || null,
          notes: combinedNotes,
          status: 'submitted',
          payment_status: 'unpaid',
          posting_fee_amount: JOB_POST_APPROVAL_FEE_ETB,
        })
        .select('id, grade, place, requester_phone, status, payment_status')
        .single();

      if (error) throw error;

      setCreatingNew(false);
      setActiveJob(createdJob as ActiveMobileJobRequest);
      toast.info(
        'Step 2: Approval Fee Required',
        `Complete the ${JOB_POST_APPROVAL_FEE_ETB} ETB payment and send screenshot to @eagle_tutorials_services for approval.`
      );
    } catch (err: any) {
      showError(err, 'Request Submission Failed');
    } finally {
      setLoading(false);
    }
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
    if (!user?.id || !activeJob || submittingPayment) return;
    const payStatus = activeJob.payment_status || 'unpaid';
    if (payStatus === 'paid') {
      toast.success('Already Verified', `Your ${JOB_POST_APPROVAL_FEE_ETB} ETB fee is already verified.`);
      return;
    }
    if (payStatus === 'pending') {
      toast.info('Verification Pending', 'Send your screenshot on Telegram (@eagle_tutorials_services) for fastest approval.');
      return;
    }

    const cleanRef = transactionRef.trim();
    if (!cleanRef && !receiptFile) {
      toast.warning('Details Required', 'Enter your Telebirr/CBE transaction reference or attach your screenshot.');
      return;
    }

    setSubmittingPayment(true);
    try {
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

  if (activeJob) {
    const payStatus = activeJob.payment_status || 'unpaid';
    const isApprovedLive = activeJob.status === 'open';
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={Colors.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Job Approval Fee ({JOB_POST_APPROVAL_FEE_ETB} ETB)</Text>
          <TouchableOpacity onPress={() => loadLatestJobRequest(activeJob.id)} disabled={refreshingJob} style={styles.backBtn}>
            <Ionicons name="refresh" size={20} color={Colors.blue} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {isApprovedLive && payStatus === 'paid' ? (
            <View style={[styles.statusCard, { backgroundColor: '#ECFDF5', borderColor: '#6EE7B7' }]}>
              <Text style={[styles.statusTitle, { color: '#065F46' }]}>Approved &amp; Published! 🎉</Text>
              <Text style={[styles.statusBody, { color: '#047857' }]}>
                Your {JOB_POST_APPROVAL_FEE_ETB} ETB payment is verified and your Grade {activeJob.grade} request is now live for verified tutors.
              </Text>
              <Button title="Done" onPress={() => router.back()} style={{ marginTop: 12 }} />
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
                Receipt received for Request {activeJob.id.slice(0, 8)}. Message {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} on Telegram for fastest approval.
              </Text>
            </View>
          ) : (
            <View style={[styles.statusCard, { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}>
              <Text style={[styles.statusTitle, { color: '#1E3A8A' }]}>One-Time Fee: {JOB_POST_APPROVAL_FEE_ETB} ETB</Text>
              <Text style={[styles.statusBody, { color: '#1E40AF' }]}>
                Transfer {JOB_POST_APPROVAL_FEE_ETB} ETB via Telebirr or CBE below, then send your screenshot on Telegram ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}) or attach it below for job approval.
              </Text>
            </View>
          )}

          {payStatus !== 'paid' && (
            <>
              <View style={styles.card}>
                <Text style={styles.sectionHeader}>Official Payment Accounts</Text>
                <View style={styles.accountBox}>
                  <View style={styles.accountRow}>
                    <Text style={styles.accountLabel}>Telebirr ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.name})</Text>
                    <TouchableOpacity onPress={() => copyAccount('Telebirr number', EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber)}>
                      <Text style={styles.copyLink}>Copy</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.accountNum}>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber}</Text>
                </View>

                <View style={[styles.accountBox, { backgroundColor: '#F5F3FF', borderColor: '#DDD6FE' }]}>
                  <View style={styles.accountRow}>
                    <Text style={[styles.accountLabel, { color: '#5B21B6' }]}>CBE ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.name})</Text>
                    <TouchableOpacity onPress={() => copyAccount('CBE account', EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.accountNumber)}>
                      <Text style={[styles.copyLink, { color: '#5B21B6' }]}>Copy</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.accountNum}>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.accountNumber}</Text>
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
                <Text style={styles.label}>Submit Receipt In-App (Optional)</Text>
                <View style={[styles.modeRow, { marginBottom: 10 }]}>
                  <TouchableOpacity
                    style={[styles.modeBtn, payMethod === 'telebirr' && styles.modeBtnActive]}
                    onPress={() => setPayMethod('telebirr')}
                  >
                    <Text style={[styles.modeBtnText, payMethod === 'telebirr' && styles.modeBtnTextActive]}>Telebirr</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modeBtn, payMethod === 'cbe' && styles.modeBtnActive]}
                    onPress={() => setPayMethod('cbe')}
                  >
                    <Text style={[styles.modeBtnText, payMethod === 'cbe' && styles.modeBtnTextActive]}>CBE Bank</Text>
                  </TouchableOpacity>
                </View>

                <TextInput
                  style={styles.input}
                  value={transactionRef}
                  onChangeText={setTransactionRef}
                  placeholder={payMethod === 'telebirr' ? 'Ref ID (e.g. DHB2P3E7LW)' : 'Ref ID (e.g. FT26222VM9M4)'}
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
                  title={payStatus === 'pending' ? 'Verification Pending…' : `Submit ${JOB_POST_APPROVAL_FEE_ETB} ETB Payment`}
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
            }}
            style={{ alignItems: 'center', paddingVertical: 14 }}
          >
            <Text style={{ color: Colors.blue, fontWeight: Typography.bold, fontSize: Typography.sm }}>
              + Post Another Job Request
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
        <Text style={styles.headerTitle}>
          {targetTutor ? `Request ${targetTutor.user?.full_name || 'Tutor'}` : 'Hire a Tutor (Parents & Students)'}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAwareScreen>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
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
                  Submit your student&apos;s details below, then pay the one-time {JOB_POST_APPROVAL_FEE_ETB} ETB verification fee (Telebirr/CBE + Telegram {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}) for approval &amp; tutor matching.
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
                  style={[styles.pill, styles.pillActive]}
                  onPress={() => toggleSubject(sName)}
                >
                  <Text style={[styles.pillText, styles.pillTextActive]}>{sName} ✕</Text>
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
        </ScrollView>
      </KeyboardAwareScreen>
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
    padding: Spacing.xs,
  },
  headerTitle: {
    fontSize: Typography['2xl'],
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
});

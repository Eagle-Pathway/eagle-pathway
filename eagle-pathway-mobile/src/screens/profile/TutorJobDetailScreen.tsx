import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Share,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { Ionicons } from '@expo/vector-icons';
import { Button, Skeleton } from '@/components/common';
import { useTutorJobStore } from '@/store/tutorJobStore';
import { tutorJobsService } from '@/services/tutorJobs';
import { supabase } from '@/services/supabase';
import { useAuthStore } from '@/store/authStore';
import {
  TUTOR_LISTING_FEE_ETB,
  formatJobStartTime,
  getTutorJobShareUrl,
} from '@eagle-pathway/shared';

export function TutorJobDetailScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const { user } = useAuthStore();
  const { loadJobDetail, selectedJob, clearSelectedJob, loadTutorApplication, tutorApplication } = useTutorJobStore();
  const [tutorProfile, setTutorProfile] = useState<{ hourly_rate?: number | null; subjects?: string[] | null } | null>(null);
  const [hasApplied, setHasApplied] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    if (jobId) {
      loadJobDetail(jobId).finally(() => {
        if (isMounted) setLoading(false);
      });
    }
    return () => {
      isMounted = false;
      clearSelectedJob();
    };
  }, [jobId]);

  useEffect(() => {
    let isMounted = true;
    if (jobId && user) {
      tutorJobsService.hasApplied(jobId, user.id).then(hasApplied => {
        if (isMounted) setHasApplied(hasApplied);
      }).catch(console.error);
    }
    return () => { isMounted = false; };
  }, [jobId, user?.id]);

  useFocusEffect(
    useCallback(() => {
      if (user) {
        useAuthStore.getState().loadProfile().catch(console.error);
        loadTutorApplication(user.id);
        supabase
          .from('tutors')
          .select('hourly_rate, subjects, is_verified, listing_payment_status')
          .eq('user_id', user.id)
          .maybeSingle()
          .then(({ data }) => setTutorProfile(data));
      }
    }, [user?.id])
  );

  if (loading) return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      <View style={s.header}>
        <View style={s.backBtn}>
          <Skeleton width={24} height={24} borderRadius={12} />
        </View>
        <Skeleton width={120} height={28} borderRadius={6} />
        <View style={{ width: 40 }} />
      </View>
      <View style={{ padding: Spacing.lg }}>
        <Skeleton width="80%" height={36} borderRadius={8} style={{ marginBottom: 8 }} />
        <Skeleton width="40%" height={20} borderRadius={4} style={{ marginBottom: Spacing.lg }} />
        <View style={s.detailCard}>
          {[1, 2, 3, 4, 5, 6].map((i, index) => (
            <View key={i} style={[s.detailRow, index === 5 && { borderBottomWidth: 0 }]}>
              <Skeleton width={24} height={24} borderRadius={12} style={{ marginRight: 8 }} />
              <Skeleton width={80} height={20} borderRadius={4} />
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Skeleton width={100} height={20} borderRadius={4} />
              </View>
            </View>
          ))}
        </View>
      </View>
    </SafeAreaView>
  );
  if (!selectedJob) {
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()} style={s.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={24} color={Colors.text} />
          </TouchableOpacity>
          <Text style={s.headerTitle}>Job Not Found</Text>
          <View style={{ width: 40 }} />
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing['3xl'] }}>
          <Text style={{ fontSize: Typography.base, color: Colors.textSecondary }}>This job posting is no longer available.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const insets = useSafeAreaInsets();
  const job = selectedJob;
  const approval = tutorJobsService.getTutorApprovalStatus(user, tutorApplication, tutorProfile);
  const showApply = !hasApplied && job.status === 'open';

  const handleShareJob = async () => {
    const shareUrl = getTutorJobShareUrl(job.id);
    try {
      await Share.share({
        message: `Tutoring Opportunity: Grade ${job.grade} (${job.subjects?.join(', ') || 'All Subjects'}) in ${job.place} · ${job.hourly_rate} ETB/hr\nView & Apply: ${shareUrl}`,
        url: shareUrl,
      });
    } catch {
      // Cancelled or share unavailable
    }
  };

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={24} color={Colors.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Job Details</Text>
        <TouchableOpacity onPress={handleShareJob} style={s.backBtn} accessibilityRole="button" accessibilityLabel="Share job link">
          <Ionicons name="share-social-outline" size={22} color={Colors.blue} />
        </TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 140 }}>
        <Text style={s.title}>
          {job.poster_type === 'company' && job.vacancy_title
            ? job.vacancy_title
            : `Tutor at ${job.place}`}
        </Text>
        <Text style={s.subtitle}>
          {job.poster_type === 'company' && job.company?.company_name
            ? `${job.company.company_name} · ${job.grade}${job.positions_count && job.positions_count > 1 ? ` · ${job.positions_count} Seats` : ''}`
            : job.grade}
        </Text>

        <View style={s.detailCard}>
          <DetailRow icon={<Ionicons name="location-outline" size={17} color={Colors.blue} />} label="Place" value={job.place} />
          <DetailRow icon={<Ionicons name="school-outline" size={17} color={Colors.blue} />} label="Grade" value={job.grade} />
          <DetailRow icon={<Ionicons name="book-outline" size={17} color={Colors.blue} />} label="Subjects" value={job.subjects?.join(', ')} />
          <DetailRow icon={<Ionicons name="time-outline" size={17} color={Colors.blue} />} label="Session" value={`${job.session_hours} hrs/day`} />
          <DetailRow icon={<Ionicons name="calendar-outline" size={17} color={Colors.blue} />} label="Days" value={`${job.days_per_week} days/week`} />
          <DetailRow icon={<Ionicons name="alarm-outline" size={17} color={Colors.blue} />} label="Start Time" value={formatJobStartTime(job.start_time)} />
          <DetailRow icon={<Ionicons name="cash-outline" size={17} color={Colors.goldDark} />} label="Hourly Rate" value={`${job.hourly_rate} ETB/hr`} highlight />
          <DetailRow 
            icon={<Ionicons name="people-outline" size={17} color="#7C3AED" />} 
            label="Eligibility" 
            value={job.gender_preference === 'female' ? 'Female tutors only' : job.gender_preference === 'male' ? 'Male tutors only' : 'All tutors can apply'} 
          />
        </View>

        {/* Notice Card for Non-Approved / Missing Fields / Payment Required Status */}
        {!approval.canApply && showApply && (
          <View style={[
            s.noticeCard,
            approval.status === 'missing_fields' && { backgroundColor: '#fff7ed', borderColor: Colors.orange },
            (approval.status === 'pending_approval' || approval.status === 'payment_pending' || approval.status === 'payment_required') && { backgroundColor: Colors.blueLight, borderColor: Colors.blue },
            (approval.status === 'rejected' || approval.status === 'payment_failed') && { backgroundColor: Colors.redLight, borderColor: Colors.red },
          ]}>
            <View style={s.noticeHeader}>
              <View style={s.noticeIconWrap}>
                {approval.status === 'missing_fields' ? (
                  <Ionicons name="document-text-outline" size={20} color={Colors.orange} />
                ) : approval.status === 'payment_required' || approval.status === 'payment_pending' ? (
                  <Ionicons name="shield-checkmark-outline" size={20} color={Colors.blue} />
                ) : approval.status === 'pending_approval' ? (
                  <Ionicons name="lock-closed-outline" size={20} color={Colors.blue} />
                ) : (
                  <Ionicons name="close-circle-outline" size={20} color={Colors.red} />
                )}
              </View>
              <Text style={[
                s.noticeTitle,
                approval.status === 'missing_fields' && { color: Colors.orange },
                (approval.status === 'pending_approval' || approval.status === 'payment_pending' || approval.status === 'payment_required') && { color: Colors.blue },
                (approval.status === 'rejected' || approval.status === 'payment_failed') && { color: Colors.red },
              ]}>
                {approval.status === 'missing_fields'
                  ? 'Complete Your Profile to Apply'
                  : approval.status === 'payment_required'
                  ? `Activate Listing (${TUTOR_LISTING_FEE_ETB} ETB) to Apply`
                  : approval.status === 'payment_pending'
                  ? `${TUTOR_LISTING_FEE_ETB} ETB Payment Pending Verification`
                  : approval.status === 'payment_failed'
                  ? 'Payment Failed — Retry Required'
                  : approval.status === 'pending_approval'
                  ? 'Application Under Admin Review'
                  : 'Account Not Approved'}
              </Text>
            </View>

            {approval.status === 'missing_fields' ? (
              <>
                <Text style={s.noticeSub}>
                  Fill in these required fields in your profile to unlock job applications:
                </Text>
                <View style={s.missingList}>
                  {approval.missingFields.map(field => (
                    <View key={field} style={s.missingBadge}>
                      <Text style={s.missingBadgeText}>• {field}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : (
              <Text style={s.noticeSub}>{approval.reason}</Text>
            )}
          </View>
        )}

        {hasApplied && (
          <View style={[s.infoBox, { backgroundColor: Colors.blueLight }]}>
            <Ionicons name="checkmark-circle-outline" size={20} color={Colors.blue} />
            <Text style={s.infoText}>You have already applied for this position.</Text>
          </View>
        )}

        {job.status === 'closed' && (
          <View style={[s.infoBox, { backgroundColor: Colors.grayLight }]}>
            <Ionicons name="lock-closed-outline" size={20} color={Colors.textSecondary} />
            <Text style={s.infoText}>This position is no longer accepting applications.</Text>
          </View>
        )}
      </ScrollView>

      {showApply && (
        <View style={[s.bottomBar, { paddingBottom: Math.max(insets.bottom, Spacing.lg) }]}>
          {approval.canApply ? (
            <Button
              title="Apply for This Job"
              onPress={() => router.push({ pathname: '/apply-job', params: { jobId: job.id } } as any)}
              variant="primary"
              size="lg"
              fullWidth
            />
          ) : approval.status === 'missing_fields' ? (
            <Button
              title="Complete Profile & Apply"
              onPress={() => router.push('/profile/edit')}
              variant="primary"
              size="lg"
              fullWidth
            />
          ) : approval.status === 'payment_required' || approval.status === 'payment_failed' ? (
            <Button
              title={`Pay ${TUTOR_LISTING_FEE_ETB} ETB & Activate Listing`}
              onPress={() => router.push('/tutor-activation')}
              variant="primary"
              size="lg"
              fullWidth
            />
          ) : approval.status === 'payment_pending' ? (
            <Button
              title={`Check ${TUTOR_LISTING_FEE_ETB} ETB Payment Status`}
              onPress={() => router.push('/tutor-activation')}
              variant="outline"
              size="lg"
              fullWidth
            />
          ) : approval.status === 'pending_approval' ? (
            <Button
              title="Under Admin Review"
              onPress={() => router.push('/my-applications' as any)}
              variant="outline"
              size="lg"
              fullWidth
              disabled
            />
          ) : (
            <Button
              title="Application Not Approved"
              onPress={() => router.push('/my-applications' as any)}
              variant="outline"
              size="lg"
              fullWidth
              disabled
            />
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

function DetailRow({ icon, label, value, highlight }: { icon: React.ReactNode; label: string; value: string; highlight?: boolean }) {
  return (
    <View style={s.detailRow}>
      <View style={s.detailIconBox}>{icon}</View>
      <Text style={s.detailLabel}>{label}</Text>
      <Text style={[s.detailValue, highlight && { color: Colors.gold, fontWeight: Typography.bold }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, backgroundColor: Colors.white, borderBottomWidth: 1, borderBottomColor: Colors.border },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: Typography['2xl'], color: Colors.blue },
  headerTitle: { fontSize: Typography['2xl'], fontWeight: Typography.bold, color: Colors.text },
  title: { fontSize: Typography['3xl'], fontWeight: Typography.bold, color: Colors.text, marginBottom: 4 },
  subtitle: { fontSize: Typography.md, color: Colors.textSecondary, marginBottom: Spacing.lg },
  detailCard: { backgroundColor: Colors.card, borderRadius: Radius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.border },
  detailRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: Colors.border },
  detailIconBox: { width: 28, alignItems: 'flex-start', justifyContent: 'center' },
  detailIcon: { fontSize: 16, width: 28 },
  detailLabel: { fontSize: Typography.base, color: Colors.textSecondary, width: 90 },
  detailValue: { fontSize: Typography.base, color: Colors.text, flex: 1, textAlign: 'right' },
  noticeCard: { marginTop: Spacing.lg, borderRadius: Radius.xl, padding: Spacing.lg, borderWidth: 1.5 },
  noticeHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  noticeIconWrap: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  noticeIcon: { fontSize: 20 },
  noticeTitle: { fontSize: Typography.base, fontWeight: Typography.bold },
  noticeSub: { fontSize: Typography.sm, color: Colors.textSecondary, lineHeight: 20 },
  missingList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  missingBadge: { backgroundColor: Colors.white, borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radius.md },
  missingBadgeText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: Colors.text },
  infoBox: { flexDirection: 'row', alignItems: 'center', borderRadius: Radius.lg, padding: Spacing.md, marginTop: Spacing.lg, gap: Spacing.sm },
  infoIcon: { fontSize: 18 },
  infoText: { fontSize: Typography.base, color: Colors.text, flex: 1 },
  bottomBar: { position: 'absolute', bottom: 0, left: 0, right: 0, padding: Spacing.lg, paddingBottom: 30, backgroundColor: Colors.white, borderTopWidth: 1, borderTopColor: Colors.border },
  hint: { fontSize: Typography.xs, color: Colors.textSecondary, textAlign: 'center', marginTop: Spacing.sm },
});

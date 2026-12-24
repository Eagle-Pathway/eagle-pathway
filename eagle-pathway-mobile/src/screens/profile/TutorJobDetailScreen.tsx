import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Share,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Colors, Typography, Spacing, Radius, Shadow, CommonStyles } from '@/utils/theme';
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
        <View style={s.headerIconBtn}>
          <Skeleton width={22} height={22} borderRadius={11} />
        </View>
        <Skeleton width={110} height={24} borderRadius={6} />
        <View style={s.headerIconBtn}>
          <Skeleton width={22} height={22} borderRadius={11} />
        </View>
      </View>
      <View style={{ padding: Spacing.lg, gap: Spacing.md }}>
        <View style={s.heroCard}>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: Spacing.md }}>
            <Skeleton width={76} height={24} borderRadius={12} />
            <Skeleton width={110} height={24} borderRadius={12} />
          </View>
          <Skeleton width="85%" height={28} borderRadius={8} style={{ marginBottom: 8 }} />
          <Skeleton width="55%" height={18} borderRadius={4} style={{ marginBottom: Spacing.md }} />
          <Skeleton width="75%" height={18} borderRadius={4} style={{ marginBottom: Spacing.lg }} />
          <Skeleton width="100%" height={64} borderRadius={Radius.lg} />
        </View>
        <View style={s.metricsGrid}>
          {[1, 2, 3, 4].map((i) => (
            <View key={i} style={s.metricTile}>
              <Skeleton width={28} height={28} borderRadius={8} style={{ marginBottom: 10 }} />
              <Skeleton width={60} height={12} borderRadius={4} style={{ marginBottom: 6 }} />
              <Skeleton width={90} height={18} borderRadius={4} />
            </View>
          ))}
        </View>
        <View style={s.sectionCard}>
          <Skeleton width={100} height={18} borderRadius={4} style={{ marginBottom: Spacing.md }} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Skeleton width={72} height={30} borderRadius={16} />
            <Skeleton width={88} height={30} borderRadius={16} />
            <Skeleton width={96} height={30} borderRadius={16} />
          </View>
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
  const weeklyHours = (job.session_hours || 0) * (job.days_per_week || 0);
  const weeklyEstimate = (job.hourly_rate || 0) * weeklyHours;
  const subjectsList = Array.isArray(job.subjects) ? job.subjects.filter(Boolean) : [];
  const modeLabel = job.mode
    ? job.mode === 'in_person'
      ? 'In-Person'
      : job.mode === 'online'
      ? 'Online'
      : job.mode === 'hybrid'
      ? 'Hybrid'
      : job.mode
    : null;
  const eligibilityLabel =
    job.gender_preference === 'female'
      ? 'Female Tutors Only'
      : job.gender_preference === 'male'
      ? 'Male Tutors Only'
      : 'All Tutors';
  const employmentLabel = job.employment_type
    ? job.employment_type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
    : null;

  const handleShareJob = async () => {
    const shareUrl = getTutorJobShareUrl(job.id);
    try {
      await Share.share({
        message: `Tutoring Opportunity: Grade ${job.grade} (${subjectsList.join(', ') || 'All Subjects'}) in ${job.place} · ${job.hourly_rate} ETB/hr\nView & Apply: ${shareUrl}`,
        url: shareUrl,
      });
    } catch {
      // Cancelled or share unavailable
    }
  };

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.headerIconBtn} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={Colors.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Job Details</Text>
        <TouchableOpacity onPress={handleShareJob} style={s.headerShareBtn} accessibilityRole="button" accessibilityLabel="Share job link">
          <Ionicons name="share-social-outline" size={20} color={Colors.blue} />
        </TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={s.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Hero Summary Card */}
        <View style={s.heroCard}>
          <View style={s.badgeRow}>
            <View style={[s.pill, job.status === 'open' ? s.pillOpen : s.pillClosed]}>
              <View style={[s.statusDot, { backgroundColor: job.status === 'open' ? Colors.green : Colors.textSecondary }]} />
              <Text style={[s.pillText, { color: job.status === 'open' ? Colors.green : Colors.textSecondary }]}>
                {job.status === 'open' ? 'Open Position' : 'Closed'}
              </Text>
            </View>

            {job.poster_type === 'company' && job.company?.company_name ? (
              <View style={[s.pill, s.pillCompany]}>
                <Ionicons name="business-outline" size={13} color={Colors.blue} />
                <Text style={[s.pillText, { color: Colors.blue }]} numberOfLines={1}>
                  {job.company.company_name}
                </Text>
                {job.company.is_verified && (
                  <Ionicons name="checkmark-circle" size={13} color={Colors.blue} />
                )}
              </View>
            ) : (
              <View style={[s.pill, s.pillNeutral]}>
                <Ionicons name="person-outline" size={13} color={Colors.textSecondary} />
                <Text style={[s.pillText, { color: Colors.textSecondary }]}>Parent Request</Text>
              </View>
            )}

            {modeLabel && (
              <View style={[s.pill, s.pillMode]}>
                <Ionicons
                  name={job.mode === 'online' ? 'videocam-outline' : 'location-outline'}
                  size={13}
                  color={Colors.blueDark}
                />
                <Text style={[s.pillText, { color: Colors.blueDark }]}>{modeLabel}</Text>
              </View>
            )}
          </View>

          <Text style={s.title}>
            {job.poster_type === 'company' && job.vacancy_title
              ? job.vacancy_title
              : `Tutor at ${job.place}`}
          </Text>

          <View style={s.metaRow}>
            <Ionicons name="school-outline" size={15} color={Colors.textSecondary} />
            <Text style={s.subtitle}>
              {job.grade}
              {job.positions_count && job.positions_count > 1 ? ` · ${job.positions_count} Seats` : ''}
            </Text>
          </View>

          <View style={s.locationStrip}>
            <View style={s.locationIconWrap}>
              <Ionicons name="location-outline" size={16} color={Colors.blue} />
            </View>
            <Text style={s.locationText}>{job.place}</Text>
          </View>

          <View style={s.rateBanner}>
            <View>
              <Text style={s.rateBannerLabel}>HOURLY COMPENSATION</Text>
              <View style={s.rateValueRow}>
                <Text style={s.rateValue}>{job.hourly_rate}</Text>
                <Text style={s.rateUnit}>ETB / hr</Text>
              </View>
            </View>
            {weeklyHours > 0 && (
              <View style={s.rateEstimateBox}>
                <Text style={s.rateEstimateTitle}>{weeklyHours} hrs / wk</Text>
                <Text style={s.rateEstimateSub}>
                  ~{weeklyEstimate.toLocaleString()} ETB / wk
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* 2x2 Schedule & Eligibility Grid */}
        <View style={s.metricsGrid}>
          <MetricTile
            icon="time-outline"
            iconColor={Colors.blue}
            iconBg={Colors.blueLight}
            label="Session"
            value={`${job.session_hours} hrs/day`}
          />
          <MetricTile
            icon="calendar-outline"
            iconColor={Colors.blue}
            iconBg={Colors.blueLight}
            label="Frequency"
            value={`${job.days_per_week} days/wk`}
          />
          <MetricTile
            icon="alarm-outline"
            iconColor={Colors.goldDark}
            iconBg={Colors.goldLight}
            label="Start Time"
            value={formatJobStartTime(job.start_time)}
          />
          <MetricTile
            icon="people-outline"
            iconColor="#6D28D9"
            iconBg="#F3E8FF"
            label="Eligibility"
            value={eligibilityLabel}
            subValue={employmentLabel || undefined}
          />
        </View>

        {/* Subjects Card */}
        <View style={s.sectionCard}>
          <View style={s.sectionHeader}>
            <View style={s.sectionTitleRow}>
              <View style={s.sectionIconBox}>
                <Ionicons name="book-outline" size={16} color={Colors.blue} />
              </View>
              <Text style={s.sectionTitle}>Subjects</Text>
            </View>
            <View style={s.countBadge}>
              <Text style={s.countBadgeText}>{subjectsList.length}</Text>
            </View>
          </View>
          {subjectsList.length > 0 ? (
            <View style={s.chipsWrap}>
              {subjectsList.map((subject, idx) => (
                <View key={`${subject}-${idx}`} style={s.subjectChip}>
                  <Text style={s.subjectChipText}>{subject}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={s.emptySubjectsText}>General Tutoring</Text>
          )}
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

function MetricTile({
  icon,
  iconColor,
  iconBg,
  label,
  value,
  subValue,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  iconColor: string;
  iconBg: string;
  label: string;
  value: string;
  subValue?: string;
}) {
  return (
    <View style={s.metricTile}>
      <View style={[s.metricIconBox, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={16} color={iconColor} />
      </View>
      <Text style={s.metricLabel}>{label}</Text>
      <Text style={s.metricValue} numberOfLines={2}>{value}</Text>
      {subValue ? <Text style={s.metricSubValue} numberOfLines={1}>{subValue}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.bg,
  },
  headerShareBtn: {
    width: 38,
    height: 38,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.blueLight,
  },
  headerTitle: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.text },
  scrollContent: { padding: Spacing.lg, paddingBottom: 130, gap: Spacing.md },
  heroCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius['2xl'],
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadow.sm,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: Spacing.md,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
  },
  pillOpen: { backgroundColor: Colors.greenLight },
  pillClosed: { backgroundColor: Colors.grayLight },
  pillCompany: { backgroundColor: Colors.blueLight },
  pillNeutral: { backgroundColor: Colors.bg },
  pillMode: { backgroundColor: '#E0EAFF' },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontSize: Typography.xs, fontWeight: Typography.semibold },
  title: {
    fontSize: Typography['3xl'],
    fontWeight: Typography.bold,
    color: Colors.text,
    lineHeight: 28,
    marginBottom: 6,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: Spacing.md,
  },
  subtitle: { fontSize: Typography.md, color: Colors.textSecondary, fontWeight: Typography.medium, flex: 1 },
  locationStrip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: Colors.bg,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    marginBottom: Spacing.md,
  },
  locationIconWrap: { marginTop: 1 },
  locationText: {
    flex: 1,
    fontSize: Typography.base,
    color: Colors.text,
    fontWeight: Typography.medium,
    lineHeight: 19,
  },
  rateBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.goldLight,
    borderRadius: Radius.xl,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    borderWidth: 1,
    borderColor: '#F3DFAA',
  },
  rateBannerLabel: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: Colors.goldDark,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  rateValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  rateValue: { fontSize: Typography['5xl'], fontWeight: Typography.bold, color: Colors.goldDark },
  rateUnit: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.goldDark },
  rateEstimateBox: {
    alignItems: 'flex-end',
    backgroundColor: Colors.white,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#F3DFAA',
  },
  rateEstimateTitle: { fontSize: Typography.sm, fontWeight: Typography.bold, color: Colors.text },
  rateEstimateSub: { fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 1 },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  metricTile: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: Colors.card,
    borderRadius: Radius.xl,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  metricIconBox: {
    width: 32,
    height: 32,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  metricLabel: {
    fontSize: Typography.xs,
    fontWeight: Typography.semibold,
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 3,
  },
  metricValue: {
    fontSize: Typography.md,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  metricSubValue: {
    fontSize: Typography.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  sectionCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
  },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionIconBox: {
    width: 28,
    height: 28,
    borderRadius: Radius.sm,
    backgroundColor: Colors.blueLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.text },
  countBadge: {
    backgroundColor: Colors.bg,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  countBadgeText: { fontSize: Typography.xs, fontWeight: Typography.bold, color: Colors.textSecondary },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  subjectChip: {
    backgroundColor: Colors.blueLight,
    borderRadius: Radius.full,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: '#D6E4FF',
  },
  subjectChipText: { fontSize: Typography.base, fontWeight: Typography.semibold, color: Colors.blue },
  emptySubjectsText: { fontSize: Typography.base, color: Colors.textSecondary },
  noticeCard: { borderRadius: Radius.xl, padding: Spacing.lg, borderWidth: 1.5 },
  noticeHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  noticeIconWrap: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  noticeTitle: { fontSize: Typography.base, fontWeight: Typography.bold, flex: 1 },
  noticeSub: { fontSize: Typography.sm, color: Colors.textSecondary, lineHeight: 20 },
  missingList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  missingBadge: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.md,
  },
  missingBadgeText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: Colors.text },
  infoBox: { flexDirection: 'row', alignItems: 'center', borderRadius: Radius.lg, padding: Spacing.md, gap: Spacing.sm },
  infoText: { fontSize: Typography.base, color: Colors.text, flex: 1 },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: Spacing.lg,
    paddingBottom: 30,
    backgroundColor: Colors.white,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    ...Shadow.md,
  },
});

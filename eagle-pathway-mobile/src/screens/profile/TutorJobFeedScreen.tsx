import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { formatDistanceToNow } from 'date-fns';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { EmptyState, Skeleton, ScaleBounce } from '@/components/common';
import { useAuthStore } from '@/store/authStore';
import { useTutorJobStore } from '@/store/tutorJobStore';
import { tutorJobsService } from '@/services/tutorJobs';
import { supabase } from '@/services/supabase';
import { getUserRole } from '@/utils/role';
import { isTutorListingActive, TUTOR_LISTING_FEE_ETB } from '@eagle-pathway/shared';
import { withTimeout } from '@/utils/asyncUtils';

function timeAgo(utc: string): string {
  try {
    return formatDistanceToNow(new Date(utc), { addSuffix: true });
  } catch { return ''; }
}

export function TutorJobFeedScreen() {
  const { user } = useAuthStore();
  const { jobs, loadingJobs, loadJobs, loadTutorApplication, tutorApplication } = useTutorJobStore();
  const [tutorProfile, setTutorProfile] = useState<{ hourly_rate?: number | null; subjects?: string[] | null; is_verified?: boolean | null; listing_payment_status?: string | null } | null>(null);
  const [appliedIds, setAppliedIds] = useState<Set<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'In-person' | 'Online' | 'Hybrid'>('all');
  const [filterGender, setFilterGender] = useState<'all' | 'female' | 'male'>('all');

  useEffect(() => { withTimeout(loadJobs(), 3500); }, []);

  useFocusEffect(
    useCallback(() => {
      if (user?.id) {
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

  useEffect(() => {
    if (user && jobs.length > 0) {
      const jobIds = jobs.map(j => j.id);
      supabase
        .from('tutor_job_applications')
        .select('job_post_id')
        .eq('applicant_id', user.id)
        .in('job_post_id', jobIds)
        .then(({ data, error }) => {
          if (error) {
            console.error(error);
            return;
          }
          setAppliedIds(new Set((data || []).map((row: { job_post_id: string }) => row.job_post_id)));
        });
    }
  }, [jobs, user?.id]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadJobs();
    setRefreshing(false);
  };

  const role = getUserRole(user);

  if (role !== 'tutor') {
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
        <View style={s.header}>
          <Text style={s.headerTitle}>Tutor Jobs</Text>
        </View>
        <EmptyState icon="lock-closed-outline" title="Tutor Only" subtitle="Only tutor accounts can view job postings." />
      </SafeAreaView>
    );
  }

  const openJobs = jobs.filter(j => j.status === 'open');
  const missingFields = tutorJobsService.getTutorProfileMissingFields(user, tutorApplication, tutorProfile);

  const filteredJobs = jobs.filter(job => {
    if (filterMode !== 'all') {
      if (job.mode && job.mode.toLowerCase() !== filterMode.toLowerCase()) return false;
    }
    if (filterGender !== 'all') {
      if (job.gender_preference && job.gender_preference !== filterGender && job.gender_preference !== 'both') return false;
    }
    return true;
  });

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      {/* Top Header Bar */}
      <View style={s.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <TouchableOpacity
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))}
            style={s.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={20} color={Colors.text} />
          </TouchableOpacity>
          <Text style={s.headerTitle}>Available Jobs</Text>
          <View style={s.openCountBadge}>
            <Text style={s.openCountText}>{openJobs.length} Open</Text>
          </View>
        </View>
        <TouchableOpacity 
          style={s.myAppsBtn}
          onPress={() => router.push('/my-applications' as any)}
          activeOpacity={0.8}
        >
          <Ionicons name="document-text-outline" size={14} color={Colors.blue} />
          <Text style={s.headerLink}>My Applications</Text>
        </TouchableOpacity>
      </View>

      {/* Filter Chips Bar */}
      <View style={s.filtersContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filtersScroll}>
          <TouchableOpacity
            style={[s.filterChip, filterMode === 'all' && s.filterChipActive]}
            onPress={() => setFilterMode('all')}
          >
            <Text style={[s.filterChipText, filterMode === 'all' && s.filterChipTextActive]}>All Modes</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.filterChip, filterMode === 'In-person' && s.filterChipActive]}
            onPress={() => setFilterMode('In-person')}
          >
            <Ionicons name="location-outline" size={12} color={filterMode === 'In-person' ? Colors.white : Colors.textSecondary} />
            <Text style={[s.filterChipText, filterMode === 'In-person' && s.filterChipTextActive]}>In-person</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.filterChip, filterMode === 'Online' && s.filterChipActive]}
            onPress={() => setFilterMode('Online')}
          >
            <Ionicons name="videocam-outline" size={12} color={filterMode === 'Online' ? Colors.white : Colors.textSecondary} />
            <Text style={[s.filterChipText, filterMode === 'Online' && s.filterChipTextActive]}>Online</Text>
          </TouchableOpacity>

          <View style={s.filterDivider} />

          <TouchableOpacity
            style={[s.filterChip, filterGender === 'all' && s.filterChipActive]}
            onPress={() => setFilterGender('all')}
          >
            <Text style={[s.filterChipText, filterGender === 'all' && s.filterChipTextActive]}>All Genders</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.filterChip, filterGender === 'female' && s.filterChipActive]}
            onPress={() => setFilterGender('female')}
          >
            <Ionicons name="female" size={12} color={filterGender === 'female' ? Colors.white : '#C026D3'} />
            <Text style={[s.filterChipText, filterGender === 'female' && s.filterChipTextActive]}>Female Only</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.filterChip, filterGender === 'male' && s.filterChipActive]}
            onPress={() => setFilterGender('male')}
          >
            <Ionicons name="male" size={12} color={filterGender === 'male' ? Colors.white : '#0284C7'} />
            <Text style={[s.filterChipText, filterGender === 'male' && s.filterChipTextActive]}>Male Only</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: Spacing.xl, paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.blue} />}
      >
        {missingFields.length > 0 && (
          <TouchableOpacity
            style={s.incompleteGateBanner}
            onPress={() => router.push('/profile/edit')}
            activeOpacity={0.9}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <Ionicons name="alert-circle" size={18} color="#B45309" />
              <Text style={s.incompleteGateTitle}>Complete Your Profile &amp; Rate Before Applying</Text>
            </View>
            <Text style={s.incompleteGateSub}>
              Missing required details: {missingFields.join(', ')}. Tap here to update your profile.
            </Text>
          </TouchableOpacity>
        )}
        {missingFields.length === 0 && !isTutorListingActive(tutorProfile) && (
          <TouchableOpacity
            style={[s.incompleteGateBanner, { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}
            onPress={() => router.push('/tutor-activation')}
            activeOpacity={0.9}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <Ionicons name="shield-checkmark" size={18} color={Colors.blue} />
              <Text style={[s.incompleteGateTitle, { color: '#1E3A8A' }]}>
                {tutorProfile?.listing_payment_status === 'pending'
                  ? `Listing Activation Pending (${TUTOR_LISTING_FEE_ETB} ETB)`
                  : `Activate Listing (${TUTOR_LISTING_FEE_ETB} ETB) to Apply`}
              </Text>
            </View>
            <Text style={[s.incompleteGateSub, { color: '#1E40AF' }]}>
              {tutorProfile?.listing_payment_status === 'pending'
                ? `Your ${TUTOR_LISTING_FEE_ETB} ETB payment is under review. Tap to check status or send receipt on Telegram (@eagle_tutorials_services).`
                : `Pay the one-time ${TUTOR_LISTING_FEE_ETB} ETB registration fee to unlock job proposals. Tap here to activate.`}
            </Text>
          </TouchableOpacity>
        )}
        {loadingJobs && jobs.length === 0 ? (
          <View style={{ gap: Spacing.md }}>
            {[1, 2, 3].map(i => (
              <View key={i} style={s.card}>
                <View style={s.cardTop}>
                  <View style={{ flex: 1 }}>
                    <Skeleton width={160} height={20} borderRadius={6} style={{ marginBottom: 6 }} />
                    <Skeleton width={100} height={14} borderRadius={4} />
                  </View>
                  <Skeleton width={80} height={24} borderRadius={8} />
                </View>
                <Skeleton width="90%" height={16} borderRadius={4} style={{ marginTop: 12, marginBottom: 12 }} />
                <View style={s.metaRow}>
                  <Skeleton width={70} height={20} borderRadius={6} />
                  <Skeleton width={70} height={20} borderRadius={6} />
                </View>
              </View>
            ))}
          </View>
        ) : filteredJobs.length === 0 ? (
          <EmptyState 
            icon="briefcase-outline" 
            title={jobs.length === 0 ? "No Open Jobs Right Now" : "No Matching Jobs"} 
            subtitle={jobs.length === 0 ? "New parent and student tutoring requests will appear here as soon as they are approved." : "Try clearing your filters to see other available tutoring jobs."} 
          />
        ) : (
          filteredJobs.map(job => {
            const hasApplied = appliedIds.has(job.id);
            const isClosed = (job.status as string) === 'closed' || (job.status as string) === 'hired';

            return (
              <ScaleBounce
                key={job.id}
                style={[s.card, isClosed && { opacity: 0.7 }]}
                onPress={() => router.push({ pathname: '/tutor-job-detail', params: { jobId: job.id } } as any)}
              >
                {/* Location & Rate Row */}
                <View style={s.cardTop}>
                  <View style={{ flex: 1, marginRight: Spacing.sm }}>
                      <View style={s.locationRow}>
                        <Ionicons name={job.poster_type === 'company' ? 'business-outline' : 'location-sharp'} size={15} color="#2563EB" />
                        <Text style={s.place} numberOfLines={1}>
                          {job.poster_type === 'company' && job.vacancy_title
                            ? job.vacancy_title
                            : job.place || 'Addis Ababa'}
                        </Text>
                      </View>
                      {job.poster_type === 'company' && job.company?.company_name && (
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#4338CA', marginTop: 2 }} numberOfLines={1}>
                          {job.company.company_name} · {job.place || 'Addis Ababa'}
                          {job.positions_count && job.positions_count > 1 ? ` · ${job.positions_count} positions` : ''}
                        </Text>
                      )}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                      <View style={s.gradePill}>
                        <Ionicons name="school-outline" size={12} color="#2563EB" />
                        <Text style={s.gradeText}>{job.grade || 'General'}</Text>
                      </View>
                      {job.gender_preference === 'female' && (
                        <View style={s.genderPillFemale}>
                          <Ionicons name="female" size={11} color="#C026D3" />
                          <Text style={s.genderTextFemale}>Female Only</Text>
                        </View>
                      )}
                      {job.gender_preference === 'male' && (
                        <View style={s.genderPillMale}>
                          <Ionicons name="male" size={11} color="#0284C7" />
                          <Text style={s.genderTextMale}>Male Only</Text>
                        </View>
                      )}
                      {(!job.gender_preference || job.gender_preference === 'both') && (
                        <View style={s.genderPillBoth}>
                          <Ionicons name="people-outline" size={11} color="#64748B" />
                          <Text style={s.genderTextBoth}>Any Gender</Text>
                        </View>
                      )}
                      {job.mode && (
                        <View style={s.modePill}>
                          <Ionicons name={job.mode === 'Online' ? 'videocam-outline' : 'location-outline'} size={11} color="#475569" />
                          <Text style={s.modeText}>{job.mode}</Text>
                        </View>
                      )}
                    </View>
                  </View>

                  <View style={s.rateBadge}>
                    <Text style={s.rateAmount}>{job.hourly_rate || 'Negotiable'}</Text>
                    <Text style={s.rateUnit}>ETB/hr</Text>
                  </View>
                </View>

                {/* Subjects Badges */}
                <View style={s.subjectsWrap}>
                  {(job.subjects || ['Academic Tutoring']).map((sub, idx) => (
                    <View key={idx} style={s.subjectPill}>
                      <Text style={s.subjectPillText}>{sub}</Text>
                    </View>
                  ))}
                </View>

                {/* Schedule Meta Info */}
                <View style={s.metaRow}>
                  <View style={s.metaItem}>
                    <Ionicons name="calendar-outline" size={13} color="#64748B" />
                    <Text style={s.metaText}>{job.days_per_week || '3'} days/wk</Text>
                  </View>
                  <View style={s.metaItem}>
                    <Ionicons name="time-outline" size={13} color="#64748B" />
                    <Text style={s.metaText}>{job.session_hours || '2'} hrs/day</Text>
                  </View>
                  {job.start_time && (
                    <View style={s.metaItem}>
                      <Ionicons name="alarm-outline" size={13} color="#64748B" />
                      <Text style={s.metaText}>{job.start_time}</Text>
                    </View>
                  )}
                </View>

                {/* Card Footer with Status / Apply CTA */}
                <View style={s.cardFooter}>
                  <Text style={s.timeAgo}>Posted {timeAgo(job.created_at)}</Text>

                  {hasApplied ? (
                    <View style={s.appliedBadge}>
                      <Ionicons name="checkmark-circle" size={13} color="#2563EB" />
                      <Text style={s.appliedText}>Applied</Text>
                    </View>
                  ) : isClosed ? (
                    <View style={s.closedBadge}>
                      <Text style={s.closedText}>Filled / Closed</Text>
                    </View>
                  ) : (
                    <View style={s.applyBtn}>
                      <Text style={s.applyBtnText}>Apply Now</Text>
                      <Ionicons name="arrow-forward" size={13} color="#FFFFFF" />
                    </View>
                  )}
                </View>
              </ScaleBounce>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  header: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'space-between', 
    paddingHorizontal: Spacing.xl, 
    paddingVertical: Spacing.md, 
    backgroundColor: Colors.white, 
    borderBottomWidth: 1, 
    borderBottomColor: '#E2E8F0',
  },
  headerTitle: { 
    fontSize: Typography['2xl'], 
    fontWeight: Typography.bold, 
    color: '#0F172A',
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.grayLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  openCountBadge: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  openCountText: {
    fontSize: 11,
    fontWeight: Typography.bold,
    color: '#059669',
  },
  myAppsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.lg,
  },
  headerLink: { 
    fontSize: Typography.xs, 
    color: Colors.blue, 
    fontWeight: Typography.bold,
  },
  card: { 
    backgroundColor: Colors.white, 
    borderRadius: Radius['2xl'], 
    padding: Spacing.lg, 
    marginBottom: Spacing.md, 
    borderWidth: 1.5, 
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  cardTop: { 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    alignItems: 'flex-start', 
    marginBottom: 8,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  place: { 
    fontSize: Typography.lg, 
    fontWeight: Typography.bold, 
    color: '#0F172A',
  },
  filtersContainer: {
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingVertical: 10,
  },
  filtersScroll: {
    paddingHorizontal: Spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterChipActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: Typography.medium,
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: Typography.bold,
  },
  filterDivider: {
    width: 1,
    height: 18,
    backgroundColor: '#CBD5E1',
    marginHorizontal: 4,
  },
  gradePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    alignSelf: 'flex-start',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  genderPillFemale: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FDF4FF',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#F5D0FE',
  },
  genderTextFemale: {
    fontSize: Typography.xs,
    color: '#A21CAF',
    fontWeight: Typography.semibold,
  },
  genderPillMale: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F0F9FF',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  genderTextMale: {
    fontSize: Typography.xs,
    color: '#0369A1',
    fontWeight: Typography.semibold,
  },
  genderPillBoth: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  genderTextBoth: {
    fontSize: Typography.xs,
    color: '#64748B',
    fontWeight: Typography.semibold,
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  modeText: {
    fontSize: Typography.xs,
    color: '#475569',
    fontWeight: Typography.medium,
  },
  gradeText: { 
    fontSize: Typography.xs, 
    color: '#475569', 
    fontWeight: Typography.semibold,
  },
  rateBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  rateAmount: { 
    fontSize: Typography.lg, 
    fontWeight: Typography.bold, 
    color: '#1E40AF',
    lineHeight: 20,
  },
  rateUnit: {
    fontSize: 10,
    fontWeight: Typography.bold,
    color: '#3B82F6',
  },
  subjectsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
    marginBottom: 10,
  },
  subjectPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  subjectPillText: {
    fontSize: 11,
    color: '#334155',
    fontWeight: Typography.medium,
  },
  metaRow: { 
    flexDirection: 'row', 
    flexWrap: 'wrap',
    gap: Spacing.md, 
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#F8FAFC',
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: { 
    fontSize: Typography.xs, 
    color: '#64748B',
    fontWeight: Typography.medium,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  appliedBadge: { 
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF', 
    paddingHorizontal: 10, 
    paddingVertical: 4, 
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  appliedText: {
    fontSize: 11, 
    fontWeight: Typography.bold, 
    color: '#2563EB',
  },
  closedBadge: { 
    backgroundColor: '#F1F5F9', 
    paddingHorizontal: 8, 
    paddingVertical: 4, 
    borderRadius: Radius.full,
  },
  closedText: {
    fontSize: 11, 
    fontWeight: Typography.semibold, 
    color: '#94A3B8',
  },
  applyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#2563EB',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.lg,
  },
  applyBtnText: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: '#FFFFFF',
  },
  timeAgo: { 
    fontSize: 11, 
    color: '#94A3B8',
  },
  incompleteGateBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1.5,
    borderColor: '#FCD34D',
    borderRadius: Radius.xl,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  incompleteGateTitle: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: '#92400E',
    flex: 1,
  },
  incompleteGateSub: {
    fontSize: Typography.xs,
    color: '#78350F',
    lineHeight: 17,
  },
});

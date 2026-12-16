import React, { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, TextInput, TouchableOpacity,
  StyleSheet, FlatList, RefreshControl
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Pill, EmptyState, ErrorState, Avatar, Skeleton, ScaleBounce } from '@/components/common';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { tutorsService } from '@/services/tutors';
import { Tutor } from '@/types';
import { withTimeout } from '@/utils/asyncUtils';
import { useAuthStore } from '@/store/authStore';
import { getUserRole } from '@/utils/role';

const MODES = ['All', 'Online', 'In-Person', 'Top Rated'];

export default function TutorsScreen() {
  const { user } = useAuthStore();
  const isCompany = getUserRole(user).toLowerCase() === 'company';
  const [tutors, setTutors] = useState<Tutor[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeMode, setActiveMode] = useState('All');
  const [error, setError] = useState(false);
  const [companyGateError, setCompanyGateError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(false);
    setCompanyGateError(null);
    try {
      const filters = {
        isOnline: activeMode === 'Online' ? true : undefined,
        isInPerson: activeMode === 'In-Person' ? true : undefined,
        search: search || undefined,
      };
      const data = await withTimeout(
        isCompany
          ? tutorsService.getPublicTutorDirectory(filters)
          : tutorsService.getTutors(filters),
        4000
      );
      setTutors(data);
      setIsOffline(false);
    } catch (e: any) {
      const msg = (e?.message || '').toLowerCase();
      if (isCompany && (msg.includes('company profile verification') || e?.code === '42501')) {
        setCompanyGateError(
          'Complete your Company Profile verification and 999 ETB activation to browse the verified Tutor Directory.'
        );
        setTutors([]);
        return;
      }
      console.warn('[TutorsScreen] Network load failed, checking cached tutors:', e);
      if (!isCompany) {
        try {
          const fallback = await tutorsService.getTutors({
            isOnline: activeMode === 'Online' ? true : undefined,
            isInPerson: activeMode === 'In-Person' ? true : undefined,
            search: search || undefined,
          });
          if (fallback && fallback.length > 0) {
            setTutors(fallback);
            setIsOffline(true);
            return;
          }
        } catch { }
      }
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [activeMode]);

  const filtered = tutors.filter(t => {
    const s = search.trim().toLowerCase();
    if (!s && activeMode === 'All') return true;

    const fullName = t.user?.full_name?.toLowerCase() || '';
    const uni = t.user?.university_name?.toLowerCase() || '';
    const city = (t.user?.city || t.location || '').toLowerCase();
    const exp = (t.bio || t.user?.teaching_experience || '').toLowerCase();
    const allSubjects = (t.subjects || []).concat(t.user?.interested_subjects || []).map(sub => sub.toLowerCase());

    const matchesSearch = !s ||
      fullName.includes(s) ||
      uni.includes(s) ||
      city.includes(s) ||
      exp.includes(s) ||
      allSubjects.some(sub => sub.includes(s));

    const matchesMode = activeMode !== 'Top Rated' || t.rating >= 4.8;

    return matchesSearch && matchesMode;
  });

  if (loading) {
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.title}>Find a Tutor</Text>
        </View>

        {/* Search */}
        <View style={styles.searchBar}>
          <Ionicons name="search-outline" size={16} color={Colors.textSecondary} />
          <TextInput style={styles.searchInput} editable={false} placeholder="Loading tutors..." placeholderTextColor={Colors.textSecondary} />
        </View>

        {/* Skeletons list */}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: Spacing.md, paddingBottom: 100 }}>
          {[1, 2, 3].map(i => (
            <View key={i} style={styles.tutorCard}>
              <View style={styles.tutorTop}>
                <Skeleton width={52} height={52} borderRadius={15} />
                <View style={[styles.tutorInfo, { gap: 6 }]}>
                  <Skeleton width="60%" height={16} />
                  <Skeleton width="80%" height={12} />
                  <Skeleton width="40%" height={12} />
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  <Skeleton width={60} height={16} />
                  <Skeleton width={40} height={10} />
                  <Skeleton width={50} height={18} borderRadius={6} />
                </View>
              </View>
              <View style={[styles.tags, { gap: 6 }]}>
                <Skeleton width={60} height={20} borderRadius={6} />
                <Skeleton width={70} height={20} borderRadius={6} />
                <Skeleton width={80} height={20} borderRadius={6} />
              </View>
            </View>
          ))}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{isCompany ? 'Verified Tutors' : 'Find a Tutor'}</Text>
          <Text style={{ fontSize: Typography.xs, color: '#64748B', marginTop: 2 }}>
            {isCompany
              ? 'Discover screened educators across Ethiopia for your vacancies'
              : 'Browse verified tutors or request a custom match'}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => router.push((isCompany ? '/company-vacancies' : '/request-tutor') as any)}
          style={styles.requestBtn}
          activeOpacity={0.85}
        >
          <Ionicons
            name={isCompany ? 'briefcase-outline' : 'person-add-outline'}
            size={13}
            color={Colors.white}
            style={{ marginRight: 4 }}
          />
          <Text style={styles.requestBtnText}>{isCompany ? 'Post Vacancy' : 'Hire a Tutor'}</Text>
        </TouchableOpacity>
      </View>

      {/* Search */}
      <View style={styles.searchBar}>
        <Ionicons name="search-outline" size={16} color="#94A3B8" />
        <TextInput
          style={styles.searchInput}
          placeholder="Search by subject, name, university, city..."
          value={search}
          onChangeText={setSearch}
          onSubmitEditing={load}
          placeholderTextColor="#94A3B8"
          returnKeyType="search"
        />
        {search ? (
          <TouchableOpacity onPress={() => setSearch('')} activeOpacity={0.7}>
            <Ionicons name="close-circle" size={16} color="#94A3B8" />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Mode filters */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.filterScroll2, { flexGrow: 0 }]}
        contentContainerStyle={{ paddingHorizontal: Spacing.xl, gap: Spacing.sm, alignItems: 'center' }}
      >
        {MODES.map(m => (
          <TouchableOpacity
            key={m}
            style={[styles.chip, styles.chipSm, activeMode === m && styles.chipActive]}
            onPress={() => setActiveMode(m)}
            activeOpacity={0.8}
          >
            <Text style={[styles.chipText, activeMode === m && styles.chipTextActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {m}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Offline Status Banner */}
      {isOffline && (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline-outline" size={15} color="#D97706" />
          <Text style={styles.offlineBannerText}>Showing offline saved tutors • Pull down to retry</Text>
        </View>
      )}

      {/* Prominent Banners: Parent Hire & Educator Onboarding (hidden for company accounts) */}
      {!isCompany && (
      <View style={styles.bannersContainer}>
        {/* Parent Request 1-on-1 Banner */}
        <TouchableOpacity
          style={styles.customBanner}
          onPress={() => router.push('/request-tutor' as any)}
          activeOpacity={0.88}
        >
          <View style={styles.customBannerIcon}>
            <Ionicons name="sparkles" size={18} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.customBannerTitle}>Need a Private Tutor?</Text>
            <Text style={styles.customBannerSub}>Post your student's needs in 60s &amp; match with top tutors.</Text>
          </View>
          <View style={styles.customBannerBtn}>
            <Text style={styles.customBannerBtnText}>Hire Tutor</Text>
            <Ionicons name="arrow-forward" size={11} color="#2563EB" />
          </View>
        </TouchableOpacity>

        {/* Educator / Tutor Application Banner */}
        <TouchableOpacity
          style={styles.teachBanner}
          onPress={() => router.push('/apply-job' as any)}
          activeOpacity={0.88}
        >
          <View style={styles.teachBannerIcon}>
            <Ionicons name="school" size={18} color="#059669" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.teachBannerTitle}>Want to Teach? Become a Tutor</Text>
            <Text style={styles.teachBannerSub}>Join Eagle Pathway to teach 1-on-1 and earn top hourly rates.</Text>
          </View>
          <View style={styles.teachBannerBtn}>
            <Text style={styles.teachBannerBtnText}>Apply</Text>
            <Ionicons name="arrow-forward" size={11} color="#059669" />
          </View>
        </TouchableOpacity>
      </View>
      )}

      {companyGateError ? (
        <View style={{ margin: Spacing.xl, backgroundColor: '#FFFBEB', borderRadius: 18, borderWidth: 1, borderColor: '#FDE68A', padding: Spacing.xl, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="lock-closed-outline" size={20} color="#B45309" />
            <Text style={{ fontSize: Typography.base, fontWeight: Typography.bold, color: '#92400E' }}>
              Active Company Verification Required
            </Text>
          </View>
          <Text style={{ fontSize: Typography.xs, color: '#78350F', lineHeight: 18 }}>
            {companyGateError}
          </Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              style={{ flex: 1, backgroundColor: Colors.white, borderWidth: 1, borderColor: '#F59E0B', borderRadius: 12, paddingVertical: 11, alignItems: 'center' }}
              onPress={() => router.push('/company-profile')}
            >
              <Text style={{ fontSize: 12, fontWeight: Typography.bold, color: '#B45309' }}>Company Profile</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ flex: 1, backgroundColor: Colors.blueDark, borderRadius: 12, paddingVertical: 11, alignItems: 'center' }}
              onPress={() => router.push('/company-activation')}
            >
              <Text style={{ fontSize: 12, fontWeight: Typography.bold, color: Colors.white }}>999 ETB Activation</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : error && tutors.length === 0 ? (
        <ErrorState subtitle="We couldn't load tutors. Check your connection and retry." onRetry={load} style={{ padding: Spacing.xl }} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="school-outline"
          title="No tutors found"
          subtitle={isCompany ? 'Try adjusting your search or post a vacancy to reach all verified tutors.' : 'Try adjusting your search or post a custom 1-on-1 tutoring request.'}
          actionLabel={isCompany ? 'Manage Vacancies' : 'Hire a Private Tutor'}
          onAction={() => router.push((isCompany ? '/company-vacancies' : '/request-tutor') as any)}
          style={{ padding: Spacing.xl }}
        />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={t => t.id}
          renderItem={({ item }) => <TutorCard tutor={item} isCompany={isCompany} />}
          contentContainerStyle={{ paddingBottom: 120 }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={Colors.blue} />}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          removeClippedSubviews={true}
        />
      )}
    </SafeAreaView>
  );
}

function TutorCard({ tutor, isCompany }: { tutor: Tutor; isCompany?: boolean }) {
  const tutorName = tutor.user?.full_name || 'Verified Tutor';
  const initials = tutorName
    .split(' ')
    .filter(Boolean)
    .map(n => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'T';

  const colors = ['#1E4D9B', '#9d174d', '#065f46', '#7e22ce', '#c2410c'];
  const colorIndex = tutor.id.charCodeAt(0) % colors.length;

  const subjectsList = (tutor.subjects && tutor.subjects.length > 0)
    ? tutor.subjects
    : (tutor.user?.interested_subjects && tutor.user.interested_subjects.length > 0 ? tutor.user.interested_subjects : []);

  const subtitleParts = [
    subjectsList.slice(0, 2).join(', '),
    tutor.grade_levels?.[0],
    tutor.user?.university_name || tutor.education,
    tutor.user?.city || tutor.location,
  ].filter(Boolean);

  const subtitle = subtitleParts.length > 0 ? subtitleParts.join(' · ') : 'Experienced Tutor';
  const bioSnippet = tutor.bio || tutor.user?.teaching_experience;

  const displayTags = [
    ...subjectsList.slice(0, 3),
    tutor.user?.university_name || tutor.education,
    tutor.user?.city || tutor.location,
  ].filter(Boolean) as string[];

  const uniqueTags = Array.from(new Set(displayTags)).slice(0, 3);

  return (
    <ScaleBounce
      style={styles.tutorCard}
      onPress={() => router.push({ pathname: '/tutor-profile', params: { tutorId: tutor.id } })}
    >
      <View style={styles.tutorTop}>
        <Avatar
          initials={initials}
          imageUri={tutor.user?.avatar_url}
          size={52}
          borderRadius={15}
          color={colors[colorIndex]}
        />
        <View style={styles.tutorInfo}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={styles.tutorName} numberOfLines={1}>{tutorName}</Text>
            <Ionicons name="checkmark-circle" size={15} color="#2563EB" />
          </View>
          <Text style={styles.tutorSubject} numberOfLines={1}>{subtitle}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: 4 }}>
            <Text style={styles.rating}><Ionicons name="star" size={12} color="#f59e0b" /> {tutor.rating.toFixed(1)}</Text>
            <Text style={styles.reviewCount}>
              {tutor.total_reviews > 0 ? `(${tutor.total_reviews} reviews)` : '(New tutor)'}
            </Text>
          </View>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.price}>
            {tutor.hourly_rate ? `ETB ${tutor.hourly_rate}` : 'Negotiable'}
          </Text>
          {!!tutor.hourly_rate && <Text style={styles.priceLabel}>per hour</Text>}
          <View style={{ marginTop: 4, flexDirection: 'row', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {tutor.is_online && <Pill label="Online" variant="green" />}
            {tutor.is_in_person && <Pill label="In-Person" variant="blue" />}
          </View>
        </View>
      </View>

      {bioSnippet && (
        <Text style={styles.tutorBio} numberOfLines={2}>{bioSnippet}</Text>
      )}

      {uniqueTags.length > 0 && (
        <View style={styles.tags}>
          {uniqueTags.map(tag => (
            <View key={tag} style={styles.tag}>
              <Text style={styles.tagText}>{tag}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={styles.tutorActions}>
        <TouchableOpacity
          style={styles.btnBook}
          onPress={() =>
            router.push(
              isCompany
                ? { pathname: '/tutor-profile', params: { tutorId: tutor.id } }
                : { pathname: '/booking', params: { tutorId: tutor.id } }
            )
          }
          activeOpacity={0.85}
        >
          <Text style={styles.btnBookText}>{isCompany ? 'View Profile' : 'Book Session'}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.btnMsg}
          onPress={() => router.push({ pathname: '/chat/[id]', params: { id: tutor.user_id, fullName: tutor.user?.full_name } })}
          activeOpacity={0.85}
        >
          <Ionicons name="chatbubble-outline" size={16} color="#2563EB" />
        </TouchableOpacity>
      </View>
    </ScaleBounce>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xs,
    gap: Spacing.md,
  },
  title: { fontSize: Typography['2xl'], fontWeight: Typography.bold, color: '#0F172A' },
  requestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2563EB',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  requestBtnText: {
    color: Colors.white,
    fontWeight: '700',
    fontSize: Typography.xs,
  },
  searchBar: {
    marginHorizontal: Spacing.xl,
    marginTop: Spacing.md,
    marginBottom: 4,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.xl,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: 9,
    gap: Spacing.sm,
  },
  searchInput: { flex: 1, fontSize: Typography.sm, color: '#0F172A' },
  filterScroll2: { marginTop: Spacing.xs, marginBottom: Spacing.sm },
  chip: {
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: Radius.full,
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 34,
  },
  chipSm: { paddingVertical: 5, paddingHorizontal: 13, minHeight: 32 },
  chipActive: { borderColor: '#2563EB', backgroundColor: '#EFF6FF' },
  chipText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: '#64748B' },
  chipTextActive: { color: '#2563EB', fontWeight: Typography.bold },

  bannersContainer: {
    marginHorizontal: Spacing.xl,
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  customBanner: {
    backgroundColor: '#0D2051',
    borderRadius: Radius.xl,
    padding: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(201, 168, 76, 0.35)',
  },
  customBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customBannerTitle: {
    color: '#FFFFFF',
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
  },
  customBannerSub: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 11,
    marginTop: 1,
  },
  customBannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
  },
  customBannerBtnText: {
    color: '#2563EB',
    fontSize: 11,
    fontWeight: Typography.bold,
  },
  teachBanner: {
    backgroundColor: '#F0FDF4',
    borderRadius: Radius.xl,
    padding: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  teachBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  teachBannerTitle: {
    color: '#166534',
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
  },
  teachBannerSub: {
    color: '#15803D',
    fontSize: 11,
    marginTop: 1,
  },
  teachBannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#16A34A',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
  },
  teachBannerBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: Typography.bold,
  },

  tutorCard: {
    marginHorizontal: Spacing.xl,
    marginBottom: Spacing.md,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius['2xl'],
    padding: Spacing.lg,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  tutorTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md, marginBottom: Spacing.sm },
  tutorInfo: { flex: 1 },
  tutorName: { fontSize: Typography.base, fontWeight: Typography.bold, color: '#0F172A' },
  tutorSubject: { fontSize: Typography.xs, color: '#64748B', marginTop: 2 },
  tutorBio: { fontSize: Typography.xs, color: '#64748B', lineHeight: 18, marginBottom: Spacing.sm },
  rating: { fontSize: Typography.xs, fontWeight: Typography.bold, color: '#D97706' },
  reviewCount: { fontSize: Typography.xs, color: '#94A3B8' },
  price: { fontSize: Typography.lg, fontWeight: Typography.bold, color: '#1E40AF' },
  priceLabel: { fontSize: 10, color: '#64748B' },
  tags: { flexDirection: 'row', gap: Spacing.xs, flexWrap: 'wrap', marginBottom: Spacing.md },
  tag: { backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  tagText: { fontSize: 11, color: '#475569', fontWeight: Typography.medium },
  tutorActions: { flexDirection: 'row', gap: Spacing.sm },
  btnBook: {
    flex: 1,
    backgroundColor: '#2563EB',
    borderRadius: Radius.lg,
    paddingVertical: 10,
    alignItems: 'center',
  },
  btnBookText: { color: Colors.white, fontWeight: Typography.bold, fontSize: Typography.sm },
  btnMsg: {
    width: 42,
    height: 42,
    backgroundColor: '#EFF6FF',
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  offlineBanner: {
    marginHorizontal: Spacing.xl,
    marginBottom: Spacing.sm,
    backgroundColor: '#FFFBEB',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  offlineBannerText: {
    fontSize: 12,
    fontWeight: Typography.medium,
    color: '#B45309',
  },
});

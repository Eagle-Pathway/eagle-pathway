import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { getApplicationStatusMeta, isCompanyActive, type CompanyApplicantDossier } from '@eagle-pathway/shared';
import { companyService } from '@/services/company';
import { supabase } from '@/services/supabase';
import { useAuthStore } from '@/store/authStore';
import { Avatar } from '@/components/common';
import { Colors, CommonStyles, Radius, Spacing, Typography } from '@/utils/theme';
import { showError } from '@/utils/errorHandler';
import { toast } from '@/utils/toast';

export default function CompanyApplicantsScreen() {
  const { jobId, title } = useLocalSearchParams<{
    jobId: string;
    title?: string;
    positions?: string;
  }>();
  const { user } = useAuthStore();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [applicants, setApplicants] = useState<CompanyApplicantDossier[]>([]);
  const [vacancyMeta, setVacancyMeta] = useState<{
    status: string;
    positionsCount: number;
    canManage: boolean;
  }>({ status: 'open', positionsCount: 1, canManage: true });

  const loadApplicants = useCallback(
    async (silent = false) => {
      if (!jobId) {
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      else setRefreshing(true);

      try {
        const [rows, comp, jobRow] = await Promise.all([
          companyService.getVacancyApplicants(jobId),
          user?.id ? companyService.getMyCompany(user.id) : Promise.resolve(null),
          supabase
            .from('tutor_job_posts')
            .select('status, positions_count')
            .eq('id', jobId)
            .maybeSingle(),
        ]);
        setApplicants(rows);
        const status = jobRow.data?.status || 'open';
        const positionsCount = jobRow.data?.positions_count || 1;
        const hiredCount = rows.filter((r) => r.status === 'hired').length;
        const activeReady = comp ? isCompanyActive(comp) : true;
        setVacancyMeta({
          status,
          positionsCount,
          canManage:
            activeReady &&
            (status === 'open' || status === 'paused') &&
            hiredCount < positionsCount,
        });
      } catch (err) {
        showError(err, 'Unable to load applicants');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [jobId, user?.id]
  );

  useFocusEffect(
    useCallback(() => {
      loadApplicants();
    }, [loadApplicants])
  );

  const handleOpenChat = async (app: CompanyApplicantDossier) => {
    setActingId(app.id);
    try {
      const res = await companyService.openJobDiscussion(app.id, true);
      router.push({
        pathname: '/chat/[id]',
        params: {
          id: res.conversation_id,
          fullName: app.full_name,
          isRoom: '1',
          jobTitle: title || 'Vacancy Discussion',
        },
      });
    } catch (err) {
      showError(err, 'Could not open discussion');
    } finally {
      setActingId(null);
    }
  };

  const handleDecision = async (app: CompanyApplicantDossier, nextStatus: 'contacted' | 'rejected') => {
    setActingId(app.id);
    try {
      await companyService.updateApplicantStatus(app.id, nextStatus);
      toast.success(
        nextStatus === 'contacted' ? 'Shortlisted' : 'Declined',
        nextStatus === 'contacted'
          ? `${app.full_name} marked as Shortlisted / Contacted and notified.`
          : `Application declined and tutor notified.`
      );
      await loadApplicants(true);
    } catch (err) {
      showError(err, 'Failed to update applicant');
    } finally {
      setActingId(null);
    }
  };

  const handleHire = (app: CompanyApplicantDossier) => {
    if (!jobId) return;
    Alert.alert(
      'Confirm Tutor Hire',
      `Hire ${app.full_name} for "${title || 'this vacancy'}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm Hire',
          onPress: async () => {
            setActingId(app.id);
            try {
              const res = await companyService.hireApplicant(jobId, app.id);
              toast.success(
                'Tutor Hired!',
                res?.vacancyClosed
                  ? `Hired ${app.full_name}! All ${res.positionsCount || 1} seats are now filled.`
                  : `Hired ${app.full_name}! Seat ${res?.hiredCount || 1} of ${res?.positionsCount || 1} filled.`
              );
              await loadApplicants(true);
            } catch (err) {
              showError(err, 'Unable to hire applicant');
            } finally {
              setActingId(null);
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle} numberOfLines={1}>
            {title || 'Vacancy Applicants'}
          </Text>
          <Text style={s.headerSub}>{applicants.length} tutor applicant(s)</Text>
        </View>
      </View>

      {loading ? (
        <View style={s.loadingBox}>
          <ActivityIndicator size="large" color={Colors.blue} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={s.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadApplicants(true)}
              tintColor={Colors.blue}
            />
          }
        >
          {applicants.length === 0 ? (
            <View style={s.emptyCard}>
              <Ionicons name="people-outline" size={38} color={Colors.textSecondary} />
              <Text style={s.emptyTitle}>No Applicants Yet</Text>
              <Text style={s.emptySub}>
                Verified tutors will appear here as soon as they apply to this vacancy.
              </Text>
            </View>
          ) : (
            applicants.map((app) => {
              const initials = (app.full_name || 'T')
                .split(' ')
                .filter(Boolean)
                .map((p) => p[0])
                .join('')
                .slice(0, 2)
                .toUpperCase();
              const busy = actingId === app.id;
              const isFinal = app.status === 'hired' || app.status === 'rejected';

              return (
                <View key={app.id} style={s.card}>
                  <View style={s.topRow}>
                    <Avatar
                      initials={initials}
                      imageUri={app.avatar_url || undefined}
                      size={48}
                      borderRadius={16}
                    />
                    <View style={{ flex: 1 }}>
                      <View style={s.nameRow}>
                        <Text style={s.name} numberOfLines={1}>
                          {app.full_name}
                        </Text>
                        {app.is_verified && (
                          <Ionicons name="checkmark-circle" size={16} color="#059669" />
                        )}
                      </View>
                      <Text style={s.metaText} numberOfLines={1}>
                        {app.university_name || 'Verified Educator'}
                        {app.cgpa ? ` • CGPA ${app.cgpa}` : ''}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
                        <Text style={s.rateText}>
                          Proposed: {app.proposed_hourly_rate || 'Standard'} ETB/hr
                        </Text>
                        {app.rating ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                            <Text style={s.rateText}>•</Text>
                            <Ionicons name="star" size={11} color="#F59E0B" />
                            <Text style={s.rateText}>{Number(app.rating).toFixed(1)}</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                    <View style={s.statusBadge}>
                      <Text style={s.statusBadgeText}>
                        {getApplicationStatusMeta(app.status).shortLabel.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  {app.subjects && app.subjects.length > 0 && (
                    <Text style={s.subjectsText}>
                      Subjects: {app.subjects.join(', ')}
                    </Text>
                  )}

                  {app.teaching_experience ? (
                    <Text style={s.bodyText}>Experience: {app.teaching_experience}</Text>
                  ) : null}

                  {app.cover_letter ? (
                    <View style={s.coverBox}>
                      <Text style={s.coverLabel}>Cover Letter</Text>
                      <Text style={s.coverBody}>{app.cover_letter}</Text>
                    </View>
                  ) : null}

                  {/* Direct Contact Buttons (Phone & Telegram, privacy-safe — no email) */}
                  <View style={s.contactRow}>
                    <TouchableOpacity
                      style={s.contactBtn}
                      onPress={() => handleOpenChat(app)}
                      disabled={busy}
                    >
                      <Ionicons name="chatbubbles-outline" size={15} color={Colors.blue} />
                      <Text style={s.contactBtnText}>
                        {app.status === 'pending'
                          ? 'Shortlist & Chat'
                          : app.unread_count
                          ? `Open Chat (${app.unread_count})`
                          : 'Open Chat'}
                      </Text>
                    </TouchableOpacity>
                    {app.phone_number ? (
                      <TouchableOpacity
                        style={s.contactBtn}
                        onPress={() => Linking.openURL(`tel:${app.phone_number}`).catch(() => {})}
                      >
                        <Ionicons name="call-outline" size={15} color={Colors.blue} />
                        <Text style={s.contactBtnText}>{app.phone_number}</Text>
                      </TouchableOpacity>
                    ) : null}
                    {app.telegram_username ? (
                      <TouchableOpacity
                        style={s.contactBtn}
                        onPress={() =>
                          Linking.openURL(
                            `https://t.me/${app.telegram_username!.replace(/^@/, '')}`
                          ).catch(() => {})
                        }
                      >
                        <Ionicons name="paper-plane-outline" size={15} color={Colors.blue} />
                        <Text style={s.contactBtnText}>
                          @{app.telegram_username.replace(/^@/, '')}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  {!isFinal && vacancyMeta.canManage && (
                    <View style={s.decisionRow}>
                      <TouchableOpacity
                        style={s.declineBtn}
                        onPress={() => handleDecision(app, 'rejected')}
                        disabled={busy}
                      >
                        <Text style={s.declineBtnText}>Decline</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={s.hireBtn}
                        onPress={() => handleHire(app)}
                        disabled={busy}
                      >
                        <Text style={s.hireBtnText}>
                          {busy ? 'Saving...' : 'Hire Tutor'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.text },
  headerSub: { fontSize: 11, color: Colors.textSecondary },
  loadingBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { padding: Spacing.lg, gap: Spacing.md, paddingBottom: 60 },
  emptyCard: {
    backgroundColor: Colors.white,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing['2xl'],
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { fontSize: Typography.base, fontWeight: Typography.bold, color: Colors.text },
  emptySub: { fontSize: 12, color: Colors.textSecondary, textAlign: 'center', lineHeight: 18 },
  card: {
    backgroundColor: Colors.white,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: 10,
  },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  name: { fontSize: Typography.sm, fontWeight: Typography.bold, color: Colors.text },
  metaText: { fontSize: 11, color: Colors.textSecondary, marginTop: 2 },
  rateText: { fontSize: 12, fontWeight: Typography.semibold, color: Colors.blueDark, marginTop: 2 },
  statusBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  statusBadgeText: { fontSize: 10, fontWeight: Typography.bold, color: Colors.blue },
  subjectsText: { fontSize: 12, fontWeight: Typography.semibold, color: Colors.text },
  bodyText: { fontSize: 12, color: Colors.textSecondary, lineHeight: 18 },
  coverBox: {
    backgroundColor: Colors.bg,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: 4,
  },
  coverLabel: { fontSize: 11, fontWeight: Typography.bold, color: Colors.textSecondary },
  coverBody: { fontSize: 12, color: Colors.text, lineHeight: 18 },
  contactRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  contactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.lg,
  },
  contactBtnText: { fontSize: 12, fontWeight: Typography.bold, color: Colors.blue },
  decisionRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  shortlistBtn: {
    flex: 1,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: Radius.lg,
    paddingVertical: 10,
    alignItems: 'center',
  },
  shortlistBtnText: { fontSize: 12, fontWeight: Typography.bold, color: Colors.blue },
  declineBtn: {
    flex: 1,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: Radius.lg,
    paddingVertical: 10,
    alignItems: 'center',
  },
  declineBtnText: { fontSize: 12, fontWeight: Typography.bold, color: Colors.red },
  hireBtn: {
    flex: 1,
    backgroundColor: '#059669',
    borderRadius: Radius.lg,
    paddingVertical: 10,
    alignItems: 'center',
  },
  hireBtnText: { fontSize: 12, fontWeight: Typography.bold, color: Colors.white },
});

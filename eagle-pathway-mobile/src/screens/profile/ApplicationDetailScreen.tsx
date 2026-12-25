import React, { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  ActivityIndicator, Linking,
} from 'react-native';
import { toast } from '@/utils/toast';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { Ionicons } from '@expo/vector-icons';
import { Skeleton } from '@/components/common';
import { tutorJobsService } from '@/services/tutorJobs';
import type { TutorJobApplication } from '@/types';
import { formatJobStartTime, getApplicationStatusMeta } from '@eagle-pathway/shared';
import { companyService } from '@/services/company';

const STATUS_CONFIG: Record<string, { iconName: keyof typeof Ionicons.glyphMap; label: string; color: string; bg: string }> = {
  pending: { iconName: 'time-outline', label: getApplicationStatusMeta('pending').label, color: '#b45309', bg: '#fffbeb' },
  contacted: { iconName: 'chatbubble-outline', label: getApplicationStatusMeta('contacted').label, color: '#1d4ed8', bg: '#eff6ff' },
  hired: { iconName: 'checkmark-circle-outline', label: getApplicationStatusMeta('hired').label, color: '#15803d', bg: '#f0fdf4' },
  rejected: { iconName: 'close-circle-outline', label: getApplicationStatusMeta('rejected').label, color: '#dc2626', bg: '#fef2f2' },
};

export function ApplicationDetailScreen() {
  const { applicationId } = useLocalSearchParams<{ applicationId: string }>();
  const [app, setApp] = useState<TutorJobApplication | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (applicationId) {
      tutorJobsService.getApplicationById(applicationId)
        .then(setApp)
        .catch(e => toast.error('Error', 'Failed to load application'))
        .finally(() => setLoading(false));
    }
  }, [applicationId]);

  if (loading) {
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
        <View style={profStyles.header}>
          <Skeleton width={38} height={38} style={{ borderRadius: 19 }} />
          <Skeleton width={200} height={30} style={{ borderRadius: 8 }} />
          <View style={{ width: 38 }} />
        </View>
        <ScrollView contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 100 }}>
          <Skeleton width="100%" height={80} style={{ borderRadius: Radius.xl, marginBottom: Spacing.lg }} />
          <View style={profStyles.section}>
            <Skeleton width={120} height={24} style={{ borderRadius: 4, marginBottom: Spacing.sm }} />
            <Skeleton width="100%" height={250} style={{ borderRadius: Radius.xl }} />
          </View>
          <View style={profStyles.section}>
            <Skeleton width={140} height={24} style={{ borderRadius: 4, marginBottom: Spacing.sm }} />
            <Skeleton width="100%" height={200} style={{ borderRadius: Radius.xl }} />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }
  if (!app) {
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
        <View style={profStyles.header}>
          <TouchableOpacity onPress={() => router.back()} style={profStyles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={20} color={Colors.text} />
          </TouchableOpacity>
          <Text style={profStyles.headerTitle}>Not Found</Text>
          <View style={{ width: 38 }} />
        </View>
      </SafeAreaView>
    );
  }

  const status = STATUS_CONFIG[app.status] || STATUS_CONFIG.pending;
  const job = app.job_post;

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      <View style={profStyles.header}>
        <TouchableOpacity onPress={() => router.back()} style={profStyles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <Text style={profStyles.headerTitle}>Application Details</Text>
        <View style={{ width: 38 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 100 }}>
        <View style={[profStyles.statusBanner, { backgroundColor: status.bg }]}>
          <Ionicons name={status.iconName} size={26} color={status.color} />
          <View style={{ flex: 1 }}>
            <Text style={[profStyles.statusLabel, { color: status.color }]}>{status.label}</Text>
            <Text style={profStyles.statusDate}>Applied {new Date(app.created_at).toLocaleDateString()}</Text>
          </View>
        </View>

        {(app.status === 'contacted' || app.status === 'hired') && (
          <TouchableOpacity
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              backgroundColor: Colors.blue,
              borderRadius: Radius.xl,
              paddingVertical: 14,
              marginBottom: Spacing.lg,
            }}
            onPress={async () => {
              try {
                const res = await companyService.openJobDiscussion(app.id, false);
                router.push({
                  pathname: '/chat/[id]',
                  params: {
                    id: res.conversation_id,
                    fullName: job?.vacancy_title || `${job?.grade || 'Tutoring'} Discussion`,
                    isRoom: '1',
                    jobTitle: job?.vacancy_title || `${job?.grade || ''} · ${job?.place || ''}`,
                  },
                });
              } catch (e: any) {
                toast.error('Unavailable', e?.message || 'Could not open discussion yet.');
              }
            }}
          >
            <Ionicons name="chatbubbles-outline" size={18} color={Colors.white} />
            <Text style={{ color: Colors.white, fontWeight: Typography.bold, fontSize: Typography.sm }}>
              Open Job Discussion
            </Text>
          </TouchableOpacity>
        )}

        {job && (
          <View style={profStyles.section}>
            <Text style={profStyles.sectionTitle}>Job Details</Text>
            <View style={profStyles.card}>
              <Row iconName="location-outline" label="Place" value={job.place} />
              <Row iconName="school-outline" label="Grade" value={job.grade} />
              <Row iconName="book-outline" label="Subjects" value={job.subjects?.join(', ')} />
              <Row iconName="hourglass-outline" label="Session" value={`${job.session_hours} hrs/day`} />
              <Row iconName="calendar-outline" label="Days" value={`${job.days_per_week} days/week`} />
              <Row iconName="time-outline" label="Start" value={formatJobStartTime(job.start_time)} />
              <Row iconName="cash-outline" label="Rate" value={`${job.hourly_rate} ETB/hr`} isLast />
            </View>
          </View>
        )}

        <View style={profStyles.section}>
          <Text style={profStyles.sectionTitle}>Your Application</Text>
          <View style={profStyles.card}>
            <Row iconName="school-outline" label="Status" value={app.education_status || '-'} />
            <Row iconName="location-outline" label="Address" value={app.living_address || '-'} />
            <Row iconName="business-outline" label="University" value={app.university_name || '-'} />
            <Row iconName="call-outline" label="Phone" value={app.phone_number || '-'} />
            <Row iconName="send-outline" label="Telegram" value={app.telegram_username ? '@' + app.telegram_username : '-'} />
            <Row
              iconName="stats-chart-outline"
              label="CGPA"
              value={app.cgpa || '-'}
              isLast={!app.proposed_hourly_rate && !app.cover_letter}
            />
            {app.proposed_hourly_rate ? (
              <Row
                iconName="cash-outline"
                label="Proposed Rate"
                value={`${app.proposed_hourly_rate} ETB/hr`}
                isLast={!app.cover_letter}
              />
            ) : null}
            {app.cover_letter ? (
              <View style={profStyles.coverNoteBlock}>
                <View style={profStyles.coverNoteHeader}>
                  <Ionicons name="document-text-outline" size={18} color={Colors.textSecondary} />
                  <Text style={profStyles.coverNoteLabel}>Cover Note</Text>
                </View>
                <Text style={profStyles.coverNoteText}>{app.cover_letter}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {app.grade10_result_url || app.grade12_result_url || app.transcript_url ? (
          <View style={profStyles.section}>
            <Text style={profStyles.sectionTitle}>Documents</Text>
            <View style={profStyles.card}>
              {app.grade10_result_url && <DocRow label="Grade 10 Result" path={app.grade10_result_url} />}
              {app.grade12_result_url && <DocRow label="Grade 12 Result" path={app.grade12_result_url} />}
              {app.transcript_url && <DocRow label="Transcript" path={app.transcript_url} />}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ iconName, label, value, isLast }: { iconName: keyof typeof Ionicons.glyphMap; label: string; value: string; isLast?: boolean }) {
  return (
    <View style={[profStyles.row, isLast && profStyles.rowLast]}>
      <View style={profStyles.rowLeft}>
        <Ionicons name={iconName} size={18} color={Colors.textSecondary} />
        <Text style={profStyles.rowLabel}>{label}</Text>
      </View>
      <Text style={profStyles.rowValue}>{value}</Text>
    </View>
  );
}

function DocRow({ label, path }: { label: string; path: string }) {
  const [loading, setLoading] = useState(false);

  const handleView = async () => {
    setLoading(true);
    try {
      const signedUrl = await tutorJobsService.getDocumentSignedUrl(path);
      if (!signedUrl) {
        toast.error('Unavailable', 'Could not generate a secure link for this document.');
        return;
      }
      const supported = await Linking.canOpenURL(signedUrl);
      if (!supported) {
        toast.error('Cannot Open Document', 'No compatible viewer is installed to open this file.');
        return;
      }
      await Linking.openURL(signedUrl);
    } catch (e) {
      toast.error('Load Failed', 'Failed to open document');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={profStyles.docRow}>
      <Text style={profStyles.rowLabel}>{label}</Text>
      <TouchableOpacity onPress={handleView} disabled={loading} style={profStyles.viewDocBtn}>
        {loading ? (
          <ActivityIndicator size="small" color={Colors.blue} />
        ) : (
          <Text style={profStyles.viewDocText}>View Document</Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const profStyles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md, backgroundColor: Colors.white, borderBottomWidth: 1, borderBottomColor: Colors.border },
  backBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: Colors.grayLight, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: Typography['2xl'], color: Colors.blue },
  headerTitle: { fontSize: Typography['2xl'], fontWeight: Typography.bold, color: Colors.text },
  statusBanner: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, borderRadius: Radius.xl, padding: Spacing.lg, marginBottom: Spacing.lg },
  statusIcon: { fontSize: 28 },
  statusLabel: { fontSize: Typography.lg, fontWeight: Typography.bold },
  statusDate: { fontSize: Typography.sm, color: Colors.textSecondary, marginTop: 2 },
  section: { marginBottom: Spacing.lg },
  sectionTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.text, marginBottom: Spacing.sm },
  card: { backgroundColor: Colors.card, borderRadius: Radius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.border },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.md, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: Colors.border },
  rowLast: { borderBottomWidth: 0, paddingBottom: 4 },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexShrink: 0 },
  rowIcon: { fontSize: 16, width: 28 },
  rowLabel: { fontSize: Typography.base, color: Colors.textSecondary, fontWeight: Typography.medium },
  rowValue: { fontSize: Typography.base, color: Colors.text, flex: 1, textAlign: 'right', fontWeight: Typography.medium },
  coverNoteBlock: { paddingTop: Spacing.md, gap: Spacing.xs },
  coverNoteHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  coverNoteLabel: { fontSize: Typography.base, color: Colors.textSecondary, fontWeight: Typography.medium },
  coverNoteText: { fontSize: Typography.base, color: Colors.text, lineHeight: 22, marginTop: 4 },
  docRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.border },
  viewDocBtn: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: Colors.blueLight, borderRadius: Radius.md },
  viewDocText: { fontSize: Typography.xs, color: Colors.blue, fontWeight: Typography.semibold },
});

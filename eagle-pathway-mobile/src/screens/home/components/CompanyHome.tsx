import React, { useEffect, useState } from 'react';
import {
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
  getCompanyActivationMeta,
  isCompanyActive,
  TUTOR_LISTING_FEE_ETB,
  type Company,
} from '@eagle-pathway/shared';
import { supabase } from '../../../services/supabase';
import { Colors, CommonStyles, Spacing, Typography } from '../../../utils/theme';
import type { User } from '../../../types';

interface CompanyHomeProps {
  user: User;
  firstName: string;
  greeting: string;
  unreadCount: number;
  refreshing: boolean;
  onRefresh: () => void;
}

const WEB_COMPANY_DASHBOARD_URL = 'https://web.eaglespathway.com/dashboard';

export function CompanyHome({
  user,
  firstName,
  greeting,
  unreadCount,
  refreshing,
  onRefresh,
}: CompanyHomeProps) {
  const [company, setCompany] = useState<Company | null>(null);
  const [vacancyStats, setVacancyStats] = useState({ total: 0, open: 0, applicants: 0 });

  useEffect(() => {
    let active = true;

    async function loadSummary() {
      try {
        const [{ data: comp }, { data: jobs }] = await Promise.all([
          supabase.from('companies').select('*').eq('user_id', user.id).maybeSingle(),
          supabase
            .from('tutor_job_posts')
            .select('id, status')
            .eq('posted_by', user.id)
            .eq('poster_type', 'company'),
        ]);
        if (!active) return;
        setCompany((comp as Company) || null);
        const list = (jobs as any[]) || [];
        let applicantCount = 0;
        if (list.length > 0) {
          const { count } = await supabase
            .from('tutor_job_applications')
            .select('id', { count: 'exact', head: true })
            .in(
              'job_post_id',
              list.map((j) => j.id)
            );
          applicantCount = count || 0;
        }
        if (active) {
          setVacancyStats({
            total: list.length,
            open: list.filter((j) => j.status === 'open').length,
            applicants: applicantCount,
          });
        }
      } catch {
        // Non-critical mobile summary fallback
      }
    }

    loadSummary();
    return () => {
      active = false;
    };
  }, [user.id, refreshing]);

  const activation = getCompanyActivationMeta(company);
  const activeReady = isCompanyActive(company);

  const openWebPortal = (path = '/dashboard') => {
    Linking.openURL(`https://web.eaglespathway.com${path}`).catch(() => {});
  };

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 110 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.blue} />
        }
      >
        <View style={s.hero}>
          <View style={s.heroTop}>
            <View style={{ flex: 1 }}>
              <Text style={s.kicker}>COMPANY &amp; AGENCY ACCOUNT</Text>
              <Text style={s.greeting}>
                {greeting}, {company?.company_name || firstName}!
              </Text>
            </View>
            <TouchableOpacity
              style={s.notifBtn}
              onPress={() => router.push('/notifications')}
              accessibilityLabel="Notifications"
            >
              <Ionicons name="notifications-outline" size={22} color={Colors.white} />
              {unreadCount > 0 && (
                <View style={s.badge}>
                  <Text style={s.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>

          <View style={s.statusBanner}>
            <Ionicons
              name={activeReady ? 'shield-checkmark' : 'time-outline'}
              size={20}
              color={activeReady ? '#34D399' : '#FCD34D'}
            />
            <View style={{ flex: 1 }}>
              <Text style={s.statusTitle}>{activation.label}</Text>
              <Text style={s.statusDesc}>{activation.description}</Text>
            </View>
          </View>
        </View>

        <View style={s.body}>
          <View style={s.statsRow}>
            <View style={s.statCard}>
              <Text style={s.statVal}>{vacancyStats.open}</Text>
              <Text style={s.statLabel}>Open Vacancies</Text>
            </View>
            <View style={s.statCard}>
              <Text style={s.statVal}>{vacancyStats.applicants}</Text>
              <Text style={s.statLabel}>Tutor Applicants</Text>
            </View>
            <View style={s.statCard}>
              <Text style={s.statVal}>{TUTOR_LISTING_FEE_ETB}</Text>
              <Text style={s.statLabel}>ETB One-Time</Text>
            </View>
          </View>

          <View style={s.statusGridCard}>
            <Text style={s.cardHeading}>Two-Step Company Verification</Text>
            <View style={s.rowBetween}>
              <Text style={s.rowLabel}>1. Finance Fee ({TUTOR_LISTING_FEE_ETB} ETB)</Text>
              <Text style={s.rowValue}>
                {(company?.listing_payment_status || 'unpaid').toUpperCase()}
              </Text>
            </View>
            <View style={s.rowBetween}>
              <Text style={s.rowLabel}>2. Admin Profile Verification</Text>
              <Text style={s.rowValue}>
                {(company?.verification_status || 'pending').toUpperCase()}
              </Text>
            </View>
          </View>

          <View style={s.webCard}>
            <Ionicons name="globe-outline" size={24} color={Colors.blue} />
            <Text style={s.webTitle}>Manage Your Organization on Web</Text>
            <Text style={s.webSub}>
              Company onboarding, Telebirr/CBE 999 ETB activation instructions (@eagle_tutorials_services), vacancy publishing, and tutor applicant hiring are managed on the Eagle Pathway Web Portal.
            </Text>
            <TouchableOpacity
              style={s.primaryBtn}
              onPress={() => openWebPortal('/dashboard')}
              activeOpacity={0.85}
            >
              <Text style={s.primaryBtnText}>Open Web Company Portal</Text>
              <Ionicons name="open-outline" size={16} color={Colors.white} />
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  hero: {
    backgroundColor: Colors.blueDark,
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xl,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    gap: Spacing.md,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  kicker: {
    color: Colors.gold,
    fontSize: 11,
    fontWeight: Typography.bold,
    letterSpacing: 1,
  },
  greeting: {
    color: Colors.white,
    fontSize: Typography.xl,
    fontWeight: Typography.bold,
    marginTop: 4,
  },
  notifBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.red,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    color: Colors.white,
    fontSize: 10,
    fontWeight: Typography.bold,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 14,
    padding: Spacing.md,
  },
  statusTitle: {
    color: Colors.white,
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
  },
  statusDesc: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: Typography.xs,
    marginTop: 2,
    lineHeight: 16,
  },
  body: {
    padding: Spacing.xl,
    gap: Spacing.lg,
  },
  statsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  statCard: {
    flex: 1,
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  statVal: {
    fontSize: Typography.xl,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  statLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
    textAlign: 'center',
  },
  statusGridCard: {
    backgroundColor: Colors.white,
    borderRadius: 18,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.sm,
  },
  cardHeading: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.text,
    marginBottom: 4,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: Colors.grayLight,
  },
  rowLabel: {
    fontSize: Typography.xs,
    color: Colors.textSecondary,
    fontWeight: Typography.medium,
  },
  rowValue: {
    fontSize: Typography.xs,
    color: Colors.blueDark,
    fontWeight: Typography.bold,
  },
  webCard: {
    backgroundColor: Colors.white,
    borderRadius: 18,
    padding: Spacing.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  webTitle: {
    fontSize: Typography.base,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  webSub: {
    fontSize: Typography.xs,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  primaryBtn: {
    marginTop: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.blue,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 12,
    width: '100%',
  },
  primaryBtnText: {
    color: Colors.white,
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
  },
});

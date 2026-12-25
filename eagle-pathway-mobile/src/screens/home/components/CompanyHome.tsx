import React, { useEffect, useState } from 'react';
import {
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
  getCompanyMissingFields,
  isCompanyActive,
  TUTOR_LISTING_FEE_ETB,
  type Company,
} from '@eagle-pathway/shared';
import { supabase } from '../../../services/supabase';
import { Colors, CommonStyles, Radius, Spacing, Typography } from '../../../utils/theme';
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
            .eq('poster_type', 'company')
            .limit(100),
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
  const missingFields = getCompanyMissingFields(company);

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

          <View style={s.statusHeroCard}>
            <View style={s.statusHeroTop}>
              <View style={s.statusHeroIcon}>
                <Ionicons
                  name={company?.listing_payment_status === 'paid' && company?.verification_status === 'approved' ? 'shield-checkmark' : 'shield-outline'}
                  size={20}
                  color={Colors.blue}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.cardHeading}>Verification Status</Text>
                <Text style={s.statusHeroSub}>
                  {missingFields.length > 0
                    ? `Missing: ${missingFields.join(', ')}`
                    : 'Profile, activation fee & admin review'}
                </Text>
              </View>
            </View>
            <View style={s.statusBadgesRow}>
              <View style={[s.statusPill, company?.listing_payment_status === 'paid' ? s.statusPillGreen : s.statusPillAmber]}>
                <Ionicons
                  name={company?.listing_payment_status === 'paid' ? 'checkmark-circle' : 'time-outline'}
                  size={14}
                  color={company?.listing_payment_status === 'paid' ? '#059669' : '#D97706'}
                />
                <Text style={[s.statusPillText, { color: company?.listing_payment_status === 'paid' ? '#065F46' : '#92400E' }]}>
                  Fee: {(company?.listing_payment_status || 'unpaid').toUpperCase()}
                </Text>
              </View>
              <View style={[s.statusPill, company?.verification_status === 'approved' ? s.statusPillGreen : s.statusPillAmber]}>
                <Ionicons
                  name={company?.verification_status === 'approved' ? 'checkmark-circle' : 'hourglass-outline'}
                  size={14}
                  color={company?.verification_status === 'approved' ? '#059669' : '#D97706'}
                />
                <Text style={[s.statusPillText, { color: company?.verification_status === 'approved' ? '#065F46' : '#92400E' }]}>
                  Admin: {(company?.verification_status || 'pending').toUpperCase()}
                </Text>
              </View>
            </View>
          </View>

          <View style={s.quickGrid}>
            <TouchableOpacity
              style={s.quickCard}
              onPress={() => router.push('/company-profile')}
              activeOpacity={0.85}
            >
              <View style={[s.quickIconBox, { backgroundColor: Colors.blueLight }]}>
                <Ionicons name="business-outline" size={20} color={Colors.blue} />
              </View>
              <Text style={s.quickTitle}>{company ? 'Company Profile' : 'Setup Profile'}</Text>
              <Text style={s.quickSub}>Identity &amp; details</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={s.quickCard}
              onPress={() => router.push('/company-activation')}
              activeOpacity={0.85}
            >
              <View style={[s.quickIconBox, { backgroundColor: Colors.goldLight }]}>
                <Ionicons name="shield-checkmark-outline" size={20} color={Colors.goldDark} />
              </View>
              <Text style={s.quickTitle}>{TUTOR_LISTING_FEE_ETB} ETB Fee</Text>
              <Text style={s.quickSub}>Telebirr activation</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={s.quickCard}
              onPress={() => router.push('/company-vacancies')}
              activeOpacity={0.85}
            >
              <View style={[s.quickIconBox, { backgroundColor: Colors.greenLight }]}>
                <Ionicons name="briefcase-outline" size={20} color={Colors.green} />
              </View>
              <Text style={s.quickTitle}>Vacancies</Text>
              <Text style={s.quickSub}>Jobs &amp; applicants</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={s.quickCard}
              onPress={() => router.push('/(tabs)/explore')}
              activeOpacity={0.85}
            >
              <View style={[s.quickIconBox, { backgroundColor: '#F1F5F9' }]}>
                <Ionicons name="people-outline" size={20} color={Colors.blueDark} />
              </View>
              <Text style={s.quickTitle}>Browse Tutors</Text>
              <Text style={s.quickSub}>Verified educators</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={s.referralCard}
            onPress={() => router.push('/referrals')}
            activeOpacity={0.88}
          >
            <View style={s.referralIconWrap}>
              <Ionicons name="gift-outline" size={22} color={Colors.goldDark} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={s.referralTitleRow}>
                <Text style={s.referralTitle}>Refer &amp; Earn 100 ETB</Text>
                <View style={s.referralPill}>
                  <Text style={s.referralPillText}>TELEBIRR</Text>
                </View>
              </View>
              <Text style={s.referralSub}>
                Invite tutors, partner agencies, or parents and cash out via Telebirr.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>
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
  statusHeroCard: {
    backgroundColor: Colors.white,
    borderRadius: 18,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.md,
  },
  statusHeroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  statusHeroIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.blueLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeading: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  statusHeroSub: {
    fontSize: Typography.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  statusBadgesRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  statusPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  statusPillGreen: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  statusPillAmber: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: Typography.bold,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  quickCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 4,
  },
  quickIconBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  quickTitle: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  quickSub: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  referralCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: 18,
    padding: Spacing.md,
    borderWidth: 1.5,
    borderColor: '#FDE68A',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  referralIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  referralTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  referralTitle: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  referralPill: {
    backgroundColor: Colors.gold,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  referralPillText: {
    fontSize: 9,
    fontWeight: Typography.bold,
    color: Colors.blueDark,
  },
  referralSub: {
    fontSize: 11,
    color: '#78350F',
    marginTop: 2,
    lineHeight: 16,
  },
});

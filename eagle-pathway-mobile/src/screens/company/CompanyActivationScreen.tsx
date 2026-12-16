import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import {
  COMPANY_LISTING_FEE_ETB,
  EAGLE_OFFICIAL_PAYMENT_CHANNELS,
  formatDate,
  getCompanyActivationMeta,
  getCompanyMissingFields,
  isCompanyActive,
  type Company,
} from '@eagle-pathway/shared';
import {
  companyService,
  type CompanyActivationPaymentRow,
} from '@/services/company';
import { useAuthStore } from '@/store/authStore';
import { Colors, CommonStyles, Radius, Spacing, Typography } from '@/utils/theme';
import { showError } from '@/utils/errorHandler';
import { toast } from '@/utils/toast';
import { getUserRole } from '@/utils/role';

export default function CompanyActivationScreen() {
  const { user } = useAuthStore();
  const isCompany = getUserRole(user).toLowerCase() === 'company';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [company, setCompany] = useState<Company | null>(null);
  const [payments, setPayments] = useState<CompanyActivationPaymentRow[]>([]);

  const loadData = useCallback(
    async (silent = false) => {
      if (!user?.id || !isCompany) {
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      else setRefreshing(true);

      try {
        const [c, p] = await Promise.all([
          companyService.getMyCompany(user.id),
          companyService.getActivationPayments(user.id),
        ]);
        setCompany(c);
        setPayments(p);
      } catch (err) {
        showError(err, 'Unable to load activation status');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.id, isCompany]
  );

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const handleCopy = async (label: string, value: string) => {
    await Clipboard.setStringAsync(value);
    toast.success('Copied', `${label} account number copied: ${value}`);
  };

  if (!isCompany) {
    return (
      <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
        <View style={s.centerCard}>
          <Ionicons name="business-outline" size={40} color={Colors.textSecondary} />
          <Text style={s.centerTitle}>Company Account Required</Text>
          <TouchableOpacity style={s.primaryBtn} onPress={() => router.back()}>
            <Text style={s.primaryBtnText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const missingFields = getCompanyMissingFields(company);
  const activation = getCompanyActivationMeta(company, (payments[0] as any) || null);
  const activeReady = isCompanyActive(company);
  const isPaid = company?.listing_payment_status === 'paid';

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle}>Company Activation</Text>
          <Text style={s.headerSub}>{COMPANY_LISTING_FEE_ETB} ETB one-time fee</Text>
        </View>
        <TouchableOpacity style={s.refreshBtn} onPress={() => loadData(true)}>
          <Ionicons name="refresh-outline" size={18} color={Colors.blue} />
        </TouchableOpacity>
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
              onRefresh={() => loadData(true)}
              tintColor={Colors.blue}
            />
          }
        >
          {/* Independent Two-Step Verification Summary */}
          <View style={s.card}>
            <View style={s.rowBetween}>
              <Text style={s.stepTitle}>1. Finance Fee Status</Text>
              <View style={[s.badge, isPaid ? s.badgeGreen : s.badgeAmber]}>
                <Text style={[s.badgeText, isPaid ? s.badgeTextGreen : s.badgeTextAmber]}>
                  {(company?.listing_payment_status || 'unpaid').toUpperCase()}
                </Text>
              </View>
            </View>
            <Text style={s.stepDesc}>
              {isPaid
                ? 'Your one-time 999 ETB activation fee is verified. No renewal or per-vacancy charges apply.'
                : `Transfer ${COMPANY_LISTING_FEE_ETB} ETB via Telebirr or CBE and send your screenshot to ${EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} on Telegram.`}
            </Text>
          </View>

          <View style={s.card}>
            <View style={s.rowBetween}>
              <Text style={s.stepTitle}>2. Admin Profile Verification</Text>
              <View
                style={[
                  s.badge,
                  company?.verification_status === 'approved' && company?.is_verified
                    ? s.badgeGreen
                    : company?.verification_status === 'rejected' ||
                      company?.verification_status === 'suspended'
                    ? s.badgeRed
                    : s.badgeAmber,
                ]}
              >
                <Text
                  style={[
                    s.badgeText,
                    company?.verification_status === 'approved' && company?.is_verified
                      ? s.badgeTextGreen
                      : company?.verification_status === 'rejected' ||
                        company?.verification_status === 'suspended'
                      ? s.badgeTextRed
                      : s.badgeTextAmber,
                  ]}
                >
                  {(company?.verification_status || 'Not Submitted').toUpperCase()}
                </Text>
              </View>
            </View>
            <Text style={s.stepDesc}>
              {company?.admin_notes
                ? `Admin note: ${company.admin_notes}`
                : activation.description}
            </Text>
            <TouchableOpacity
              style={s.linkBtn}
              onPress={() => router.push('/company-profile')}
            >
              <Text style={s.linkBtnText}>
                {company ? 'Edit Company Profile' : 'Complete Company Profile First'}
              </Text>
              <Ionicons name="arrow-forward" size={14} color={Colors.blue} />
            </TouchableOpacity>
          </View>

          {activeReady && (
            <View style={s.activeCard}>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                <Ionicons name="checkmark-circle" size={24} color="#059669" />
                <View style={{ flex: 1 }}>
                  <Text style={s.activeTitle}>Company Account Activated!</Text>
                  <Text style={s.activeDesc}>
                    Both Finance approval and Admin profile verification are complete. You can now publish vacancies and browse verified tutors.
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                style={s.activeBtn}
                onPress={() => router.push('/company-vacancies')}
              >
                <Text style={s.activeBtnText}>Manage Vacancies</Text>
              </TouchableOpacity>
            </View>
          )}

          {missingFields.length > 0 && (
            <View style={s.warnCard}>
              <Text style={s.warnText}>
                Missing mandatory profile fields before Admin approval: {missingFields.join(', ')}
              </Text>
              <TouchableOpacity
                style={s.warnBtn}
                onPress={() => router.push('/company-profile')}
              >
                <Text style={s.warnBtnText}>Complete Profile</Text>
              </TouchableOpacity>
            </View>
          )}

          {!isPaid && (
            <View style={s.card}>
              <Text style={s.sectionTitle}>
                Official Payment Accounts ({COMPANY_LISTING_FEE_ETB} ETB One-Time)
              </Text>

              {/* Telebirr */}
              <View style={[s.channelCard, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}>
                <View style={s.rowBetween}>
                  <Text style={[s.channelLabel, { color: Colors.blueDark }]}>
                    {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.label}
                  </Text>
                  <TouchableOpacity
                    style={s.copyBtn}
                    onPress={() =>
                      handleCopy(
                        EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.label,
                        EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber
                      )
                    }
                  >
                    <Ionicons name="copy-outline" size={14} color={Colors.blue} />
                    <Text style={s.copyText}>Copy</Text>
                  </TouchableOpacity>
                </View>
                <Text style={s.accountNumber}>
                  {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber}
                </Text>
                <Text style={s.accountHolder}>
                  Account Holder: {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.name}
                </Text>
              </View>

              {/* CBE */}
              <View style={[s.channelCard, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                <View style={s.rowBetween}>
                  <Text style={[s.channelLabel, { color: '#065F46' }]}>
                    {EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.label}
                  </Text>
                  <TouchableOpacity
                    style={s.copyBtn}
                    onPress={() =>
                      handleCopy(
                        EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.label,
                        EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.accountNumber
                      )
                    }
                  >
                    <Ionicons name="copy-outline" size={14} color="#059669" />
                    <Text style={[s.copyText, { color: '#059669' }]}>Copy</Text>
                  </TouchableOpacity>
                </View>
                <Text style={s.accountNumber}>
                  {EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.accountNumber}
                </Text>
                <Text style={s.accountHolder}>
                  Account Holder: {EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.name}
                </Text>
              </View>

              <Text style={s.instructionNote}>
                Send your transfer screenshot along with your registered Company Name and Email ({user?.email}) to {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} on Telegram for manual verification.
              </Text>

              <TouchableOpacity
                style={s.telegramBtn}
                onPress={() =>
                  Linking.openURL(EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url).catch(() => {})
                }
                activeOpacity={0.85}
              >
                <Ionicons name="paper-plane" size={17} color={Colors.white} />
                <Text style={s.telegramBtnText}>
                  Send Screenshot to {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {payments.length > 0 && (
            <View style={s.card}>
              <Text style={s.sectionTitle}>Recorded Activation Payments</Text>
              {payments.map((pay) => (
                <View key={pay.id} style={s.paymentRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.paymentTitle}>
                      {pay.amount} ETB • {(pay.method || '').toUpperCase()}
                    </Text>
                    <Text style={s.paymentSub}>
                      Ref: {pay.transaction_id || 'Manual Telegram'} • {formatDate(pay.created_at)}
                    </Text>
                    {pay.admin_notes ? (
                      <Text style={s.paymentNote}>{pay.admin_notes}</Text>
                    ) : null}
                  </View>
                  <View
                    style={[
                      s.badge,
                      pay.status === 'approved'
                        ? s.badgeGreen
                        : pay.status === 'rejected' || pay.status === 'refunded'
                        ? s.badgeRed
                        : s.badgeAmber,
                    ]}
                  >
                    <Text
                      style={[
                        s.badgeText,
                        pay.status === 'approved'
                          ? s.badgeTextGreen
                          : pay.status === 'rejected' || pay.status === 'refunded'
                          ? s.badgeTextRed
                          : s.badgeTextAmber,
                      ]}
                    >
                      {pay.status.toUpperCase()}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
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
  refreshBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: Typography.lg,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  headerSub: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
    paddingBottom: 60,
  },
  centerCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  centerTitle: {
    fontSize: Typography.lg,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  primaryBtn: {
    backgroundColor: Colors.blue,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: Radius.lg,
  },
  primaryBtnText: {
    color: Colors.white,
    fontWeight: Typography.bold,
    fontSize: Typography.sm,
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stepTitle: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  stepDesc: {
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  badgeGreen: { backgroundColor: '#DCFCE7' },
  badgeAmber: { backgroundColor: '#FEF3C7' },
  badgeRed: { backgroundColor: '#FEE2E2' },
  badgeText: { fontSize: 10, fontWeight: Typography.bold },
  badgeTextGreen: { color: '#166534' },
  badgeTextAmber: { color: '#92400E' },
  badgeTextRed: { color: '#991B1B' },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingTop: 4,
  },
  linkBtnText: {
    fontSize: 12,
    fontWeight: Typography.bold,
    color: Colors.blue,
  },
  activeCard: {
    backgroundColor: '#ECFDF5',
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  activeTitle: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: '#065F46',
  },
  activeDesc: {
    fontSize: 12,
    color: '#047857',
    lineHeight: 18,
    marginTop: 2,
  },
  activeBtn: {
    backgroundColor: '#059669',
    borderRadius: Radius.lg,
    paddingVertical: 12,
    alignItems: 'center',
  },
  activeBtnText: {
    color: Colors.white,
    fontWeight: Typography.bold,
    fontSize: Typography.sm,
  },
  warnCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: Spacing.md,
    gap: 10,
  },
  warnText: {
    fontSize: 12,
    color: '#92400E',
    lineHeight: 18,
  },
  warnBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#D97706',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.lg,
  },
  warnBtnText: {
    color: Colors.white,
    fontWeight: Typography.bold,
    fontSize: 12,
  },
  sectionTitle: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  channelCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.md,
    gap: 4,
  },
  channelLabel: {
    fontSize: 11,
    fontWeight: Typography.bold,
    textTransform: 'uppercase',
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: Colors.white,
    borderRadius: Radius.md,
  },
  copyText: {
    fontSize: 11,
    fontWeight: Typography.bold,
    color: Colors.blue,
  },
  accountNumber: {
    fontSize: 20,
    fontWeight: Typography.bold,
    color: Colors.text,
    letterSpacing: 0.5,
  },
  accountHolder: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
  instructionNote: {
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  telegramBtn: {
    backgroundColor: Colors.blueDark,
    borderRadius: Radius.xl,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  telegramBtnText: {
    color: Colors.white,
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
  },
  paymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  paymentTitle: {
    fontSize: 13,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  paymentSub: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  paymentNote: {
    fontSize: 11,
    color: Colors.blue,
    marginTop: 2,
  },
});

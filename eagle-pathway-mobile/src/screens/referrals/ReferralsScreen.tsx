import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import {
  DEFAULT_MIN_WITHDRAWAL_ETB,
  DEFAULT_REFERRAL_REWARD_ETB,
  REFERRAL_MILESTONES,
  buildReferralInviteMessage,
  buildReferralShareUrl,
  buildTelegramShareUrl,
  buildWhatsAppShareUrl,
  formatDate,
  getReferralMilestoneProgress,
  getReferralPayoutStatusMeta,
  getReferralStatusMeta,
  validateTelebirrPayoutInput,
  type ReferralDashboardData,
  type ReferralLeaderboardData,
  type ReferralLeaderboardPeriod,
} from '@eagle-pathway/shared';
import { ReferralQrCard } from '@/components/ReferralQrCard';
import { Avatar, EmptyState, ErrorState, ProgressBar } from '@/components/common';
import { referralsService } from '@/services/referrals';
import { useAuthStore } from '@/store/authStore';
import { getErrorMessage, showError } from '@/utils/errorHandler';
import { toast } from '@/utils/toast';
import { Colors, CommonStyles, Radius, Shadow, Spacing, Typography } from '@/utils/theme';

type ReferralTab = 'overview' | 'leaderboard' | 'payouts';

const LEADERBOARD_PERIODS: Array<{ key: ReferralLeaderboardPeriod; label: string }> = [
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'all', label: 'All Time' },
];

function formatQualifyingEvent(eventType?: string | null): string {
  switch (eventType) {
    case 'tutor_listing':
      return 'Tutor Activation';
    case 'company_listing':
      return 'Company Activation';
    case 'job_post_fee':
      return 'Parent Job Post';
    default:
      return 'Awaiting Qualification';
  }
}

export default function ReferralsScreen() {
  const { user } = useAuthStore();
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<ReferralTab>('overview');
  const [leaderboardPeriod, setLeaderboardPeriod] = useState<ReferralLeaderboardPeriod>('all');

  const [dashboard, setDashboard] = useState<ReferralDashboardData | null>(null);
  const [leaderboard, setLeaderboard] = useState<ReferralLeaderboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [withdrawModalVisible, setWithdrawModalVisible] = useState(false);
  const [amountInput, setAmountInput] = useState('');
  const [phoneInput, setPhoneInput] = useState(user?.phone || '');
  const [accountNameInput, setAccountNameInput] = useState(user?.full_name || '');
  const [submittingPayout, setSubmittingPayout] = useState(false);

  const loadAll = useCallback(
    async (period: ReferralLeaderboardPeriod = leaderboardPeriod, silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setLoadError(null);

      try {
        const [dashData, lbData] = await Promise.all([
          referralsService.getMyReferralDashboard(),
          referralsService.getReferralLeaderboard(period, 25),
        ]);
        setDashboard(dashData);
        setLeaderboard(lbData);
      } catch (err) {
        const msg = getErrorMessage(err);
        if (!dashboard) {
          setLoadError(msg);
        } else {
          showError(err, 'Unable to refresh referrals');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [leaderboardPeriod, dashboard],
  );

  useFocusEffect(
    useCallback(() => {
      loadAll(leaderboardPeriod, Boolean(dashboard));
    }, [leaderboardPeriod]),
  );

  const handleChangePeriod = async (period: ReferralLeaderboardPeriod) => {
    setLeaderboardPeriod(period);
    setLoadingLeaderboard(true);
    try {
      const lbData = await referralsService.getReferralLeaderboard(period, 25);
      setLeaderboard(lbData);
    } catch (err) {
      showError(err, 'Leaderboard');
    } finally {
      setLoadingLeaderboard(false);
    }
  };

  const referralCode = dashboard?.referral_code || '';
  const shareUrl = dashboard?.share_url || buildReferralShareUrl(referralCode);
  const inviteMessage = useMemo(
    () => buildReferralInviteMessage(referralCode, shareUrl),
    [referralCode, shareUrl],
  );

  const rewardEtb = dashboard?.program.default_reward_etb ?? DEFAULT_REFERRAL_REWARD_ETB;
  const minWithdrawalEtb = dashboard?.program.min_withdrawal_etb ?? DEFAULT_MIN_WITHDRAWAL_ETB;
  const availableBalance = dashboard?.stats.available_balance_etb ?? 0;
  const milestones = dashboard?.program.milestones?.length
    ? dashboard.program.milestones
    : REFERRAL_MILESTONES;

  const milestoneProgress = useMemo(
    () => getReferralMilestoneProgress(dashboard?.stats.qualified_conversions ?? 0, milestones),
    [dashboard?.stats.qualified_conversions, milestones],
  );

  const handleCopyCode = async () => {
    if (!referralCode) return;
    await Clipboard.setStringAsync(referralCode);
    toast.success('Referral Code Copied', `${referralCode} is ready to share!`);
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    await Clipboard.setStringAsync(shareUrl);
    toast.success('Referral Link Copied', 'Share your link with tutors, parents, or agencies.');
  };

  const handleNativeShare = async () => {
    try {
      await Share.share({
        title: 'Join Eagle Pathway',
        message: inviteMessage,
        url: shareUrl,
      });
    } catch (err) {
      showError(err, 'Share Failed');
    }
  };

  const handleTelegramShare = async () => {
    try {
      const tgUrl = buildTelegramShareUrl(shareUrl, inviteMessage);
      await Linking.openURL(tgUrl);
    } catch (err) {
      showError(err, 'Could not open Telegram');
    }
  };

  const handleWhatsAppShare = async () => {
    try {
      const waUrl = buildWhatsAppShareUrl(shareUrl, inviteMessage);
      await Linking.openURL(waUrl);
    } catch (err) {
      showError(err, 'Could not open WhatsApp');
    }
  };

  const openWithdrawModal = () => {
    setAmountInput(availableBalance >= minWithdrawalEtb ? String(Math.floor(availableBalance)) : '');
    if (!phoneInput && user?.phone) setPhoneInput(user.phone);
    if (!accountNameInput && user?.full_name) setAccountNameInput(user.full_name);
    setWithdrawModalVisible(true);
  };

  const handleSubmitPayout = async () => {
    const parsedAmount = Number(amountInput);
    const validation = validateTelebirrPayoutInput(
      parsedAmount,
      availableBalance,
      minWithdrawalEtb,
      phoneInput,
      accountNameInput,
    );

    if (!validation.valid) {
      toast.warning('Check Details', validation.error || 'Please verify your Telebirr payout details.');
      return;
    }

    setSubmittingPayout(true);
    try {
      await referralsService.requestReferralPayout({
        amountEtb: parsedAmount,
        telebirrPhone: phoneInput,
        telebirrAccountName: accountNameInput,
        availableBalanceEtb: availableBalance,
        minWithdrawalEtb,
      });
      setWithdrawModalVisible(false);
      toast.success(
        'Withdrawal Requested',
        `${parsedAmount.toLocaleString()} ETB Telebirr payout request submitted for finance review.`,
      );
      await loadAll(leaderboardPeriod, true);
      setActiveTab('payouts');
    } catch (err) {
      showError(err, 'Withdrawal Request');
    } finally {
      setSubmittingPayout(false);
    }
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/home');
    }
  };

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      {/* Top Bar */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={handleBack}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Refer &amp; Earn</Text>
          <Text style={styles.headerSub}>
            Earn {rewardEtb} ETB per verified activation via Telebirr
          </Text>
        </View>
        <TouchableOpacity
          style={styles.refreshBtn}
          onPress={() => loadAll(leaderboardPeriod, true)}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Refresh referrals"
        >
          <Ionicons name="refresh-outline" size={18} color={Colors.blue} />
        </TouchableOpacity>
      </View>

      {loading && !dashboard ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={Colors.blue} />
          <Text style={styles.loadingText}>Loading your Referral Hub…</Text>
        </View>
      ) : loadError && !dashboard ? (
        <ErrorState
          title="Unable to load Referrals"
          subtitle={loadError}
          onRetry={() => loadAll(leaderboardPeriod)}
        />
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadAll(leaderboardPeriod, true)}
              tintColor={Colors.blue}
            />
          }
        >
          {/* Hero Banner */}
          <View style={styles.heroCard}>
            <View style={styles.heroTopRow}>
              <View style={styles.heroBadge}>
                <Ionicons name="sparkles" size={13} color={Colors.gold} />
                <Text style={styles.heroBadgeText}>
                  {dashboard?.badge_label || 'EAGLE REFERRER'}
                </Text>
              </View>
              <View style={styles.rewardPill}>
                <Text style={styles.rewardPillText}>+{rewardEtb} ETB / Referral</Text>
              </View>
            </View>
            <Text style={styles.heroTitle}>Grow Eagle Pathway, Earn Cash</Text>
            <Text style={styles.heroSub}>
              Invite tutors, companies/agencies, or parents. When their 999 ETB activation or job post is verified, you earn {rewardEtb} ETB withdrawable directly to Telebirr.
            </Text>
          </View>

          {/* QR Code & Referral Link Card */}
          <ReferralQrCard
            referralCode={referralCode}
            shareUrl={shareUrl}
            onCopyCode={handleCopyCode}
            onCopyLink={handleCopyLink}
          />

          {/* One-Tap Share Buttons */}
          <View style={styles.shareRow}>
            <TouchableOpacity
              style={[styles.shareBtn, styles.shareBtnNative]}
              onPress={handleNativeShare}
              activeOpacity={0.82}
            >
              <Ionicons name="share-social-outline" size={17} color={Colors.white} />
              <Text style={styles.shareBtnTextWhite}>Share</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.shareBtn, styles.shareBtnTelegram]}
              onPress={handleTelegramShare}
              activeOpacity={0.82}
            >
              <Ionicons name="paper-plane-outline" size={17} color={Colors.white} />
              <Text style={styles.shareBtnTextWhite}>Telegram</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.shareBtn, styles.shareBtnWhatsApp]}
              onPress={handleWhatsAppShare}
              activeOpacity={0.82}
            >
              <Ionicons name="logo-whatsapp" size={17} color={Colors.white} />
              <Text style={styles.shareBtnTextWhite}>WhatsApp</Text>
            </TouchableOpacity>
          </View>

          {/* Telebirr Wallet / Withdrawal Card */}
          <View style={[styles.walletCard, Shadow.sm]}>
            <View style={styles.walletTop}>
              <View>
                <Text style={styles.walletLabel}>AVAILABLE TELEBIRR BALANCE</Text>
                <View style={styles.walletAmountRow}>
                  <Text style={styles.walletCurrency}>ETB</Text>
                  <Text style={styles.walletAmount}>
                    {availableBalance.toLocaleString()}
                  </Text>
                </View>
                {(dashboard?.stats.pending_payout_etb ?? 0) > 0 && (
                  <Text style={styles.walletReserved}>
                    {dashboard?.stats.pending_payout_etb.toLocaleString()} ETB in pending withdrawal
                  </Text>
                )}
              </View>
              <TouchableOpacity
                style={[
                  styles.withdrawBtn,
                  availableBalance < minWithdrawalEtb && styles.withdrawBtnMuted,
                ]}
                onPress={openWithdrawModal}
                activeOpacity={0.85}
              >
                <Ionicons name="wallet-outline" size={16} color={Colors.white} />
                <Text style={styles.withdrawBtnText}>Withdraw</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.walletHint}>
              Minimum withdrawal: {minWithdrawalEtb} ETB · Paid directly via Telebirr
            </Text>
          </View>

          {/* 6-Tile KPI Stats Grid */}
          <View style={styles.kpiGrid}>
            {[
              {
                label: 'Link Clicks',
                value: String(dashboard?.stats.clicks ?? 0),
                icon: 'hand-left-outline' as const,
                color: Colors.blue,
                bg: Colors.blueLight,
              },
              {
                label: 'Signups',
                value: String(dashboard?.stats.registrations ?? 0),
                icon: 'person-add-outline' as const,
                color: '#4338CA',
                bg: '#EEF2FF',
              },
              {
                label: 'Conversions',
                value: String(dashboard?.stats.qualified_conversions ?? 0),
                icon: 'checkmark-circle-outline' as const,
                color: Colors.green,
                bg: Colors.greenLight,
              },
              {
                label: 'Pending ETB',
                value: `${(dashboard?.stats.pending_etb ?? 0).toLocaleString()}`,
                icon: 'time-outline' as const,
                color: Colors.goldDark,
                bg: Colors.goldLight,
              },
              {
                label: 'Available ETB',
                value: `${availableBalance.toLocaleString()}`,
                icon: 'cash-outline' as const,
                color: Colors.green,
                bg: Colors.greenLight,
              },
              {
                label: 'Paid ETB',
                value: `${(dashboard?.stats.paid_etb ?? 0).toLocaleString()}`,
                icon: 'ribbon-outline' as const,
                color: Colors.blueDark,
                bg: '#E2E8F0',
              },
            ].map((kpi) => (
              <View key={kpi.label} style={styles.kpiTile}>
                <View style={[styles.kpiIcon, { backgroundColor: kpi.bg }]}>
                  <Ionicons name={kpi.icon} size={15} color={kpi.color} />
                </View>
                <Text style={styles.kpiValue}>{kpi.value}</Text>
                <Text style={styles.kpiLabel}>{kpi.label}</Text>
              </View>
            ))}
          </View>

          {/* Tabs */}
          <View style={styles.tabBar}>
            {[
              { key: 'overview' as const, label: 'Overview' },
              { key: 'leaderboard' as const, label: 'Leaderboard' },
              { key: 'payouts' as const, label: 'Payouts' },
            ].map((tab) => {
              const active = activeTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.tabPill, active && styles.tabPillActive]}
                  onPress={() => setActiveTab(tab.key)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.tabPillText, active && styles.tabPillTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* TAB 1: Overview / Activity */}
          {activeTab === 'overview' && (
            <View style={{ gap: Spacing.md }}>
              {/* Milestone Progress Card */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionCardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sectionCardTitle}>Milestone Progress</Text>
                    <Text style={styles.sectionCardSub}>
                      {milestoneProgress.nextMilestone
                        ? `${milestoneProgress.remainingToNext} more conversion${milestoneProgress.remainingToNext === 1 ? '' : 's'} to unlock ${milestoneProgress.nextMilestone.label} (${milestoneProgress.nextMilestone.total_etb.toLocaleString()} ETB earned)`
                        : 'All ambassador milestones unlocked!'}
                    </Text>
                  </View>
                  <View style={styles.pctBadge}>
                    <Text style={styles.pctBadgeText}>{milestoneProgress.progressPct}%</Text>
                  </View>
                </View>

                <ProgressBar
                  progress={milestoneProgress.progressPct}
                  color={Colors.gold}
                  height={8}
                  style={{ marginVertical: Spacing.sm }}
                />

                <View style={styles.milestoneRow}>
                  {milestones.map((m) => {
                    const unlocked = (dashboard?.stats.qualified_conversions ?? 0) >= m.count;
                    return (
                      <View
                        key={m.count}
                        style={[
                          styles.milestoneChip,
                          unlocked && styles.milestoneChipUnlocked,
                        ]}
                      >
                        <Text
                          style={[
                            styles.milestoneChipCount,
                            unlocked && styles.milestoneChipCountUnlocked,
                          ]}
                        >
                          {m.count} → {m.total_etb.toLocaleString()} ETB
                        </Text>
                        <Text
                          style={[
                            styles.milestoneChipLabel,
                            unlocked && styles.milestoneChipLabelUnlocked,
                          ]}
                          numberOfLines={1}
                        >
                          {m.label}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>

              {/* Recent Referral Activity */}
              <View style={styles.sectionCard}>
                <Text style={styles.sectionCardTitle}>Referral Activity</Text>
                <Text style={styles.sectionCardSub}>
                  Names are masked for member privacy
                </Text>

                {!dashboard?.recent_activity.length ? (
                  <EmptyState
                    icon="people-outline"
                    title="No referrals yet"
                    subtitle="Share your code or QR link with tutors, agencies, and parents to start earning 100 ETB per verified activation."
                    style={{ padding: Spacing.xl }}
                  />
                ) : (
                  <View style={{ marginTop: Spacing.md, gap: Spacing.sm }}>
                    {dashboard.recent_activity.map((item) => {
                      const meta = getReferralStatusMeta(item.status);
                      return (
                        <View key={item.id} style={styles.activityRow}>
                          <Avatar
                            initials={item.referred_name.slice(0, 2).toUpperCase()}
                            size={40}
                            borderRadius={12}
                            color={Colors.blueLight}
                            textColor={Colors.blue}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.activityName} numberOfLines={1}>
                              {item.referred_name}
                            </Text>
                            <Text style={styles.activityMeta} numberOfLines={1}>
                              {(item.referred_role || 'member').toUpperCase()} ·{' '}
                              {formatQualifyingEvent(item.qualifying_event)}
                            </Text>
                            {!!item.registered_at && (
                              <Text style={styles.activityDate}>
                                {formatDate(item.registered_at)}
                              </Text>
                            )}
                          </View>
                          <View style={{ alignItems: 'flex-end', gap: 4 }}>
                            <View
                              style={[
                                styles.statusBadge,
                                { backgroundColor: meta.bgHex },
                              ]}
                            >
                              <Text style={[styles.statusBadgeText, { color: meta.hex }]}>
                                {meta.shortLabel}
                              </Text>
                            </View>
                            {item.reward_amount_etb > 0 && (
                              <Text style={styles.rewardAmtText}>
                                +{item.reward_amount_etb} ETB
                              </Text>
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>
          )}

          {/* TAB 2: Leaderboard */}
          {activeTab === 'leaderboard' && (
            <View style={{ gap: Spacing.md }}>
              <View style={styles.periodRow}>
                {LEADERBOARD_PERIODS.map((p) => {
                  const active = leaderboardPeriod === p.key;
                  return (
                    <TouchableOpacity
                      key={p.key}
                      style={[styles.periodChip, active && styles.periodChipActive]}
                      onPress={() => handleChangePeriod(p.key)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.periodChipText,
                          active && styles.periodChipTextActive,
                        ]}
                      >
                        {p.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {leaderboard?.current_user_entry && (
                <View style={styles.myRankCard}>
                  <View style={styles.myRankLeft}>
                    <View style={styles.rankBadgeMe}>
                      <Text style={styles.rankBadgeMeText}>
                        {leaderboard.current_user_entry.qualified_conversions > 0
                          ? `#${leaderboard.current_user_entry.rank}`
                          : '—'}
                      </Text>
                    </View>
                    <View>
                      <Text style={styles.myRankTitle}>Your Position</Text>
                      <Text style={styles.myRankSub}>
                        {leaderboard.current_user_entry.qualified_conversions} conversion
                        {leaderboard.current_user_entry.qualified_conversions === 1 ? '' : 's'} ·{' '}
                        {leaderboard.current_user_entry.total_earned_etb.toLocaleString()} ETB
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.myRankTag}>
                    {leaderboard.current_user_entry.badge_label || 'Referrer'}
                  </Text>
                </View>
              )}

              <View style={styles.sectionCard}>
                <Text style={styles.sectionCardTitle}>Top Referrers</Text>
                {loadingLeaderboard ? (
                  <View style={{ paddingVertical: Spacing['2xl'], alignItems: 'center' }}>
                    <ActivityIndicator color={Colors.blue} />
                  </View>
                ) : !leaderboard?.entries.length ? (
                  <EmptyState
                    icon="trophy-outline"
                    title="No ranked referrers yet"
                    subtitle="Be the first to convert a verified tutor, company, or parent this period!"
                    style={{ padding: Spacing.xl }}
                  />
                ) : (
                  <View style={{ marginTop: Spacing.md, gap: Spacing.sm }}>
                    {leaderboard.entries.map((entry) => {
                      const medalColor =
                        entry.rank === 1
                          ? '#F59E0B'
                          : entry.rank === 2
                          ? '#94A3B8'
                          : entry.rank === 3
                          ? '#B45309'
                          : Colors.blueLight;
                      const medalTextColor =
                        entry.rank <= 3 ? Colors.white : Colors.blue;
                      return (
                        <View
                          key={`${entry.rank}-${entry.full_name}`}
                          style={[
                            styles.leaderRow,
                            entry.is_current_user && styles.leaderRowMe,
                          ]}
                        >
                          <View style={[styles.rankCircle, { backgroundColor: medalColor }]}>
                            <Text style={[styles.rankCircleText, { color: medalTextColor }]}>
                              {entry.rank}
                            </Text>
                          </View>
                          <Avatar
                            initials={entry.full_name.slice(0, 2).toUpperCase()}
                            imageUri={entry.avatar_url || undefined}
                            size={38}
                            borderRadius={12}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.activityName} numberOfLines={1}>
                              {entry.full_name} {entry.is_current_user ? '(You)' : ''}
                            </Text>
                            <Text style={styles.activityMeta} numberOfLines={1}>
                              {entry.badge_label || (entry.role || 'member').toUpperCase()}
                            </Text>
                          </View>
                          <View style={{ alignItems: 'flex-end' }}>
                            <Text style={styles.leaderEtb}>
                              {entry.total_earned_etb.toLocaleString()} ETB
                            </Text>
                            <Text style={styles.leaderCount}>
                              {entry.qualified_conversions} converted
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>
          )}

          {/* TAB 3: Payouts */}
          {activeTab === 'payouts' && (
            <View style={styles.sectionCard}>
              <View style={styles.payoutHeaderRow}>
                <View>
                  <Text style={styles.sectionCardTitle}>Telebirr Withdrawals</Text>
                  <Text style={styles.sectionCardSub}>
                    Track your payout status and transaction references
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.smallWithdrawBtn}
                  onPress={openWithdrawModal}
                  activeOpacity={0.8}
                >
                  <Text style={styles.smallWithdrawBtnText}>+ Request</Text>
                </TouchableOpacity>
              </View>

              {!dashboard?.payout_requests.length ? (
                <EmptyState
                  icon="wallet-outline"
                  title="No withdrawals yet"
                  subtitle={`Once your available balance reaches ${minWithdrawalEtb} ETB, request a Telebirr payout here.`}
                  style={{ padding: Spacing.xl }}
                />
              ) : (
                <View style={{ marginTop: Spacing.md, gap: Spacing.sm }}>
                  {dashboard.payout_requests.map((payout) => {
                    const meta = getReferralPayoutStatusMeta(payout.status);
                    return (
                      <View key={payout.id} style={styles.payoutRow}>
                        <View style={{ flex: 1 }}>
                          <View style={styles.payoutTopLine}>
                            <Text style={styles.payoutAmount}>
                              {payout.amount_etb.toLocaleString()} ETB
                            </Text>
                            <View
                              style={[
                                styles.statusBadge,
                                { backgroundColor: meta.bgHex },
                              ]}
                            >
                              <Text style={[styles.statusBadgeText, { color: meta.hex }]}>
                                {meta.label}
                              </Text>
                            </View>
                          </View>
                          <Text style={styles.payoutDetails}>
                            Telebirr · {payout.telebirr_phone} · {payout.account_name}
                          </Text>
                          {!!payout.transaction_ref && (
                            <Text style={styles.payoutRef}>
                              Ref: {payout.transaction_ref}
                            </Text>
                          )}
                          {!!payout.rejection_reason && (
                            <Text style={styles.payoutRejection}>
                              Note: {payout.rejection_reason}
                            </Text>
                          )}
                          {!!payout.created_at && (
                            <Text style={styles.activityDate}>
                              Requested {formatDate(payout.created_at)}
                            </Text>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}
        </ScrollView>
      )}

      {/* Telebirr Withdrawal Modal */}
      <Modal
        visible={withdrawModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setWithdrawModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalCard, { paddingBottom: Math.max(insets.bottom, Spacing.xl) }]}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Withdraw via Telebirr</Text>
                <Text style={styles.modalSub}>
                  Minimum {minWithdrawalEtb} ETB · Available: {availableBalance.toLocaleString()} ETB
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setWithdrawModalVisible(false)}
                style={styles.modalCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="Close withdrawal modal"
              >
                <Ionicons name="close" size={22} color={Colors.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBalanceBox}>
              <Text style={styles.modalBalanceLabel}>Withdrawable Balance</Text>
              <Text style={styles.modalBalanceValue}>
                {availableBalance.toLocaleString()} ETB
              </Text>
            </View>

            <View style={styles.fieldLabelRow}>
              <Text style={styles.fieldLabel}>Amount (ETB)</Text>
              {availableBalance >= minWithdrawalEtb && (
                <TouchableOpacity
                  onPress={() => setAmountInput(String(Math.floor(availableBalance)))}
                >
                  <Text style={styles.maxLink}>Use Max</Text>
                </TouchableOpacity>
              )}
            </View>
            <TextInput
              style={styles.modalInput}
              placeholder={`e.g. ${minWithdrawalEtb}`}
              placeholderTextColor="#94A3B8"
              keyboardType="numeric"
              value={amountInput}
              onChangeText={(t) => setAmountInput(t.replace(/[^0-9.]/g, ''))}
            />

            <Text style={styles.fieldLabel}>Telebirr Phone Number</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="0911223344"
              placeholderTextColor="#94A3B8"
              keyboardType="phone-pad"
              value={phoneInput}
              onChangeText={(t) => setPhoneInput(t.replace(/[^0-9+]/g, ''))}
            />

            <Text style={styles.fieldLabel}>Telebirr Account Holder Name</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Full name registered on Telebirr"
              placeholderTextColor="#94A3B8"
              autoCapitalize="words"
              value={accountNameInput}
              onChangeText={setAccountNameInput}
            />

            <TouchableOpacity
              style={[styles.submitBtn, submittingPayout && { opacity: 0.7 }]}
              onPress={handleSubmitPayout}
              disabled={submittingPayout}
              activeOpacity={0.85}
            >
              {submittingPayout ? (
                <ActivityIndicator color={Colors.white} />
              ) : (
                <Text style={styles.submitBtnText}>Submit Telebirr Request</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.blueLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: Typography.xl,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  headerSub: {
    fontSize: Typography.xs,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
  },
  loadingText: {
    fontSize: Typography.sm,
    color: Colors.textSecondary,
  },
  scrollContent: {
    padding: Spacing.xl,
    gap: Spacing.md,
    paddingBottom: 60,
  },
  heroCard: {
    backgroundColor: Colors.blueDark,
    borderRadius: Radius['2xl'],
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: 'rgba(201, 168, 76, 0.35)',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
    gap: 8,
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  heroBadgeText: {
    fontSize: 10,
    fontWeight: Typography.bold,
    color: Colors.gold,
    letterSpacing: 0.5,
  },
  rewardPill: {
    backgroundColor: Colors.gold,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  rewardPillText: {
    fontSize: 11,
    fontWeight: Typography.bold,
    color: Colors.blueDark,
  },
  heroTitle: {
    fontSize: Typography['2xl'],
    fontWeight: Typography.bold,
    color: Colors.white,
    marginBottom: 4,
  },
  heroSub: {
    fontSize: Typography.sm,
    color: 'rgba(255,255,255,0.8)',
    lineHeight: 19,
  },
  shareRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  shareBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: Radius.xl,
  },
  shareBtnNative: {
    backgroundColor: Colors.blueDark,
  },
  shareBtnTelegram: {
    backgroundColor: '#0088CC',
  },
  shareBtnWhatsApp: {
    backgroundColor: '#16A34A',
  },
  shareBtnTextWhite: {
    color: Colors.white,
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
  },
  walletCard: {
    backgroundColor: Colors.white,
    borderRadius: Radius['2xl'],
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  walletTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  walletLabel: {
    fontSize: 10,
    fontWeight: Typography.bold,
    color: Colors.textSecondary,
    letterSpacing: 0.5,
  },
  walletAmountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
    marginTop: 4,
  },
  walletCurrency: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.blue,
  },
  walletAmount: {
    fontSize: Typography['4xl'],
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  walletReserved: {
    fontSize: Typography.xs,
    color: Colors.goldDark,
    fontWeight: Typography.semibold,
    marginTop: 2,
  },
  withdrawBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.blue,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radius.lg,
  },
  withdrawBtnMuted: {
    backgroundColor: '#64748B',
  },
  withdrawBtnText: {
    color: Colors.white,
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
  },
  walletHint: {
    fontSize: Typography.xs,
    color: Colors.textSecondary,
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  kpiTile: {
    width: '31.5%',
    backgroundColor: Colors.white,
    borderRadius: Radius.xl,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  kpiIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  kpiValue: {
    fontSize: Typography.xl,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  kpiLabel: {
    fontSize: 10,
    color: Colors.textSecondary,
    marginTop: 2,
    textAlign: 'center',
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: Radius.xl,
    padding: 4,
    gap: 4,
  },
  tabPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: Radius.lg,
    alignItems: 'center',
  },
  tabPillActive: {
    backgroundColor: Colors.white,
  },
  tabPillText: {
    fontSize: Typography.sm,
    fontWeight: Typography.semibold,
    color: '#475569',
  },
  tabPillTextActive: {
    color: Colors.blueDark,
    fontWeight: Typography.bold,
  },
  sectionCard: {
    backgroundColor: Colors.white,
    borderRadius: Radius['2xl'],
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sectionCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  sectionCardTitle: {
    fontSize: Typography.lg,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  sectionCardSub: {
    fontSize: Typography.xs,
    color: Colors.textSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  pctBadge: {
    backgroundColor: Colors.goldLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  pctBadgeText: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: Colors.goldDark,
  },
  milestoneRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs + 2,
    marginTop: Spacing.xs,
  },
  milestoneChip: {
    width: '48.5%',
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.lg,
    padding: Spacing.sm,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  milestoneChipUnlocked: {
    backgroundColor: Colors.goldLight,
    borderColor: Colors.gold,
  },
  milestoneChipCount: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: '#334155',
  },
  milestoneChipCountUnlocked: {
    color: Colors.goldDark,
  },
  milestoneChipLabel: {
    fontSize: 10,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  milestoneChipLabelUnlocked: {
    color: '#78350F',
    fontWeight: Typography.semibold,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  activityName: {
    fontSize: Typography.md,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  activityMeta: {
    fontSize: Typography.xs,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  activityDate: {
    fontSize: 10,
    color: '#94A3B8',
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: Typography.bold,
  },
  rewardAmtText: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: Colors.green,
  },
  periodRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  periodChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radius.lg,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  periodChipActive: {
    backgroundColor: Colors.blueDark,
    borderColor: Colors.blueDark,
  },
  periodChipText: {
    fontSize: Typography.xs,
    fontWeight: Typography.semibold,
    color: '#475569',
  },
  periodChipTextActive: {
    color: Colors.white,
    fontWeight: Typography.bold,
  },
  myRankCard: {
    backgroundColor: '#EFF6FF',
    borderRadius: Radius.xl,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  myRankLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  rankBadgeMe: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankBadgeMeText: {
    color: Colors.white,
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
  },
  myRankTitle: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.blueDark,
  },
  myRankSub: {
    fontSize: Typography.xs,
    color: '#1E40AF',
    marginTop: 1,
  },
  myRankTag: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: Colors.blue,
  },
  leaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 2,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  leaderRowMe: {
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.lg,
  },
  rankCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankCircleText: {
    fontSize: 11,
    fontWeight: Typography.bold,
  },
  leaderEtb: {
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
    color: Colors.green,
  },
  leaderCount: {
    fontSize: 10,
    color: Colors.textSecondary,
  },
  payoutHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  smallWithdrawBtn: {
    backgroundColor: Colors.blue,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.lg,
  },
  smallWithdrawBtnText: {
    color: Colors.white,
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
  },
  payoutRow: {
    paddingVertical: Spacing.sm + 2,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  payoutTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  payoutAmount: {
    fontSize: Typography.lg,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  payoutDetails: {
    fontSize: Typography.xs,
    color: '#334155',
    fontWeight: Typography.medium,
  },
  payoutRef: {
    fontSize: 11,
    color: Colors.green,
    fontWeight: Typography.semibold,
    marginTop: 2,
  },
  payoutRejection: {
    fontSize: 11,
    color: Colors.red,
    marginTop: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: Colors.white,
    borderTopLeftRadius: Radius['2xl'],
    borderTopRightRadius: Radius['2xl'],
    padding: Spacing.xl,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
  },
  modalTitle: {
    fontSize: Typography.xl,
    fontWeight: Typography.bold,
    color: Colors.text,
  },
  modalSub: {
    fontSize: Typography.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalBalanceBox: {
    backgroundColor: Colors.blueLight,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  modalBalanceLabel: {
    fontSize: Typography.sm,
    color: Colors.blueDark,
    fontWeight: Typography.medium,
  },
  modalBalanceValue: {
    fontSize: Typography.base,
    color: Colors.blue,
    fontWeight: Typography.bold,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.sm,
    marginBottom: 4,
  },
  fieldLabel: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: '#334155',
    marginTop: Spacing.sm,
    marginBottom: 4,
  },
  maxLink: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: Colors.blue,
  },
  modalInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 11,
    fontSize: Typography.md,
    color: Colors.text,
  },
  submitBtn: {
    backgroundColor: Colors.blue,
    borderRadius: Radius.xl,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: Spacing.xl,
    marginBottom: Spacing.sm,
  },
  submitBtnText: {
    color: Colors.white,
    fontSize: Typography.base,
    fontWeight: Typography.bold,
  },
});

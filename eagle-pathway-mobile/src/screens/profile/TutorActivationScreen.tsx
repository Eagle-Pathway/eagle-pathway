import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  RefreshControl,
  Linking,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import {
  TUTOR_LISTING_FEE_ETB,
  EAGLE_OFFICIAL_PAYMENT_CHANNELS,
  getTutorMissingFields,
  getTutorActivationDisplayState,
  isTutorListingActive,
  formatDate,
} from '@eagle-pathway/shared';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { Button, Card } from '@/components/common';
import { supabase } from '@/services/supabase';
import { paymentsService } from '@/services/payments';
import { useAuthStore } from '@/store/authStore';
import { toast } from '@/utils/toast';
import { showError } from '@/utils/errorHandler';

interface PaymentRow {
  id: string;
  method: 'telebirr' | 'cbe';
  amount: number;
  transaction_id: string;
  status: string;
  verification_status: string;
  admin_notes?: string | null;
  created_at: string;
}

export default function TutorActivationScreen() {
  const { user, loadProfile } = useAuthStore();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tutor, setTutor] = useState<any | null>(null);
  const [tutorApp, setTutorApp] = useState<any | null>(null);
  const [payments, setPayments] = useState<PaymentRow[]>([]);

  const [method, setMethod] = useState<'telebirr' | 'cbe'>('telebirr');
  const [transactionRef, setTransactionRef] = useState('');
  const [receiptFile, setReceiptFile] = useState<{ uri: string; name: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadState = useCallback(async (silent = false) => {
    if (!user?.id) return;
    if (!silent) setLoading(true);
    else setRefreshing(true);

    try {
      const [{ data: tutorRow }, { data: appRow }, { data: payRows }] = await Promise.all([
        supabase
          .from('tutors')
          .select('id, is_verified, hourly_rate, subjects, listing_payment_status, listing_fee_amount, listing_paid_at')
          .eq('user_id', user.id)
          .maybeSingle(),
        supabase
          .from('tutor_applications')
          .select('*')
          .eq('tutor_id', user.id)
          .maybeSingle(),
        supabase
          .from('payments')
          .select('id, method, amount, transaction_id, status, verification_status, admin_notes, created_at')
          .eq('user_id', user.id)
          .eq('payment_type', 'tutor_listing')
          .order('created_at', { ascending: false }),
      ]);

      setTutor(tutorRow || null);
      setTutorApp(appRow || null);
      setPayments((payRows as PaymentRow[]) || []);
    } catch (err) {
      showError(err, 'Unable to load activation status');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      loadState();
    }, [loadState])
  );

  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel(`mobile-tutor-activation-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tutors', filter: `user_id=eq.${user.id}` },
        () => {
          loadState(true);
          loadProfile().catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payments', filter: `user_id=eq.${user.id}` },
        () => {
          loadState(true);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tutor_applications', filter: `tutor_id=eq.${user.id}` },
        () => {
          loadState(true);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, loadState, loadProfile]);

  const missingProfileFields = getTutorMissingFields(user as any, tutorApp, tutor);
  const latestPayment = payments[0] || null;
  const activationState = getTutorActivationDisplayState(tutor, latestPayment);
  const effectiveStatus: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded' | 'revoked' =
    activationState === 'active' ? 'paid' : activationState;

  const copyAccount = async (label: string, value: string) => {
    await Clipboard.setStringAsync(value);
    toast.success('Copied', `${label} copied to clipboard.`);
  };

  const pickScreenshot = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (!res.canceled && res.assets?.[0]) {
      const asset = res.assets[0];
      setReceiptFile({
        uri: asset.uri,
        name: asset.fileName || `receipt_${Date.now()}.jpg`,
      });
    }
  };

  const handleSubmit = async () => {
    if (!user?.id || submitting) return;

    if (missingProfileFields.length > 0) {
      toast.warning('Complete Profile First', 'Please finish your tutor profile and hourly rate before paying.');
      router.push('/profile/edit');
      return;
    }

    if (effectiveStatus === 'revoked') {
      toast.info(
        'Verification Paused',
        'Your 999 ETB fee is already paid. Contact @eagle_tutorials_services on Telegram to restore verification.'
      );
      return;
    }

    if (effectiveStatus === 'paid') {
      toast.success('Already Active', 'Your tutor listing is already verified and active.');
      return;
    }

    if (effectiveStatus === 'pending') {
      toast.info('Verification Pending', 'Your previous submission is currently being verified.');
      return;
    }

    const cleanRef = transactionRef.trim();
    if (!cleanRef && !receiptFile) {
      toast.warning('Details Required', 'Enter your transaction reference ID or attach a receipt screenshot.');
      return;
    }

    setSubmitting(true);
    try {
      const finalTxnId = cleanRef || `SCREENSHOT_${Date.now()}_${user.id.slice(0, 6)}`;
      await paymentsService.submitPaymentReceipt({
        userId: user.id,
        paymentType: 'tutor_listing',
        method,
        amount: TUTOR_LISTING_FEE_ETB,
        transactionId: finalTxnId,
        fileUri: receiptFile?.uri,
        fileName: receiptFile?.name,
      });

      toast.info(
        'Submitted for Manual Verification',
        'Please send your payment screenshot to @eagle_tutorials_services on Telegram for activation.'
      );

      setTransactionRef('');
      setReceiptFile(null);
      await loadState(true);
      await loadProfile().catch(() => {});
    } catch (err) {
      showError(err, 'Payment Submission Failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))}
          style={s.backBtn}
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Tutor Activation ({TUTOR_LISTING_FEE_ETB} ETB)</Text>
        <TouchableOpacity
          onPress={() => loadState(true)}
          style={s.refreshBtn}
          disabled={refreshing}
        >
          <Ionicons name="refresh" size={18} color={Colors.blue} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 120, gap: Spacing.md }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadState(true)} tintColor={Colors.blue} />}
      >
        {/* Status Card */}
        {effectiveStatus === 'paid' ? (
          <Card style={s.paidCard}>
            <View style={s.statusRow}>
              <Ionicons name="checkmark-circle" size={26} color="#059669" />
              <View style={{ flex: 1 }}>
                <Text style={s.paidTitle}>Tutor Listing Active! 🎉</Text>
                <Text style={s.paidSub}>
                  Your one-time {TUTOR_LISTING_FEE_ETB} ETB registration fee is verified. You are visible to students and can apply to open tutoring jobs.
                </Text>
              </View>
            </View>
            <Button
              title="Browse Tutoring Jobs"
              onPress={() => router.replace('/(tabs)/explore')}
              style={{ marginTop: Spacing.md }}
              fullWidth
            />
          </Card>
        ) : effectiveStatus === 'revoked' ? (
          <Card style={s.pendingCard}>
            <View style={s.statusRow}>
              <Ionicons name="alert-circle" size={24} color="#D97706" />
              <View style={{ flex: 1 }}>
                <Text style={s.pendingTitle}>Verification Paused / Under Review</Text>
                <Text style={s.pendingSub}>
                  Your {TUTOR_LISTING_FEE_ETB} ETB registration fee is already paid, so you do not need to pay again. Please message {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} on Telegram to resolve your verification status.
                </Text>
              </View>
            </View>
            <Button
              title="Refresh Status"
              variant="outline"
              onPress={() => loadState(true)}
              loading={refreshing}
              style={{ marginTop: Spacing.md }}
              fullWidth
            />
          </Card>
        ) : effectiveStatus === 'pending' ? (
          <Card style={s.pendingCard}>
            <View style={s.statusRow}>
              <Ionicons name="time" size={24} color="#D97706" />
              <View style={{ flex: 1 }}>
                <Text style={s.pendingTitle}>Verification Pending</Text>
                <Text style={s.pendingSub}>
                  Ref: {latestPayment?.transaction_id}. We are verifying your {TUTOR_LISTING_FEE_ETB} ETB receipt. For fastest activation, message {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} on Telegram.
                </Text>
              </View>
            </View>
            <Button
              title="Refresh Payment Status"
              variant="outline"
              onPress={() => loadState(true)}
              loading={refreshing}
              style={{ marginTop: Spacing.md }}
              fullWidth
            />
          </Card>
        ) : effectiveStatus === 'failed' ? (
          <Card style={s.failedCard}>
            <View style={s.statusRow}>
              <Ionicons name="close-circle" size={24} color="#DC2626" />
              <View style={{ flex: 1 }}>
                <Text style={s.failedTitle}>Previous Verification Failed</Text>
                <Text style={s.failedSub}>
                  {latestPayment?.admin_notes || 'Please verify your receipt details and retry payment submission below.'}
                </Text>
              </View>
            </View>
          </Card>
        ) : null}

        {effectiveStatus !== 'paid' && tutorApp?.status === 'rejected' && (
          <Card style={s.failedCard}>
            <View style={s.statusRow}>
              <Ionicons name="close-circle" size={24} color="#DC2626" />
              <View style={{ flex: 1 }}>
                <Text style={s.failedTitle}>Tutor Application Not Approved</Text>
                <Text style={s.failedSub}>
                  Reason: {tutorApp.rejection_reason || tutorApp.rejection_reason_category || 'Your tutor application requires updates before approval.'}
                </Text>
              </View>
            </View>
          </Card>
        )}

        {/* Profile Prerequisite Gate */}
        {missingProfileFields.length > 0 && effectiveStatus !== 'paid' && effectiveStatus !== 'revoked' && (
          <Card style={s.pendingCard}>
            <Text style={s.pendingTitle}>Step 1: Complete Your Profile First</Text>
            <Text style={s.pendingSub}>
              Missing: {missingProfileFields.join(', ')}.
            </Text>
            <Button
              title="Complete Profile & Set Rate"
              onPress={() => router.push('/profile/edit')}
              style={{ marginTop: Spacing.sm }}
              fullWidth
            />
          </Card>
        )}

        {/* Fee Disclosure & Accounts */}
        {effectiveStatus !== 'paid' && effectiveStatus !== 'revoked' && (
          <>
            <Card>
              <Text style={s.sectionTag}>ONE-TIME REGISTRATION FEE</Text>
              <Text style={s.feeBig}>{TUTOR_LISTING_FEE_ETB} ETB</Text>
              <Text style={s.desc}>
                Activates your verified public tutor profile and unlocks tutoring job proposals across web &amp; mobile.
              </Text>
            </Card>

            <Card>
              <Text style={s.cardTitle}>Official Payment Instructions</Text>

              <View style={s.accountBox}>
                <View style={s.accountHeader}>
                  <Text style={s.accountLabel}>Telebirr ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.name})</Text>
                  <TouchableOpacity onPress={() => copyAccount('Telebirr number', EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber)}>
                    <Text style={s.copyText}>Copy</Text>
                  </TouchableOpacity>
                </View>
                <Text style={s.accountNumber}>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber}</Text>
              </View>

              <View style={[s.accountBox, { backgroundColor: '#F5F3FF', borderColor: '#DDD6FE' }]}>
                <View style={s.accountHeader}>
                  <Text style={[s.accountLabel, { color: '#5B21B6' }]}>
                    CBE ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.name})
                  </Text>
                  <TouchableOpacity onPress={() => copyAccount('CBE account', EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.accountNumber)}>
                    <Text style={[s.copyText, { color: '#5B21B6' }]}>Copy</Text>
                  </TouchableOpacity>
                </View>
                <Text style={s.accountNumber}>{EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.accountNumber}</Text>
              </View>

              <TouchableOpacity
                style={s.telegramBtn}
                onPress={() => Linking.openURL(EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url)}
                activeOpacity={0.85}
              >
                <Ionicons name="paper-plane" size={16} color={Colors.white} />
                <Text style={s.telegramBtnText}>
                  Send Screenshot on Telegram ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle})
                </Text>
              </TouchableOpacity>
              <Text style={s.helperText}>
                After transferring {TUTOR_LISTING_FEE_ETB} ETB, send your screenshot to {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} on Telegram for manual verification and activation, or attach your receipt below.
              </Text>
            </Card>

            {/* Submission Form */}
            <Card>
              <Text style={s.cardTitle}>Submit Receipt for Verification</Text>

              <View style={s.methodRow}>
                <TouchableOpacity
                  style={[s.methodChip, method === 'telebirr' && s.methodActive]}
                  onPress={() => setMethod('telebirr')}
                >
                  <Text style={[s.methodText, method === 'telebirr' && s.methodTextActive]}>Telebirr</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.methodChip, method === 'cbe' && s.methodActive]}
                  onPress={() => setMethod('cbe')}
                >
                  <Text style={[s.methodText, method === 'cbe' && s.methodTextActive]}>CBE Bank</Text>
                </TouchableOpacity>
              </View>

              <Text style={s.fieldLabel}>Transaction Reference ID (Optional if screenshot attached)</Text>
              <TextInput
                style={s.input}
                value={transactionRef}
                onChangeText={setTransactionRef}
                placeholder={method === 'telebirr' ? 'e.g. DHB2P3E7LW' : 'e.g. FT26222VM9M4'}
                placeholderTextColor={Colors.textSecondary}
                editable={effectiveStatus !== 'pending' && missingProfileFields.length === 0}
              />

              <TouchableOpacity
                style={s.uploadBox}
                onPress={pickScreenshot}
                disabled={effectiveStatus === 'pending' || missingProfileFields.length > 0}
                activeOpacity={0.8}
              >
                <Ionicons name="cloud-upload-outline" size={20} color={Colors.blue} />
                <Text style={s.uploadText}>
                  {receiptFile ? `Selected: ${receiptFile.name}` : 'Upload Receipt Screenshot'}
                </Text>
              </TouchableOpacity>

              <Button
                title={
                  effectiveStatus === 'pending'
                    ? 'Verification In Progress…'
                    : effectiveStatus === 'failed'
                    ? `Retry Verification (${TUTOR_LISTING_FEE_ETB} ETB)`
                    : `Submit ${TUTOR_LISTING_FEE_ETB} ETB Payment`
                }
                onPress={handleSubmit}
                loading={submitting}
                disabled={loading || submitting || effectiveStatus === 'pending' || missingProfileFields.length > 0}
                fullWidth
              />
            </Card>
          </>
        )}

        {/* Payment History */}
        {payments.length > 0 && (
          <Card>
            <Text style={s.cardTitle}>Transaction History</Text>
            {payments.map((p) => (
              <View key={p.id} style={s.historyRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.historyMethod}>
                    {p.method.toUpperCase()} · {p.amount} ETB
                  </Text>
                  <Text style={s.historyRef} numberOfLines={1}>
                    {p.transaction_id} · {formatDate(p.created_at)}
                  </Text>
                </View>
                <View
                  style={[
                    s.historyBadge,
                    p.verification_status === 'verified'
                      ? { backgroundColor: '#DCFCE7' }
                      : p.verification_status === 'rejected' || p.status === 'failed'
                      ? { backgroundColor: '#FEE2E2' }
                      : { backgroundColor: '#FEF3C7' },
                  ]}
                >
                  <Text
                    style={[
                      s.historyBadgeText,
                      p.verification_status === 'verified'
                        ? { color: '#166534' }
                        : p.verification_status === 'rejected' || p.status === 'failed'
                        ? { color: '#991B1B' }
                        : { color: '#92400E' },
                    ]}
                  >
                    {p.verification_status === 'verified'
                      ? 'Verified'
                      : p.verification_status === 'rejected' || p.status === 'failed'
                      ? 'Failed'
                      : 'Pending'}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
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
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    backgroundColor: Colors.card,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.grayLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.text },
  paidCard: { backgroundColor: '#ECFDF5', borderColor: '#6EE7B7', borderWidth: 1.5 },
  pendingCard: { backgroundColor: '#FFFBEB', borderColor: '#FCD34D', borderWidth: 1.5 },
  failedCard: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1.5 },
  statusRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  paidTitle: { fontSize: Typography.md, fontWeight: Typography.bold, color: '#065F46' },
  paidSub: { fontSize: Typography.xs, color: '#047857', marginTop: 2, lineHeight: 18 },
  pendingTitle: { fontSize: Typography.md, fontWeight: Typography.bold, color: '#92400E' },
  pendingSub: { fontSize: Typography.xs, color: '#78350F', marginTop: 2, lineHeight: 18 },
  failedTitle: { fontSize: Typography.md, fontWeight: Typography.bold, color: '#991B1B' },
  failedSub: { fontSize: Typography.xs, color: '#7F1D1D', marginTop: 2, lineHeight: 18 },
  sectionTag: { fontSize: 10, fontWeight: Typography.bold, color: Colors.blue, letterSpacing: 0.8 },
  feeBig: { fontSize: 28, fontWeight: Typography.bold, color: Colors.text, marginTop: 4 },
  desc: { fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 6, lineHeight: 18 },
  cardTitle: { fontSize: Typography.base, fontWeight: Typography.bold, color: Colors.text, marginBottom: Spacing.sm },
  accountBox: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
  },
  accountHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  accountLabel: { fontSize: 11, fontWeight: Typography.bold, color: '#065F46' },
  copyText: { fontSize: 11, fontWeight: Typography.bold, color: '#065F46', textDecorationLine: 'underline' },
  accountNumber: { fontSize: 16, fontWeight: Typography.bold, color: Colors.text, marginTop: 4 },
  telegramBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#0284C7',
    borderRadius: Radius.lg,
    paddingVertical: 11,
    paddingHorizontal: 14,
    marginTop: 4,
  },
  telegramBtnText: { color: Colors.white, fontSize: Typography.xs, fontWeight: Typography.bold },
  helperText: { fontSize: 11, color: Colors.textSecondary, marginTop: 8, lineHeight: 16 },
  methodRow: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.md },
  methodChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  methodActive: { borderColor: Colors.blue, backgroundColor: '#EFF6FF' },
  methodText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: Colors.textSecondary },
  methodTextActive: { color: Colors.blue, fontWeight: Typography.bold },
  fieldLabel: { fontSize: 11, fontWeight: Typography.semibold, color: Colors.textSecondary, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: Typography.sm,
    color: Colors.text,
    backgroundColor: Colors.bg,
    marginBottom: Spacing.md,
  },
  uploadBox: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Colors.blue,
    borderRadius: Radius.lg,
    paddingVertical: 14,
    paddingHorizontal: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    marginBottom: Spacing.md,
  },
  uploadText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: Colors.blue },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    gap: 8,
  },
  historyMethod: { fontSize: Typography.xs, fontWeight: Typography.bold, color: Colors.text },
  historyRef: { fontSize: 11, color: Colors.textSecondary, marginTop: 2 },
  historyBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  historyBadgeText: { fontSize: 10, fontWeight: Typography.bold },
});

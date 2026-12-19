import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { buildQrSvgPathData, buildReferralShareUrl } from '@eagle-pathway/shared';
import { Colors, Radius, Shadow, Spacing, Typography } from '@/utils/theme';

interface ReferralQrCardProps {
  referralCode: string;
  shareUrl: string;
  size?: number;
  onCopyCode: () => void;
  onCopyLink: () => void;
}

export const ReferralQrCard: React.FC<ReferralQrCardProps> = ({
  referralCode,
  shareUrl,
  size = 176,
  onCopyCode,
  onCopyLink,
}) => {
  const targetUrl = shareUrl || buildReferralShareUrl(referralCode);

  const qrSvg = useMemo(() => {
    try {
      return buildQrSvgPathData(targetUrl, { quietZone: 3 });
    } catch {
      return null;
    }
  }, [targetUrl]);

  return (
    <View style={[styles.card, Shadow.sm]}>
      <View style={styles.headerRow}>
        <View style={styles.badgePill}>
          <Ionicons name="qr-code-outline" size={14} color={Colors.blue} />
          <Text style={styles.badgeText}>SCAN OR SHARE YOUR LINK</Text>
        </View>
      </View>

      <View style={styles.qrFrame}>
        {qrSvg ? (
          <Svg
            width={size}
            height={size}
            viewBox={`0 0 ${qrSvg.viewBoxSize} ${qrSvg.viewBoxSize}`}
            accessibilityLabel={`Referral QR code for ${referralCode}`}
          >
            <Rect width={qrSvg.viewBoxSize} height={qrSvg.viewBoxSize} fill="#FFFFFF" />
            <Path d={qrSvg.d} fill="#0F172A" />
          </Svg>
        ) : (
          <View style={[styles.qrFallback, { width: size, height: size }]}>
            <Ionicons name="qr-code" size={56} color={Colors.blueDark} />
          </View>
        )}
      </View>

      <View style={styles.codeBox}>
        <View style={{ flex: 1 }}>
          <Text style={styles.codeLabel}>YOUR UNIQUE REFERRAL CODE</Text>
          <Text style={styles.codeValue} selectable>
            {referralCode || '—'}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.copyCodeBtn}
          onPress={onCopyCode}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Copy referral code"
        >
          <Ionicons name="copy-outline" size={16} color={Colors.white} />
          <Text style={styles.copyCodeBtnText}>Copy</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={styles.linkRow}
        onPress={onCopyLink}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel="Copy referral link"
      >
        <Ionicons name="link-outline" size={16} color={Colors.blue} />
        <Text style={styles.linkText} numberOfLines={1} ellipsizeMode="middle">
          {targetUrl}
        </Text>
        <Text style={styles.copyLinkText}>Copy Link</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.white,
    borderRadius: Radius['2xl'],
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: Spacing.lg,
    alignItems: 'center',
  },
  headerRow: {
    width: '100%',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.blueLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: Typography.bold,
    color: Colors.blue,
    letterSpacing: 0.5,
  },
  qrFrame: {
    padding: Spacing.md,
    backgroundColor: Colors.white,
    borderRadius: Radius.xl,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.lg,
  },
  qrFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.lg,
  },
  codeBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  codeLabel: {
    fontSize: 10,
    fontWeight: Typography.bold,
    color: Colors.textSecondary,
    letterSpacing: 0.4,
  },
  codeValue: {
    fontSize: Typography['2xl'],
    fontWeight: Typography.bold,
    color: Colors.blueDark,
    letterSpacing: 2,
    marginTop: 2,
  },
  copyCodeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.blue,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: Radius.lg,
  },
  copyCodeBtnText: {
    color: Colors.white,
    fontSize: Typography.sm,
    fontWeight: Typography.bold,
  },
  linkRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  linkText: {
    flex: 1,
    fontSize: Typography.xs,
    color: '#1E3A8A',
    fontWeight: Typography.medium,
  },
  copyLinkText: {
    fontSize: Typography.xs,
    fontWeight: Typography.bold,
    color: Colors.blue,
  },
});

import React, { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  ActivityIndicator, TextInput, Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { toast } from '@/utils/toast';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { Avatar, CustomModal } from '@/components/common';
import { scholarshipsService } from '@/services/scholarships';
import { getUserRole } from '@/utils/role';
import { TUTOR_LISTING_FEE_ETB } from '@eagle-pathway/shared';
import { useAuthStore } from '@/store/authStore';
import { useScholarshipStore } from '@/store/scholarshipStore';
import { useDocumentStore } from '@/store/documentStore';
import { useNotificationStore } from '@/store/notificationStore';
import { useParentStore } from '@/store/parentStore';
import { supabase } from '@/services/supabase';
import { showError } from '@/utils/errorHandler';
import { rateAppService } from '@/utils/rateApp';

export function ProfileScreen() {
  const { user, signOut, uploadAvatar } = useAuthStore();
  const { applications, savedScholarshipIds } = useScholarshipStore();
  const { documents } = useDocumentStore();
  const { unreadCount } = useNotificationStore();
  const { inviteParent, linkStudent, loadPendingLinks, verifyLink, removeLink } = useParentStore();
  const [uploading, setUploading] = useState(false);
  const [pendingLinks, setPendingLinks] = useState<any[]>([]);
  const [linkingPhone, setLinkingPhone] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  const [openJobsCount, setOpenJobsCount] = useState(0);
  const [signOutVisible, setSignOutVisible] = useState(false);

  const initials = user?.full_name?.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) || 'EP';
  const role = getUserRole(user);

  useEffect(() => {
    if (user) {
      loadPendingLinks(user.id, role as any)
        .then(setPendingLinks)
        .catch(console.error);
    }
    if (role === 'tutor') {
      supabase.from('tutor_job_posts').select('id', { count: 'exact', head: true }).eq('status', 'open').then(({ count, error }) => {
        if (error) console.error(error);
        else if (count !== null) setOpenJobsCount(count);
      });
    }
  }, [user?.id, role]);

  const handlePickAvatar = async () => {
    try {
      const result = await scholarshipsService.pickDocument();
      if (result.canceled || !result.assets?.[0] || !user) return;

      setUploading(true);
      const asset = result.assets[0];
      await uploadAvatar(asset.uri, asset.name || 'avatar.jpg');
      toast.success('Success', 'Profile picture updated!');
    } catch (e: any) {
      showError(e, 'Failed to Update Avatar');
    } finally {
      setUploading(false);
    }
  };

  const confirmSignOut = async () => {
    setSignOutVisible(false);
    await signOut();
    router.replace('/(auth)/splash');
  };

  const handleLinkAction = async () => {
    if (!user) return;
    if (!linkingPhone) return toast.warning('Phone Required', 'Please enter a phone number');
    setIsLinking(true);
    try {
      if (role === 'student') {
        await inviteParent(user.id, linkingPhone);
        toast.success('Invitation Sent', 'Invitation sent to your parent! They need to verify it in their app.');
      } else {
        await linkStudent(user!.id, linkingPhone);
        toast.success('Link Sent', 'Link request sent to the student!');
      }
      setLinkingPhone('');
      const updated = await loadPendingLinks(user!.id, role as any);
      setPendingLinks(updated);
    } catch (e: any) {
      showError(e, 'Link Failed');
    } finally {
      setIsLinking(false);
    }
  };

  const handleVerifyLink = async (linkId: string) => {
    try {
      await verifyLink(linkId);
      toast.success('Verified!', 'Link verified successfully!');
      const updated = await loadPendingLinks(user!.id, role as any);
      setPendingLinks(updated);
    } catch (e: any) {
      toast.error('Verification Failed', 'Failed to verify link');
    }
  };

  const MENU_ITEMS: Array<{
    iconName: keyof typeof Ionicons.glyphMap;
    label: string;
    badge: string | null;
    bgColor: string;
    iconColor: string;
    route?: string;
    onPress?: () => void;
  }> = [
      ...(role === 'company'
        ? [
          { iconName: 'business-outline' as const, label: 'Company Profile', badge: null, bgColor: '#EFF6FF', iconColor: Colors.blue, route: '/company-profile' },
          { iconName: 'shield-checkmark-outline' as const, label: 'Company Activation', badge: `${TUTOR_LISTING_FEE_ETB} ETB`, bgColor: '#FEF3C7', iconColor: Colors.goldDark, route: '/company-activation' },
          { iconName: 'briefcase-outline' as const, label: 'Company Vacancies', badge: null, bgColor: '#ECFDF5', iconColor: '#059669', route: '/company-vacancies' },
        ]
        : role === 'tutor'
        ? [
          { iconName: 'shield-checkmark-outline' as const, label: 'Listing Activation', badge: `${TUTOR_LISTING_FEE_ETB} ETB`, bgColor: '#EFF6FF', iconColor: Colors.blue, route: '/tutor-activation' },
          { iconName: 'briefcase-outline' as const, label: 'Tutor Jobs', badge: openJobsCount > 0 ? `${openJobsCount} open` : null, bgColor: '#FFF7ED', iconColor: Colors.orange, route: '/tutor-jobs' },
          { iconName: 'document-text-outline' as const, label: 'My Applications', badge: null, bgColor: '#F0FDF4', iconColor: Colors.green, route: '/my-applications' },
        ]
        : [
          { iconName: 'school-outline' as const, label: 'Become an Eagle Tutor', badge: 'Apply to Teach', bgColor: '#ECFDF5', iconColor: '#059669', route: '/apply-job' },
        ]),
      { iconName: 'gift-outline' as const, label: 'Refer & Earn (100 ETB)', badge: 'Telebirr', bgColor: Colors.goldLight, iconColor: Colors.goldDark, route: '/referrals' },
      { iconName: 'bar-chart-outline' as const, label: 'My Progress', badge: null, bgColor: '#EFF6FF', iconColor: Colors.blue, route: '/progress' },
      { iconName: 'school-outline' as const, label: 'Scholarship Apps', badge: `${applications.filter(a => !['accepted', 'rejected'].includes(a.status)).length} Active`, bgColor: '#FEFCE8', iconColor: Colors.goldDark, route: '/tracker' },
      { iconName: 'folder-open-outline' as const, label: 'Documents', badge: documents.filter(d => d.status !== 'approved').length > 0 ? 'Action needed' : null, bgColor: '#F0FDF4', iconColor: Colors.green, route: '/documents' },
      { iconName: 'mail-outline' as const, label: 'Recommendation Letters', badge: null, bgColor: '#EFF6FF', iconColor: Colors.blue, route: '/recommendations' },
      { iconName: 'trophy-outline' as const, label: 'Success Stories', badge: null, bgColor: '#FEFCE8', iconColor: Colors.goldDark, route: '/success-stories' },
      { iconName: 'book-outline' as const, label: 'Resources', badge: null, bgColor: '#EFF6FF', iconColor: Colors.blue, route: '/resources' },
      { iconName: 'calendar-outline' as const, label: 'My Bookings', badge: null, bgColor: '#F3F4F6', iconColor: Colors.textSecondary, route: '/(tabs)/bookings' },
      { iconName: 'notifications-outline' as const, label: 'Notifications', badge: unreadCount > 0 ? `${unreadCount} New` : null, bgColor: '#EFF6FF', iconColor: Colors.blue, route: '/notifications' },
      { iconName: 'star-outline' as const, label: 'Rate Eagle Pathway', badge: 'Play Store', bgColor: '#FEF3C7', iconColor: Colors.goldDark, onPress: () => rateAppService.openPlayStore() },
      { iconName: 'settings-outline' as const, label: 'Settings', badge: null, bgColor: '#F3F4F6', iconColor: Colors.textSecondary, route: '/settings' },
    ];

  return (
    <SafeAreaView style={[CommonStyles.screenBg, { backgroundColor: Colors.blueDark }]} edges={['top', 'bottom']}>
      <ScrollView style={{ flex: 1, backgroundColor: Colors.bg }} contentContainerStyle={{ paddingBottom: 60 }}>
        <View style={profStyles.hero}>
          <TouchableOpacity onPress={handlePickAvatar} disabled={uploading} activeOpacity={0.8}>
            <Avatar
              initials={initials}
              imageUri={user?.avatar_url}
              size={90}
              borderRadius={30}
              color={Colors.gold}
              style={{ marginBottom: Spacing.md, borderWidth: 3, borderColor: 'rgba(255,255,255,0.3)' }}
            />
            <View style={profStyles.editBadge}>
              {uploading ? (
                <ActivityIndicator size="small" color={Colors.white} />
              ) : (
                <Ionicons name="pencil" size={12} color={Colors.white} />
              )}
            </View>
          </TouchableOpacity>
          <Text style={profStyles.name}>{user?.full_name || 'User'}</Text>
          <Text style={profStyles.role} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {(role || 'student').charAt(0).toUpperCase()}{(role || 'student').slice(1)}
          </Text>
          <View style={profStyles.badges}>
            {user?.grade_level && <View style={profStyles.badge}><Text style={profStyles.badgeText}>{user.grade_level}</Text></View>}
            {user?.city && <View style={profStyles.badge}><Text style={profStyles.badgeText}>{user.city}</Text></View>}
            <View style={profStyles.badge}><Text style={profStyles.badgeText}>{user?.email || user?.phone || ''}</Text></View>
          </View>

          <TouchableOpacity
            style={profStyles.editProfileBtn}
            onPress={() =>
              router.push((role === 'company' ? '/company-profile' : '/profile/edit') as any)
            }
            activeOpacity={0.8}
          >
            <Text style={{ color: Colors.white, fontWeight: 'bold', fontSize: 13 }}>
              {role === 'company' ? 'Edit Company Profile' : 'Edit Profile'}
            </Text>
          </TouchableOpacity>

        </View>
        {(role === 'student' || role === 'parent') && (
          <View style={profStyles.referralCard}>
            <View style={profStyles.referralContent}>
              <View style={profStyles.referralIcon}>
                <Ionicons name={role === 'student' ? 'people-outline' : 'school-outline'} size={22} color={Colors.goldDark} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={profStyles.referralTitle}>
                  {role === 'student' ? 'Link Your Parent' : 'Link Your Child'}
                </Text>
                <Text style={profStyles.referralSub}>
                  {role === 'student'
                    ? 'Let your parents track your scholarship progress.'
                    : 'Track your child\'s applications and help them succeed.'}
                </Text>
              </View>
            </View>

            <View style={{ padding: Spacing.lg, paddingTop: 0 }}>
              <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                <TextInput
                  style={[profStyles.input, { flex: 1, backgroundColor: Colors.bg }]}
                  placeholder={role === 'student' ? "Parent's Phone Number" : "Student's Phone Number"}
                  value={linkingPhone}
                  onChangeText={setLinkingPhone}
                  keyboardType="phone-pad"
                  placeholderTextColor={Colors.textSecondary}
                />
                <TouchableOpacity
                  style={[profStyles.linkBtnSmall, isLinking && { opacity: 0.7 }]}
                  onPress={handleLinkAction}
                  disabled={isLinking}
                >
                  {isLinking ? <ActivityIndicator size="small" color={Colors.white} /> : <Text style={profStyles.linkBtnText}>Link</Text>}
                </TouchableOpacity>
              </View>

              {pendingLinks.length > 0 && (
                <View style={{ marginTop: Spacing.md }}>
                  <Text style={profStyles.pendingTitle}>Pending Verification</Text>
                  {pendingLinks.map(link => (
                    <View key={link.id} style={profStyles.pendingRow}>
                      <Text style={profStyles.pendingName}>
                        {role === 'student' ? link.parent?.full_name : link.student?.full_name}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        {role === 'parent' && (
                          <TouchableOpacity onPress={() => handleVerifyLink(link.id)} style={profStyles.verifyBtn}>
                            <Text style={profStyles.verifyBtnText}>Verify</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity onPress={() => removeLink(link.id)} style={profStyles.cancelBtn}>
                          <Ionicons name="close" size={14} color={Colors.red} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </View>
        )}

        <View style={profStyles.menuCard}>
          {(role === 'company'
            ? MENU_ITEMS.filter(item =>
                [
                  'Company Profile',
                  'Company Activation',
                  'Company Vacancies',
                  'Refer & Earn (100 ETB)',
                  'Settings',
                  'Notifications',
                  'Rate Eagle Pathway',
                ].includes(item.label)
              )
            : MENU_ITEMS
          ).map((item, i) => (
            <TouchableOpacity
              key={item.label}
              style={[profStyles.menuItem, i === 0 && { borderTopWidth: 0 }]}
              onPress={() => (item.onPress ? item.onPress() : item.route ? router.push(item.route as any) : null)}
              activeOpacity={0.7}
            >
              <View style={[profStyles.menuIcon, { backgroundColor: item.bgColor }]}>
                <Ionicons name={item.iconName} size={18} color={item.iconColor} />
              </View>
              <Text style={profStyles.menuLabel}>{item.label}</Text>
              {item.badge && (
                <View style={[profStyles.menuBadge, {
                  backgroundColor: item.label === 'Documents' ? Colors.redLight : item.label === 'Tutor Jobs' ? Colors.orangeLight : Colors.blueLight,
                }]}>
                  <Text style={[profStyles.menuBadgeText, {
                    color: item.label === 'Documents' ? Colors.red : item.label === 'Tutor Jobs' ? Colors.orange : Colors.blue,
                  }]}>{item.badge}</Text>
                </View>
              )}
              <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
            </TouchableOpacity>
          ))}
        </View>

        {/* Distinct Sign Out Card */}
        <TouchableOpacity
          style={profStyles.signOutCard}
          onPress={() => setSignOutVisible(true)}
          activeOpacity={0.8}
        >
          <View style={[profStyles.menuIcon, { backgroundColor: '#FEE2E2' }]}>
            <Ionicons name="log-out-outline" size={18} color={Colors.red} />
          </View>
          <Text style={[profStyles.menuLabel, { color: Colors.red, fontWeight: 'bold' }]}>Sign Out</Text>
        </TouchableOpacity>

        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 4, paddingTop: Spacing.lg, paddingBottom: Spacing.md }}>
          <Text style={[profStyles.version, { paddingTop: 0, paddingBottom: 0 }]}>Eagle Pathway v1.0.0 · Made with</Text>
          <Ionicons name="heart" size={12} color={Colors.red} />
          <Text style={[profStyles.version, { paddingTop: 0, paddingBottom: 0 }]}>in Addis Ababa</Text>
        </View>
      </ScrollView>

      {/* Styled Custom Modal for Sign Out */}
      <CustomModal
        visible={signOutVisible}
        title="Sign Out"
        message="Are you sure you want to sign out of your Eagle Pathway account?"
        icon="log-out-outline"
        iconColor={Colors.red}
        iconBg="#FEE2E2"
        confirmText="Sign Out"
        cancelText="Cancel"
        confirmVariant="danger"
        onConfirm={confirmSignOut}
        onCancel={() => setSignOutVisible(false)}
      />
    </SafeAreaView>
  );
}

const profStyles = StyleSheet.create({
  hero: { backgroundColor: Colors.blueDark, padding: Spacing.xl, paddingBottom: Spacing['3xl'], alignItems: 'center' },
  name: { fontSize: Typography['4xl'], fontWeight: Typography.bold, color: Colors.white },
  role: { fontSize: Typography.base, color: 'rgba(255,255,255,0.65)', marginTop: 4 },
  badges: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.lg, flexWrap: 'wrap', justifyContent: 'center' },
  badge: { backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: Radius.full, paddingHorizontal: Spacing.md, paddingVertical: 5, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  badgeText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: 'rgba(255,255,255,0.9)' },
  menuCard: { marginHorizontal: Spacing.xl, marginTop: Spacing.lg, backgroundColor: Colors.card, borderRadius: Radius['2xl'], borderWidth: 1, borderColor: Colors.border, overflow: 'hidden' },
  signOutCard: { marginHorizontal: Spacing.xl, marginTop: Spacing.md, backgroundColor: Colors.card, borderRadius: Radius['2xl'], borderWidth: 1, borderColor: '#FEE2E2', flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, paddingHorizontal: Spacing.lg },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md, paddingHorizontal: Spacing.lg, borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.card },
  menuIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  menuLabel: { fontSize: Typography.md, fontWeight: Typography.medium, color: Colors.text, flex: 1 },
  menuBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  menuBadgeText: { fontSize: Typography.sm, fontWeight: Typography.bold },
  menuArrow: { fontSize: Typography.xl, color: Colors.textSecondary },
  version: { textAlign: 'center', fontSize: Typography.xs, color: Colors.textSecondary, paddingTop: Spacing.lg, paddingBottom: Spacing.md },
  editBadge: { position: 'absolute', bottom: 15, right: -5, backgroundColor: Colors.blue, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: Colors.blueDark },
  editProfileBtn: { marginTop: Spacing.xl, backgroundColor: 'rgba(255,255,255,0.15)', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  personaContainer: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xl, backgroundColor: 'rgba(0,0,0,0.1)', padding: 4, borderRadius: 16 },
  personaBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 12 },
  personaBtnActive: { backgroundColor: Colors.white, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4, elevation: 3 },
  personaText: { fontSize: 12, fontWeight: Typography.semibold, color: 'rgba(255,255,255,0.6)' },
  personaTextActive: { color: Colors.blueDark },
  referralCard: { marginHorizontal: Spacing.xl, marginTop: Spacing.md, backgroundColor: Colors.card, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, overflow: 'hidden' },
  referralContent: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.lg },
  referralIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: Colors.goldLight, alignItems: 'center', justifyContent: 'center' },
  referralTitle: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.text, marginBottom: 2 },
  referralSub: { fontSize: Typography.xs, color: Colors.textSecondary, lineHeight: 16 },
  input: { backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.lg, padding: Spacing.md, fontSize: Typography.base, color: Colors.text },
  linkBtnSmall: { backgroundColor: Colors.blue, paddingHorizontal: 16, paddingVertical: 10, borderRadius: Radius.lg, justifyContent: 'center' },
  linkBtnText: { color: Colors.white, fontWeight: 'bold' },
  pendingTitle: { fontSize: 12, fontWeight: 'bold', color: Colors.textSecondary, marginBottom: 8, textTransform: 'uppercase' },
  pendingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10, backgroundColor: Colors.bg, borderRadius: 8, marginBottom: 4 },
  pendingName: { fontSize: 14, fontWeight: 'bold', color: Colors.text },
  verifyBtn: { backgroundColor: Colors.green, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  verifyBtnText: { color: Colors.white, fontSize: 12, fontWeight: 'bold' },
  cancelBtn: { backgroundColor: Colors.redLight, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  cancelBtnText: { color: Colors.red, fontSize: 12 },
});

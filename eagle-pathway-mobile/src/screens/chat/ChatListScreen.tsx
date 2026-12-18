import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, FlatList, TouchableOpacity,
  StyleSheet, RefreshControl, ScrollView, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { Avatar, EmptyState, ErrorState, Skeleton } from '@/components/common';
import { useAuthStore } from '../../store/authStore';
import { useChatStore } from '@/store/ChatStore';
import { getUserRole } from '@/utils/role';
import { withTimeout } from '@/utils/asyncUtils';

function formatConversationDate(dateString?: string): string {
  if (!dateString) return '';
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[date.getMonth()]} ${date.getDate()}`;
  } catch {
    return '';
  }
}

export default function ChatListScreen() {
  const { user } = useAuthStore();
  const isTutor = getUserRole(user).toLowerCase() === 'tutor';
  const { 
    conversations, 
    loadConversations, 
    isLoadingConversations, 
    subscribeToMessages 
  } = useChatStore();

  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setError(false);
    try { await withTimeout(loadConversations(user.id), 3500); } catch { setError(true); }
  }, [user?.id, loadConversations]);

  useEffect(() => {
    if (user) {
      load();
      const unsubscribe = subscribeToMessages(user.id);
      return unsubscribe;
    }
  }, [user?.id]);

  const onRefresh = () => { load(); };

  const handleOpenLink = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch (e) {
      console.error('Could not open link:', e);
    }
  };

  const renderSupportHeader = () => (
    <View style={styles.supportCard}>
      <Text style={styles.welcomeText}>
        👋 Welcome! Whether you need an Astegni / Tutor fast or Scholarship Guidance, we are here to help:
      </Text>

      <View style={styles.supportLinksContainer}>
        <TouchableOpacity 
          style={styles.supportBtn}
          onPress={() => handleOpenLink('https://t.me/EagleTutorialsServices')}
          activeOpacity={0.8}
        >
          <View style={styles.supportIconWrapBlue}>
            <Ionicons name="school" size={20} color={Colors.blue} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.supportTitle}>Need a tutor fast?</Text>
            <Text style={styles.supportLinkText}>Telegram: @EagleTutorialsServices</Text>
          </View>
          <Ionicons name="open-outline" size={18} color={Colors.textSecondary} />
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.supportBtn}
          onPress={() => handleOpenLink('https://t.me/Tegegnpathway')}
          activeOpacity={0.8}
        >
          <View style={styles.supportIconWrapGold}>
            <Ionicons name="ribbon" size={20} color={Colors.gold} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.supportTitle}>Need a Scholarship Guidance?</Text>
            <Text style={styles.supportLinkText}>Telegram: @Tegegnpathway</Text>
          </View>
          <Ionicons name="open-outline" size={18} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {conversations.length > 0 && (
        <View style={styles.sectionDivider}>
          <Text style={styles.sectionTitle}>Direct Messages</Text>
        </View>
      )}
    </View>
  );

  const renderItem = ({ item }: { item: any }) => {
    const initials = item.full_name?.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase() || '?';
    const isRoom = item.kind === 'job_discussion' && Boolean(item.conversation_id);

    return (
      <TouchableOpacity 
        style={styles.convCard} 
        onPress={() =>
          router.push({
            pathname: '/chat/[id]',
            params: isRoom
              ? {
                  id: item.conversation_id,
                  fullName: item.full_name,
                  isRoom: '1',
                  jobTitle: item.job_title || '',
                }
              : { id: item.other_user_id || item.id, fullName: item.full_name },
          })
        }
        activeOpacity={0.7}
      >
        <Avatar initials={initials} size={50} color={item.role === 'admin' ? Colors.blue : Colors.gold} />
        <View style={styles.convInfo}>
          <View style={styles.convHeader}>
            <Text style={styles.convName} numberOfLines={1}>{item.full_name}</Text>
            <Text style={styles.convTime}>
              {formatConversationDate(item.last_time)}
            </Text>
          </View>
          {isRoom && item.job_title ? (
            <View style={styles.jobBadgeRow}>
              <View style={styles.jobPill}>
                <Ionicons name="briefcase-outline" size={10} color={Colors.blue} />
                <Text style={styles.jobPillText} numberOfLines={1}>{item.job_title}</Text>
              </View>
              {item.admin_joined && (
                <View style={styles.adminPill}>
                  <Text style={styles.adminPillText}>Admin</Text>
                </View>
              )}
            </View>
          ) : null}
          <View style={styles.convFooter}>
            <Text style={[styles.lastMessage, item.unread_count > 0 && styles.unreadText]} numberOfLines={1}>
              {item.last_message}
            </Text>
            {item.unread_count > 0 && (
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadCount}>{item.unread_count}</Text>
              </View>
            )}
          </View>
          {!isRoom && (
            <View style={styles.roleBadge}>
              <Text style={styles.roleText}>{item.role?.toUpperCase()}</Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Messages</Text>
      </View>

      {isLoadingConversations && conversations.length === 0 ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 100 }}>
          {renderSupportHeader()}
          <View style={{ paddingVertical: Spacing.sm }}>
            {[1, 2, 3].map(i => (
              <View key={i} style={styles.convCard}>
                <Skeleton width={50} height={50} borderRadius={25} />
                <View style={[styles.convInfo, { gap: 6 }]}>
                  <View style={[styles.convHeader, { gap: Spacing.md }]}>
                    <Skeleton width="40%" height={16} />
                    <Skeleton width="15%" height={12} />
                  </View>
                  <Skeleton width="70%" height={12} />
                  <Skeleton width={60} height={14} borderRadius={10} style={{ marginTop: 4 }} />
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      ) : error && conversations.length === 0 ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 100 }}>
          {renderSupportHeader()}
          <ErrorState subtitle="We couldn't load your messages. Check your connection and retry." onRetry={load} />
        </ScrollView>
      ) : conversations.length === 0 ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 100 }}>
          {renderSupportHeader()}
          <EmptyState
            icon="chatbubbles-outline"
            title="No direct messages yet"
            subtitle={
              isTutor
                ? "Direct messages from students and parents will appear here when they book a session or send an inquiry."
                : "Direct messages from your consultants and tutors will appear here."
            }
            actionLabel={isTutor ? "View Tutor Jobs" : "Browse Tutors"}
            onAction={() => router.push(isTutor ? '/(tabs)/explore' : '/(tabs)/tutors')}
          />
        </ScrollView>
      ) : (
        <FlatList
          data={conversations}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          ListHeaderComponent={renderSupportHeader}
          contentContainerStyle={styles.listContainer}
          refreshControl={
            <RefreshControl refreshing={isLoadingConversations} onRefresh={onRefresh} tintColor={Colors.blue} />
          }
          initialNumToRender={8} maxToRenderPerBatch={8} windowSize={5} removeClippedSubviews={true}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: Spacing.md,
    padding: Spacing.xl, 
    backgroundColor: Colors.card, 
    borderBottomWidth: 1, 
    borderBottomColor: Colors.border 
  },
  headerTitle: { fontSize: Typography['3xl'], fontWeight: Typography.bold, color: Colors.text, flex: 1 },
  backBtn: { width: 36, height: 36, backgroundColor: Colors.grayLight, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  listContainer: { paddingBottom: 100 },

  // Welcome & Support Card
  supportCard: {
    margin: Spacing.lg,
    padding: Spacing.lg,
    backgroundColor: Colors.white,
    borderRadius: Radius['2xl'],
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  welcomeText: {
    fontSize: Typography.sm,
    lineHeight: 20,
    color: Colors.text,
    fontWeight: '600',
    marginBottom: Spacing.md,
  },
  supportLinksContainer: {
    gap: Spacing.sm,
  },
  supportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    backgroundColor: '#f8fafc',
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: '#edf2f7',
    gap: Spacing.md,
  },
  supportIconWrapBlue: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(30, 64, 175, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportIconWrapGold: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(217, 119, 6, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportEmoji: {
    fontSize: 18,
  },
  supportTitle: {
    fontSize: Typography.xs,
    fontWeight: '700',
    color: Colors.text,
  },
  supportLinkText: {
    fontSize: Typography.xs,
    color: Colors.blue,
    fontWeight: '600',
    marginTop: 2,
  },
  supportArrow: {
    fontSize: 16,
    color: Colors.textSecondary,
    fontWeight: 'bold',
  },
  sectionDivider: {
    marginTop: Spacing.lg,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  sectionTitle: {
    fontSize: Typography.xs,
    fontWeight: 'bold',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },

  // Conversation Card
  convCard: { flexDirection: 'row', padding: Spacing.lg, backgroundColor: Colors.white, borderBottomWidth: 1, borderBottomColor: Colors.grayLight, alignItems: 'center', gap: Spacing.md },
  convInfo: { flex: 1 },
  convHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
  convName: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.text },
  convTime: { fontSize: Typography.xs, color: Colors.textSecondary },
  convFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  lastMessage: { fontSize: Typography.sm, color: Colors.textSecondary, flex: 1, marginRight: Spacing.md },
  unreadText: { color: Colors.text, fontWeight: 'bold' },
  unreadBadge: { backgroundColor: Colors.blue, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  unreadCount: { color: Colors.white, fontSize: 10, fontWeight: 'bold' },
  roleBadge: { marginTop: 4, alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 2, backgroundColor: Colors.grayLight, borderRadius: Radius.full },
  roleText: { fontSize: 8, fontWeight: 'bold', color: Colors.textSecondary, letterSpacing: 0.5 },
  jobBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  jobPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#EFF6FF', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, maxWidth: '78%' },
  jobPillText: { fontSize: 10, fontWeight: 'bold', color: Colors.blue },
  adminPill: { backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8 },
  adminPillText: { fontSize: 9, fontWeight: 'bold', color: '#B45309' },
});


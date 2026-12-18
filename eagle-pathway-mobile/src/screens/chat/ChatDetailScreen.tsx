import React, { useEffect, useState, useRef } from 'react';
import {
  View, Text, FlatList, TouchableOpacity,
  StyleSheet, TextInput, KeyboardAvoidingView, Keyboard, Platform, Alert
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { Colors, Typography, Spacing, CommonStyles } from '@/utils/theme';
import { Avatar, Skeleton } from '@/components/common';
import { useAuthStore } from '@/store/authStore';
import { useChatStore } from '@/store/ChatStore';
import { supabase } from '@/services/supabase';
import { showError } from '@/utils/errorHandler';

function formatMessageTime(dateString?: string): string {
  if (!dateString) return '';
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return '';
    const hours = date.getHours();
    const minutes = date.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const formattedHours = hours % 12 || 12;
    const formattedMinutes = minutes < 10 ? `0${minutes}` : minutes;
    return `${formattedHours}:${formattedMinutes} ${ampm}`;
  } catch {
    return '';
  }
}

export default function ChatDetailScreen() {
  const params = useLocalSearchParams<{
    id: string;
    fullName?: string;
    isRoom?: string;
    jobTitle?: string;
  }>();
  const targetId = Array.isArray(params.id) ? params.id[0] : params.id;
  const initialName = Array.isArray(params.fullName) ? params.fullName[0] : params.fullName;
  const initialIsRoom = (Array.isArray(params.isRoom) ? params.isRoom[0] : params.isRoom) === '1';
  const initialJobTitle = Array.isArray(params.jobTitle) ? params.jobTitle[0] : params.jobTitle;

  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const {
    activeMessages,
    loadMessages,
    sendMessage,
    isLoadingMessages,
    subscribeToMessages,
  } = useChatStore();

  const [inputText, setInputText] = useState('');
  const [chatUserFullName, setChatUserFullName] = useState(initialName || '');
  const [isRoom, setIsRoom] = useState(initialIsRoom);
  const [roomTitle, setRoomTitle] = useState(initialJobTitle || '');
  const [adminJoined, setAdminJoined] = useState(false);
  const [resolvedTarget, setResolvedTarget] = useState(false);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const flatListRef = useRef<FlatList>(null);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => {
        setIsKeyboardOpen(true);
        setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setIsKeyboardOpen(false)
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (initialName) {
      setChatUserFullName(initialName);
    }
  }, [initialName]);

  useEffect(() => {
    let isMounted = true;
    const resolveMetadata = async () => {
      if (!targetId) return;
      try {
        // Check if targetId matches a Job Discussion conversation room (supports deep links without isRoom=1)
        const { data: convRow } = await supabase
          .from('conversations')
          .select('id, title, admin_joined')
          .eq('id', targetId)
          .maybeSingle();

        if (convRow && isMounted) {
          setIsRoom(true);
          setAdminJoined(Boolean(convRow.admin_joined));
          if (convRow.title) setRoomTitle(convRow.title);
          if (!chatUserFullName) setChatUserFullName(convRow.title || 'Job Discussion');
          setResolvedTarget(true);
          return;
        }

        if (!initialIsRoom && !chatUserFullName) {
          const { data, error } = await supabase
            .from('users')
            .select('full_name')
            .eq('id', targetId)
            .maybeSingle();
          if (!error && data?.full_name && isMounted) {
            setChatUserFullName(data.full_name);
          }
        }
      } catch (e) {
        console.error('Error resolving chat metadata:', e);
      } finally {
        if (isMounted) setResolvedTarget(true);
      }
    };
    resolveMetadata();
    return () => { isMounted = false; };
  }, [targetId, initialIsRoom]);

  useEffect(() => {
    if (user?.id && targetId && resolvedTarget) {
      loadMessages(user.id, targetId, isRoom);
      const unsubscribe = subscribeToMessages(user.id);
      return () => {
        if (typeof unsubscribe === 'function') {
          unsubscribe();
        }
      };
    }
  }, [user?.id, targetId, isRoom, resolvedTarget]);

  const handleSend = async () => {
    if (!inputText.trim() || !user || !targetId) return;
    const content = inputText.trim();
    setInputText('');
    try {
      await sendMessage(
        user.id,
        targetId,
        content,
        isRoom ? { isRoom: true, senderRole: user.role } : undefined
      );
      flatListRef.current?.scrollToEnd({ animated: true });
    } catch (e) {
      setInputText(content);
      showError(e, 'Message Not Sent');
    }
  };

  const renderMessage = ({ item }: { item: any }) => {
    if (item?.is_system) {
      return (
        <View style={styles.systemRow}>
          <Text style={styles.systemText}>{item?.content || ''}</Text>
        </View>
      );
    }

    const isMine = item?.sender_id === user?.id;
    const senderName =
      item?.sender_role === 'admin' || item?.sender?.role === 'admin'
        ? 'Eagle Admin'
        : item?.sender?.full_name || chatUserFullName || 'User';
    const initial = senderName?.trim()?.charAt(0)?.toUpperCase() || 'T';

    return (
      <View style={[styles.messageRow, isMine ? styles.myRow : styles.theirRow]}>
        {!isMine && <Avatar initials={initial} size={28} style={styles.miniAvatar} color={Colors.blue} />}
        <View style={[styles.bubble, isMine ? styles.myBubble : styles.theirBubble]}>
          {isRoom && !isMine && (
            <Text style={styles.senderTag}>{senderName}</Text>
          )}
          <Text style={[styles.messageText, isMine ? styles.myText : styles.theirText]}>
            {item?.content || ''}
          </Text>
          <Text style={[styles.timeText, isMine ? styles.myTime : styles.theirTime]}>
            {formatMessageTime(item?.created_at)}
          </Text>
        </View>
      </View>
    );
  };

  const headerInitial = chatUserFullName?.trim()?.charAt(0)?.toUpperCase() || 'T';

  return (
    <SafeAreaView style={[CommonStyles.flex1, { backgroundColor: Colors.bg }]} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={Colors.text} />
        </TouchableOpacity>
        <Avatar initials={headerInitial} size={36} color={Colors.blue} />
        <View style={{ flex: 1, marginLeft: Spacing.sm }}>
          <Text style={styles.headerName} numberOfLines={1}>{chatUserFullName || 'Chat'}</Text>
          <Text style={styles.statusText} numberOfLines={1}>
            {isRoom
              ? `${roomTitle || 'Job Discussion'}${adminJoined ? ' • Admin Joined' : ''}`
              : 'Direct Message'}
          </Text>
        </View>
        <TouchableOpacity 
          accessibilityRole="button" 
          accessibilityLabel="Report or Block User"
          onPress={() => {
            Alert.alert(
              "Report User",
              "Are you sure you want to report or block this user for inappropriate behavior? This action will be reviewed by our team.",
              [
                { text: "Cancel", style: "cancel" },
                { text: "Report", onPress: () => router.back(), style: "destructive" }
              ]
            );
          }}
        >
          <Ionicons name="ellipsis-vertical" size={24} color={Colors.text} />
        </TouchableOpacity>
      </View>

      {/* Chat Messages + Input in KeyboardAvoidingView */}
      <KeyboardAvoidingView 
        style={{ flex: 1 }} 
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
      >
        {isLoadingMessages && activeMessages.length === 0 ? (
          <View style={[CommonStyles.flex1, { padding: Spacing.lg }]}>
            <View style={[styles.messageRow, styles.theirRow]}>
              <Skeleton style={[styles.miniAvatar, { width: 28, height: 28, borderRadius: 14 }]} />
              <Skeleton style={[styles.bubble, { width: 200, height: 60 }]} />
            </View>
            <View style={[styles.messageRow, styles.myRow]}>
              <Skeleton style={[styles.bubble, { width: 150, height: 50, borderBottomRightRadius: 4 }]} />
            </View>
            <View style={[styles.messageRow, styles.theirRow]}>
              <Skeleton style={[styles.miniAvatar, { width: 28, height: 28, borderRadius: 14 }]} />
              <Skeleton style={[styles.bubble, { width: 240, height: 80 }]} />
            </View>
            <View style={[styles.messageRow, styles.myRow]}>
              <Skeleton style={[styles.bubble, { width: 180, height: 60, borderBottomRightRadius: 4 }]} />
            </View>
          </View>
        ) : (
          <FlatList
            keyboardShouldPersistTaps="handled"
            ref={flatListRef}
            data={activeMessages}
            keyExtractor={(item) => item?.id || Math.random().toString()}
            renderItem={renderMessage}
            contentContainerStyle={styles.listContainer}
            onContentSizeChange={() => {
              if (activeMessages.length > 0) {
                flatListRef.current?.scrollToEnd({ animated: true });
              }
            }}
            initialNumToRender={8} maxToRenderPerBatch={8} windowSize={5} removeClippedSubviews={true}
          />
        )}

        {/* Input area */}
        <View style={[styles.inputArea, { paddingBottom: isKeyboardOpen ? Spacing.sm : Math.max(insets.bottom, Spacing.md) }]}>
          <TextInput
            style={styles.input}
            placeholder="Type a message..."
            placeholderTextColor={Colors.textSecondary}
            value={inputText}
            onChangeText={setInputText}
            multiline
          />
          <TouchableOpacity 
            style={[styles.sendBtn, !inputText.trim() && { opacity: 0.5 }]} 
            onPress={handleSend}
            disabled={!inputText.trim()}
          >
            <Ionicons name="send" size={18} color={Colors.white} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', padding: Spacing.md, backgroundColor: Colors.white, borderBottomWidth: 1, borderBottomColor: Colors.border },
  backBtn: { padding: Spacing.sm, marginRight: Spacing.xs },
  headerName: { fontSize: Typography.base, fontWeight: Typography.bold, color: Colors.text },
  statusText: { fontSize: 10, color: Colors.blue, fontWeight: '600' },
  senderTag: { fontSize: 10, fontWeight: 'bold', color: Colors.blue, marginBottom: 2 },
  systemRow: { alignSelf: 'center', marginVertical: 6, backgroundColor: '#F1F5F9', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, maxWidth: '90%' },
  systemText: { fontSize: 11, color: Colors.textSecondary, textAlign: 'center' },
  listContainer: { padding: Spacing.lg },
  messageRow: { marginBottom: Spacing.md, flexDirection: 'row', alignItems: 'flex-end', maxWidth: '85%' },
  myRow: { alignSelf: 'flex-end' },
  theirRow: { alignSelf: 'flex-start' },
  miniAvatar: { marginRight: 8, marginBottom: 4 },
  bubble: { padding: 12, borderRadius: 20 },
  myBubble: { backgroundColor: Colors.blue, borderBottomRightRadius: 4 },
  theirBubble: { backgroundColor: Colors.white, borderBottomLeftRadius: 4, borderWidth: 1, borderColor: Colors.border },
  messageText: { fontSize: Typography.md, lineHeight: 20 },
  myText: { color: Colors.white },
  theirText: { color: Colors.text },
  timeText: { fontSize: 9, marginTop: 4, alignSelf: 'flex-end' },
  myTime: { color: 'rgba(255,255,255,0.7)' },
  theirTime: { color: Colors.textSecondary },
  inputArea: { flexDirection: 'row', padding: Spacing.md, backgroundColor: Colors.white, borderTopWidth: 1, borderTopColor: Colors.border, alignItems: 'center' },
  input: { flex: 1, backgroundColor: Colors.white, borderWidth: 1.5, borderColor: Colors.border, borderRadius: 24, paddingHorizontal: Spacing.lg, paddingVertical: 8, maxHeight: 100, fontSize: Typography.md, color: Colors.text },
  sendBtn: { marginLeft: Spacing.md, width: 44, height: 44, backgroundColor: Colors.blue, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  sendIcon: { fontSize: 18, color: Colors.white },
});


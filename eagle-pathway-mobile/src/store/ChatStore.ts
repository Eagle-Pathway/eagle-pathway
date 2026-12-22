import { create } from 'zustand';
import { messageService, type Message, type ChatConversationItem } from '../services/messages';
import { supabase } from '../services/supabase';

interface ChatState {
  conversations: ChatConversationItem[];
  activeMessages: Message[];
  activeRecipientId: string | null;
  activeConversationId: string | null;
  activeIsRoom: boolean;
  isLoadingConversations: boolean;
  isLoadingMessages: boolean;

  // Actions
  loadConversations: (userId: string) => Promise<void>;
  loadMessages: (userId: string, targetId: string, isRoom?: boolean) => Promise<void>;
  sendMessage: (
    senderId: string,
    targetId: string,
    content: string,
    options?: string | { applicationId?: string; isRoom?: boolean; senderRole?: string }
  ) => Promise<void>;
  markAsRead: (userId: string, targetId: string, isRoom?: boolean) => Promise<void>;

  // Real-time
  subscribeToMessages: (userId: string) => () => void;
  addMessage: (message: Message, currentUserId?: string) => void;
}

function appendUniqueMessage(list: Message[], message: Message): Message[] {
  if (list.some((m) => m.id === message.id)) return list;
  return [...list, message];
}

// Singleton Realtime channel state so multiple screens mounting subscribeToMessages
// share a single Supabase channel instead of opening 2-3 duplicate connections per device.
let activeChatChannel: ReturnType<typeof supabase.channel> | null = null;
let activeChatUserId: string | null = null;
let chatSubscriberCount = 0;
let conversationsDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleConversationsRefresh(userId: string, loadFn: (uid: string) => Promise<void>) {
  if (conversationsDebounceTimer) {
    clearTimeout(conversationsDebounceTimer);
  }
  conversationsDebounceTimer = setTimeout(() => {
    conversationsDebounceTimer = null;
    loadFn(userId);
  }, 600);
}

export const useChatStore = create<ChatState>((set, get) => ({
  conversations: [],
  activeMessages: [],
  activeRecipientId: null,
  activeConversationId: null,
  activeIsRoom: false,
  isLoadingConversations: false,
  isLoadingMessages: false,

  loadConversations: async (userId: string) => {
    set({ isLoadingConversations: true });
    try {
      const conversations = await messageService.getConversations(userId);
      set({ conversations });
    } catch (error) {
      console.error('Error loading conversations:', error);
    } finally {
      set({ isLoadingConversations: false });
    }
  },

  loadMessages: async (userId: string, targetId: string, isRoom = false) => {
    set({
      isLoadingMessages: true,
      activeIsRoom: isRoom,
      activeConversationId: isRoom ? targetId : null,
      activeRecipientId: isRoom ? null : targetId,
    });
    try {
      const activeMessages = await messageService.getMessages(userId, targetId, isRoom);
      set({ activeMessages });

      await messageService.markAsRead(targetId, userId, isRoom);
      get().loadConversations(userId);
    } catch (error) {
      console.error('Error loading messages:', error);
    } finally {
      set({ isLoadingMessages: false });
    }
  },

  sendMessage: async (senderId, targetId, content, options) => {
    const isRoom = typeof options === 'object' && Boolean(options?.isRoom);
    try {
      const newMessage = await messageService.sendMessage(senderId, targetId, content, options);
      set((state) => ({
        activeMessages: appendUniqueMessage(state.activeMessages, newMessage),
        conversations: state.conversations.map((c) =>
          (isRoom ? c.conversation_id === targetId : c.other_user_id === targetId || c.id === targetId)
            ? { ...c, last_message: content, last_time: newMessage.created_at }
            : c
        ),
      }));
    } catch (error) {
      console.error('Error sending message:', error);
      throw error;
    }
  },

  markAsRead: async (userId: string, targetId: string, isRoom = false) => {
    try {
      await messageService.markAsRead(targetId, userId, isRoom);
      set((state) => ({
        conversations: state.conversations.map((c) =>
          (isRoom ? c.conversation_id === targetId : c.other_user_id === targetId || c.id === targetId)
            ? { ...c, unread_count: 0 }
            : c
        ),
      }));
    } catch (error) {
      console.error('Error marking as read:', error);
    }
  },

  addMessage: (message: Message, currentUserId?: string) => {
    const { activeIsRoom, activeConversationId, activeRecipientId } = get();

    const belongsToActive = activeIsRoom
      ? Boolean(activeConversationId && message.conversation_id === activeConversationId)
      : !message.conversation_id &&
        Boolean(activeRecipientId) &&
        (!currentUserId ||
          (message.sender_id === activeRecipientId && message.recipient_id === currentUserId) ||
          (message.sender_id === currentUserId && message.recipient_id === activeRecipientId));

    if (belongsToActive) {
      set((state) => ({
        activeMessages: appendUniqueMessage(state.activeMessages, message),
      }));
      if (currentUserId && message.sender_id !== currentUserId) {
        const targetId = activeIsRoom ? activeConversationId : activeRecipientId;
        if (targetId) {
          messageService.markAsRead(targetId, currentUserId, activeIsRoom).catch(() => {});
        }
      }
    }
  },

  subscribeToMessages: (userId: string) => {
    if (activeChatChannel && activeChatUserId !== userId) {
      supabase.removeChannel(activeChatChannel);
      activeChatChannel = null;
      activeChatUserId = null;
      chatSubscriberCount = 0;
    }

    if (!activeChatChannel) {
      activeChatUserId = userId;
      activeChatChannel = supabase
        .channel(`user_messages_store_${userId}`)
        .on(
          'postgres_changes' as any,
          {
            event: '*',
            schema: 'public',
            table: 'messages',
          },
          (payload: any) => {
            if (payload.eventType === 'INSERT') {
              const newMsg = payload.new as Message;
              const { activeIsRoom, activeConversationId, conversations } = get();
              const isActiveRoomMsg = activeIsRoom && activeConversationId === newMsg.conversation_id;
              const isDirectToMe =
                !newMsg.conversation_id &&
                (newMsg.recipient_id === userId || newMsg.sender_id === userId);
              const isKnownRoomMsg =
                Boolean(newMsg.conversation_id) &&
                conversations.some((c) => c.conversation_id === newMsg.conversation_id);

              if (isActiveRoomMsg || isDirectToMe || isKnownRoomMsg) {
                get().addMessage(newMsg, userId);
                scheduleConversationsRefresh(userId, get().loadConversations);
              }
            } else if (payload.eventType === 'UPDATE') {
              const updatedMsg = payload.new as Message;
              set((state) => ({
                activeMessages: state.activeMessages.map((m) =>
                  m.id === updatedMsg.id ? { ...m, is_read: updatedMsg.is_read } : m
                ),
              }));
            }
          }
        )
        .subscribe();
    }

    chatSubscriberCount += 1;
    let cleanedUp = false;

    return () => {
      if (cleanedUp) return;
      cleanedUp = true;
      chatSubscriberCount = Math.max(0, chatSubscriberCount - 1);
      if (chatSubscriberCount === 0 && activeChatChannel) {
        if (conversationsDebounceTimer) {
          clearTimeout(conversationsDebounceTimer);
          conversationsDebounceTimer = null;
        }
        supabase.removeChannel(activeChatChannel);
        activeChatChannel = null;
        activeChatUserId = null;
      }
    };
  },
}));

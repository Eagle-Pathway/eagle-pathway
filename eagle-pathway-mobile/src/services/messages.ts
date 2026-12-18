import { supabase } from './supabase';

export interface Message {
  id: string;
  conversation_id?: string | null;
  sender_id: string;
  recipient_id?: string | null;
  sender_role?: string | null;
  is_system?: boolean;
  application_id?: string;
  content: string;
  image_url?: string;
  is_read: boolean;
  created_at: string;
  sender?: { id: string; full_name?: string | null; role?: string | null } | null;
}

export interface ChatConversationItem {
  id: string;
  conversation_id?: string | null;
  kind: 'direct' | 'job_discussion';
  job_post_id?: string | null;
  job_application_id?: string | null;
  job_title?: string | null;
  admin_joined?: boolean;
  other_user_id?: string | null;
  full_name: string;
  avatar_url?: string | null;
  role: string;
  last_message: string;
  last_time: string;
  unread_count: number;
}

export const messageService = {
  async getMessages(userId: string, targetId: string, isRoom = false) {
    if (isRoom) {
      const { data, error } = await supabase
        .from('messages')
        .select('*, sender:users!messages_sender_id_fkey(id, full_name, role)')
        .eq('conversation_id', targetId)
        .order('created_at', { ascending: true });

      if (error) throw error;
      return (data || []) as Message[];
    }

    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .is('conversation_id', null)
      .or(`and(sender_id.eq.${userId},recipient_id.eq.${targetId}),and(sender_id.eq.${targetId},recipient_id.eq.${userId})`)
      .order('created_at', { ascending: true });

    if (error) throw error;
    return (data || []) as Message[];
  },

  async sendMessage(
    senderId: string,
    targetId: string,
    content: string,
    applicationIdOrOptions?: string | { applicationId?: string; isRoom?: boolean; senderRole?: string }
  ) {
    const opts =
      typeof applicationIdOrOptions === 'string'
        ? { applicationId: applicationIdOrOptions, isRoom: false }
        : applicationIdOrOptions || {};

    const payload = opts.isRoom
      ? {
          conversation_id: targetId,
          sender_id: senderId,
          recipient_id: null,
          sender_role: opts.senderRole || 'member',
          content,
        }
      : {
          sender_id: senderId,
          recipient_id: targetId,
          content,
          application_id: opts.applicationId,
        };

    const { data, error } = await supabase
      .from('messages')
      .insert([payload])
      .select('*, sender:users!messages_sender_id_fkey(id, full_name, role)')
      .single();

    if (error) throw error;
    return data as Message;
  },

  async markAsRead(targetId: string, userId: string, isRoom = false) {
    if (isRoom) {
      const { error } = await supabase.rpc('mark_conversation_read', {
        p_conversation_id: targetId,
      });
      if (error) throw error;
      return;
    }

    const { error } = await supabase
      .from('messages')
      .update({ is_read: true })
      .is('conversation_id', null)
      .eq('sender_id', targetId)
      .eq('recipient_id', userId)
      .eq('is_read', false);

    if (error) throw error;
  },

  subscribeToMessages(userId: string, callback: (payload: any) => void) {
    return supabase
      .channel(`user_messages_${userId}`)
      .on(
        'postgres_changes' as any,
        {
          event: '*',
          schema: 'public',
          table: 'messages',
        },
        callback
      )
      .subscribe();
  },

  async getConversations(userId: string): Promise<ChatConversationItem[]> {
    const { data, error } = await supabase.rpc('get_user_conversations', {
      p_user_id: userId,
    });

    if (error) throw error;
    if (!data) return [];

    return data.map((conv: any) => {
      const isRoom = conv.kind === 'job_discussion' && Boolean(conv.conversation_id);
      return {
        id: isRoom ? String(conv.conversation_id) : String(conv.other_user_id),
        conversation_id: conv.conversation_id || null,
        kind: isRoom ? 'job_discussion' : 'direct',
        job_post_id: conv.job_post_id || null,
        job_application_id: conv.job_application_id || null,
        job_title: conv.job_title || null,
        admin_joined: Boolean(conv.admin_joined),
        other_user_id: conv.other_user_id || null,
        full_name: conv.full_name || 'Eagle User',
        avatar_url: conv.avatar_url || null,
        role: conv.active_role || conv.roles?.[0] || 'student',
        last_message: conv.last_message || '',
        last_time: conv.last_time || new Date().toISOString(),
        unread_count: parseInt(conv.unread_count || '0', 10) || 0,
      };
    });
  },
};

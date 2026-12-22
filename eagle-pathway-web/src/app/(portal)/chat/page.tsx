'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import {
  MessageSquare,
  Search,
  Send,
  CheckCheck,
  Clock,
  Briefcase,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import { formatDate } from '@/lib/date';
import Avatar from '@/components/ui/Avatar';

interface UnifiedConversation {
  key: string; // conversation_id if job_discussion, else `direct:${other_user_id}`
  conversationId?: string | null;
  kind: 'direct' | 'job_discussion';
  jobPostId?: string | null;
  jobApplicationId?: string | null;
  jobTitle?: string | null;
  adminJoined: boolean;
  partnerId?: string | null;
  partnerName: string;
  partnerRole: string;
  avatarUrl?: string | null;
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
}

interface MessageItem {
  id: string;
  conversation_id?: string | null;
  sender_id: string;
  recipient_id?: string | null;
  sender_role?: string | null;
  is_system?: boolean;
  content: string;
  created_at: string;
  is_read: boolean;
  sender?: { id: string; full_name?: string | null; role?: string | null } | null;
}

function appendUniqueMessage(list: MessageItem[], item: MessageItem): MessageItem[] {
  if (list.some((m) => m.id === item.id)) return list;
  return [...list, item];
}

export default function ChatPage() {
  const { user } = useAuthStore();
  const [conversations, setConversations] = useState<UnifiedConversation[]>([]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const urlAppliedRef = useRef(false);

  const loadConversations = useCallback(async () => {
    if (!user?.id) return;
    try {
      const rpcRes = await supabase.rpc('get_user_conversations', {
        p_user_id: user.id,
      });

      let list: UnifiedConversation[] = [];

      if (!rpcRes.error && Array.isArray(rpcRes.data)) {
        list = rpcRes.data.map((row: any) => ({
          key: row.conversation_id ? String(row.conversation_id) : `direct:${row.other_user_id}`,
          conversationId: row.conversation_id || null,
          kind: row.kind === 'job_discussion' ? 'job_discussion' : 'direct',
          jobPostId: row.job_post_id || null,
          jobApplicationId: row.job_application_id || null,
          jobTitle: row.job_title || null,
          adminJoined: Boolean(row.admin_joined),
          partnerId: row.other_user_id || null,
          partnerName: row.full_name || 'Eagle User',
          partnerRole: row.active_role || row.roles?.[0] || 'member',
          avatarUrl: row.avatar_url || null,
          lastMessage: row.last_message || '',
          lastMessageTime: row.last_time || new Date().toISOString(),
          unreadCount: Number(row.unread_count) || 0,
        }));
      } else {
        // Fallback if new RPC not deployed yet
        const { data, error } = await supabase
          .from('messages')
          .select('*, sender:users!sender_id(*), recipient:users!recipient_id(*)')
          .or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`)
          .order('created_at', { ascending: false });

        if (error) throw error;

        const map = new Map<string, UnifiedConversation>();
        (data || []).forEach((msg: any) => {
          const isSender = msg.sender_id === user.id;
          const partner = isSender ? msg.recipient : msg.sender;
          if (!partner?.id) return;
          const key = `direct:${partner.id}`;
          const existing = map.get(key);
          const msgUnread = !isSender && !msg.is_read ? 1 : 0;
          if (!existing) {
            map.set(key, {
              key,
              conversationId: null,
              kind: 'direct',
              adminJoined: false,
              partnerId: partner.id,
              partnerName: partner.full_name || 'Academic Advisor',
              partnerRole: partner.role || 'tutor',
              avatarUrl: partner.avatar_url,
              lastMessage: msg.content,
              lastMessageTime: msg.created_at,
              unreadCount: msgUnread,
            });
          } else if (msgUnread > 0) {
            existing.unreadCount += 1;
          }
        });
        list = Array.from(map.values());
      }

      // Check URL query parameters (?conversationId=... or ?userId=...)
      if (!urlAppliedRef.current && typeof window !== 'undefined') {
        urlAppliedRef.current = true;
        const params = new URLSearchParams(window.location.search);
        const convParam = params.get('conversationId');
        const userParam = params.get('userId') || params.get('partnerId');

        if (convParam) {
          const found = list.find((c) => c.conversationId === convParam);
          if (found) {
            setConversations(list);
            setActiveKey(found.key);
            return;
          }
          // Fetch metadata directly if just created
          const { data: convRow } = await supabase
            .from('conversations')
            .select('id, kind, job_post_id, job_application_id, title, admin_joined, last_message, last_message_at')
            .eq('id', convParam)
            .maybeSingle();
          if (convRow) {
            const synthetic: UnifiedConversation = {
              key: convRow.id,
              conversationId: convRow.id,
              kind: 'job_discussion',
              jobPostId: convRow.job_post_id,
              jobApplicationId: convRow.job_application_id,
              jobTitle: convRow.title,
              adminJoined: Boolean(convRow.admin_joined),
              partnerId: null,
              partnerName: convRow.title || 'Job Discussion',
              partnerRole: 'tutor',
              lastMessage: convRow.last_message || 'Discussion opened',
              lastMessageTime: convRow.last_message_at || new Date().toISOString(),
              unreadCount: 0,
            };
            list = [synthetic, ...list];
            setConversations(list);
            setActiveKey(synthetic.key);
            return;
          }
        } else if (userParam && userParam !== user.id) {
          const directKey = `direct:${userParam}`;
          const existing = list.find((c) => c.key === directKey);
          if (existing) {
            setConversations(list);
            setActiveKey(existing.key);
            return;
          }
          const { data: targetUser } = await supabase
            .from('users')
            .select('id, full_name, role, avatar_url')
            .eq('id', userParam)
            .maybeSingle();
          if (targetUser) {
            const synthetic: UnifiedConversation = {
              key: directKey,
              conversationId: null,
              kind: 'direct',
              adminJoined: false,
              partnerId: targetUser.id,
              partnerName: targetUser.full_name || 'Eagle User',
              partnerRole: targetUser.role || 'tutor',
              avatarUrl: targetUser.avatar_url,
              lastMessage: 'Start a conversation',
              lastMessageTime: new Date().toISOString(),
              unreadCount: 0,
            };
            list = [synthetic, ...list];
            setConversations(list);
            setActiveKey(synthetic.key);
            return;
          }
        }
      }

      setConversations(list);
      setActiveKey((prev) => {
        if (prev && list.some((c) => c.key === prev)) return prev;
        return list.length > 0 ? list[0].key : null;
      });
    } catch (err) {
      console.warn('Load conversations error:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  const activeConv = conversations.find((c) => c.key === activeKey) || null;

  // Load thread + mark read + subscribe realtime
  useEffect(() => {
    if (!user?.id || !activeConv) return;
    const conv = activeConv;

    async function loadThread() {
      try {
        if (conv.conversationId) {
          const { data, error } = await supabase
            .from('messages')
            .select('*, sender:users!messages_sender_id_fkey(id, full_name, role)')
            .eq('conversation_id', conv.conversationId)
            .order('created_at', { ascending: false })
            .limit(150);
          if (error) throw error;
          setMessages((((data as MessageItem[]) || []).slice().reverse()));

          await supabase.rpc('mark_conversation_read', { p_conversation_id: conv.conversationId });
          setConversations((prev) =>
            prev.map((c) => (c.key === conv.key ? { ...c, unreadCount: 0 } : c))
          );
        } else if (conv.partnerId) {
          const { data, error } = await supabase
            .from('messages')
            .select('*')
            .is('conversation_id', null)
            .or(
              `and(sender_id.eq.${user?.id},recipient_id.eq.${conv.partnerId}),and(sender_id.eq.${conv.partnerId},recipient_id.eq.${user?.id})`
            )
            .order('created_at', { ascending: false })
            .limit(150);
          if (error) throw error;
          setMessages((((data as MessageItem[]) || []).slice().reverse()));

          await supabase
            .from('messages')
            .update({ is_read: true })
            .is('conversation_id', null)
            .eq('sender_id', conv.partnerId)
            .eq('recipient_id', user?.id || '')
            .eq('is_read', false);

          setConversations((prev) =>
            prev.map((c) => (c.key === conv.key ? { ...c, unreadCount: 0 } : c))
          );
        }
      } catch (err) {
        console.warn('Load thread error:', err);
      }
    }

    loadThread();

    let convRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleConvRefresh = () => {
      if (convRefreshTimer) clearTimeout(convRefreshTimer);
      convRefreshTimer = setTimeout(() => {
        convRefreshTimer = null;
        loadConversations();
      }, 600);
    };

    const msgFilter = conv.conversationId
      ? `conversation_id=eq.${conv.conversationId}`
      : `recipient_id=eq.${user.id}`;

    const channel = supabase
      .channel(`web-chat-${conv.key}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: msgFilter },
        async (payload) => {
          const newMsg = payload.new as MessageItem;
          const belongsHere = conv.conversationId
            ? newMsg.conversation_id === conv.conversationId
            : !newMsg.conversation_id &&
            ((newMsg.sender_id === conv.partnerId && newMsg.recipient_id === user.id) ||
              (newMsg.sender_id === user.id && newMsg.recipient_id === conv.partnerId));

          if (!belongsHere) {
            scheduleConvRefresh();
            return;
          }

          if (conv.conversationId && !newMsg.sender) {
            const { data: sRow } = await supabase
              .from('users')
              .select('id, full_name, role')
              .eq('id', newMsg.sender_id)
              .maybeSingle();
            if (sRow) newMsg.sender = sRow;
          }

          setMessages((prev) => appendUniqueMessage(prev, newMsg));

          if (newMsg.sender_id !== user.id) {
            if (conv.conversationId) {
              supabase.rpc('mark_conversation_read', { p_conversation_id: conv.conversationId }).then(() => { });
            } else if (conv.partnerId) {
              supabase
                .from('messages')
                .update({ is_read: true })
                .eq('id', newMsg.id)
                .then(() => { });
            }
          }
          scheduleConvRefresh();
        }
      )
      .subscribe();

    return () => {
      if (convRefreshTimer) clearTimeout(convRefreshTimer);
      supabase.removeChannel(channel);
    };
  }, [user?.id, activeConv?.key, loadConversations]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !user?.id || !activeConv || sending) return;

    const content = inputText.trim();
    setInputText('');
    setSending(true);

    try {
      const insertPayload: Record<string, unknown> = activeConv.conversationId
        ? {
          conversation_id: activeConv.conversationId,
          sender_id: user.id,
          recipient_id: null,
          sender_role: user.role || 'member',
          content,
          is_read: false,
        }
        : {
          sender_id: user.id,
          recipient_id: activeConv.partnerId,
          content,
          is_read: false,
        };

      const { data, error } = await supabase
        .from('messages')
        .insert(insertPayload)
        .select('*, sender:users!messages_sender_id_fkey(id, full_name, role)')
        .single();

      if (error) throw error;
      setMessages((prev) => appendUniqueMessage(prev, data as MessageItem));
      setConversations((prev) =>
        prev.map((c) =>
          c.key === activeConv.key
            ? { ...c, lastMessage: content, lastMessageTime: (data as any).created_at }
            : c
        )
      );
    } catch (err) {
      console.warn('Send message error:', err);
      setInputText(content);
    } finally {
      setSending(false);
    }
  };

  const filteredConversations = conversations.filter((c) => {
    const q = searchQuery.toLowerCase();
    return (
      c.partnerName.toLowerCase().includes(q) ||
      (c.jobTitle || '').toLowerCase().includes(q)
    );
  });

  const jobLinkForActive = activeConv?.jobPostId
    ? user?.role === 'company'
      ? `/company-vacancies?jobId=${activeConv.jobPostId}`
      : user?.role === 'tutor'
        ? '/tutor-jobs?tab=applications'
        : `/request-tutor?jobId=${activeConv.jobPostId}`
    : null;

  return (
    <div className="h-[calc(100vh-140px)] bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col md:flex-row animate-in fade-in duration-200">
      {/* Left Column: Unified Conversations List */}
      <div className="w-full md:w-80 lg:w-96 border-r border-slate-200/80 flex flex-col bg-white">
        <div className="p-4 border-b border-slate-200/80 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Direct &amp; Job Discussions</p>
              <h2 className="text-base font-bold text-slate-900">Messages</h2>
            </div>
            <span className="px-2 py-0.5 bg-blue-50 text-brand-blue rounded-full text-[11px] font-semibold">
              {conversations.length} Active
            </span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search conversations or jobs..."
              className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:bg-white"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {loading ? (
            <div className="p-6 text-center text-xs text-slate-400">Loading inbox...</div>
          ) : filteredConversations.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 space-y-2">
              <MessageSquare className="w-6 h-6 mx-auto text-slate-300" />
              <p>No active conversations found.</p>
              <p className="text-[11px] text-slate-400">
                Shortlist a tutor on your job request or accept a shortlist invite to start a discussion here.
              </p>
            </div>
          ) : (
            filteredConversations.map((conv) => (
              <button
                key={conv.key}
                onClick={() => setActiveKey(conv.key)}
                className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors hover:bg-slate-50 ${activeKey === conv.key ? 'bg-blue-50/70 border-r-2 border-brand-blue' : ''
                  }`}
              >
                <div className="relative shrink-0">
                  <Avatar name={conv.partnerName} src={conv.avatarUrl} size="md" />
                  {conv.unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                      {conv.unreadCount > 9 ? '9+' : conv.unreadCount}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-bold text-slate-900 truncate">{conv.partnerName}</p>
                    <span className="text-[10px] text-slate-400 shrink-0">{formatDate(conv.lastMessageTime)}</span>
                  </div>
                  {conv.kind === 'job_discussion' && conv.jobTitle && (
                    <div className="flex items-center gap-1 mt-0.5">
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-brand-blue text-[10px] font-semibold truncate max-w-full">
                        <Briefcase className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{conv.jobTitle}</span>
                      </span>
                      {conv.adminJoined && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 text-[9px] font-bold shrink-0">
                          Admin
                        </span>
                      )}
                    </div>
                  )}
                  <p className={`text-[11px] truncate mt-0.5 ${conv.unreadCount > 0 ? 'font-bold text-slate-900' : 'text-slate-500'}`}>
                    {conv.lastMessage}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right Column: Message Thread */}
      <div className="flex-1 flex flex-col bg-slate-50/30">
        {activeConv ? (
          <>
            {/* Thread Header */}
            <div className="p-4 bg-white border-b border-slate-200/80 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar name={activeConv.partnerName} src={activeConv.avatarUrl} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-xs font-bold text-slate-900 truncate">{activeConv.partnerName}</h3>
                    {activeConv.kind === 'job_discussion' ? (
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-brand-blue text-[10px] font-bold">
                        Job Discussion
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-500 capitalize">{activeConv.partnerRole}</span>
                    )}
                    {activeConv.adminJoined && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                        <ShieldCheck className="w-3 h-3" />
                        Admin Joined
                      </span>
                    )}
                  </div>
                  {activeConv.jobTitle && (
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">{activeConv.jobTitle}</p>
                  )}
                </div>
              </div>

              {jobLinkForActive && (
                <Link
                  href={jobLinkForActive}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 shrink-0"
                >
                  <span>View Job</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
              )}
            </div>

            {/* Thread Messages */}
            <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-3">
              {messages.map((msg) => {
                if (msg.is_system) {
                  return (
                    <div key={msg.id} className="flex justify-center">
                      <div className="px-3 py-1.5 rounded-full bg-slate-100 border border-slate-200 text-[11px] text-slate-600 text-center max-w-md">
                        {msg.content}
                      </div>
                    </div>
                  );
                }

                const isMine = msg.sender_id === user?.id;
                const roleTag =
                  msg.sender_role === 'admin' || msg.sender?.role === 'admin'
                    ? 'Eagle Admin'
                    : msg.sender?.full_name || null;

                return (
                  <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[75%] md:max-w-[65%] rounded-2xl px-4 py-2.5 text-xs shadow-xs ${isMine
                        ? 'bg-brand-blue text-white rounded-br-none'
                        : 'bg-white border border-slate-200/80 text-slate-800 rounded-bl-none'
                        }`}
                    >
                      {activeConv.kind === 'job_discussion' && !isMine && roleTag && (
                        <p className="text-[10px] font-bold text-brand-blue mb-1">{roleTag}</p>
                      )}
                      <p className="leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                      <div
                        className={`text-[10px] mt-1 flex items-center justify-end gap-1 ${isMine ? 'text-blue-100' : 'text-slate-400'
                          }`}
                      >
                        <span>
                          {new Date(msg.created_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {isMine &&
                          (msg.is_read ? (
                            <CheckCheck className="w-3 h-3 text-blue-200" />
                          ) : (
                            <Clock className="w-3 h-3 text-blue-200" />
                          ))}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Reply Input */}
            <form onSubmit={handleSendMessage} className="p-3 bg-white border-t border-slate-200/80 flex items-center gap-2">
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  activeConv.kind === 'job_discussion'
                    ? 'Discuss schedule, rate, and expectations...'
                    : 'Type a message...'
                }
                className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-full text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-brand-blue"
              />
              <button
                type="submit"
                disabled={!inputText.trim() || sending}
                className="p-2.5 rounded-full bg-brand-blue text-white hover:bg-blue-700 disabled:opacity-50 transition-all shadow-xs"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 p-8 text-center">
            <MessageSquare className="w-10 h-10 text-slate-300 mb-3" />
            <h3 className="text-sm font-bold text-slate-700">Select a Conversation</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-xs">
              Chat directly with tutors, job posters, or Eagle Tutorials coordinators before confirming a hire.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

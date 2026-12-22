'use client';

import { Suspense, useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { JobDiscussionConversation, JobChatMessage } from '@eagle-pathway/shared';
import {
  Search,
  Send,
  CheckCheck,
  Loader2,
  MessageSquare,
  ArrowLeft,
  Briefcase,
  ShieldCheck,
} from 'lucide-react';

interface AdminChatMsg extends JobChatMessage {
  sender?: {
    full_name?: string | null;
    role?: string | null;
  } | null;
}

function AdminChatContent() {
  const { user } = useAuthStore();
  const searchParams = useSearchParams();
  const [conversations, setConversations] = useState<JobDiscussionConversation[]>([]);
  const [selectedConv, setSelectedConv] = useState<JobDiscussionConversation | null>(null);
  const [resolvedUrlTarget, setResolvedUrlTarget] = useState(false);
  const [messages, setMessages] = useState<AdminChatMsg[]>([]);
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterKind, setFilterKind] = useState<'all' | 'job_discussion' | 'direct'>('all');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const selectedConvRef = useRef<JobDiscussionConversation | null>(null);
  const fetchConvTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    selectedConvRef.current = selectedConv;
  }, [selectedConv]);

  const fetchConversations = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }

    try {
      const { data, error } = await supabase.rpc('get_user_conversations', {
        p_user_id: user.id,
      });

      if (!error && Array.isArray(data)) {
        setConversations(data as JobDiscussionConversation[]);
      } else {
        // Fallback to direct 1-on-1 messages if RPC is not yet applied
        const { data: rawMessages } = await supabase
          .from('messages')
          .select('id, sender_id, recipient_id, content, is_read, created_at, sender:users!messages_sender_id_fkey(id, full_name, email, role), recipient:users!messages_recipient_id_fkey(id, full_name, email, role)')
          .or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`)
          .order('created_at', { ascending: false })
          .limit(200);

        const userMap = new Map<string, JobDiscussionConversation>();
        for (const msg of (rawMessages || []) as any[]) {
          const otherUser = msg.sender_id === user.id ? msg.recipient : msg.sender;
          if (!otherUser || userMap.has(otherUser.id)) continue;
          const unread = (rawMessages || []).filter(
            (m: any) => m.sender_id === otherUser.id && m.recipient_id === user.id && !m.is_read
          ).length;
          userMap.set(otherUser.id, {
            conversation_id: `dm:${otherUser.id}`,
            kind: 'direct',
            job_post_id: null,
            job_application_id: null,
            job_title: null,
            admin_joined: false,
            other_user_id: otherUser.id,
            full_name: otherUser.full_name || 'User',
            avatar_url: null,
            active_role: otherUser.role || 'student',
            roles: [otherUser.role || 'student'],
            last_message: msg.content,
            last_time: msg.created_at,
            unread_count: unread,
          });
        }
        setConversations(Array.from(userMap.values()));
      }
    } catch (err) {
      console.error('Error fetching admin conversations:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  const handleSelectConversation = useCallback(
    async (conv: JobDiscussionConversation) => {
      setSelectedConv(conv);
      setConversations((prev) =>
        prev.map((c) => (c.conversation_id === conv.conversation_id ? { ...c, unread_count: 0 } : c))
      );

      if (!user?.id) return;
      if (conv.kind === 'job_discussion') {
        await supabase.rpc('mark_conversation_read', { p_conversation_id: conv.conversation_id });
      } else if (conv.other_user_id) {
        await supabase
          .from('messages')
          .update({ is_read: true })
          .eq('sender_id', conv.other_user_id)
          .eq('recipient_id', user.id)
          .is('conversation_id', null)
          .eq('is_read', false);
      }
      window.dispatchEvent(new Event('chat_read_event'));
    },
    [user?.id]
  );

  // Resolve URL target (?conversationId=... or ?userId=...)
  useEffect(() => {
    if (!user?.id || loading || resolvedUrlTarget) return;

    const conversationIdParam = searchParams.get('conversationId');
    const userIdParam = searchParams.get('userId');
    if (!conversationIdParam && !userIdParam) {
      setResolvedUrlTarget(true);
      return;
    }

    const resolveTarget = async () => {
      setResolvedUrlTarget(true);
      if (conversationIdParam) {
        const existing = conversations.find((c) => c.conversation_id === conversationIdParam);
        if (existing) {
          handleSelectConversation(existing);
          return;
        }
        // Admin opening a Job Discussion room they have not sent a message in yet
        const { data: roomRow } = await supabase
          .from('conversations')
          .select('id, job_post_id, job_application_id, title, admin_joined, updated_at')
          .eq('id', conversationIdParam)
          .maybeSingle();

        if (roomRow) {
          const roomConv: JobDiscussionConversation = {
            conversation_id: roomRow.id,
            kind: 'job_discussion',
            job_post_id: roomRow.job_post_id,
            job_application_id: roomRow.job_application_id,
            job_title: roomRow.title || 'Job Discussion',
            admin_joined: !!roomRow.admin_joined,
            other_user_id: null,
            full_name: roomRow.title || 'Job Discussion',
            avatar_url: null,
            active_role: 'job_discussion',
            roles: [],
            last_message: '',
            last_time: roomRow.updated_at || new Date().toISOString(),
            unread_count: 0,
          };
          setConversations((prev) => [roomConv, ...prev]);
          handleSelectConversation(roomConv);
          return;
        }
      }

      if (userIdParam) {
        const existing = conversations.find(
          (c) => c.kind === 'direct' && c.other_user_id === userIdParam
        );
        if (existing) {
          handleSelectConversation(existing);
          return;
        }
        const { data: userData } = await supabase
          .from('users')
          .select('id, full_name, email, role')
          .eq('id', userIdParam)
          .maybeSingle();

        if (userData) {
          const dmConv: JobDiscussionConversation = {
            conversation_id: `dm:${userData.id}`,
            kind: 'direct',
            job_post_id: null,
            job_application_id: null,
            job_title: null,
            admin_joined: false,
            other_user_id: userData.id,
            full_name: userData.full_name || 'User',
            avatar_url: null,
            active_role: userData.role || 'student',
            roles: [userData.role || 'student'],
            last_message: '',
            last_time: new Date().toISOString(),
            unread_count: 0,
          };
          setConversations((prev) => [dmConv, ...prev]);
          handleSelectConversation(dmConv);
        }
      }
    };

    resolveTarget();
  }, [user?.id, loading, resolvedUrlTarget, searchParams, conversations, handleSelectConversation]);

  const fetchMessages = useCallback(
    async (conv: JobDiscussionConversation) => {
      if (!user?.id) return;
      try {
        let query = supabase
          .from('messages')
          .select('id, conversation_id, sender_id, recipient_id, sender_role, is_system, content, is_read, created_at, sender:users!messages_sender_id_fkey(full_name, role)')
          .order('created_at', { ascending: false })
          .limit(100);

        if (conv.kind === 'job_discussion') {
          query = query.eq('conversation_id', conv.conversation_id);
        } else if (conv.other_user_id) {
          query = query
            .is('conversation_id', null)
            .or(
              `and(sender_id.eq.${user.id},recipient_id.eq.${conv.other_user_id}),and(sender_id.eq.${conv.other_user_id},recipient_id.eq.${user.id})`
            );
        }

        const { data, error } = await query;
        if (error) throw error;
        setMessages(((data as AdminChatMsg[]) || []).slice().reverse());
      } catch (err) {
        console.error('Error fetching messages:', err);
      }
    },
    [user?.id]
  );

  const scheduleFetchConversations = useCallback(() => {
    if (fetchConvTimerRef.current) {
      clearTimeout(fetchConvTimerRef.current);
    }
    fetchConvTimerRef.current = setTimeout(() => {
      fetchConvTimerRef.current = null;
      void fetchConversations();
    }, 500);
  }, [fetchConversations]);

  useEffect(() => {
    if (!user?.id) return;
    fetchConversations();
  }, [user?.id, fetchConversations]);

  useEffect(() => {
    if (!user?.id) return;

    const subscription = supabase
      .channel('admin_messages_realtime')
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'messages' }, (payload: any) => {
        if (!payload) return;
        const activeConv = selectedConvRef.current;

        if (payload.eventType === 'INSERT') {
          const newMsg = payload.new as AdminChatMsg;
          const isDirectRelevant =
            !newMsg.conversation_id &&
            (newMsg.sender_id === user.id || newMsg.recipient_id === user.id);
          const isRoomMsg = Boolean(newMsg.conversation_id);

          if (!isDirectRelevant && !isRoomMsg) {
            return;
          }

          const matchesRoom =
            activeConv?.kind === 'job_discussion' &&
            newMsg.conversation_id === activeConv.conversation_id;
          const matchesDirect =
            activeConv?.kind === 'direct' &&
            !newMsg.conversation_id &&
            activeConv.other_user_id &&
            ((newMsg.sender_id === user.id && newMsg.recipient_id === activeConv.other_user_id) ||
              (newMsg.sender_id === activeConv.other_user_id && newMsg.recipient_id === user.id));

          if (matchesRoom || matchesDirect) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === newMsg.id)) return prev;
              return [...prev, newMsg];
            });
            if (newMsg.sender_id !== user.id) {
              if (activeConv?.kind === 'job_discussion') {
                supabase.rpc('mark_conversation_read', { p_conversation_id: activeConv.conversation_id });
              } else {
                supabase.from('messages').update({ is_read: true }).eq('id', newMsg.id);
              }
              window.dispatchEvent(new Event('chat_read_event'));
            }
          }

          scheduleFetchConversations();
        } else if (payload.eventType === 'UPDATE') {
          const updatedMsg = payload.new as AdminChatMsg;
          const matchesRoom =
            activeConv?.kind === 'job_discussion' &&
            updatedMsg.conversation_id === activeConv.conversation_id;
          const matchesDirect =
            activeConv?.kind === 'direct' &&
            !updatedMsg.conversation_id &&
            activeConv.other_user_id &&
            ((updatedMsg.sender_id === user.id && updatedMsg.recipient_id === activeConv.other_user_id) ||
              (updatedMsg.sender_id === activeConv.other_user_id && updatedMsg.recipient_id === user.id));

          if (!matchesRoom && !matchesDirect) {
            return;
          }

          setMessages((prev) =>
            prev.map((m) => (m.id === updatedMsg.id ? { ...m, is_read: updatedMsg.is_read } : m))
          );
        }
      })
      .subscribe();

    return () => {
      if (fetchConvTimerRef.current) {
        clearTimeout(fetchConvTimerRef.current);
        fetchConvTimerRef.current = null;
      }
      supabase.removeChannel(subscription);
    };
  }, [user?.id, scheduleFetchConversations]);

  useEffect(() => {
    if (selectedConv) {
      fetchMessages(selectedConv);
    }
  }, [selectedConv, fetchMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !selectedConv || !user?.id) return;

    const content = inputText.trim();
    const tempId = `temp_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    const nowIso = new Date().toISOString();
    const isRoom = selectedConv.kind === 'job_discussion';

    const optimisticMsg: AdminChatMsg = {
      id: tempId,
      conversation_id: isRoom ? selectedConv.conversation_id : null,
      sender_id: user.id,
      recipient_id: isRoom ? null : selectedConv.other_user_id || null,
      sender_role: 'admin',
      is_system: false,
      content,
      is_read: false,
      created_at: nowIso,
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    setInputText('');

    try {
      const { data, error } = await supabase
        .from('messages')
        .insert([
          isRoom
            ? {
                conversation_id: selectedConv.conversation_id,
                sender_id: user.id,
                recipient_id: null,
                sender_role: 'admin',
                is_system: false,
                content,
                is_read: false,
              }
            : {
                sender_id: user.id,
                recipient_id: selectedConv.other_user_id,
                sender_role: 'admin',
                content,
                is_read: false,
              },
        ])
        .select('*, sender:users!messages_sender_id_fkey(full_name, role)')
        .single();

      if (error) throw error;
      if (data) {
        const real = data as AdminChatMsg;
        setMessages((prev) => {
          const withoutTemp = prev.filter((m) => m.id !== tempId);
          if (withoutTemp.some((m) => m.id === real.id)) return withoutTemp;
          return [...withoutTemp, real];
        });
      }
      fetchConversations();
    } catch (error) {
      console.error('Failed to send message:', error);
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setInputText(content);
    }
  };

  const filteredConversations = conversations.filter((c) => {
    if (filterKind !== 'all' && c.kind !== filterKind) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.full_name?.toLowerCase().includes(q) ||
      c.job_title?.toLowerCase().includes(q) ||
      c.last_message?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      <div className="border-b border-slate-200/80 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Communications Hub</p>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
            Advising, Support &amp; Job Discussions
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Direct 1-on-1 messages plus moderated job-scoped discussions between Parents/Companies and Tutors.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/70">
          {([
            ['all', 'All'],
            ['job_discussion', 'Job Discussions'],
            ['direct', 'Direct'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterKind(key)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                filterKind === key ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex bg-white rounded-xl shadow-xs border border-slate-200/80 overflow-hidden h-[calc(100vh-215px)]">
        {/* Sidebar List */}
        <div className={`w-full md:w-80 border-r border-slate-200/80 flex flex-col ${selectedConv ? 'hidden md:flex' : 'flex'}`}>
          <div className="p-3.5 border-b border-slate-200/80 bg-slate-50/40">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search conversations or jobs..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 transition-all"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loading && conversations.length === 0 ? (
              <div className="flex items-center justify-center h-40">
                <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-60 px-6 text-center">
                <div className="h-10 w-10 bg-slate-100 rounded-full flex items-center justify-center mb-3">
                  <MessageSquare className="h-5 w-5 text-slate-400" />
                </div>
                <p className="text-xs font-semibold text-slate-900">No conversations</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Direct user inquiries and job discussions appear here.
                </p>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isRoom = conv.kind === 'job_discussion';
                return (
                  <button
                    key={conv.conversation_id}
                    type="button"
                    onClick={() => handleSelectConversation(conv)}
                    className={`w-full p-3.5 flex items-center gap-3 hover:bg-slate-50/70 transition-colors text-left ${
                      selectedConv?.conversation_id === conv.conversation_id
                        ? 'bg-brand-blue/5 border-l-2 border-l-brand-blue'
                        : ''
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div
                        className={`h-10 w-10 rounded-full flex items-center justify-center border ${
                          isRoom
                            ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                            : 'bg-amber-500/10 border-amber-500/20 text-amber-600'
                        }`}
                      >
                        {isRoom ? (
                          <Briefcase className="h-4 w-4" />
                        ) : (
                          <span className="font-bold text-sm">{conv.full_name?.charAt(0)}</span>
                        )}
                      </div>
                      {conv.unread_count > 0 && (
                        <span className="absolute -top-1 -right-1 bg-rose-500 text-white text-[10px] font-bold px-1.5 rounded-full border-2 border-white shadow-xs">
                          {conv.unread_count}
                        </span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-baseline mb-0.5">
                        <p
                          className={`text-xs truncate ${
                            conv.unread_count ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'
                          }`}
                        >
                          {isRoom ? conv.job_title || conv.full_name : conv.full_name}
                        </p>
                        <p className="text-[10px] text-slate-400 font-medium">
                          {conv.last_time ? new Date(conv.last_time).toLocaleDateString() : ''}
                        </p>
                      </div>
                      <p
                        className={`text-[11px] truncate ${
                          conv.unread_count ? 'font-medium text-slate-900' : 'text-slate-500'
                        }`}
                      >
                        {conv.last_message || 'No messages yet'}
                      </p>
                      <div className="flex items-center gap-1 mt-1">
                        <span
                          className={`inline-block px-1.5 py-0.5 text-[10px] font-semibold rounded uppercase tracking-wider ${
                            isRoom ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {isRoom ? 'Job Discussion' : conv.active_role}
                        </span>
                        {isRoom && conv.admin_joined && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-emerald-50 text-emerald-700 text-[10px] font-semibold rounded">
                            <ShieldCheck className="w-2.5 h-2.5" /> Admin
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Chat Area */}
        <div className={`flex-1 flex flex-col bg-slate-50/30 ${!selectedConv ? 'hidden md:flex' : 'flex'}`}>
          {selectedConv ? (
            <>
              <div className="px-4 py-3 bg-white border-b border-slate-200/80 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedConv(null)}
                    className="md:hidden p-1.5 hover:bg-slate-100 rounded-lg text-slate-600"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div
                    className={`h-9 w-9 rounded-full flex items-center justify-center border ${
                      selectedConv.kind === 'job_discussion'
                        ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                        : 'bg-amber-500/10 border-amber-500/20 text-amber-600'
                    }`}
                  >
                    {selectedConv.kind === 'job_discussion' ? (
                      <Briefcase className="h-4 w-4" />
                    ) : (
                      <span className="font-bold text-xs">{selectedConv.full_name?.charAt(0)}</span>
                    )}
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      {selectedConv.kind === 'job_discussion'
                        ? selectedConv.job_title || selectedConv.full_name
                        : selectedConv.full_name}
                    </h3>
                    <p className="text-[10px] text-slate-500 font-medium">
                      {selectedConv.kind === 'job_discussion'
                        ? `Participants: ${selectedConv.full_name} · Admin oversight enabled`
                        : 'Direct conversation'}
                    </p>
                  </div>
                </div>
                <div className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 uppercase tracking-wider">
                  {selectedConv.kind === 'job_discussion' ? 'Job Room' : selectedConv.active_role}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-3">
                {messages.map((msg) => {
                  if (msg.is_system) {
                    return (
                      <div key={msg.id} className="flex justify-center">
                        <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium">
                          {msg.content}
                        </span>
                      </div>
                    );
                  }
                  const isMine = msg.sender_id === user?.id;
                  const roleTag = msg.sender_role || msg.sender?.role;
                  return (
                    <div key={msg.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                      <div className="max-w-[72%]">
                        {!isMine && (selectedConv.kind === 'job_discussion' || roleTag) && (
                          <p className="text-[10px] font-bold text-slate-500 mb-0.5 px-1 capitalize">
                            {msg.sender?.full_name || 'Participant'}
                            {roleTag ? ` · ${roleTag}` : ''}
                          </p>
                        )}
                        <div
                          className={`p-3 rounded-xl text-xs ${
                            isMine
                              ? 'bg-slate-900 text-white rounded-br-xs'
                              : 'bg-white border border-slate-200/80 text-slate-900 rounded-bl-xs shadow-xs'
                          }`}
                        >
                          {msg.content}
                        </div>
                        <div className={`flex items-center gap-1.5 mt-1 px-1 ${isMine ? 'justify-end' : 'justify-start'}`}>
                          <span className="text-[10px] text-slate-400">
                            {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                          {isMine && (
                            <CheckCheck className={`h-3 w-3 ${msg.is_read ? 'text-brand-blue' : 'text-slate-300'}`} />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              <div className="p-3 bg-white border-t border-slate-200/80">
                <form onSubmit={handleSendMessage} className="flex gap-2">
                  <input
                    type="text"
                    placeholder={
                      selectedConv.kind === 'job_discussion'
                        ? 'Send a coordinator message to this job discussion...'
                        : 'Type your message...'
                    }
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    className="flex-1 bg-slate-50/80 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition-all"
                  />
                  <button
                    type="submit"
                    disabled={!inputText.trim()}
                    className="px-4 py-2 bg-slate-900 text-white rounded-lg flex items-center justify-center hover:bg-slate-800 transition-all disabled:opacity-40 text-xs font-semibold shadow-xs"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-12">
              <div className="h-12 w-12 bg-slate-100 rounded-full flex items-center justify-center mb-3">
                <MessageSquare className="h-6 w-6 text-slate-400" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 mb-1">Select a conversation</h3>
              <p className="text-xs text-slate-500 max-w-xs">
                Select a student message or job discussion from the left panel to reply.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminChatPage() {
  return (
    <Suspense
      fallback={
        <div className="bg-white rounded-xl border border-slate-200/80 p-12 text-center text-xs text-slate-500">
          Loading communications hub...
        </div>
      }
    >
      <AdminChatContent />
    </Suspense>
  );
}

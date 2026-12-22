import { create } from 'zustand';
import { supabase } from '../services/supabase';
import { RealtimeChannel } from '@supabase/supabase-js';
import { useScholarshipStore } from './scholarshipStore';
import { useTaskStore } from './taskStore';
import { useNotificationStore } from './notificationStore';
import { useAuthStore } from './authStore';
import { getUserRole } from '../utils/role';
import type { Application, Notification, StudentTask, User } from '../types';

interface RealtimeState {
  activeSubscription: RealtimeChannel | null;
  activeUserId: string | null;
  activeRole: string | null;
  subscribeToUpdates: (userId: string) => void;
  unsubscribeFromUpdates: () => void;
}

const DEBOUNCE_MS = 400;
const debounceTimers: Record<string, ReturnType<typeof setTimeout>> = {};

function scheduleDebounced(key: string, fn: () => void, delayMs = DEBOUNCE_MS) {
  if (debounceTimers[key]) {
    clearTimeout(debounceTimers[key]);
  }
  debounceTimers[key] = setTimeout(() => {
    delete debounceTimers[key];
    fn();
  }, delayMs);
}

function clearAllDebounceTimers() {
  for (const key of Object.keys(debounceTimers)) {
    clearTimeout(debounceTimers[key]);
    delete debounceTimers[key];
  }
}

export const useRealtimeStore = create<RealtimeState>((set, get) => ({
  activeSubscription: null,
  activeUserId: null,
  activeRole: null,

  subscribeToUpdates: (userId: string) => {
    if (!userId) return;
    const role = getUserRole(useAuthStore.getState().user).toLowerCase();
    const { activeSubscription, activeUserId, activeRole } = get();

    // Guard against duplicate subscriptions for the same userId and role
    if (activeSubscription && activeUserId === userId && activeRole === role) {
      return;
    }

    get().unsubscribeFromUpdates();

    let channel = supabase.channel(`user_updates:${userId}`);

    // Only students have student_tasks and scholarship applications
    if (role === 'student') {
      channel = channel
        .on(
          'postgres_changes' as any,
          { event: '*', schema: 'public', table: 'student_tasks', filter: `student_id=eq.${userId}` },
          (payload: any) => {
            if (payload?.eventType === 'INSERT' && payload.new?.id) {
              const incoming = payload.new as StudentTask;
              useTaskStore.setState((state) => {
                if (state.tasks.some((t) => t.id === incoming.id)) return state;
                return { tasks: [incoming, ...state.tasks] };
              });
              return;
            }
            if (payload?.eventType === 'UPDATE' && payload.new?.id) {
              const updated = payload.new as Partial<StudentTask> & { id: string };
              const exists = useTaskStore.getState().tasks.some((t) => t.id === updated.id);
              if (exists) {
                useTaskStore.setState((state) => ({
                  tasks: state.tasks.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)),
                }));
                return;
              }
            }
            if (payload?.eventType === 'DELETE' && payload.old?.id) {
              useTaskStore.setState((state) => ({
                tasks: state.tasks.filter((t) => t.id !== payload.old.id),
              }));
              return;
            }
            scheduleDebounced('tasks', () => {
              useTaskStore.getState().loadTasks(userId).catch(() => {});
            });
          }
        )
        .on(
          'postgres_changes' as any,
          { event: '*', schema: 'public', table: 'applications', filter: `student_id=eq.${userId}` },
          (payload: any) => {
            if (payload?.eventType === 'UPDATE' && payload.new?.id) {
              const updated = payload.new as Partial<Application> & { id: string };
              const exists = useScholarshipStore.getState().applications.some((a) => a.id === updated.id);
              if (exists) {
                useScholarshipStore.setState((state) => ({
                  applications: state.applications.map((a) =>
                    a.id === updated.id ? { ...a, ...updated } : a
                  ),
                }));
                return;
              }
            }
            if (payload?.eventType === 'DELETE' && payload.old?.id) {
              useScholarshipStore.setState((state) => ({
                applications: state.applications.filter((a) => a.id !== payload.old.id),
              }));
              return;
            }
            scheduleDebounced('applications', () => {
              useScholarshipStore.getState().loadApplications(userId).catch(() => {});
            });
          }
        );
    }

    channel = channel
      .on(
        'postgres_changes' as any,
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        (payload: any) => {
          if (payload?.eventType === 'INSERT' && payload.new?.id) {
            const incoming = payload.new as Notification;
            useNotificationStore.setState((state) => {
              if (state.notifications.some((n) => n.id === incoming.id)) return state;
              return {
                notifications: [incoming, ...state.notifications].slice(0, 60),
                unreadCount: incoming.is_read ? state.unreadCount : state.unreadCount + 1,
              };
            });
            return;
          }
          if (payload?.eventType === 'UPDATE' && payload.new?.id) {
            const updated = payload.new as Partial<Notification> & { id: string };
            const existing = useNotificationStore
              .getState()
              .notifications.find((n) => n.id === updated.id);
            if (existing) {
              useNotificationStore.setState((state) => {
                const wasUnread = !existing.is_read;
                const nowRead = updated.is_read !== undefined ? updated.is_read : existing.is_read;
                let nextUnread = state.unreadCount;
                if (wasUnread && nowRead) nextUnread = Math.max(0, nextUnread - 1);
                else if (!wasUnread && !nowRead) nextUnread += 1;
                return {
                  notifications: state.notifications.map((n) =>
                    n.id === updated.id ? { ...n, ...updated } : n
                  ),
                  unreadCount: nextUnread,
                };
              });
              return;
            }
          }
          if (payload?.eventType === 'DELETE' && payload.old?.id) {
            useNotificationStore.setState((state) => {
              const target = state.notifications.find((n) => n.id === payload.old.id);
              return {
                notifications: state.notifications.filter((n) => n.id !== payload.old.id),
                unreadCount:
                  target && !target.is_read
                    ? Math.max(0, state.unreadCount - 1)
                    : state.unreadCount,
              };
            });
            return;
          }
          scheduleDebounced('notifications', () => {
            useNotificationStore.getState().loadNotifications(userId).catch(() => {});
          });
        }
      )
      .on(
        'postgres_changes' as any,
        { event: 'UPDATE', schema: 'public', table: 'users', filter: `id=eq.${userId}` },
        (payload: any) => {
          if (payload?.new) {
            const currentUser = useAuthStore.getState().user;
            if (currentUser && currentUser.id === userId) {
              useAuthStore.getState().setUser({
                ...currentUser,
                ...(payload.new as Partial<User>),
              });
              return;
            }
          }
          scheduleDebounced('profile', () => {
            useAuthStore.getState().loadProfile().catch(() => {});
          });
        }
      )
      .subscribe();

    set({ activeSubscription: channel, activeUserId: userId, activeRole: role });
  },

  unsubscribeFromUpdates: () => {
    clearAllDebounceTimers();
    const channel = get().activeSubscription;
    if (channel) {
      supabase.removeChannel(channel);
      set({ activeSubscription: null, activeUserId: null, activeRole: null });
    } else if (get().activeUserId || get().activeRole) {
      set({ activeUserId: null, activeRole: null });
    }
  },
}));

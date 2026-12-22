'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuthStore } from '@/store/useAuthStore';
import { supabase } from '@/lib/supabase';
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Users,
  GraduationCap,
  UserCheck,
  LayoutDashboard,
  LogOut,
  Calendar,
  Bell,
  DollarSign,
  Settings2,
  FileText,
  Briefcase,
  MessageSquare,
  Globe,
  Award,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Building2,
  FileCheck2,
  Gift
} from 'lucide-react';

export default function Sidebar() {
  const pathname = usePathname();
  const { user } = useAuthStore();

  const [unreadCount, setUnreadCount] = useState(0);
  const [pendingFinanceCount, setPendingFinanceCount] = useState(0);
  const [pendingTutorCount, setPendingTutorCount] = useState(0);
  const [pendingTutorJobCount, setPendingTutorJobCount] = useState(0);
  const [pendingDocCount, setPendingDocCount] = useState(0);
  const [pendingCareerAppCount, setPendingCareerAppCount] = useState(0);
  const [pendingCompanyCount, setPendingCompanyCount] = useState(0);
  const [pendingReferralCount, setPendingReferralCount] = useState(0);

  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);
  const rpcAvailableRef = useRef<boolean | null>(null);

  const fetchOperationalCounts = useCallback(async () => {
    if (!user || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      if (rpcAvailableRef.current !== false) {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('admin_get_sidebar_counts');
        if (!rpcErr && rpcData && typeof rpcData === 'object') {
          rpcAvailableRef.current = true;
          const counts = rpcData as Record<string, number>;
          setUnreadCount(Number(counts.unread_messages || 0));
          setPendingFinanceCount(Number(counts.pending_finance || 0));
          setPendingTutorCount(Number(counts.pending_tutors || 0));
          setPendingTutorJobCount(Number(counts.pending_tutor_jobs || 0));
          setPendingDocCount(Number(counts.pending_documents || 0));
          setPendingCareerAppCount(Number(counts.pending_career_apps || 0));
          setPendingCompanyCount(Number(counts.pending_companies || 0));
          setPendingReferralCount(Number(counts.pending_referrals || 0));
          return;
        }
        if (rpcErr?.code === 'PGRST202' || rpcErr?.code === '42883') {
          rpcAvailableRef.current = false;
        }
      }

      const [
        { count: msgCount },
        { data: unifiedConvs, error: unifiedErr },
        { count: financeCount },
        { count: pendingTutorTotal },
        { count: docCount },
        { count: careerAppsCount },
        { count: companyPendingProfiles },
        { count: companyPendingVacancies },
        { count: parentPendingJobs },
        { count: pendingReferralRewards },
        { count: pendingReferralPayouts },
      ] = await Promise.all([
        supabase.from('messages').select('*', { count: 'exact', head: true }).eq('recipient_id', user.id).eq('is_read', false),
        supabase.rpc('get_user_conversations', { p_user_id: user.id }),
        supabase.from('payments').select('*', { count: 'exact', head: true }).in('verification_status', ['manual_review', 'pending_verification']),
        supabase.from('tutors').select('*', { count: 'exact', head: true }).eq('is_verified', false),
        supabase.from('documents').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('job_applications').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('companies').select('*', { count: 'exact', head: true }).eq('verification_status', 'pending'),
        supabase.from('tutor_job_posts').select('*', { count: 'exact', head: true }).eq('poster_type', 'company').in('status', ['submitted', 'verified']),
        supabase.from('tutor_job_posts').select('*', { count: 'exact', head: true }).or('poster_type.is.null,poster_type.neq.company').in('status', ['submitted', 'verified']).neq('payment_status', 'unpaid'),
        supabase.from('referral_rewards').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('referral_payout_requests').select('*', { count: 'exact', head: true }).in('status', ['pending', 'approved']),
      ]);

      const totalUnread =
        !unifiedErr && Array.isArray(unifiedConvs)
          ? unifiedConvs.reduce((acc: number, row: any) => acc + Number(row.unread_count || 0), 0)
          : msgCount || 0;

      setUnreadCount(totalUnread);
      setPendingFinanceCount(financeCount || 0);
      setPendingTutorCount(pendingTutorTotal || 0);
      setPendingTutorJobCount(parentPendingJobs || 0);
      setPendingDocCount(docCount || 0);
      setPendingCareerAppCount(careerAppsCount || 0);
      setPendingCompanyCount((companyPendingProfiles || 0) + (companyPendingVacancies || 0));
      setPendingReferralCount((pendingReferralRewards || 0) + (pendingReferralPayouts || 0));
    } catch (e) {
      console.warn('Sidebar operational counts fetch fallback:', e);
    } finally {
      inFlightRef.current = false;
    }
  }, [user]);

  const scheduleCountsRefresh = useCallback((delayMs = 1500) => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      fetchOperationalCounts();
    }, delayMs);
  }, [fetchOperationalCounts]);

  useEffect(() => {
    if (user?.id) {
      fetchOperationalCounts();

      const debouncedRefresh = () => scheduleCountsRefresh(1500);

      const channel = supabase
        .channel(`sidebar-ops-counts-${user.id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `recipient_id=eq.${user.id}` }, debouncedRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_participants', filter: `user_id=eq.${user.id}` }, debouncedRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, debouncedRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tutor_job_posts' }, debouncedRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tutors' }, debouncedRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'companies' }, debouncedRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'documents' }, debouncedRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'job_applications' }, debouncedRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_rewards' }, debouncedRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_payout_requests' }, debouncedRefresh)
        .subscribe();

      const handleRefresh = () => scheduleCountsRefresh(250);
      window.addEventListener('chat_read_event', handleRefresh);
      window.addEventListener('tutor_count_updated', handleRefresh);
      window.addEventListener('company_count_updated', handleRefresh);
      window.addEventListener('tutor_jobs_count_updated', handleRefresh);
      window.addEventListener('referral_count_updated', handleRefresh);

      return () => {
        if (refreshTimerRef.current) {
          clearTimeout(refreshTimerRef.current);
          refreshTimerRef.current = null;
        }
        supabase.removeChannel(channel);
        window.removeEventListener('chat_read_event', handleRefresh);
        window.removeEventListener('tutor_count_updated', handleRefresh);
        window.removeEventListener('company_count_updated', handleRefresh);
        window.removeEventListener('tutor_jobs_count_updated', handleRefresh);
        window.removeEventListener('referral_count_updated', handleRefresh);
      };
    }
  }, [user?.id, fetchOperationalCounts, scheduleCountsRefresh]);

  const navigation = [
    { name: 'Overview', href: '/overview', icon: LayoutDashboard },
    { name: 'Users', href: '/users', icon: Users },
    { name: 'Tutor Approvals', href: '/tutors', icon: UserCheck, badge: pendingTutorCount, badgeColor: 'bg-amber-500' },
    { name: 'Tutor Jobs', href: '/tutor-jobs', icon: ClipboardList, badge: pendingTutorJobCount, badgeColor: 'bg-amber-500' },
    { name: 'Companies', href: '/companies', icon: Building2, badge: pendingCompanyCount, badgeColor: 'bg-indigo-600' },
    { name: 'Careers & Hiring', href: '/careers', icon: Building2, badge: pendingCareerAppCount, badgeColor: 'bg-indigo-500' },
    { name: 'Documents', href: '/documents', icon: FileText, badge: pendingDocCount, badgeColor: 'bg-blue-500' },
    { name: 'Applications', href: '/applications', icon: Briefcase },
    { name: 'Scholarships', href: '/scholarships', icon: GraduationCap },
    { name: 'Success Stories', href: '/success-stories', icon: Award },
    { name: 'Resources', href: '/resources', icon: BookOpen },
    { name: 'Support Docs', href: '/support-docs', icon: FileCheck2 },
    { name: 'Bookings', href: '/bookings', icon: Calendar },
    { name: 'Service Requests', href: '/services', icon: Globe },
    { name: 'Notifications', href: '/notifications', icon: Bell },
    { name: 'Chat', href: '/chat', icon: MessageSquare, badge: unreadCount, badgeColor: 'bg-red-500' },
    { name: 'Finance', href: '/finance', icon: DollarSign, badge: pendingFinanceCount, badgeColor: 'bg-emerald-600' },
    { name: 'Referrals', href: '/referrals', icon: Gift, badge: pendingReferralCount, badgeColor: 'bg-amber-500' },
    { name: 'Settings', href: '/settings', icon: Settings2 },
  ];

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  const [isCollapsed, setIsCollapsed] = useState(false);

  return (
    <div className={`${isCollapsed ? 'w-18' : 'w-60'} bg-white border-r border-slate-200/80 flex flex-col h-full shadow-xs z-20 transition-all duration-200 relative`}>
      {/* Toggle Button */}
      <button
        onClick={() => setIsCollapsed(!isCollapsed)}
        className="absolute -right-3 top-8 bg-white border border-slate-200 rounded-full p-1 shadow-xs hover:bg-slate-50 text-slate-500 z-30 transition-transform hover:scale-105"
        title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        {isCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
      </button>

      {/* Brand Logo Header */}
      <div className={`h-16 flex items-center ${isCollapsed ? 'justify-center px-0' : 'px-5'} border-b border-slate-200/80 overflow-hidden`}>
        {isCollapsed ? (
          <Image
            src="/brand/icon-light.svg"
            alt="Eagle Pathway"
            width={32}
            height={35}
            className="h-8 w-auto flex-shrink-0"
            unoptimized
            priority
          />
        ) : (
          <Image
            src="/brand/logo-light-no-global.svg"
            alt="Eagle Pathway"
            width={82}
            height={36}
            className="h-9 w-auto flex-shrink-0 animate-in fade-in duration-200"
            unoptimized
            priority
          />
        )}
      </div>

      {/* Navigation Menu */}
      <div className={`flex-1 py-4 ${isCollapsed ? 'px-2' : 'px-3'} space-y-1 overflow-y-auto overflow-x-hidden`}>
        {!isCollapsed && (
          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2 px-2.5">
            Menu
          </div>
        )}
        {navigation.map((item) => {
          const isActive = pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.name}
              href={item.href}
              title={isCollapsed ? item.name : ''}
              className={`flex items-center ${isCollapsed ? 'justify-center' : 'px-2.5'} py-2 rounded-lg text-xs font-semibold transition-all duration-150 group relative ${
                isActive 
                  ? 'bg-slate-900 text-white shadow-xs' 
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Icon className={`${isCollapsed ? '' : 'mr-2.5'} h-4 w-4 flex-shrink-0 ${isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-700'}`} />
              {!isCollapsed && <span className="flex-1 truncate">{item.name}</span>}
              
              {item.badge && item.badge > 0 ? (
                <span className={`${isCollapsed ? 'absolute top-1 right-1' : 'ml-2'} px-1.5 py-0.2 text-[10px] font-bold rounded-full transition-colors ${
                  isActive 
                    ? 'bg-white/20 text-white' 
                    : item.name === 'Documents'
                      ? 'bg-blue-50 text-brand-blue border border-blue-200/60'
                      : item.name === 'Chat'
                        ? 'bg-rose-50 text-rose-700 border border-rose-200/60'
                        : 'bg-amber-50 text-amber-700 border border-amber-200/60'
                }`}>
                  {item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>

      {/* Bottom User Profile Section */}
      <div className="p-3 border-t border-slate-200/80 overflow-hidden">
        <div className={`flex items-center ${isCollapsed ? 'justify-center px-0' : 'px-2'} py-2 mb-1`}>
          <div className="h-7 w-7 rounded-full bg-brand-gold/15 text-brand-gold ring-1 ring-brand-gold/30 flex items-center justify-center flex-shrink-0 text-xs font-bold">
             <span>{user?.email?.charAt(0).toUpperCase()}</span>
          </div>
          {!isCollapsed && (
            <div className="ml-2.5 flex-1 min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">{user?.email}</p>
              <p className="text-[11px] text-slate-400 truncate">Administrator</p>
            </div>
          )}
        </div>
        <button
          onClick={handleLogout}
          title={isCollapsed ? 'Log out' : ''}
          className={`flex w-full items-center ${isCollapsed ? 'justify-center' : 'px-2.5'} py-1.5 text-xs font-semibold text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors`}
        >
          <LogOut className={`${isCollapsed ? '' : 'mr-2.5'} h-3.5 w-3.5 flex-shrink-0`} />
          {!isCollapsed && <span>Log out</span>}
        </button>
      </div>
    </div>
  );
}

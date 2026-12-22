'use client';
import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { CheckCircle, XCircle, Search, Shield, ShieldAlert, FileText, Download, Eye, UserCheck, UserX, ChevronLeft, ChevronRight, Trash2, AlertTriangle, Wallet, Send, X, MapPin, GraduationCap, Clock, Phone, Mail, Star, ExternalLink, BookOpen } from 'lucide-react';
import { exportToCSV } from '@/utils/export';
import { TableSkeleton } from '@/components/ui/TableSkeleton';
import { useToast, useConfirm } from '@/components/ui/Feedback';
import { detectEmailTypo, getTutorMissingFields, TUTOR_LISTING_FEE_ETB } from '@eagle-pathway/shared';

interface TutorUserDetails {
  full_name: string;
  phone: string;
  email: string;
  university_name?: string | null;
  cgpa?: number | string | null;
  living_address?: string | null;
  city?: string | null;
  telegram_username?: string | null;
  academic_summary?: string | null;
  created_at?: string | null;
}

interface TutorWithUser {
  id?: string;
  user_id: string;
  is_verified: boolean;
  listing_payment_status?: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';
  listing_fee_amount?: number | null;
  listing_paid_at?: string | null;
  subjects: string[];
  education: string;
  location: string;
  hourly_rate: number | null;
  bio?: string | null;
  grade_levels?: string[] | null;
  is_online?: boolean | null;
  is_in_person?: boolean | null;
  rating?: number | null;
  total_reviews?: number | null;
  total_sessions?: number | null;
  created_at?: string | null;
  users: TutorUserDetails;
}

interface TutorApplication {
  id: string;
  tutor_id: string;
  status: string;
  rejection_reason?: string;
  rejection_reason_category?: string;
  reviewed_by?: string;
  reviewed_at?: string;
  created_at: string;
  grade10_result_url?: string;
  grade12_result_url?: string;
  transcript_url?: string;
  university_name?: string;
  living_address?: string;
  phone_number?: string;
  telegram_username?: string;
  cgpa?: string;
  tutor: { full_name: string; phone: string; email: string; };
}

const REJECTION_CATEGORIES = [
  'No payment done (999 ETB listing fee not paid)',
  'Documents unclear or unreadable',
  'Incomplete information submitted',
  'CGPA does not meet requirements',
  'University/college not recognized',
  'Phone number invalid',
  'Duplicate application',
  'Other (write reason)',
];

const SIGNED_URL_TTL = 60 * 60;

async function createSignedUrl(path: string | undefined | null): Promise<string | null> {
  if (!path) return null;
  const { data, error } = await supabase.storage
    .from('tutor-documents')
    .createSignedUrl(path, SIGNED_URL_TTL);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export default function TutorsPage() {
  const showToast = useToast();
  const confirm = useConfirm();
  const [activeTab, setActiveTab] = useState<'profiles' | 'applications'>('profiles');
  const [profileFilter, setProfileFilter] = useState<'all' | 'pending' | 'verified' | 'unpaid' | 'duplicates'>('all');
  const [tutors, setTutors] = useState<TutorWithUser[]>([]);
  const [tutorApps, setTutorApps] = useState<TutorApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [selectedTutor, setSelectedTutor] = useState<TutorWithUser | null>(null);
  const [selectedApp, setSelectedApp] = useState<TutorApplication | null>(null);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectApp, setRejectApp] = useState<TutorApplication | null>(null);
  const [rejectCategory, setRejectCategory] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [signedDocs, setSignedDocs] = useState<Record<string, string | null>>({});
  const [fastActivateTutor, setFastActivateTutor] = useState<TutorWithUser | null>(null);
  const [fastActivateUserUpdates, setFastActivateUserUpdates] = useState<Record<string, any> | null>(null);
  const [fastActivateMethod, setFastActivateMethod] = useState<'telebirr'>('telebirr');
  const [fastActivateRef, setFastActivateRef] = useState('');
  const [fastActivating, setFastActivating] = useState(false);
  const [notifyingUnpaid, setNotifyingUnpaid] = useState(false);

  async function fetchTutors() {
    const [{ data: tutorUsers, error: usersErr }, { data: tutorProfiles, error }] = await Promise.all([
      supabase
        .from('users')
        .select('id, full_name, phone, email, role, roles, active_role, university_name, cgpa, living_address, city, telegram_username, academic_summary, created_at')
        .or('role.eq.tutor,active_role.eq.tutor,roles.cs.{tutor}')
        .limit(500),
      supabase
        .from('tutors')
        .select('id, user_id, is_verified, listing_payment_status, listing_fee_amount, listing_paid_at, subjects, education, location, hourly_rate, bio, grade_levels, is_online, is_in_person, rating, total_reviews, total_sessions, response_rate, created_at, users ( full_name, phone, email, university_name, cgpa, living_address, city, telegram_username, academic_summary, created_at )')
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    if (error || usersErr) {
      showToast('error', 'Could not load complete tutor profiles cleanly.');
      return;
    }

    if (tutorProfiles) {
      const existingUserIds = new Set(tutorProfiles.map((t: any) => t.user_id));
      const tutorUsersList = (tutorUsers || []).filter(u =>
        u.role === 'tutor' || u.active_role === 'tutor' || (Array.isArray(u.roles) && u.roles.includes('tutor'))
      );
      const missingUsers = tutorUsersList.filter(u => !existingUserIds.has(u.id));

      const merged: TutorWithUser[] = [
        ...(tutorProfiles as unknown as TutorWithUser[]),
        ...missingUsers.map(u => ({
          id: `user-${u.id}`,
          user_id: u.id,
          is_verified: false,
          listing_payment_status: 'unpaid' as const,
          subjects: [],
          education: u.university_name || '',
          location: u.living_address || u.city || '',
          hourly_rate: null,
          created_at: u.created_at || null,
          users: {
            full_name: u.full_name,
            phone: u.phone,
            email: u.email,
            university_name: u.university_name,
            cgpa: u.cgpa,
            living_address: u.living_address,
            city: u.city,
            telegram_username: u.telegram_username,
            academic_summary: u.academic_summary,
            created_at: u.created_at,
          }
        }))
      ];

      setTutors(merged);
      setSelectedTutor((prev) => (prev ? merged.find((item) => item.user_id === prev.user_id) || null : null));
    }
  }

  async function fetchTutorApplications() {
    const { data, error } = await supabase
      .from('tutor_applications')
      .select('*, tutor:users!tutor_id(full_name, phone, email)')
      .order('created_at', { ascending: false })
      .limit(300);
    if (!error && data) setTutorApps(data as unknown as TutorApplication[]);
  }

  useEffect(() => {
    async function load() {
      setLoading(true);
      await Promise.all([fetchTutors(), fetchTutorApplications()]);
      setLoading(false);
    }
    load();
  }, []);

  const handleNotifyUnpaidTutors = async () => {
    const ok = await confirm({
      title: `Notify ${unpaidCount} Unpaid Tutors?`,
      message: `Send an in-app notification, mobile push notification, and email reminding all ${unpaidCount} unpaid tutors to complete their ${TUTOR_LISTING_FEE_ETB} ETB activation via Telebirr (0932508910) and Telegram (@eagle_tutorials_services).`,
      confirmLabel: 'Send Reminder Now',
    });
    if (!ok) return;

    setNotifyingUnpaid(true);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;

      const res = await fetch('/api/admin/notify-unpaid-tutors', {
        method: 'POST',
        headers,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to send reminders.');

      showToast(
        'success',
        `Notified ${json.notifiedCount} tutors (${json.pushCount} push, ${json.emailedCount} emails).`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Could not send reminders.');
    } finally {
      setNotifyingUnpaid(false);
    }
  };

  const extractUserUpdatesFromApp = (app: TutorApplication): Record<string, any> => {
    const userUpdates: Record<string, any> = {};
    if (app.living_address) userUpdates.living_address = app.living_address;
    if (app.university_name) userUpdates.university_name = app.university_name;
    if (app.phone_number) userUpdates.phone = app.phone_number;
    if (app.telegram_username) userUpdates.telegram_username = app.telegram_username.replace('@', '');
    if (app.cgpa) userUpdates.cgpa = app.cgpa;
    return userUpdates;
  };

  const openFastActivateFromApp = (app: TutorApplication) => {
    const existing = tutors.find((t) => t.user_id === app.tutor_id);
    setFastActivateUserUpdates(extractUserUpdatesFromApp(app));
    setFastActivateRef('');
    setFastActivateTutor(
      existing || {
        user_id: app.tutor_id,
        is_verified: false,
        listing_payment_status: 'unpaid',
        subjects: [],
        education: app.university_name || '',
        location: app.living_address || '',
        hourly_rate: null,
        users: {
          full_name: app.tutor?.full_name || 'Applicant',
          phone: app.phone_number || app.tutor?.phone || '',
          email: app.tutor?.email || '',
        },
      }
    );
  };

  const handleFastActivateSubmit = async () => {
    if (!fastActivateTutor) return;
    setFastActivating(true);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;

      const res = await fetch('/api/admin/tutor-listing-payments', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tutorUserId: fastActivateTutor.user_id,
          action: 'activate',
          method: fastActivateMethod,
          transactionId: fastActivateRef.trim() || undefined,
          notes: 'Activated by admin after Telegram (@eagle_tutorials_services) / manual verification.',
          userUpdates: fastActivateUserUpdates || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to activate tutor listing.');

      showToast('success', `${TUTOR_LISTING_FEE_ETB} ETB payment verified & tutor listing activated!`);
      setFastActivateTutor(null);
      setFastActivateUserUpdates(null);
      setFastActivateRef('');
      setSelectedApp(null);
      window.dispatchEvent(new Event('tutor_count_updated'));
      await Promise.all([fetchTutors(), fetchTutorApplications()]);
    } catch (err: any) {
      showToast('error', err?.message || 'Activation failed.');
    } finally {
      setFastActivating(false);
    }
  };

  const toggleVerification = async (id: string, currentStatus: boolean) => {
    const willBeVerified = !currentStatus;
    setActionLoading(id);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;

      const res = await fetch('/api/tutor-approval', {
        method: 'POST',
        headers,
        body: JSON.stringify({ userId: id, isVerified: willBeVerified }),
      });

      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || 'Failed to update tutor approval');

      showToast('success', willBeVerified ? 'Tutor approved successfully!' : 'Tutor verification revoked.');
      window.dispatchEvent(new Event('tutor_count_updated'));
      await Promise.all([fetchTutors(), fetchTutorApplications()]);
    } catch (err: any) {
      showToast('error', `Failed to update: ${err.message}`);
    } finally {
      setActionLoading(null);
    }
  };

  const handlePurgeTutor = async (tutor: TutorWithUser) => {
    const label = `${tutor.users?.full_name || 'Unknown'} (${tutor.users?.email || tutor.users?.phone || tutor.user_id})`;
    const ok = await confirm({
      title: 'Remove Duplicate / Ghost Tutor',
      message: `Permanently delete ${label}? This removes the auth user and tutor record. Accounts with existing bookings cannot be deleted.`,
    });
    if (!ok) return;

    setActionLoading(tutor.user_id);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;

      const res = await fetch('/api/admin/users/action', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'purge', userId: tutor.user_id }),
      });

      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || 'Could not remove tutor account.');

      showToast('success', 'Duplicate / ghost tutor account removed.');
      window.dispatchEvent(new Event('tutor_count_updated'));
      await Promise.all([fetchTutors(), fetchTutorApplications()]);
    } catch (err: any) {
      showToast('error', err.message || 'Could not remove tutor account.');
    } finally {
      setActionLoading(null);
    }
  };

  async function handleApprove(app: TutorApplication) {
    const existingTutor = tutors.find((t) => t.user_id === app.tutor_id);
    if (existingTutor?.listing_payment_status !== 'paid') {
      openFastActivateFromApp(app);
      return;
    }

    if (!await confirm({ title: 'Approve Tutor', message: `Approve ${app.tutor?.full_name} as a verified tutor?` })) return;
    setActionLoading(app.id);

    try {
      const userUpdates = extractUserUpdatesFromApp(app);

      const session = (await supabase.auth.getSession()).data.session;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;

      const res = await fetch('/api/tutor-approval', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          userId: app.tutor_id,
          isVerified: true,
          userUpdates,
        }),
      });

      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || 'Failed to approve application');

      showToast('success', `${app.tutor?.full_name} approved!`);
      setSelectedApp(null);
      window.dispatchEvent(new Event('tutor_count_updated'));
      await Promise.all([fetchTutorApplications(), fetchTutors()]);
    } catch (err: any) {
      showToast('error', `Failed to approve: ${err.message}`);
    } finally {
      setActionLoading(null);
    }
  }

  function openRejectModal(app: TutorApplication) {
    setRejectApp(app);
    setRejectCategory('');
    setRejectReason('');
    setShowRejectModal(true);
  }

  async function handleReject() {
    if (!rejectApp || !rejectCategory) { showToast('error', 'Select a rejection reason'); return; }
    const reason = rejectCategory === 'Other (write reason)' ? rejectReason : rejectCategory;
    setActionLoading(rejectApp.id);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;

      const res = await fetch('/api/tutor-approval', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          userId: rejectApp.tutor_id,
          isVerified: false,
          reason,
          category: rejectCategory,
        }),
      });

      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || 'Failed to reject application');

      showToast('success', 'Application rejected & notification sent');
      setShowRejectModal(false);
      setSelectedApp(null);
      window.dispatchEvent(new Event('tutor_count_updated'));
      await Promise.all([fetchTutorApplications(), fetchTutors()]);
    } catch (err: any) {
      showToast('error', `Failed to reject: ${err.message}`);
    } finally {
      setActionLoading(null);
    }
  }

  async function handleReReview(app: TutorApplication) {
    if (!await confirm({ title: 'Re-review Tutor', message: `Reset ${app.tutor?.full_name}'s application to pending for re-review?` })) return;
    setActionLoading(app.id);
    const { error } = await supabase
      .from('tutor_applications')
      .update({ status: 'pending', rejection_reason: null, rejection_reason_category: null, reviewed_by: null, reviewed_at: null })
      .eq('id', app.id);
    if (error) { showToast('error', 'Failed to reset'); } else {
      showToast('success', 'Ready for re-review');
      window.dispatchEvent(new Event('tutor_count_updated'));
    }
    await fetchTutorApplications();
    setActionLoading(null);
  }

  const [inlineDocViewer, setInlineDocViewer] = useState<{ url: string; title: string; app?: TutorApplication | null } | null>(null);

  async function loadSignedDoc(path: string | undefined | null, key: string, label?: string, targetApp?: TutorApplication | null) {
    if (!path) return;
    setActionLoading(key);
    const url = await createSignedUrl(path);
    setActionLoading(null);
    if (url) {
      setInlineDocViewer({ url, title: label || 'Tutor Document', app: targetApp !== undefined ? targetApp : selectedApp });
    } else {
      showToast('error', 'Unable to generate secure document URL');
    }
  }

  // Identify duplicate names across tutor accounts
  const nameCounts = new Map<string, number>();
  tutors.forEach((t) => {
    const normalized = (t.users?.full_name || '').trim().toLowerCase();
    if (normalized) {
      nameCounts.set(normalized, (nameCounts.get(normalized) || 0) + 1);
    }
  });

  const isDuplicateTutor = (t: TutorWithUser) => {
    const normalized = (t.users?.full_name || '').trim().toLowerCase();
    return Boolean(normalized && (nameCounts.get(normalized) || 0) > 1);
  };

  const filteredTutors = tutors.filter((t) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      t.users?.full_name?.toLowerCase().includes(q) ||
      t.users?.phone?.toLowerCase().includes(q) ||
      t.users?.email?.toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (profileFilter === 'verified') return t.is_verified;
    if (profileFilter === 'pending') return !t.is_verified;
    if (profileFilter === 'unpaid') return t.listing_payment_status !== 'paid' && t.listing_payment_status !== 'pending';
    if (profileFilter === 'duplicates') {
      return isDuplicateTutor(t) || Boolean(t.users?.email && detectEmailTypo(t.users.email));
    }
    return true;
  });

  const filteredApps = tutorApps.filter(a => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      a.tutor?.full_name?.toLowerCase().includes(q) ||
      a.tutor?.phone?.toLowerCase().includes(q) ||
      a.tutor?.email?.toLowerCase().includes(q)
    );
  });

  const duplicateCount = tutors.filter((t) => isDuplicateTutor(t) || Boolean(t.users?.email && detectEmailTypo(t.users.email))).length;
  const unpaidCount = tutors.filter((t) => t.listing_payment_status !== 'paid' && t.listing_payment_status !== 'pending').length;

  const itemsPerPage = 10;
  const currentList = activeTab === 'profiles' ? filteredTutors : filteredApps;
  const totalPages = Math.max(1, Math.ceil(currentList.length / itemsPerPage));
  const paginatedTutors = filteredTutors.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
  const paginatedApps = filteredApps.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const statusBadge = (status: string) => {
    const map: Record<string, { cls: string; label: string }> = {
      pending: { cls: 'bg-amber-50 text-amber-700 border border-amber-200/60', label: 'Pending' },
      approved: { cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60', label: 'Approved' },
      rejected: { cls: 'bg-rose-50 text-rose-700 border border-rose-200/60', label: 'Rejected' },
    };
    const s = map[status] || { cls: 'bg-slate-50 text-slate-600 border border-slate-200/60', label: status };
    return <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${s.cls}`}>{s.label}</span>;
  };

  const totalTutorsCount = tutors.length;
  const verifiedTutorsCount = tutors.filter(t => t.is_verified).length;
  const pendingAppsCount = tutorApps.filter(a => a.status === 'pending').length;
  const rejectedAppsCount = tutorApps.filter(a => a.status === 'rejected').length;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Tutor Network</p>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">Tutor Approvals &amp; Applications</h1>
          <p className="text-xs text-slate-500 mt-1">Verify educator profiles, inspect academic credentials, and manage onboarding applications.</p>
        </div>
      </div>

      {/* Overview-style KPI Metric Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Total Tutors</p>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-brand-blue border border-blue-200/60">Faculty</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{totalTutorsCount}</span>
            <span className="text-xs text-slate-400 font-medium">registered</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Verified Tutors</p>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/60">Verified</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{verifiedTutorsCount}</span>
            <span className="text-xs text-slate-400 font-medium">active teaching</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Pending Review</p>
            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${pendingAppsCount > 0 ? 'bg-amber-50 text-amber-700 border border-amber-200/60' : 'bg-slate-100 text-slate-600'}`}>
              {pendingAppsCount > 0 ? 'Action Req' : 'Clear'}
            </span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{pendingAppsCount}</span>
            <span className="text-xs text-slate-400 font-medium">dossiers</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Rejected</p>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200/60">Filtered</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{rejectedAppsCount}</span>
            <span className="text-xs text-slate-400 font-medium">unapproved</span>
          </div>
        </div>
      </div>

      <div className="flex gap-1.5 bg-slate-100 p-1 rounded-xl w-max border border-slate-200/70">
        <button
          onClick={() => { setActiveTab('profiles'); setCurrentPage(1); }}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${activeTab === 'profiles' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
        >
          Tutor Profiles
        </button>
        <button
          onClick={() => { setActiveTab('applications'); setCurrentPage(1); }}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${activeTab === 'applications' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
        >
          Tutor Applications {pendingAppsCount > 0 && `(${pendingAppsCount})`}
        </button>
      </div>

      <div className="bg-white rounded-xl shadow-xs border border-slate-200/80 overflow-hidden">
        <div className="p-4 border-b border-slate-200/80 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-md">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Search className="h-4 w-4 text-slate-400" />
            </div>
            <input
              type="text"
              placeholder="Search by name, phone, or email..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
              className="block w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs placeholder-slate-400 text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-all"
            />
          </div>
          {activeTab === 'profiles' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/70">
                {([
                  { id: 'all', label: 'All' },
                  { id: 'unpaid', label: `Unpaid (${unpaidCount})` },
                  { id: 'pending', label: 'Pending' },
                  { id: 'verified', label: 'Verified' },
                  { id: 'duplicates', label: `Duplicates (${duplicateCount})` },
                ] as const).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => { setProfileFilter(pill.id); setCurrentPage(1); }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                      profileFilter === pill.id
                        ? pill.id === 'duplicates'
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
              {unpaidCount > 0 && (
                <button
                  type="button"
                  onClick={handleNotifyUnpaidTutors}
                  disabled={notifyingUnpaid}
                  className="flex items-center px-3.5 py-2 bg-brand-blue text-white rounded-xl shadow-xs hover:bg-brand-blue/90 transition-colors text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                  {notifyingUnpaid ? 'Sending…' : `Notify Unpaid (${unpaidCount})`}
                </button>
              )}
              <button
                onClick={() => exportToCSV(filteredTutors.map(t => ({ ID: t.user_id, Name: t.users?.full_name, Phone: t.users?.phone, Email: t.users?.email, PaymentStatus: t.listing_payment_status || 'unpaid', Verified: t.is_verified, Rate: t.hourly_rate, Location: t.location })), 'tutors_export')}
                className="flex items-center px-3.5 py-2 bg-white text-slate-700 border border-slate-200 rounded-xl shadow-xs hover:bg-slate-50 transition-colors text-xs font-semibold whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 mr-1.5 text-slate-500" /> Export CSV
              </button>
            </div>
          )}
        </div>

        {activeTab === 'profiles' ? (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50/70 border-b border-slate-200/80">
                <tr>
                  <th className="px-4 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Tutor Info</th>
                  <th className="px-4 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Expertise &amp; Rate</th>
                  <th className="px-4 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Verification</th>
                  <th className="px-4 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Documents</th>
                  <th className="relative px-4 py-3 text-right"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-slate-100">
                {loading ? <TableSkeleton cols={5} rows={5} avatarCol={true} /> : filteredTutors.length === 0 ? (
                  <tr><td colSpan={5} className="px-6 py-10 text-center text-xs text-slate-500">No tutors found.</td></tr>
                ) : paginatedTutors.map((tutor) => {
                  const matchingApp = tutorApps.find(a => a.tutor_id === tutor.user_id);
                  const isDupe = isDuplicateTutor(tutor);
                  const emailTypo = tutor.users?.email ? detectEmailTypo(tutor.users.email) : null;
                  const isDefaultUntouchedRate = tutor.hourly_rate === 400 && (!tutor.subjects || tutor.subjects.length === 0) && !tutor.education;
                  return (
                    <tr
                      key={tutor.id || tutor.user_id}
                      onClick={() => setSelectedTutor(tutor)}
                      className={`cursor-pointer transition-colors ${isDupe || emailTypo ? 'bg-rose-50/30 hover:bg-rose-50/60' : 'hover:bg-slate-50/60'}`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center">
                          <div className="h-9 w-9 flex-shrink-0 bg-brand-gold/15 text-brand-gold ring-1 ring-brand-gold/30 rounded-full flex items-center justify-center font-bold text-xs">
                            {tutor.users?.full_name?.charAt(0) || '?'}
                          </div>
                          <div className="ml-3">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-semibold text-slate-900">{tutor.users?.full_name || 'Unknown'}</span>
                              {isDupe && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                  <AlertTriangle className="w-2.5 h-2.5" /> Duplicate
                                </span>
                              )}
                              {emailTypo && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                  Email Typo
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 max-w-[220px] truncate">
                              {tutor.users?.phone || 'No phone'}
                              {tutor.users?.email ? ` · ${tutor.users.email}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-xs text-slate-900 max-w-[210px] truncate font-medium">{tutor.subjects?.join(', ') || 'None'}</div>
                        <div className="text-[11px] font-semibold mt-0.5">
                          {tutor.hourly_rate && tutor.hourly_rate > 0 ? (
                            <span className={isDefaultUntouchedRate ? 'text-slate-400' : 'text-brand-gold'}>
                              {tutor.hourly_rate} ETB / hr{isDefaultUntouchedRate ? ' (default)' : ''}
                            </span>
                          ) : (
                            <span className="text-slate-400 italic font-normal">Rate not set</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {tutor.is_verified ? (
                            <div className="flex items-center text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-2.5 py-0.5 rounded-full text-[11px] font-semibold w-max">
                              <Shield className="w-3 h-3 mr-1" /> Verified
                            </div>
                          ) : (
                            <div className="flex items-center text-amber-700 bg-amber-50 border border-amber-200/60 px-2.5 py-0.5 rounded-full text-[11px] font-semibold w-max">
                              <ShieldAlert className="w-3 h-3 mr-1" /> Pending
                            </div>
                          )}
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            tutor.listing_payment_status === 'paid'
                              ? 'bg-blue-50 text-brand-blue border-blue-200/70'
                              : tutor.listing_payment_status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : tutor.listing_payment_status === 'failed' || tutor.listing_payment_status === 'refunded'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}>
                            {tutor.listing_payment_status === 'paid'
                              ? `${TUTOR_LISTING_FEE_ETB} ETB Paid`
                              : tutor.listing_payment_status === 'pending'
                              ? 'Fee Pending'
                              : tutor.listing_payment_status === 'failed'
                              ? 'Fee Failed'
                              : tutor.listing_payment_status === 'refunded'
                              ? 'Refunded'
                              : 'Unpaid'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1 flex items-center max-w-[180px] truncate">
                          <FileText className="w-3 h-3 mr-1 shrink-0" />
                          <span className="truncate">{tutor.education || tutor.users?.university_name || 'No background'}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {matchingApp ? (
                          <div className="flex items-center space-x-1.5">
                            {matchingApp.grade10_result_url && (
                              <button
                                onClick={(e) => { e.stopPropagation(); loadSignedDoc(matchingApp.grade10_result_url, `${matchingApp.id}_g10`, `Grade 10 Result - ${tutor.users?.full_name}`, matchingApp); }}
                                className="px-2 py-0.5 bg-blue-50 hover:bg-blue-100 text-brand-blue text-[10px] font-semibold rounded-lg border border-blue-200/60 transition-colors flex items-center"
                              >
                                <FileText className="w-3 h-3 mr-1" /> G10
                              </button>
                            )}
                            {matchingApp.grade12_result_url && (
                              <button
                                onClick={(e) => { e.stopPropagation(); loadSignedDoc(matchingApp.grade12_result_url, `${matchingApp.id}_g12`, `Grade 12 Result - ${tutor.users?.full_name}`, matchingApp); }}
                                className="px-2 py-0.5 bg-blue-50 hover:bg-blue-100 text-brand-blue text-[10px] font-semibold rounded-lg border border-blue-200/60 transition-colors flex items-center"
                              >
                                <FileText className="w-3 h-3 mr-1" /> G12
                              </button>
                            )}
                            {matchingApp.transcript_url && (
                              <button
                                onClick={(e) => { e.stopPropagation(); loadSignedDoc(matchingApp.transcript_url, `${matchingApp.id}_trans`, `Transcript - ${tutor.users?.full_name}`, matchingApp); }}
                                className="px-2 py-0.5 bg-purple-50 hover:bg-purple-100 text-purple-700 text-[10px] font-semibold rounded-lg border border-purple-200/60 transition-colors flex items-center"
                              >
                                <FileText className="w-3 h-3 mr-1" /> Transcript
                              </button>
                            )}
                            {!matchingApp.grade10_result_url && !matchingApp.grade12_result_url && !matchingApp.transcript_url && (
                              <span className="text-[11px] text-slate-400">No docs</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">No application</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedTutor(tutor);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-brand-blue bg-blue-50 border border-blue-200/60 rounded-xl hover:bg-blue-100 transition-colors shadow-2xs"
                          >
                            <Eye className="w-3.5 h-3.5" /> View
                          </button>
                          {tutor.listing_payment_status !== 'paid' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFastActivateTutor(tutor);
                                setFastActivateMethod('telebirr');
                                setFastActivateRef('');
                              }}
                              disabled={actionLoading === tutor.user_id}
                              title={`Confirm ${TUTOR_LISTING_FEE_ETB} ETB payment (Telebirr / Telegram) & activate tutor`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-brand-blue hover:bg-brand-blue/90 transition-all shadow-xs disabled:opacity-50"
                            >
                              <Wallet className="w-3.5 h-3.5" /> Activate
                            </button>
                          )}
                          {(tutor.listing_payment_status === 'paid' || tutor.is_verified) && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleVerification(tutor.user_id, tutor.is_verified);
                              }}
                              disabled={actionLoading === tutor.user_id}
                              className={`inline-flex items-center px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all shadow-xs disabled:opacity-50 ${tutor.is_verified ? 'text-rose-700 bg-rose-50 border-rose-200/70 hover:bg-rose-100' : 'text-emerald-700 bg-emerald-50 border-emerald-200/70 hover:bg-emerald-100'
                                }`}>
                              {actionLoading === tutor.user_id ? 'Saving...' : tutor.is_verified ? 'Revoke' : 'Approve'}
                            </button>
                          )}
                          {(isDupe || !tutor.is_verified) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePurgeTutor(tutor);
                              }}
                              disabled={actionLoading === tutor.user_id}
                              title="Remove duplicate or ghost account"
                              className="inline-flex items-center p-1.5 rounded-xl text-xs font-semibold text-slate-500 hover:text-rose-700 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 transition-all shadow-2xs disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50/70 border-b border-slate-200/80">
                <tr>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Tutor</th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">University</th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Contact</th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Status</th>
                  <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Date</th>
                  <th className="relative px-5 py-3 text-right"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-slate-100">
                {loading ? <TableSkeleton cols={6} rows={5} avatarCol={true} /> : filteredApps.length === 0 ? (
                  <tr><td colSpan={6} className="px-6 py-10 text-center text-xs text-slate-500">No tutor applications found.</td></tr>
                ) : paginatedApps.map((app) => (
                  <tr key={app.id} className="hover:bg-slate-50/60 transition-colors cursor-pointer" onClick={() => setSelectedApp(app)}>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center">
                        <div className="h-9 w-9 flex-shrink-0 bg-brand-gold/15 text-brand-gold ring-1 ring-brand-gold/30 rounded-full flex items-center justify-center font-bold text-xs">
                          {app.tutor?.full_name?.charAt(0) || '?'}
                        </div>
                        <div className="ml-3">
                          <div className="text-xs font-semibold text-slate-900">{app.tutor?.full_name || 'Unknown'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{app.university_name || '-'}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      <div>{app.phone_number || '-'}</div>
                      {app.telegram_username && <div className="text-[11px] text-slate-400 font-medium">@{app.telegram_username}</div>}
                    </td>
                    <td className="px-5 py-3.5">{statusBadge(app.status)}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-500 whitespace-nowrap">{new Date(app.created_at).toLocaleDateString()}</td>
                    <td className="px-5 py-3.5 whitespace-nowrap text-right">
                      <button onClick={(e) => { e.stopPropagation(); setSelectedApp(app); }}
                        className="inline-flex items-center px-3 py-1.5 text-xs font-semibold text-brand-blue bg-blue-50 border border-blue-200/60 rounded-xl hover:bg-blue-100 transition-colors shadow-2xs">
                        <Eye className="w-3.5 h-3.5 mr-1" /> View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Controls */}
        {!loading && currentList.length > 0 && (
          <div className="px-5 py-3.5 border-t border-slate-200/80 bg-slate-50/50 flex items-center justify-between text-xs">
            <div className="text-slate-500">
              Showing <span className="font-semibold text-slate-900">{(currentPage - 1) * itemsPerPage + 1}</span> to <span className="font-semibold text-slate-900">{Math.min(currentPage * itemsPerPage, currentList.length)}</span> of <span className="font-semibold text-slate-900">{currentList.length}</span> {activeTab === 'profiles' ? 'tutors' : 'applications'}
            </div>
            <div className="flex items-center space-x-1.5">
              <button
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="p-1.5 rounded-xl border border-slate-200 text-slate-500 hover:bg-white hover:text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-2xs"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-xs font-semibold text-slate-700 px-2">
                Page {currentPage} of {totalPages}
              </div>
              <button
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="p-1.5 rounded-xl border border-slate-200 text-slate-500 hover:bg-white hover:text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-2xs"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Tutor Profile Dossier Modal */}
      {selectedTutor && (() => {
        const matchingApp = tutorApps.find((a) => a.tutor_id === selectedTutor.user_id);
        const missingFields = getTutorMissingFields(selectedTutor.users, matchingApp || null, selectedTutor);
        const isDupe = isDuplicateTutor(selectedTutor);
        const emailTypo = selectedTutor.users?.email ? detectEmailTypo(selectedTutor.users.email) : null;
        const university = selectedTutor.users?.university_name || selectedTutor.education || matchingApp?.university_name;
        const cgpa = selectedTutor.users?.cgpa ?? matchingApp?.cgpa;
        const address = selectedTutor.users?.living_address || selectedTutor.users?.city || selectedTutor.location || matchingApp?.living_address;
        const telegram = (selectedTutor.users?.telegram_username || matchingApp?.telegram_username || '').replace(/^@/, '');
        const joinedAt = selectedTutor.created_at || selectedTutor.users?.created_at;
        const modes = [
          selectedTutor.is_online ? 'Online' : null,
          selectedTutor.is_in_person ? 'In-Person' : null,
        ].filter(Boolean);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
              {/* Header */}
              <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-4 bg-slate-50/70">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="h-11 w-11 rounded-full bg-[#0B2A5B] text-white font-bold text-base flex items-center justify-center shrink-0">
                    {selectedTutor.users?.full_name?.charAt(0) || '?'}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg font-bold text-slate-900 truncate">
                        {selectedTutor.users?.full_name || 'Unknown Tutor'}
                      </h2>
                      {selectedTutor.is_verified ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                          <Shield className="w-3 h-3" /> Verified Tutor
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                          <ShieldAlert className="w-3 h-3" /> Pending Approval
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                          selectedTutor.listing_payment_status === 'paid'
                            ? 'bg-blue-50 text-brand-blue border-blue-200/70'
                            : selectedTutor.listing_payment_status === 'pending'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : selectedTutor.listing_payment_status === 'failed' || selectedTutor.listing_payment_status === 'refunded'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        <Wallet className="w-3 h-3" />
                        {selectedTutor.listing_payment_status === 'paid'
                          ? `${TUTOR_LISTING_FEE_ETB} ETB Fee Paid`
                          : selectedTutor.listing_payment_status === 'pending'
                          ? 'Fee Pending Review'
                          : selectedTutor.listing_payment_status === 'failed'
                          ? 'Fee Failed'
                          : selectedTutor.listing_payment_status === 'refunded'
                          ? 'Fee Refunded'
                          : 'Listing Fee Unpaid'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                      {selectedTutor.users?.email || 'No email'} · {selectedTutor.users?.phone || 'No phone'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTutor(null)}
                  className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
                  aria-label="Close tutor profile details"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="p-6 overflow-y-auto space-y-5 text-xs">
                {(isDupe || emailTypo) && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-semibold">Account Attention Flags</p>
                      {isDupe && <p>Multiple tutor accounts share this exact full name.</p>}
                      {emailTypo && <p>{emailTypo.message}</p>}
                    </div>
                  </div>
                )}

                {missingFields.length > 0 ? (
                  <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 space-y-1.5">
                    <div className="font-semibold text-amber-900 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                      <span>Incomplete Profile ({missingFields.length} missing fields)</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {missingFields.map((f) => (
                        <span key={f} className="px-2 py-0.5 rounded-md bg-white border border-amber-200 text-[11px] font-medium text-amber-900">
                          {f}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-800 font-semibold flex items-center gap-1.5">
                    <CheckCircle className="w-4 h-4 shrink-0" />
                    <span>Profile is 100% complete and ready for public directory listing once fee &amp; verification pass.</span>
                  </div>
                )}

                {/* Primary Contact & Academic Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Phone className="w-3 h-3" /> Phone
                    </div>
                    <div className="font-semibold text-slate-900">{selectedTutor.users?.phone || 'Not provided'}</div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Mail className="w-3 h-3" /> Email
                    </div>
                    <div className="font-semibold text-slate-900 truncate">{selectedTutor.users?.email || 'Not provided'}</div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Send className="w-3 h-3" /> Telegram
                    </div>
                    {telegram ? (
                      <a
                        href={`https://t.me/${telegram}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-brand-blue hover:underline inline-flex items-center gap-1"
                      >
                        <span>@{telegram}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      <div className="text-slate-400">Not set</div>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <GraduationCap className="w-3 h-3" /> University / Education
                    </div>
                    <div className="font-semibold text-slate-900">{university || 'Not specified'}</div>
                    {selectedTutor.education && selectedTutor.users?.university_name && selectedTutor.education !== selectedTutor.users.university_name && (
                      <div className="text-[11px] text-slate-500">{selectedTutor.education}</div>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <BookOpen className="w-3 h-3" /> CGPA &amp; Stats
                    </div>
                    <div className="font-semibold text-slate-900">
                      CGPA: {cgpa !== null && cgpa !== undefined && String(cgpa).trim() !== '' ? String(cgpa) : 'Not set'}
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-2">
                      <span className="inline-flex items-center gap-0.5">
                        <Star className="w-3 h-3 text-amber-500" />
                        {selectedTutor.rating ? Number(selectedTutor.rating).toFixed(1) : '5.0'}
                      </span>
                      <span>· {selectedTutor.total_sessions || 0} sessions</span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> Location / Address
                    </div>
                    <div className="font-semibold text-slate-900">{address || 'Not provided'}</div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Wallet className="w-3 h-3" /> Hourly Rate
                    </div>
                    <div className="font-bold text-slate-900">
                      {selectedTutor.hourly_rate && selectedTutor.hourly_rate > 0
                        ? `${selectedTutor.hourly_rate} ETB / hr`
                        : 'Not set'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Mode: {modes.length > 0 ? modes.join(' & ') : 'Not configured'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Dates
                    </div>
                    <div className="text-slate-700">
                      Joined: <span className="font-semibold text-slate-900">{joinedAt ? new Date(joinedAt).toLocaleDateString() : '—'}</span>
                    </div>
                    {selectedTutor.listing_paid_at && (
                      <div className="text-[11px] text-slate-500">
                        Paid: {new Date(selectedTutor.listing_paid_at).toLocaleDateString()}
                      </div>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Academic Summary</div>
                    <div className="font-medium text-slate-900 line-clamp-2">
                      {selectedTutor.users?.academic_summary || 'Not specified'}
                    </div>
                  </div>
                </div>

                {/* Subjects & Grade Levels */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Subjects Taught</p>
                    {selectedTutor.subjects && selectedTutor.subjects.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedTutor.subjects.map((sub) => (
                          <span key={sub} className="px-2.5 py-1 rounded-lg bg-blue-50 text-brand-blue border border-blue-200/70 text-[11px] font-semibold">
                            {sub}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-slate-400 italic">No subjects selected yet.</p>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Target Grade Levels</p>
                    {selectedTutor.grade_levels && selectedTutor.grade_levels.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedTutor.grade_levels.map((g) => (
                          <span key={g} className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold">
                            {g}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-slate-400 italic">No grade levels configured.</p>
                    )}
                  </div>
                </div>

                {/* Bio */}
                <div className="p-4 rounded-xl border border-slate-200 space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Tutor Bio &amp; Summary</p>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {selectedTutor.bio?.trim() || 'This tutor has not added a bio yet.'}
                  </p>
                </div>

                {/* Linked Application & Documents */}
                <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Onboarding Application &amp; Credentials
                    </p>
                    {matchingApp ? statusBadge(matchingApp.status) : (
                      <span className="text-[11px] text-slate-400">No application submitted</span>
                    )}
                  </div>
                  {matchingApp ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {[
                        { label: 'Grade 10 Result', key: 'grade10', path: matchingApp.grade10_result_url },
                        { label: 'Grade 12 Result', key: 'grade12', path: matchingApp.grade12_result_url },
                        { label: 'Transcript', key: 'transcript', path: matchingApp.transcript_url },
                      ].map((doc) => (
                        <button
                          key={doc.key}
                          type="button"
                          disabled={!doc.path}
                          onClick={() => loadSignedDoc(doc.path, `${matchingApp.id}_${doc.key}`, `${doc.label} - ${selectedTutor.users?.full_name}`, matchingApp)}
                          className={`flex items-center justify-between p-2.5 rounded-xl border text-left transition-colors ${
                            doc.path
                              ? 'bg-blue-50/70 hover:bg-blue-100/70 border-blue-200 text-brand-blue font-semibold'
                              : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          <span className="truncate">{doc.label}</span>
                          <FileText className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-slate-400 text-[11px]">
                      This tutor registered a profile without submitting Grade 10/12 or transcript documents in an onboarding application.
                    </p>
                  )}
                </div>
              </div>

              {/* Footer Actions */}
              <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
                <div>
                  {(isDupe || !selectedTutor.is_verified) && (
                    <button
                      type="button"
                      onClick={() => handlePurgeTutor(selectedTutor)}
                      disabled={actionLoading === selectedTutor.user_id}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove Account
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {selectedTutor.listing_payment_status !== 'paid' && (
                    <button
                      type="button"
                      onClick={() => {
                        setFastActivateTutor(selectedTutor);
                        setFastActivateMethod('telebirr');
                        setFastActivateRef('');
                      }}
                      disabled={actionLoading === selectedTutor.user_id}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-brand-blue hover:bg-brand-blue/90 disabled:opacity-50"
                    >
                      <Wallet className="w-3.5 h-3.5" /> Activate ({TUTOR_LISTING_FEE_ETB} ETB)
                    </button>
                  )}
                  {(selectedTutor.listing_payment_status === 'paid' || selectedTutor.is_verified) && (
                    <button
                      type="button"
                      onClick={() => toggleVerification(selectedTutor.user_id, selectedTutor.is_verified)}
                      disabled={actionLoading === selectedTutor.user_id}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border disabled:opacity-50 ${
                        selectedTutor.is_verified
                          ? 'text-rose-700 bg-rose-50 border-rose-200 hover:bg-rose-100'
                          : 'text-white bg-emerald-600 border-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      {selectedTutor.is_verified ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                      {actionLoading === selectedTutor.user_id
                        ? 'Saving...'
                        : selectedTutor.is_verified
                        ? 'Revoke Verification'
                        : 'Approve Tutor'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedTutor(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-white"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Application Detail Panel */}
      {selectedApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center">
              <h2 className="text-xl font-bold text-gray-900">{selectedApp.tutor?.full_name}</h2>
              <button onClick={() => setSelectedApp(null)} className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors" aria-label="Close application details">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-gray-500 uppercase font-semibold">University</p>
                  <p className="text-sm font-medium">{selectedApp.university_name || '-'}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase font-semibold">CGPA</p>
                  <p className="text-sm font-medium">{selectedApp.cgpa || '-'}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase font-semibold">Phone</p>
                  <p className="text-sm font-medium">{selectedApp.phone_number || '-'}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase font-semibold">Telegram</p>
                  <p className="text-sm font-medium">{selectedApp.telegram_username ? '@' + selectedApp.telegram_username : '-'}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-gray-500 uppercase font-semibold">Address</p>
                  <p className="text-sm font-medium">{selectedApp.living_address || '-'}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-gray-500 uppercase font-semibold">Status</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {statusBadge(selectedApp.status)}
                    {(() => {
                      const applicantTutor = tutors.find((t) => t.user_id === selectedApp.tutor_id);
                      const feePaid = applicantTutor?.listing_payment_status === 'paid';
                      const feePending = applicantTutor?.listing_payment_status === 'pending';
                      return (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                            feePaid
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : feePending
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          <Wallet className="w-3 h-3" />
                          {feePaid
                            ? `${TUTOR_LISTING_FEE_ETB} ETB Fee Paid`
                            : feePending
                            ? `${TUTOR_LISTING_FEE_ETB} ETB Pending Review`
                            : `${TUTOR_LISTING_FEE_ETB} ETB Listing Fee Unpaid`}
                        </span>
                      );
                    })()}
                  </div>
                  {selectedApp.status === 'pending' &&
                    tutors.find((t) => t.user_id === selectedApp.tutor_id)?.listing_payment_status !== 'paid' && (
                      <div className="mt-2.5 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
                        This applicant has not been marked as paid yet. If you have verified their {TUTOR_LISTING_FEE_ETB} ETB transfer via Telegram (<strong>@eagle_tutorials_services</strong>) or Telebirr (0932508910), click <strong>Confirm {TUTOR_LISTING_FEE_ETB} ETB &amp; Approve</strong> below to record payment, promote their account to Tutor, and approve this application in one step.
                      </div>
                    )}
                  {selectedApp.rejection_reason && (
                    <div className="mt-2 p-3 bg-red-50 rounded-lg">
                      <p className="text-xs text-red-600 font-semibold">Rejection reason:</p>
                      <p className="text-sm text-red-700 mt-1">{selectedApp.rejection_reason}</p>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs text-gray-500 uppercase font-semibold mb-3">Documents</p>
                <div className="space-y-2">
                  {[
                    { label: 'Grade 10 Result', key: 'grade10', path: selectedApp.grade10_result_url },
                    { label: 'Grade 12 Result', key: 'grade12', path: selectedApp.grade12_result_url },
                    { label: 'Transcript', key: 'transcript', path: selectedApp.transcript_url },
                  ].map(doc => (
                    <div key={doc.key} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                      <span className="text-sm font-medium text-gray-700">{doc.label}</span>
                      <button
                        onClick={() => loadSignedDoc(doc.path, `${selectedApp.id}_${doc.key}`)}
                        disabled={!doc.path}
                        className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium ${doc.path ? 'text-brand-blue bg-blue-50 hover:bg-blue-100 border border-blue-200' : 'text-gray-400 bg-gray-100 cursor-not-allowed'
                          }`}
                      >
                        <FileText className="w-3 h-3" />
                        {doc.path ? 'View Document' : 'Not uploaded'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {selectedApp.status === 'pending' && (() => {
                const isFeePaid = tutors.find((t) => t.user_id === selectedApp.tutor_id)?.listing_payment_status === 'paid';
                return (
                  <div className="flex gap-3 pt-4 border-t border-gray-100">
                    <button
                      onClick={() => handleApprove(selectedApp)}
                      disabled={actionLoading === selectedApp.id}
                      className={`flex-1 flex items-center justify-center gap-2 px-4 py-2.5 text-white rounded-xl text-sm font-medium disabled:opacity-50 ${
                        isFeePaid ? 'bg-green-600 hover:bg-green-700' : 'bg-brand-blue hover:bg-brand-blue/90'
                      }`}
                    >
                      {isFeePaid ? <CheckCircle className="w-4 h-4" /> : <Wallet className="w-4 h-4" />}
                      {actionLoading === selectedApp.id
                        ? 'Processing...'
                        : isFeePaid
                        ? 'Approve'
                        : `Confirm ${TUTOR_LISTING_FEE_ETB} ETB & Approve`}
                    </button>
                    <button
                      onClick={() => openRejectModal(selectedApp)}
                      disabled={actionLoading === selectedApp.id}
                      className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-red-600 text-white rounded-xl hover:bg-red-700 text-sm font-medium disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" />
                      Reject
                    </button>
                  </div>
                );
              })()}
              {selectedApp.status === 'approved' && (
                <div className="pt-4 border-t border-gray-100">
                  <button
                    onClick={() => toggleVerification(selectedApp.tutor_id, true)}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-red-700 bg-red-50 border border-red-200 rounded-xl hover:bg-red-100 text-sm font-medium"
                  >
                    <UserX className="w-4 h-4" />
                    Revoke Approval
                  </button>
                </div>
              )}
              {selectedApp.status === 'rejected' && (
                <div className="pt-4 border-t border-gray-100">
                  <button
                    onClick={() => handleReReview(selectedApp)}
                    disabled={actionLoading === selectedApp.id}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-amber-700 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 text-sm font-medium disabled:opacity-50"
                  >
                    <UserCheck className="w-4 h-4" />
                    {actionLoading === selectedApp.id ? 'Processing...' : 'Re-review Application'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {showRejectModal && rejectApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
              <h2 className="text-lg font-bold text-gray-900">Reject {rejectApp.tutor?.full_name}</h2>
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors"
                aria-label="Close reject modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-6 py-4 space-y-2.5 overflow-y-auto flex-1">
              <p className="text-sm text-gray-500">Select a reason for rejection:</p>
              {REJECTION_CATEGORIES.map(cat => (
                <label key={cat} className={`flex items-center gap-3 p-2.5 rounded-lg border cursor-pointer transition-colors ${rejectCategory === cat ? 'border-red-300 bg-red-50' : 'border-gray-200 hover:bg-gray-50'
                  }`}>
                  <input type="radio" name="rejectCategory" value={cat} checked={rejectCategory === cat}
                    onChange={e => setRejectCategory(e.target.value)} className="accent-red-600 shrink-0" />
                  <span className="text-sm">{cat}</span>
                </label>
              ))}
              {rejectCategory === 'Other (write reason)' && (
                <textarea value={rejectReason} onChange={e => setRejectReason(e.target.value)}
                  placeholder="Describe the reason..."
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-red-500 focus:border-red-500 mt-1" rows={3} />
              )}
            </div>
            <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-3 shrink-0 bg-white">
              <button onClick={() => setShowRejectModal(false)}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-50 border border-gray-200 rounded-lg hover:bg-gray-100">Cancel</button>
              <button onClick={handleReject}
                disabled={!rejectCategory || actionLoading === rejectApp.id}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50">
                {actionLoading === rejectApp.id ? 'Rejecting...' : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Inline Document Inspection Modal */}
      {inlineDocViewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden ring-1 ring-black/5">
            <div className="p-4 sm:p-6 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
              <div className="flex items-center space-x-3">
                <div className="p-2 bg-brand-blue/10 rounded-xl text-brand-blue">
                  <FileText className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-gray-900">{inlineDocViewer.title}</h3>
                  <p className="text-xs text-gray-500">Secure Document Inspection Drawer</p>
                </div>
              </div>
              <div className="flex items-center space-x-2">
                <a
                  href={inlineDocViewer.url}
                  download
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 text-xs font-semibold text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 flex items-center transition-colors"
                >
                  <Download className="w-3.5 h-3.5 mr-1 text-gray-500" /> Download
                </a>
                <button
                  onClick={() => setInlineDocViewer(null)}
                  className="p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100"
                  aria-label="Close document viewer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-4 flex-1 overflow-auto bg-gray-900/5 flex items-center justify-center min-h-[450px]">
              {inlineDocViewer.url.includes('.pdf') ? (
                <iframe src={inlineDocViewer.url} className="w-full h-[65vh] rounded-xl border border-gray-200 bg-white shadow-inner" />
              ) : (
                <img
                  src={inlineDocViewer.url}
                  alt={inlineDocViewer.title}
                  className="max-h-[65vh] max-w-full object-contain rounded-xl shadow-lg border border-gray-200 bg-white"
                />
              )}
            </div>

            <div className="p-4 border-t border-gray-100 bg-white flex items-center justify-between">
              <div className="text-xs text-gray-500">
                Inspecting verification record securely in modal
              </div>
              <div className="flex items-center space-x-2">
                {inlineDocViewer.app && inlineDocViewer.app.status === 'pending' && (
                  <>
                    <button
                      onClick={() => {
                        const target = inlineDocViewer.app!;
                        setInlineDocViewer(null);
                        handleApprove(target);
                      }}
                      className="px-4 py-2 text-xs font-semibold text-white bg-green-600 hover:bg-green-700 rounded-xl shadow-sm flex items-center"
                    >
                      <CheckCircle className="w-4 h-4 mr-1.5" /> Approve Tutor
                    </button>
                    <button
                      onClick={() => {
                        const target = inlineDocViewer.app!;
                        setInlineDocViewer(null);
                        openRejectModal(target);
                      }}
                      className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-sm flex items-center"
                    >
                      <XCircle className="w-4 h-4 mr-1.5" /> Reject
                    </button>
                  </>
                )}
                <button
                  onClick={() => setInlineDocViewer(null)}
                  className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-xl"
                >
                  Close Viewer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Fast-Activate Listing Fee Modal */}
      {fastActivateTutor && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-brand-blue">
                Telegram / Bank Verification
              </p>
              <h3 className="text-base font-bold text-slate-900 mt-0.5">
                Confirm {TUTOR_LISTING_FEE_ETB} ETB Payment &amp; Activate Tutor
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Tutor: <strong className="text-slate-800">{fastActivateTutor.users?.full_name}</strong> ({fastActivateTutor.users?.phone || fastActivateTutor.users?.email})
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Channel</label>
                <button
                  type="button"
                  onClick={() => setFastActivateMethod('telebirr')}
                  className="w-full py-2 rounded-xl border text-xs font-semibold border-emerald-600 bg-emerald-50 text-emerald-800"
                >
                  Telebirr (0932508910 - Genene)
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Transaction Reference ID (Optional if verified on Telegram @eagle_tutorials_services)
                </label>
                <input
                  type="text"
                  value={fastActivateRef}
                  onChange={(e) => setFastActivateRef(e.target.value)}
                  placeholder="e.g. FT26222VM9M4 or DHB2P3E7LW"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setFastActivateTutor(null);
                    setFastActivateUserUpdates(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              <button
                type="button"
                onClick={handleFastActivateSubmit}
                disabled={fastActivating}
                className="px-4 py-2 rounded-xl bg-brand-blue hover:bg-brand-blue/90 text-white text-xs font-semibold disabled:opacity-50"
              >
                {fastActivating ? 'Activating…' : `Verify ${TUTOR_LISTING_FEE_ETB} ETB & Activate`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

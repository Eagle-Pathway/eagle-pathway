'use client';
import { useState, useEffect } from 'react';
import { supabase, getAuthHeaders } from '@/lib/supabase';
import { roleOf } from '@/lib/role';
import { Search, Mail, Phone, MapPin, MoreVertical, Download, ChevronLeft, ChevronRight, Filter, MessageSquare, Eye, Shield, Trash2, RotateCcw, Send, Building2, X } from 'lucide-react';
import Link from 'next/link';
import { exportToCSV } from '@/utils/export';
import { TableSkeleton } from '@/components/ui/TableSkeleton';
import { useToast, useConfirm } from '@/components/ui/Feedback';
import { useRouter } from 'next/navigation';
import { UserDetailModal } from '@/components/users/UserDetailModal';

interface User {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role?: string | null;
  roles?: string[] | null;
  active_role?: string | null;
  city: string;
  created_at: string;
  is_suspended?: boolean;
  is_deleted?: boolean;
  deleted_at?: string | null;
  previous_role?: string;
}

export default function UsersPage() {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [savingRole, setSavingRole] = useState<string | null>(null);

  // Interactive menu & detail modal state
  const [activeMenuUserId, setActiveMenuUserId] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  // Bulk Selection & Batch Actions State
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [bulkActionLoading, setBulkActionLoading] = useState(false);
  const [showBulkNotifyModal, setShowBulkNotifyModal] = useState(false);
  const [bulkNotifyTitle, setBulkNotifyTitle] = useState('');
  const [bulkNotifyMessage, setBulkNotifyMessage] = useState('');

  async function fetchUsers() {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/users/action', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'get_all_users' }),
      });
      const json = await res.json();
      if (res.ok && json.users) {
        setUsers(json.users);
      } else {
        const fallbackUsers: User[] = [];
        let from = 0;
        while (true) {
          const { data } = await supabase.from('users').select('*').order('created_at', { ascending: false }).range(from, from + 999);
          if (!data || data.length === 0) break;
          fallbackUsers.push(...(data as User[]));
          if (data.length < 1000) break;
          from += 1000;
        }
        if (fallbackUsers.length > 0) {
          const deduped = Array.from(new Map(fallbackUsers.map((u) => [u.id, u])).values());
          setUsers(deduped);
        }
      }
    } catch {
      const fallbackUsers: User[] = [];
      let from = 0;
      while (true) {
        const { data } = await supabase.from('users').select('*').order('created_at', { ascending: false }).range(from, from + 999);
        if (!data || data.length === 0) break;
        fallbackUsers.push(...(data as User[]));
        if (data.length < 1000) break;
        from += 1000;
      }
      if (fallbackUsers.length > 0) {
        const deduped = Array.from(new Map(fallbackUsers.map((u) => [u.id, u])).values());
        setUsers(deduped);
      }
    } finally {
      setLoading(false);
    }
  }

  // Bulk selection helpers
  const toggleSelectUser = (id: string) => {
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkSuspend = async () => {
    if (selectedUserIds.size === 0) return;
    const ok = await confirm({
      title: `Suspend ${selectedUserIds.size} Users?`,
      message: `Are you sure you want to suspend all ${selectedUserIds.size} selected user accounts? They will be blocked from accessing the app.`,
      confirmLabel: `Suspend ${selectedUserIds.size} Users`,
    });
    if (!ok) return;

    setBulkActionLoading(true);
    const headers = await getAuthHeaders();
    const userIdsArr = Array.from(selectedUserIds);
    const results = await Promise.all(
      userIdsArr.map((userId) =>
        fetch('/api/admin/users/action', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action: 'suspend', userId }),
        }).then((res) => res.ok).catch(() => false)
      )
    );
    const successCount = results.filter(Boolean).length;
    setBulkActionLoading(false);
    toast('success', `Successfully suspended ${successCount} users.`);
    setSelectedUserIds(new Set());
    fetchUsers();
  };

  const handleBulkReactivate = async () => {
    if (selectedUserIds.size === 0) return;
    const ok = await confirm({
      title: `Reactivate ${selectedUserIds.size} Users?`,
      message: `Reactivate all ${selectedUserIds.size} selected user accounts?`,
      confirmLabel: `Reactivate ${selectedUserIds.size} Users`,
    });
    if (!ok) return;

    setBulkActionLoading(true);
    const headers = await getAuthHeaders();
    const userIdsArr = Array.from(selectedUserIds);
    const results = await Promise.all(
      userIdsArr.map((userId) =>
        fetch('/api/admin/users/action', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action: 'unsuspend', userId }),
        }).then((res) => res.ok).catch(() => false)
      )
    );
    const successCount = results.filter(Boolean).length;
    setBulkActionLoading(false);
    toast('success', `Successfully reactivated ${successCount} users.`);
    setSelectedUserIds(new Set());
    fetchUsers();
  };

  const handleBulkSendNotifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkNotifyTitle.trim() || !bulkNotifyMessage.trim() || selectedUserIds.size === 0) return;

    setBulkActionLoading(true);
    const headers = await getAuthHeaders();
    const userIdsArr = Array.from(selectedUserIds);
    const results = await Promise.all(
      userIdsArr.map((userId) =>
        fetch('/api/admin/users/action', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'send_notification',
            userId,
            title: bulkNotifyTitle,
            message: bulkNotifyMessage,
          }),
        }).then((res) => res.ok).catch(() => false)
      )
    );
    const successCount = results.filter(Boolean).length;
    setBulkActionLoading(false);
    toast('success', `Notification sent to ${successCount} users.`);
    setShowBulkNotifyModal(false);
    setBulkNotifyTitle('');
    setBulkNotifyMessage('');
    setSelectedUserIds(new Set());
  };

  // Close active dropdown menu when clicking anywhere on page
  useEffect(() => {
    const handleOutsideClick = () => setActiveMenuUserId(null);
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  const handleToggleSuspension = async (user: User) => {
    const isSuspended = !!user.is_suspended;
    const action = isSuspended ? 'unsuspend' : 'suspend';
    const ok = await confirm({
      title: isSuspended ? 'Reactivate Account?' : 'Suspend Account?',
      message: isSuspended
        ? `Reactivate ${user.full_name || 'this user'}'s account? They will be able to log in to the mobile app.`
        : `Suspend ${user.full_name || 'this user'}'s account? They will be immediately logged out and blocked from accessing the app.`,
      confirmLabel: isSuspended ? 'Reactivate' : 'Suspend Account',
    });
    if (!ok) return;

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/users/action', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action, userId: user.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Operation failed');

      toast('success', isSuspended ? 'User account reactivated.' : 'User account suspended.');
      fetchUsers();
    } catch (err: any) {
      toast('error', err.message || 'Failed to update suspension status.');
    }
  };

  const handleSoftDeleteUser = async (user: User) => {
    const ok = await confirm({
      title: 'Archive Account?',
      message: `Move ${user.full_name || 'this user'} to Archived accounts? The user will be blocked from logging in, but historical records will be preserved. You can restore this user anytime.`,
      confirmLabel: 'Archive Account',
    });
    if (!ok) return;

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/users/action', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'delete', userId: user.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to archive user');

      toast('success', 'User account archived.');
      fetchUsers();
    } catch (err: any) {
      toast('error', err.message || 'Failed to archive user.');
    }
  };

  const handleRestoreUser = async (user: User) => {
    const ok = await confirm({
      title: 'Restore Account?',
      message: `Restore ${user.full_name || 'this user'}'s account back to active status?`,
      confirmLabel: 'Restore Account',
    });
    if (!ok) return;

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/users/action', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'restore', userId: user.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to restore user');

      toast('success', 'User account restored to active status.');
      fetchUsers();
    } catch (err: any) {
      toast('error', err.message || 'Failed to restore user.');
    }
  };

  const handlePurgeUser = async (user: User) => {
    const ok = await confirm({
      title: 'Permanently Purge Account?',
      message: `PERMANENTLY PURGE ${user.full_name || 'this user'}? This action is 100% IRREVERSIBLE and wipes all their data forever.`,
      confirmLabel: 'Permanently Purge',
    });
    if (!ok) return;

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/users/action', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'purge', userId: user.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to purge user');

      toast('success', 'User permanently purged.');
      fetchUsers();
    } catch (err: any) {
      toast('error', err.message || 'Failed to purge user.');
    }
  };

  // Change a user's role via the admin_set_user_role RPC
  const changeRole = async (user: User, role: string) => {
    if (role === roleOf(user)) return;
    const ok = await confirm({
      title: 'Change role?',
      message: `Change ${user.full_name || 'this user'}'s role to "${role}". Tutors still require approval before they can teach.`,
      confirmLabel: 'Change role',
    });
    if (!ok) return;
    setSavingRole(user.id);
    const { error } = await supabase.rpc('admin_set_user_role', { p_user_id: user.id, p_role: role });
    setSavingRole(null);
    if (error) { toast('error', error.message || 'Failed to change role.'); return; }
    toast('success', `Role updated to ${role}.`);
    fetchUsers();
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const filtered = users.filter(u => {
    const matchesSearch =
      u.full_name?.toLowerCase().includes(search.toLowerCase()) ||
      u.email?.toLowerCase().includes(search.toLowerCase()) ||
      u.phone?.includes(search);
    const matchesRole = roleFilter === 'all' || roleOf(u) === roleFilter;
    const matchesCity = cityFilter === 'all' || u.city === cityFilter;
    const matchesStatus =
      statusFilter === 'all'
        ? !u.is_deleted
        : statusFilter === 'suspended'
          ? u.is_suspended && !u.is_deleted
          : statusFilter === 'active'
            ? !u.is_suspended && !u.is_deleted
            : statusFilter === 'deleted'
              ? u.is_deleted
              : true;

    return matchesSearch && matchesRole && matchesCity && matchesStatus;
  });

  const cities = [...new Set(users.map(u => u.city).filter(Boolean))].sort();

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 8;
  const totalPages = Math.ceil(filtered.length / itemsPerPage);

  const paginatedUsers = filtered.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  // Reset to page 1 on active search
  useEffect(() => {
    setCurrentPage(1);
  }, [search, roleFilter, cityFilter, statusFilter]);

  const totalUsersCount = users.filter(u => !u.is_deleted).length;
  const totalStudentsCount = users.filter(u => !u.is_deleted && roleOf(u) === 'student').length;
  const totalTutorsCount = users.filter(u => !u.is_deleted && roleOf(u) === 'tutor').length;
  const totalSuspendedCount = users.filter(u => u.is_suspended && !u.is_deleted).length;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">User Directory</p>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">Registered Users</h1>
          <p className="text-xs text-slate-500 mt-1">View, manage roles, and review accounts across students, tutors, parents, and companies.</p>
        </div>
      </div>

      {/* Overview-style KPI Metric Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Total Users</p>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-brand-blue border border-blue-200/60">Active</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{totalUsersCount}</span>
            <span className="text-xs text-slate-400 font-medium">accounts</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Students</p>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/60">Learners</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{totalStudentsCount}</span>
            <span className="text-xs text-slate-400 font-medium">enrolled</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Tutors</p>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200/60">Instructors</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{totalTutorsCount}</span>
            <span className="text-xs text-slate-400 font-medium">registered</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs hover:border-slate-300 transition-all">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Suspended</p>
            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${totalSuspendedCount > 0 ? 'bg-rose-50 text-rose-700 border border-rose-200/60' : 'bg-slate-100 text-slate-600'}`}>
              {totalSuspendedCount > 0 ? 'Action' : 'Clean'}
            </span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tracking-tight">{totalSuspendedCount}</span>
            <span className="text-xs text-slate-400 font-medium">blocked</span>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-xs border border-slate-200/80 overflow-hidden">
        <div className="p-4 border-b border-slate-200/80 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 max-w-md">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Search className="h-4 w-4 text-slate-400" />
              </div>
              <input
                type="text"
                placeholder="Search by name, email, or phone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="block w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs placeholder-slate-400 text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-all"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue bg-white"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active Only</option>
              <option value="suspended">Suspended Only</option>
              <option value="deleted">Deleted / Archived</option>
            </select>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue bg-white"
            >
              <option value="all">All Roles</option>
              <option value="student">Students</option>
              <option value="parent">Parents</option>
              <option value="tutor">Tutors</option>
              <option value="company">Companies</option>
              <option value="admin">Admins</option>
            </select>
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue bg-white"
            >
              <option value="all">All Cities</option>
              {cities.map(city => (
                <option key={city} value={city}>{city}</option>
              ))}
            </select>
            <button
              onClick={() => exportToCSV(
                selectedUserIds.size > 0 ? users.filter(u => selectedUserIds.has(u.id)) : filtered,
                'users_export'
              )}
              className="flex items-center px-3.5 py-2 bg-white text-slate-700 border border-slate-200 rounded-xl shadow-xs hover:bg-slate-50 transition-colors text-xs font-semibold whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 mr-1.5 text-slate-500" />
              {selectedUserIds.size > 0 ? `Export (${selectedUserIds.size})` : 'Export CSV'}
            </button>
          </div>

          {/* Floating Bulk Action Bar */}
          {selectedUserIds.size > 0 && (
            <div className="mt-3 p-3 bg-brand-blue/5 border border-brand-blue/20 rounded-xl flex flex-wrap items-center justify-between gap-2 animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="flex items-center space-x-3 text-xs font-semibold text-brand-blue">
                <div className="flex items-center space-x-1.5">
                  <span className="bg-brand-blue text-white px-2 py-0.5 rounded-full font-bold">{selectedUserIds.size}</span>
                  <span>of {filtered.length} users selected</span>
                </div>
                {selectedUserIds.size < filtered.length && (
                  <button
                    onClick={() => setSelectedUserIds(new Set(filtered.map(u => u.id)))}
                    className="underline text-brand-blue hover:text-blue-800 text-xs font-bold"
                  >
                    Select all {filtered.length} users
                  </button>
                )}
              </div>
              <div className="flex items-center space-x-2">
                <button
                  onClick={() => setShowBulkNotifyModal(true)}
                  disabled={bulkActionLoading}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-brand-blue hover:bg-brand-blue/90 rounded-xl shadow-xs flex items-center transition-all"
                >
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                  Send Push Notification
                </button>
                <button
                  onClick={handleBulkSuspend}
                  disabled={bulkActionLoading}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-xs flex items-center transition-all"
                >
                  <Shield className="w-3.5 h-3.5 mr-1.5" />
                  Suspend Selected
                </button>
                <button
                  onClick={handleBulkReactivate}
                  disabled={bulkActionLoading}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs flex items-center transition-all"
                >
                  <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                  Reactivate Selected
                </button>
                <button
                  onClick={() => setSelectedUserIds(new Set())}
                  className="px-2.5 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-700 hover:bg-slate-200/50 rounded-xl transition-colors"
                >
                  Clear Selection
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100">
            <thead className="bg-slate-50/70 border-b border-slate-200/80">
              <tr>
                <th scope="col" className="px-4 py-3 text-left">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && filtered.every(u => selectedUserIds.has(u.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedUserIds(new Set(filtered.map(u => u.id)));
                      } else {
                        setSelectedUserIds(new Set());
                      }
                    }}
                    title="Select all filtered users"
                    className="rounded border-slate-300 text-brand-blue focus:ring-brand-blue h-4 w-4 cursor-pointer"
                  />
                </th>
                <th scope="col" className="px-4 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">User</th>
                <th scope="col" className="px-6 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Contact</th>
                <th scope="col" className="px-6 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Role & City</th>
                <th scope="col" className="px-6 py-3 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Joined</th>
                <th scope="col" className="relative px-6 py-3 text-right"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-slate-100">
              {loading ? (
                <TableSkeleton cols={6} rows={5} />
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center text-xs text-slate-500">No users found.</td>
                </tr>
              ) : (
                paginatedUsers.map((user) => {
                  const primaryRole = roleOf(user);
                  const isSelected = selectedUserIds.has(user.id);
                  return (
                    <tr key={user.id} className={`hover:bg-slate-50/60 transition-colors ${isSelected ? 'bg-brand-blue/5' : user.is_deleted ? 'bg-slate-100/60 opacity-75' : user.is_suspended ? 'bg-rose-50/40' : ''
                      }`}>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectUser(user.id)}
                          className="rounded border-slate-300 text-brand-blue focus:ring-brand-blue h-4 w-4"
                        />
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center">
                          <div className="h-9 w-9 flex-shrink-0 bg-brand-gold/15 text-brand-gold ring-1 ring-brand-gold/30 rounded-full flex items-center justify-center font-bold text-xs">
                            {user.full_name?.charAt(0) || '?'}
                          </div>
                          <div className="ml-3">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-slate-900">{user.full_name || 'Unknown Name'}</span>
                              {user.is_deleted ? (
                                <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-slate-100 text-slate-600 uppercase tracking-wider border border-slate-200">
                                  Archived
                                </span>
                              ) : user.is_suspended ? (
                                <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-rose-50 text-rose-700 uppercase tracking-wider border border-rose-200/60">
                                  Suspended
                                </span>
                              ) : null}
                            </div>
                            <div className="text-[11px] text-slate-400">ID: {user.id.slice(0, 8)}...</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-3.5 whitespace-nowrap">
                        <div className="text-xs text-slate-900 flex items-center font-medium">
                          <Mail className="w-3.5 h-3.5 mr-1.5 text-slate-400" /> {user.email || 'No email'}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex items-center">
                          <Phone className="w-3.5 h-3.5 mr-1.5 text-slate-400" /> {user.phone || 'No phone'}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 whitespace-nowrap">
                        {!user.is_deleted && primaryRole === 'company' ? (
                          <Link
                            href="/companies"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg border border-amber-200 bg-amber-50 text-amber-800 px-2.5 py-1 hover:bg-amber-100 transition-colors"
                            title="Company accounts cannot be converted. Click to manage in Companies."
                          >
                            <Building2 className="w-3.5 h-3.5 text-amber-700" />
                            <span>Company</span>
                          </Link>
                        ) : (
                          <select
                            value={user.is_deleted ? 'archived' : primaryRole}
                            disabled={savingRole === user.id || user.is_deleted}
                            onChange={(e) => changeRole(user, e.target.value)}
                            className="text-xs font-semibold rounded-lg border border-slate-200 px-2 py-1 capitalize bg-white disabled:opacity-50 focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue focus:outline-none"
                            title="Change role"
                          >
                            {['student', 'parent', 'tutor', 'admin', 'archived'].map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </select>
                        )}
                        <div className="text-[11px] text-slate-500 mt-1 flex items-center">
                          <MapPin className="w-3.5 h-3.5 mr-1.5 text-slate-400" /> {user.city || 'Unknown'}
                        </div>
                      </td>
                      <td className="px-6 py-3.5 whitespace-nowrap text-xs text-slate-500">
                        {new Date(user.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-3.5 whitespace-nowrap text-right text-xs font-medium relative">
                        <div className="flex items-center justify-end space-x-1.5">
                          <button
                            onClick={() => router.push(`/chat?userId=${user.id}`)}
                            className="inline-flex items-center p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-brand-blue transition-colors"
                            title="Chat with user"
                          >
                            <MessageSquare className="h-4 w-4" />
                          </button>

                          <div className="relative">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveMenuUserId(activeMenuUserId === user.id ? null : user.id);
                              }}
                              className="text-slate-400 hover:text-slate-600 p-1.5 inline-flex items-center rounded-lg hover:bg-slate-100 transition-colors"
                              title="Actions"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>

                            {/* Dropdown Menu */}
                            {activeMenuUserId === user.id && (
                              <div
                                className="absolute right-0 mt-2 w-52 bg-white rounded-xl shadow-lg border border-gray-100 py-1.5 z-40 text-left animate-in fade-in zoom-in-95 duration-100"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  onClick={() => {
                                    setSelectedUserId(user.id);
                                    setActiveMenuUserId(null);
                                  }}
                                  className="w-full text-left px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 flex items-center"
                                >
                                  <Eye className="w-3.5 h-3.5 mr-2 text-brand-blue" />
                                  View Full Profile
                                </button>

                                <button
                                  onClick={() => {
                                    router.push(`/chat?userId=${user.id}`);
                                    setActiveMenuUserId(null);
                                  }}
                                  className="w-full text-left px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 flex items-center"
                                >
                                  <MessageSquare className="w-3.5 h-3.5 mr-2 text-green-600" />
                                  Direct Message
                                </button>

                                {user.is_deleted ? (
                                  <>
                                    <div className="my-1 border-t border-gray-100" />
                                    <button
                                      onClick={() => {
                                        handleRestoreUser(user);
                                        setActiveMenuUserId(null);
                                      }}
                                      className="w-full text-left px-4 py-2 text-xs font-medium text-green-700 hover:bg-green-50 flex items-center"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5 mr-2 text-green-600" />
                                      Restore Account
                                    </button>
                                    <button
                                      onClick={() => {
                                        handlePurgeUser(user);
                                        setActiveMenuUserId(null);
                                      }}
                                      className="w-full text-left px-4 py-2 text-xs font-medium text-red-600 hover:bg-red-50 flex items-center"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 mr-2 text-red-500" />
                                      Permanently Purge
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      onClick={() => {
                                        handleToggleSuspension(user);
                                        setActiveMenuUserId(null);
                                      }}
                                      className="w-full text-left px-4 py-2 text-xs font-medium text-amber-700 hover:bg-amber-50 flex items-center"
                                    >
                                      <Shield className="w-3.5 h-3.5 mr-2 text-amber-600" />
                                      {user.is_suspended ? 'Reactivate Account' : 'Suspend Account'}
                                    </button>

                                    <div className="my-1 border-t border-gray-100" />

                                    <button
                                      onClick={() => {
                                        handleSoftDeleteUser(user);
                                        setActiveMenuUserId(null);
                                      }}
                                      className="w-full text-left px-4 py-2 text-xs font-medium text-red-600 hover:bg-red-50 flex items-center"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 mr-2 text-red-500" />
                                      Archive Account
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {!loading && filtered.length > 0 && (
          <div className="px-5 py-3.5 border-t border-slate-200/80 bg-slate-50/50 flex items-center justify-between text-xs">
            <div className="text-slate-500">
              Showing <span className="font-semibold text-slate-900">{(currentPage - 1) * itemsPerPage + 1}</span> to <span className="font-semibold text-slate-900">{Math.min(currentPage * itemsPerPage, filtered.length)}</span> of <span className="font-semibold text-slate-900">{filtered.length}</span> users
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

      {/* User Detail & Quick Actions Modal */}
      {selectedUserId && (
        <UserDetailModal
          userId={selectedUserId}
          onClose={() => setSelectedUserId(null)}
          onRefresh={fetchUsers}
        />
      )}

      {/* Bulk Push Notification Modal */}
      {showBulkNotifyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-2xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full border border-slate-200/80 overflow-hidden p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Broadcast Action</p>
                <h3 className="text-base font-bold text-slate-900">
                  Send Push Notification to {selectedUserIds.size} Users
                </h3>
              </div>
              <button
                onClick={() => setShowBulkNotifyModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleBulkSendNotifySubmit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Title</label>
                <input
                  type="text"
                  placeholder="Notification title (e.g. Platform Update)"
                  value={bulkNotifyTitle}
                  onChange={(e) => setBulkNotifyTitle(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Message Body</label>
                <textarea
                  placeholder="Enter notification body..."
                  value={bulkNotifyMessage}
                  onChange={(e) => setBulkNotifyMessage(e.target.value)}
                  rows={3}
                  className="w-full px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                  required
                />
              </div>
              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowBulkNotifyModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bulkActionLoading}
                  className="px-4 py-2 text-xs font-semibold text-white bg-brand-blue hover:bg-brand-blue/90 rounded-xl shadow-xs transition-all disabled:opacity-50"
                >
                  {bulkActionLoading ? 'Sending...' : 'Send Broadcast'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

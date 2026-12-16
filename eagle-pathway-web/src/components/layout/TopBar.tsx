'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { useAuthStore } from '@/store/useAuthStore';
import { Search, Bell, Menu, Sparkles, User, LogOut, ChevronDown } from 'lucide-react';
import Avatar from '@/components/ui/Avatar';

interface TopBarProps {
  onMobileMenuToggle: () => void;
  unreadNotifications?: number;
}

export default function TopBar({ onMobileMenuToggle, unreadNotifications = 0 }: TopBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, signOut } = useAuthStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [showProfileMenu, setShowProfileMenu] = useState(false);

  const role = (user?.role || 'student').toLowerCase();
  const activeRole = ((user as any)?.active_role || '').toLowerCase();
  const isCompany = role === 'company';
  const isTutor = !isCompany && (role === 'tutor' || activeRole === 'tutor');

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    if (isCompany || pathname.startsWith('/tutors') || q.toLowerCase().includes('tutor') || q.toLowerCase().includes('astegni')) {
      router.push(`/tutors?q=${encodeURIComponent(q)}`);
    } else {
      router.push(`/scholarships?q=${encodeURIComponent(q)}`);
    }
  };

  return (
    <header className="h-[74px] bg-white/90 backdrop-blur-xl border-b border-slate-200/80 shadow-[0_2px_16px_-8px_rgba(11,42,91,0.08)] sticky top-0 z-20 px-4 sm:px-6 md:px-10 flex items-center justify-between gap-4">
      {/* Left: Mobile Menu Toggle & Global Search */}
      <div className="flex items-center gap-3 flex-1 max-w-xl">
        <button
          onClick={onMobileMenuToggle}
          className="md:hidden p-2.5 text-slate-600 hover:text-[#0B2A5B] bg-slate-100/80 hover:bg-slate-100 border border-slate-200/70 rounded-full transition-colors"
          aria-label="Open navigation menu"
        >
          <Menu size={20} />
        </button>

        <form onSubmit={handleSearch} className="relative w-full">
          <Search
            size={16}
            className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search scholarships, tutors, countries, subjects..."
            className="w-full pl-10 pr-4 py-2.5 bg-slate-50/90 hover:bg-slate-50 focus:bg-white border border-slate-200/80 rounded-full text-xs placeholder-slate-400 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B2A5B]/15 focus:border-[#0B2A5B]/40 transition-all shadow-2xs"
          />
        </form>
      </div>

      {/* Right: Quick Actions, Notifications & Profile */}
      <div className="flex items-center gap-2.5 md:gap-3">
        {/* Quick Action Pill */}
        {isCompany ? (
          <Link
            href="/company-vacancies"
            className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-[#0B2A5B] to-[#1E4D9B] hover:from-[#081F44] hover:to-[#163B7A] text-white text-xs font-semibold transition-all shadow-xs"
          >
            <span>Manage Vacancies</span>
          </Link>
        ) : isTutor ? (
          <Link
            href="/tutor-jobs"
            className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-[#0B2A5B] to-[#1E4D9B] hover:from-[#081F44] hover:to-[#163B7A] text-white text-xs font-semibold transition-all shadow-xs"
          >
            <span>Browse Requests</span>
          </Link>
        ) : (
          <Link
            href="/tutors"
            className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-[#0B2A5B] to-[#1E4D9B] hover:from-[#081F44] hover:to-[#163B7A] text-white text-xs font-semibold transition-all shadow-xs"
          >
            <Sparkles size={14} className="text-[#C9A84C]" />
            <span>Book a Tutor</span>
          </Link>
        )}

        {/* Notifications */}
        <Link
          href="/notifications"
          className="relative p-2.5 rounded-full text-slate-600 hover:text-[#0B2A5B] bg-slate-50/90 hover:bg-white border border-slate-200/80 transition-all shadow-2xs"
          title="Notifications"
        >
          <Bell size={17} />
          {unreadNotifications > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-red-500 text-white rounded-full text-[10px] font-bold flex items-center justify-center ring-2 ring-white">
              {unreadNotifications > 9 ? '9+' : unreadNotifications}
            </span>
          )}
        </Link>

        {/* User Dropdown */}
        <div className="relative">
          <button
            onClick={() => setShowProfileMenu(!showProfileMenu)}
            className="flex items-center gap-2.5 pl-1.5 pr-3 py-1 rounded-full bg-white hover:bg-slate-50 border border-slate-200/80 shadow-2xs transition-all"
          >
            <Avatar
              src={user?.avatar_url}
              name={user?.full_name}
              email={user?.email}
              size="sm"
            />
            <div className="hidden lg:flex flex-col text-left">
              <span className="text-xs font-semibold text-slate-900 leading-tight">
                {user?.full_name || user?.email?.split('@')[0] || 'User'}
              </span>
              <span className="text-[10px] text-slate-500 capitalize">
                {role}
              </span>
            </div>
            <ChevronDown size={14} className="text-slate-400 hidden lg:block" />
          </button>

          {showProfileMenu && (
            <div className="absolute right-0 mt-2 w-52 bg-white rounded-xl shadow-lg border border-slate-200 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
              <div className="px-3.5 py-2 border-b border-gray-100">
                <p className="text-xs font-semibold text-gray-900 truncate">
                  {user?.full_name || 'Eagle Scholar'}
                </p>
                <p className="text-[11px] text-gray-500 truncate">{user?.email}</p>
              </div>

              <Link
                href={isCompany ? '/company-profile' : '/profile'}
                onClick={() => setShowProfileMenu(false)}
                className="flex items-center gap-2.5 px-3.5 py-2 text-xs text-gray-700 hover:bg-gray-50 font-medium transition-colors"
              >
                <User size={14} className="text-gray-500" />
                <span>{isCompany ? 'Company Profile' : 'My Profile'}</span>
              </Link>

              <button
                onClick={() => {
                  setShowProfileMenu(false);
                  signOut();
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-red-600 hover:bg-red-50 font-medium transition-colors text-left"
              >
                <LogOut size={14} className="text-red-500" />
                <span>Log out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

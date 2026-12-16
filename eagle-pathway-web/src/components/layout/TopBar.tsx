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
    <header className="h-20 bg-white border-b border-gray-200/80 sticky top-0 z-20 px-6 md:px-10 flex items-center justify-between gap-4">
      {/* Left: Mobile Menu Toggle & Global Search */}
      <div className="flex items-center gap-3 flex-1 max-w-xl">
        <button
          onClick={onMobileMenuToggle}
          className="md:hidden p-2 text-gray-600 hover:text-brand-blue hover:bg-gray-100 rounded-lg"
          aria-label="Open navigation menu"
        >
          <Menu size={22} />
        </button>

        <form onSubmit={handleSearch} className="relative w-full">
          <Search
            size={18}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search scholarships, tutors, countries, subjects..."
            className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs placeholder-gray-400 text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue transition-all"
          />
        </form>
      </div>

      {/* Right: Quick Actions, Notifications & Profile */}
      <div className="flex items-center gap-3 md:gap-4">
        {/* Quick Action Pill */}
        {isCompany ? (
          <Link
            href="/company-vacancies"
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-blue text-white text-xs font-semibold hover:bg-brand-blue/90 transition-colors shadow-xs"
          >
            <span>Manage Vacancies</span>
          </Link>
        ) : isTutor ? (
          <Link
            href="/tutor-jobs"
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-blue text-white text-xs font-semibold hover:bg-brand-blue/90 transition-colors shadow-xs"
          >
            <span>Browse Requests</span>
          </Link>
        ) : (
          <Link
            href="/tutors"
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-blue text-white text-xs font-semibold hover:bg-brand-blue/90 transition-all shadow-xs"
          >
            <Sparkles size={14} className="text-brand-gold" />
            <span>Book a Tutor</span>
          </Link>
        )}

        {/* Notifications */}
        <Link
          href="/notifications"
          className="relative p-2 rounded-xl text-gray-600 hover:text-brand-blue hover:bg-gray-100 transition-colors"
          title="Notifications"
        >
          <Bell size={18} />
          {unreadNotifications > 0 && (
            <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 text-white rounded-full text-[10px] font-bold flex items-center justify-center animate-pulse">
              {unreadNotifications > 9 ? '9+' : unreadNotifications}
            </span>
          )}
        </Link>

        {/* User Dropdown */}
        <div className="relative">
          <button
            onClick={() => setShowProfileMenu(!showProfileMenu)}
            className="flex items-center gap-2 p-1 rounded-xl hover:bg-gray-100 transition-colors"
          >
            <Avatar
              src={user?.avatar_url}
              name={user?.full_name}
              email={user?.email}
              size="sm"
            />
            <div className="hidden lg:flex flex-col text-left">
              <span className="text-xs font-semibold text-gray-900 leading-tight">
                {user?.full_name || user?.email?.split('@')[0] || 'User'}
              </span>
              <span className="text-[10px] text-gray-500 capitalize">
                {role}
              </span>
            </div>
            <ChevronDown size={14} className="text-gray-400 hidden lg:block" />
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

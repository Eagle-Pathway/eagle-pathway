'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useAuthStore } from '@/store/useAuthStore';
import { ArrowRight, Menu, Sparkles, X } from 'lucide-react';

interface PublicHeaderProps {
  isHomePage?: boolean;
  onAudienceSelect?: (tab: 'students' | 'tutors' | 'parents') => void;
  signInRedirect?: string;
}

export function PublicHeader({
  isHomePage = false,
  onAudienceSelect,
  signInRedirect,
}: PublicHeaderProps) {
  const { isAuthenticated } = useAuthStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const prefix = isHomePage ? '' : '/';
  const loginHref = signInRedirect
    ? `/login?redirect=${encodeURIComponent(signInRedirect)}`
    : '/login';

  const handleAudienceClick = (tab: 'students' | 'tutors' | 'parents') => {
    onAudienceSelect?.(tab);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-50 bg-white/85 backdrop-blur-xl border-b border-slate-200/75 shadow-[0_4px_24px_-12px_rgba(11,42,91,0.12)] transition-all">
      {/* Subtle Navy-to-Gold Brand Top Accent */}
      <div className="h-[2.5px] w-full bg-gradient-to-r from-[#0B2A5B] via-[#1E4D9B] to-[#C9A84C]" />

      <div className="max-w-7xl xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 h-[72px] flex items-center justify-between gap-4">
        {/* Brand Logo */}
        <Link href="/" className="flex items-center gap-3 group shrink-0">
          <div className="relative w-10 h-10 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-center p-1 shadow-2xs group-hover:border-[#C9A84C]/60 group-hover:shadow-xs transition-all">
            <Image
              src="/brand/icon-light.svg"
              alt="Eagle Pathway"
              width={29}
              height={32}
              className="h-8 w-auto object-contain group-hover:scale-105 transition-transform"
              priority
            />
          </div>
          <div className="flex flex-col">
            <span className="font-black text-lg tracking-tight text-[#0B2A5B] leading-none">
              Eagle Pathway
            </span>
            <span className="text-[10px] text-[#B38E2E] font-bold tracking-[0.14em] uppercase mt-1">
              Scholarships &amp; Tutoring
            </span>
          </div>
        </Link>

        {/* Desktop Pill Navigation */}
        <nav className="hidden lg:flex items-center gap-0.5 xl:gap-1 bg-slate-100/80 border border-slate-200/75 rounded-full p-1 text-[11px] xl:text-xs font-semibold text-slate-600 shadow-2xs">
          <Link
            href={`${prefix}#audiences`}
            onClick={() => handleAudienceClick('students')}
            className="px-2.5 xl:px-3.5 py-1.5 rounded-full hover:bg-white hover:text-[#0B2A5B] hover:shadow-2xs transition-all whitespace-nowrap"
          >
            For Students
          </Link>
          <Link
            href={`${prefix}#audiences`}
            onClick={() => handleAudienceClick('tutors')}
            className="px-2.5 xl:px-3.5 py-1.5 rounded-full hover:bg-white hover:text-[#0B2A5B] hover:shadow-2xs transition-all whitespace-nowrap"
          >
            For Tutors
          </Link>
          <Link
            href={`${prefix}#audiences`}
            onClick={() => handleAudienceClick('parents')}
            className="px-2.5 xl:px-3.5 py-1.5 rounded-full hover:bg-white hover:text-[#0B2A5B] hover:shadow-2xs transition-all whitespace-nowrap"
          >
            For Parents
          </Link>
          <Link
            href={`${prefix}#scholarships`}
            className="px-2.5 xl:px-3.5 py-1.5 rounded-full hover:bg-white hover:text-[#0B2A5B] hover:shadow-2xs transition-all whitespace-nowrap"
          >
            Scholarships
          </Link>
          <Link
            href={`${prefix}#tutors`}
            className="px-2.5 xl:px-3.5 py-1.5 rounded-full hover:bg-white hover:text-[#0B2A5B] hover:shadow-2xs transition-all whitespace-nowrap"
          >
            1-on-1 Tutors
          </Link>
          <Link
            href={`${prefix}#ai-suite`}
            className="px-2.5 xl:px-3.5 py-1.5 rounded-full bg-gradient-to-r from-amber-50 to-yellow-50/90 border border-amber-200/80 text-[#8B6B1E] hover:border-amber-300 shadow-2xs transition-all flex items-center gap-1 font-bold whitespace-nowrap"
          >
            <Sparkles size={13} className="text-[#C9A84C]" />
            <span>Eagle AI</span>
          </Link>
          <Link
            href="/support-services"
            className="px-2.5 xl:px-3.5 py-1.5 rounded-full hover:bg-white hover:text-[#0B2A5B] hover:shadow-2xs transition-all whitespace-nowrap"
          >
            Visa &amp; Support
          </Link>
          <Link
            href={`${prefix}#faq`}
            className="px-2.5 xl:px-3.5 py-1.5 rounded-full hover:bg-white hover:text-[#0B2A5B] hover:shadow-2xs transition-all whitespace-nowrap"
          >
            FAQ
          </Link>
        </nav>

        {/* Desktop Auth Actions */}
        <div className="hidden sm:flex items-center gap-2.5 shrink-0">
          {isAuthenticated ? (
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#0B2A5B] to-[#1E4D9B] hover:from-[#081F44] hover:to-[#163B7A] text-white text-xs font-semibold shadow-sm shadow-[#0B2A5B]/20 transition-all"
            >
              <span>Go to Dashboard</span>
              <ArrowRight size={14} />
            </Link>
          ) : (
            <>
              <Link
                href={loginHref}
                className="px-4 py-2 rounded-full text-xs font-semibold text-slate-700 hover:text-[#0B2A5B] bg-white hover:bg-slate-50 border border-slate-200/90 shadow-2xs transition-all"
              >
                Sign In
              </Link>
              <Link
                href="/register"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#0B2A5B] to-[#1E4D9B] hover:from-[#081F44] hover:to-[#163B7A] text-white text-xs font-semibold shadow-sm shadow-[#0B2A5B]/20 transition-all"
              >
                <span>Get Started Free</span>
                <ArrowRight size={14} />
              </Link>
            </>
          )}
        </div>

        {/* Mobile Menu Button */}
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="lg:hidden p-2.5 text-slate-700 hover:text-[#0B2A5B] bg-slate-100/80 hover:bg-slate-100 border border-slate-200/80 rounded-full transition-colors"
          aria-label="Toggle navigation menu"
        >
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      {/* Mobile Dropdown Menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-white/95 backdrop-blur-xl border-b border-slate-200 px-5 py-5 space-y-4 animate-in slide-in-from-top-2 shadow-lg">
          <nav className="grid grid-cols-2 gap-2 text-xs font-semibold text-slate-800">
            <Link
              href={`${prefix}#audiences`}
              onClick={() => handleAudienceClick('students')}
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70"
            >
              For Students
            </Link>
            <Link
              href={`${prefix}#audiences`}
              onClick={() => handleAudienceClick('tutors')}
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70"
            >
              For Tutors
            </Link>
            <Link
              href={`${prefix}#audiences`}
              onClick={() => handleAudienceClick('parents')}
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70"
            >
              For Parents
            </Link>
            <Link
              href={`${prefix}#scholarships`}
              onClick={() => setMobileMenuOpen(false)}
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70"
            >
              Scholarships
            </Link>
            <Link
              href={`${prefix}#tutors`}
              onClick={() => setMobileMenuOpen(false)}
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70"
            >
              1-on-1 Tutors
            </Link>
            <Link
              href={`${prefix}#ai-suite`}
              onClick={() => setMobileMenuOpen(false)}
              className="px-3.5 py-2.5 rounded-xl bg-amber-50/90 border border-amber-200/80 text-[#8B6B1E] font-bold flex items-center gap-1.5"
            >
              <Sparkles size={13} className="text-[#C9A84C]" />
              <span>Eagle AI</span>
            </Link>
            <Link
              href="/support-services"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70"
            >
              Visa &amp; Support
            </Link>
            <Link
              href={`${prefix}#faq`}
              onClick={() => setMobileMenuOpen(false)}
              className="px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70"
            >
              FAQ
            </Link>
          </nav>

          <div className="pt-3 border-t border-slate-100 flex flex-col gap-2">
            {isAuthenticated ? (
              <Link
                href="/dashboard"
                onClick={() => setMobileMenuOpen(false)}
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#0B2A5B] to-[#1E4D9B] text-white text-center font-semibold text-xs shadow-xs"
              >
                Open Dashboard
              </Link>
            ) : (
              <>
                <Link
                  href={loginHref}
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-full py-2.5 rounded-full border border-slate-200 text-slate-800 text-center font-semibold text-xs"
                >
                  Sign In
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#0B2A5B] to-[#1E4D9B] text-white text-center font-semibold text-xs shadow-xs"
                >
                  Get Started Free
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

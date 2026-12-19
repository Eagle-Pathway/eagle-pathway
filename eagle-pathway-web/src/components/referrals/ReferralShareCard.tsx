'use client';

import { useEffect, useState } from 'react';
import {
  buildReferralInviteMessage,
  buildReferralShareUrl,
  buildTelegramShareUrl,
  buildWhatsAppShareUrl,
} from '@eagle-pathway/shared';
import {
  Award,
  Check,
  Copy,
  MessageCircle,
  QrCode,
  Send,
  Share2,
  Sparkles,
} from 'lucide-react';
import ReferralQrCode from './ReferralQrCode';

export interface ReferralShareCardProps {
  referralCode: string;
  shareUrl?: string;
  rewardEtb?: number;
  badgeLabel?: string | null;
  isProgramActive?: boolean;
}

export default function ReferralShareCard({
  referralCode,
  shareUrl,
  rewardEtb = 100,
  badgeLabel,
  isProgramActive = true,
}: ReferralShareCardProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);

  const canonicalUrl = (shareUrl || '').trim() || buildReferralShareUrl(referralCode);
  const inviteMessage = buildReferralInviteMessage(referralCode, canonicalUrl);
  const telegramUrl = buildTelegramShareUrl(canonicalUrl, inviteMessage);
  const whatsappUrl = buildWhatsAppShareUrl(canonicalUrl, inviteMessage);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      setCanNativeShare(true);
    }
  }, []);

  const handleCopyLink = async () => {
    if (!canonicalUrl || typeof navigator === 'undefined') return;
    try {
      await navigator.clipboard.writeText(canonicalUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyCode = async () => {
    if (!referralCode || typeof navigator === 'undefined') return;
    try {
      await navigator.clipboard.writeText(referralCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare || typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        title: 'Join Eagle Pathway',
        text: inviteMessage,
        url: canonicalUrl,
      });
    } catch {
      // User cancelled share sheet
    }
  };

  return (
    <div className="rounded-2xl border border-[#1E4D9B]/20 bg-gradient-to-br from-[#0B2A5B] via-[#123A7A] to-[#1E4D9B] p-6 md:p-7 text-white shadow-sm relative overflow-hidden">
      {/* Subtle decorative glow */}
      <div className="pointer-events-none absolute -top-20 -right-20 h-64 w-64 rounded-full bg-[#C9A84C]/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-blue-300/10 blur-3xl" />

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-[#C9A84C]/40 px-3 py-1 text-[11px] font-semibold text-[#C9A84C]">
              <Sparkles size={13} />
              <span>Earn {rewardEtb.toLocaleString()} ETB per Qualified Referral</span>
            </span>

            {badgeLabel && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[11px] font-semibold text-white">
                <Award size={13} className="text-[#C9A84C]" />
                <span>{badgeLabel}</span>
              </span>
            )}

            {!isProgramActive && (
              <span className="inline-flex items-center rounded-full bg-amber-500/20 border border-amber-300/40 px-2.5 py-1 text-[11px] font-semibold text-amber-100">
                Program Temporarily Paused
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            <h2 className="text-xl md:text-2xl font-bold tracking-tight text-white">
              Invite Tutors, Schools &amp; Families to Eagle Pathway
            </h2>
            <p className="text-xs md:text-sm text-slate-200/90 leading-relaxed max-w-2xl">
              Share your unique link or QR code. Rewards are earned when your referred contact joins with your code and completes a qualifying activation (such as verified tutor listing, verified company activation, or approved parent job post).
            </p>
          </div>

          {/* Referral Code + Copyable URL */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
            <div className="sm:col-span-4 rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 backdrop-blur-xs flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                  Your Code
                </span>
                <span className="font-mono text-sm font-bold tracking-wider text-[#C9A84C]">
                  {referralCode || '—'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                disabled={!referralCode}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer disabled:opacity-50"
                title="Copy referral code"
              >
                {copiedCode ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
                <span>{copiedCode ? 'Copied' : 'Code'}</span>
              </button>
            </div>

            <div className="sm:col-span-8 rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 backdrop-blur-xs flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                  Your Referral Link
                </span>
                <p className="truncate text-xs font-medium text-white/95" title={canonicalUrl}>
                  {canonicalUrl}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyLink}
                disabled={!canonicalUrl}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C9A84C] hover:bg-[#b5943c] px-3 py-1.5 text-[11px] font-bold text-[#0B2A5B] transition-colors shadow-xs flex-shrink-0 cursor-pointer disabled:opacity-50"
              >
                {copiedLink ? <Check size={13} /> : <Copy size={13} />}
                <span>{copiedLink ? 'Link Copied' : 'Copy Link'}</span>
              </button>
            </div>
          </div>

          {/* Share Channel Actions */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <a
              href={telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-300/30 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
            >
              <Send size={14} />
              <span>Share to Telegram</span>
            </a>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-300/30 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
            >
              <MessageCircle size={14} />
              <span>Share to WhatsApp</span>
            </a>

            {canNativeShare && (
              <button
                type="button"
                onClick={handleNativeShare}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Share2 size={14} />
                <span>Share</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowQr((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white text-[#0B2A5B] hover:bg-slate-100 px-3.5 py-2 text-xs font-bold transition-colors shadow-xs cursor-pointer lg:hidden"
            >
              <QrCode size={14} />
              <span>{showQr ? 'Hide QR Code' : 'View QR Code'}</span>
            </button>
          </div>
        </div>

        {/* QR Code Column (Always visible on desktop, toggleable on mobile) */}
        <div className={`lg:col-span-4 flex flex-col items-center lg:items-end justify-center ${showQr ? 'flex' : 'hidden lg:flex'}`}>
          <div className="rounded-2xl bg-white/95 p-4 text-center shadow-md border border-white/40">
            <ReferralQrCode
              value={canonicalUrl}
              size={156}
              downloadFilename={`eagle-pathway-referral-${referralCode || 'code'}.png`}
            />
            <p className="mt-2 text-[11px] font-semibold text-slate-600">
              Scan to register with code{' '}
              <span className="font-mono font-bold text-[#0B2A5B]">{referralCode}</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

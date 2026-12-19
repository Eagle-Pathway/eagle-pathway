import { normalizeEthiopianPhone, validatePhone } from '../index';
import type {
  ReferralActivityItem,
  ReferralDashboardData,
  ReferralLeaderboardData,
  ReferralLeaderboardEntry,
  ReferralLeaderboardPeriod,
  ReferralMilestone,
  ReferralPayoutRequest,
  ReferralPayoutStatus,
  ReferralProgramSettings,
  ReferralQualifyingEventType,
  ReferralRewardStatus,
  ReferralStatus,
} from '../types/referral';

export const DEFAULT_REFERRAL_REWARD_ETB = 100;
export const DEFAULT_MIN_WITHDRAWAL_ETB = 100;
export const DEFAULT_QUALIFYING_PAYMENT_ETB = 999;
export const REFERRAL_PUBLIC_WEB_BASE_URL = 'https://web.eaglespathway.com';

export const REFERRAL_MILESTONES: ReferralMilestone[] = [
  { count: 5, label: 'Starter Ambassador', total_etb: 500 },
  { count: 10, label: 'Growth Partner', total_etb: 1000 },
  { count: 25, label: 'Senior Catalyst', total_etb: 2500 },
  { count: 50, label: 'Eagle Legend', total_etb: 5000 },
];

const REFERRAL_CODE_REGEX = /^[A-Z0-9]{4,16}$/;

/**
 * Normalizes a referral code by trimming and uppercasing.
 * Returns null if the code does not match ^[A-Z0-9]{4,16}$.
 */
export function normalizeReferralCode(code?: string | null): string | null {
  if (typeof code !== 'string') return null;
  const normalized = code.trim().toUpperCase();
  if (!REFERRAL_CODE_REGEX.test(normalized)) return null;
  return normalized;
}

/**
 * Extracts and validates a referral code from either a raw code string
 * (e.g. "ABC123") or a referral URL / query string (?ref= or ?referral_code=).
 */
export function extractReferralCodeFromInput(input?: string | null): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const direct = normalizeReferralCode(trimmed);
  if (direct) return direct;

  // Handle full URLs, schemeless URLs, or raw query strings (?ref=... / ref=...)
  const candidates: string[] = [trimmed];
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    if (trimmed.startsWith('?') || trimmed.startsWith('#')) {
      candidates.push(`https://example.com/${trimmed.slice(1).replace(/^[?#]/, '')}`);
      candidates.push(`https://example.com/?${trimmed.slice(1)}`);
    } else if (/^(?:ref|referral_code)=/i.test(trimmed)) {
      candidates.push(`https://example.com/?${trimmed}`);
    } else {
      candidates.push(`https://${trimmed}`);
    }
  }

  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate);
      for (const [key, value] of parsed.searchParams.entries()) {
        const lowerKey = key.toLowerCase();
        if (lowerKey === 'ref' || lowerKey === 'referral_code') {
          const code = normalizeReferralCode(value);
          if (code) return code;
        }
      }
      if (parsed.hash) {
        const hashBody = parsed.hash.replace(/^#/, '').replace(/^\?/, '');
        const hashParams = new URLSearchParams(hashBody);
        for (const [key, value] of hashParams.entries()) {
          const lowerKey = key.toLowerCase();
          if (lowerKey === 'ref' || lowerKey === 'referral_code') {
            const code = normalizeReferralCode(value);
            if (code) return code;
          }
        }
      }
    } catch {
      // Fall through to regex fallback
    }
  }

  const queryMatch = trimmed.match(/(?:^|[?&#])(?:ref|referral_code)=([^&#\s]+)/i);
  if (queryMatch?.[1]) {
    try {
      return normalizeReferralCode(decodeURIComponent(queryMatch[1]));
    } catch {
      return normalizeReferralCode(queryMatch[1]);
    }
  }

  return null;
}

/**
 * Builds the canonical Eagle Pathway public registration link for a referral code.
 */
export function buildReferralShareUrl(code: string, baseUrl?: string): string {
  const cleanBase = (baseUrl || REFERRAL_PUBLIC_WEB_BASE_URL).trim().replace(/\/+$/, '');
  const cleanCode =
    normalizeReferralCode(code) ??
    (typeof code === 'string' ? code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '');

  if (!cleanCode) {
    return `${cleanBase}/register`;
  }
  return `${cleanBase}/register?ref=${encodeURIComponent(cleanCode)}`;
}

/**
 * Builds a concise bilingual/English Ethiopian tutoring & study prep invite message
 * without invented statistics, scores, or guarantees.
 */
export function buildReferralInviteMessage(code: string, shareUrl?: string): string {
  const cleanCode =
    normalizeReferralCode(code) ??
    (typeof code === 'string' ? code.trim().toUpperCase() : '');
  const targetUrl = (shareUrl || '').trim() || buildReferralShareUrl(cleanCode);

  if (!cleanCode) {
    return `ሰላም! Join Eagle Pathway for trusted Ethiopian tutoring, study prep, and verified academic support. Register here: ${targetUrl}`;
  }
  return `ሰላም! Join Eagle Pathway for trusted Ethiopian tutoring, study prep, and verified academic support. Use my referral code ${cleanCode} when you register: ${targetUrl}`;
}

export function buildTelegramShareUrl(shareUrl: string, text: string): string {
  const cleanUrl = (shareUrl || '').trim();
  const cleanText = (text || '').trim();
  return `https://t.me/share/url?url=${encodeURIComponent(cleanUrl)}&text=${encodeURIComponent(cleanText)}`;
}

export function buildWhatsAppShareUrl(shareUrl: string, text: string): string {
  const cleanUrl = (shareUrl || '').trim();
  const cleanText = (text || '').trim();
  const payload =
    cleanUrl && !cleanText.includes(cleanUrl)
      ? [cleanText, cleanUrl].filter(Boolean).join(' ')
      : cleanText || cleanUrl;
  return `https://wa.me/?text=${encodeURIComponent(payload)}`;
}

export interface ReferralMilestoneProgress {
  currentMilestone: ReferralMilestone | null;
  nextMilestone: ReferralMilestone | null;
  unlockedMilestones: ReferralMilestone[];
  progressPct: number;
  remainingToNext: number;
}

export function getReferralMilestoneProgress(
  conversionsCount: number,
  milestones: ReferralMilestone[] = REFERRAL_MILESTONES,
): ReferralMilestoneProgress {
  const count = Math.max(0, Math.floor(Number(conversionsCount) || 0));
  const sorted = [...milestones].sort((a, b) => a.count - b.count);

  if (sorted.length === 0) {
    return {
      currentMilestone: null,
      nextMilestone: null,
      unlockedMilestones: [],
      progressPct: 0,
      remainingToNext: 0,
    };
  }

  const unlockedMilestones = sorted.filter((m) => count >= m.count);
  const currentMilestone =
    unlockedMilestones.length > 0 ? unlockedMilestones[unlockedMilestones.length - 1] : null;
  const nextMilestone = sorted.find((m) => count < m.count) ?? null;

  if (!nextMilestone) {
    return {
      currentMilestone,
      nextMilestone: null,
      unlockedMilestones,
      progressPct: 100,
      remainingToNext: 0,
    };
  }

  const remainingToNext = Math.max(0, nextMilestone.count - count);
  const progressPct =
    nextMilestone.count > 0
      ? Math.min(100, Math.max(0, Math.round((count / nextMilestone.count) * 100)))
      : 100;

  return {
    currentMilestone,
    nextMilestone,
    unlockedMilestones,
    progressPct,
    remainingToNext,
  };
}

export function getReferralBadgeLabel(
  conversionsCount: number,
  milestones: ReferralMilestone[] = REFERRAL_MILESTONES,
): string {
  const { currentMilestone } = getReferralMilestoneProgress(conversionsCount, milestones);
  return currentMilestone ? currentMilestone.label : 'Eagle Referrer';
}

export type ReferralStatusTone = 'slate' | 'blue' | 'amber' | 'emerald' | 'rose';

export interface ReferralStatusMeta {
  status: ReferralStatus;
  label: string;
  shortLabel: string;
  tone: ReferralStatusTone;
  hex: string;
  bgHex: string;
  description: string;
}

const REFERRAL_STATUS_MAP: Record<ReferralStatus, ReferralStatusMeta> = {
  registered: {
    status: 'registered',
    label: 'Signed Up',
    shortLabel: 'Registered',
    tone: 'slate',
    hex: '#475569',
    bgHex: '#f1f5f9',
    description: 'Referred user created an account and is awaiting qualifying activation.',
  },
  qualified: {
    status: 'qualified',
    label: 'Qualified',
    shortLabel: 'Qualified',
    tone: 'blue',
    hex: '#2563EB',
    bgHex: '#EEF3FF',
    description: 'Qualifying payment and verification checks have been completed.',
  },
  reward_pending: {
    status: 'reward_pending',
    label: 'Reward Pending',
    shortLabel: 'Pending',
    tone: 'amber',
    hex: '#d97706',
    bgHex: '#fffbeb',
    description: 'Reward is queued for admin review before being credited.',
  },
  reward_approved: {
    status: 'reward_approved',
    label: 'Reward Approved',
    shortLabel: 'Approved',
    tone: 'emerald',
    hex: '#16a34a',
    bgHex: '#dcfce7',
    description: 'Reward is approved and ready in your withdrawable balance.',
  },
  reward_paid: {
    status: 'reward_paid',
    label: 'Reward Paid',
    shortLabel: 'Paid',
    tone: 'emerald',
    hex: '#15803d',
    bgHex: '#dcfce7',
    description: 'Reward has been paid out via Telebirr.',
  },
  rejected: {
    status: 'rejected',
    label: 'Not Eligible',
    shortLabel: 'Rejected',
    tone: 'rose',
    hex: '#dc2626',
    bgHex: '#fee2e2',
    description: 'Referral did not meet program eligibility requirements.',
  },
  reversed: {
    status: 'reversed',
    label: 'Reversed',
    shortLabel: 'Reversed',
    tone: 'rose',
    hex: '#dc2626',
    bgHex: '#fee2e2',
    description: 'Reward was reversed due to a refund, cancellation, or policy review.',
  },
};

export function getReferralStatusMeta(status?: string | null): ReferralStatusMeta {
  const key = (status || 'registered').toLowerCase() as ReferralStatus;
  return REFERRAL_STATUS_MAP[key] || REFERRAL_STATUS_MAP.registered;
}

export interface ReferralPayoutStatusMeta {
  status: ReferralPayoutStatus;
  label: string;
  shortLabel: string;
  tone: ReferralStatusTone;
  hex: string;
  bgHex: string;
  description: string;
}

const REFERRAL_PAYOUT_STATUS_MAP: Record<ReferralPayoutStatus, ReferralPayoutStatusMeta> = {
  pending: {
    status: 'pending',
    label: 'Pending Review',
    shortLabel: 'Pending',
    tone: 'amber',
    hex: '#d97706',
    bgHex: '#fffbeb',
    description: 'Your Telebirr withdrawal request is awaiting finance review.',
  },
  approved: {
    status: 'approved',
    label: 'Approved · Processing',
    shortLabel: 'Approved',
    tone: 'blue',
    hex: '#2563EB',
    bgHex: '#EEF3FF',
    description: 'Withdrawal approved and queued for Telebirr transfer.',
  },
  paid: {
    status: 'paid',
    label: 'Paid via Telebirr',
    shortLabel: 'Paid',
    tone: 'emerald',
    hex: '#16a34a',
    bgHex: '#dcfce7',
    description: 'Telebirr payout has been completed.',
  },
  rejected: {
    status: 'rejected',
    label: 'Declined',
    shortLabel: 'Rejected',
    tone: 'rose',
    hex: '#dc2626',
    bgHex: '#fee2e2',
    description: 'Withdrawal request was declined and funds remain in your balance.',
  },
};

export function getReferralPayoutStatusMeta(status?: string | null): ReferralPayoutStatusMeta {
  const key = (status || 'pending').toLowerCase() as ReferralPayoutStatus;
  return REFERRAL_PAYOUT_STATUS_MAP[key] || REFERRAL_PAYOUT_STATUS_MAP.pending;
}

export interface TelebirrPayoutValidationResult {
  valid: boolean;
  error?: string;
  normalizedPhone?: string;
}

export function validateTelebirrPayoutInput(
  amountEtb: number,
  availableBalanceEtb: number,
  minWithdrawalEtb: number,
  telebirrPhone: string,
  accountName: string,
): TelebirrPayoutValidationResult {
  const amount = Number(amountEtb);
  const available = Math.max(0, Number(availableBalanceEtb) || 0);
  const minWithdrawal = Math.max(0, Number(minWithdrawalEtb) || 0);

  if (!Number.isFinite(amount) || amount <= 0) {
    return { valid: false, error: 'Please enter a valid withdrawal amount in ETB.' };
  }

  if (minWithdrawal > 0 && amount < minWithdrawal) {
    return {
      valid: false,
      error: `Minimum Telebirr withdrawal amount is ${minWithdrawal} ETB.`,
    };
  }

  if (amount > available) {
    return {
      valid: false,
      error: `Requested amount exceeds your available balance of ${available} ETB.`,
    };
  }

  const rawPhone = (telebirrPhone || '').trim();
  if (!rawPhone || !validatePhone(rawPhone)) {
    return {
      valid: false,
      error: 'Please enter a valid Ethiopian Telebirr phone number (e.g., 0911223344).',
    };
  }

  const normalizedPhone = normalizeEthiopianPhone(rawPhone);
  if (!/^0[79]\d{8}$/.test(normalizedPhone)) {
    return {
      valid: false,
      error: 'Please enter a valid Ethiopian Telebirr phone number (e.g., 0911223344).',
    };
  }

  const cleanAccountName = (accountName || '').trim().replace(/\s+/g, ' ');
  if (cleanAccountName.length < 2) {
    return {
      valid: false,
      error: 'Please enter the Telebirr account holder full name.',
    };
  }

  return {
    valid: true,
    normalizedPhone,
  };
}

// ─── ZERO-DEPENDENCY ISO/IEC 18004 QR CODE MATRIX GENERATOR ──────────────────

export type QrEccLevel = 'L' | 'M';

export interface QrMatrixOptions {
  eccLevel?: QrEccLevel;
}

interface QrVersionSpec {
  version: number;
  eccLevel: QrEccLevel;
  totalDataCodewords: number;
  numBlocks: number;
  blockDataCodewords: number;
  blockEcCodewords: number;
  maxBytes: number;
}

// ISO/IEC 18004 Table 9 specs for Versions 1..6 (ECC Levels M & L, Byte mode).
// Every configuration in V1..V6 L & M has uniform block sizes.
const QR_VERSION_SPECS: QrVersionSpec[] = [
  // ECC Level M (default preferred)
  { version: 1, eccLevel: 'M', totalDataCodewords: 16, numBlocks: 1, blockDataCodewords: 16, blockEcCodewords: 10, maxBytes: 14 },
  { version: 2, eccLevel: 'M', totalDataCodewords: 28, numBlocks: 1, blockDataCodewords: 28, blockEcCodewords: 16, maxBytes: 26 },
  { version: 3, eccLevel: 'M', totalDataCodewords: 44, numBlocks: 1, blockDataCodewords: 44, blockEcCodewords: 26, maxBytes: 42 },
  { version: 4, eccLevel: 'M', totalDataCodewords: 64, numBlocks: 2, blockDataCodewords: 32, blockEcCodewords: 18, maxBytes: 62 },
  { version: 5, eccLevel: 'M', totalDataCodewords: 86, numBlocks: 2, blockDataCodewords: 43, blockEcCodewords: 24, maxBytes: 84 },
  { version: 6, eccLevel: 'M', totalDataCodewords: 108, numBlocks: 4, blockDataCodewords: 27, blockEcCodewords: 16, maxBytes: 106 },
  // ECC Level L
  { version: 1, eccLevel: 'L', totalDataCodewords: 19, numBlocks: 1, blockDataCodewords: 19, blockEcCodewords: 7, maxBytes: 17 },
  { version: 2, eccLevel: 'L', totalDataCodewords: 34, numBlocks: 1, blockDataCodewords: 34, blockEcCodewords: 10, maxBytes: 32 },
  { version: 3, eccLevel: 'L', totalDataCodewords: 55, numBlocks: 1, blockDataCodewords: 55, blockEcCodewords: 15, maxBytes: 53 },
  { version: 4, eccLevel: 'L', totalDataCodewords: 80, numBlocks: 1, blockDataCodewords: 80, blockEcCodewords: 20, maxBytes: 78 },
  { version: 5, eccLevel: 'L', totalDataCodewords: 108, numBlocks: 1, blockDataCodewords: 108, blockEcCodewords: 26, maxBytes: 106 },
  { version: 6, eccLevel: 'L', totalDataCodewords: 136, numBlocks: 2, blockDataCodewords: 68, blockEcCodewords: 18, maxBytes: 134 },
];

// GF(256) log/antilog tables with QR Code primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_EXP[i + 255] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGenerator(ecCount: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function computeRsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = buildRsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return rem;
}

function utf8ToBytes(text: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(++i);
      code = 0x10000 + (((code & 0x3ff) << 10) | (low & 0x3ff));
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

function selectQrVersionSpec(byteLength: number, eccLevel?: QrEccLevel): QrVersionSpec {
  if (eccLevel) {
    const match = QR_VERSION_SPECS.find(
      (s) => s.eccLevel === eccLevel && byteLength <= s.maxBytes,
    );
    if (!match) {
      throw new Error(
        `QR payload of ${byteLength} bytes exceeds maximum capacity for Version 6 ECC ${eccLevel}.`,
      );
    }
    return match;
  }

  // Prefer ECC Level M across versions 1..6; fall back to V6-L for 107..134 bytes.
  const matchM = QR_VERSION_SPECS.find(
    (s) => s.eccLevel === 'M' && byteLength <= s.maxBytes,
  );
  if (matchM) return matchM;

  const matchL = QR_VERSION_SPECS.find(
    (s) => s.eccLevel === 'L' && byteLength <= s.maxBytes,
  );
  if (matchL) return matchL;

  throw new Error(
    `QR payload of ${byteLength} bytes exceeds maximum supported capacity (134 bytes for Version 6 ECC L).`,
  );
}

function encodeQrCodewords(bytes: Uint8Array, spec: QrVersionSpec): number[] {
  const totalDataBits = spec.totalDataCodewords * 8;
  const bits: number[] = [];

  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  // Byte mode indicator (0100) + 8-bit character count (for Versions 1..9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, totalDataBits - bits.length);
  for (let i = 0; i < terminatorLen; i++) {
    bits.push(0);
  }

  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  // Convert bits to data codewords and pad with alternating 0xEC / 0x11
  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | bits[i + b];
    }
    dataCodewords.push(byte);
  }

  let padIdx = 0;
  while (dataCodewords.length < spec.totalDataCodewords) {
    dataCodewords.push(padIdx % 2 === 0 ? 0xec : 0x11);
    padIdx++;
  }

  // Split into RS blocks and compute EC codewords
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.numBlocks; b++) {
    const start = b * spec.blockDataCodewords;
    const block = new Uint8Array(dataCodewords.slice(start, start + spec.blockDataCodewords));
    dataBlocks.push(block);
    ecBlocks.push(computeRsRemainder(block, spec.blockEcCodewords));
  }

  // Interleave data codewords, then EC codewords
  const interleaved: number[] = [];
  for (let i = 0; i < spec.blockDataCodewords; i++) {
    for (let b = 0; b < spec.numBlocks; b++) {
      interleaved.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < spec.blockEcCodewords; i++) {
    for (let b = 0; b < spec.numBlocks; b++) {
      interleaved.push(ecBlocks[b][i]);
    }
  }

  // Expand to bit stream
  const fullBits: number[] = [];
  for (const cw of interleaved) {
    for (let bit = 7; bit >= 0; bit--) {
      fullBits.push((cw >> bit) & 1);
    }
  }
  return fullBits;
}

function createQrFunctionGrid(version: number): {
  size: number;
  modules: boolean[][];
  isFunction: boolean[][];
} {
  const size = 17 + 4 * version;
  const modules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark;
    isFunction[r][c] = true;
  };

  // Finder patterns (7x7) + 1-module white separator (8x8 corner footprint)
  const placeFinderWithSeparator = (topR: number, leftC: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = leftC + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        if (dr === -1 || dr === 7 || dc === -1 || dc === 7) {
          setFn(r, c, false);
        } else {
          const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const isInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFn(r, c, isBorder || isInner);
        }
      }
    }
  };

  placeFinderWithSeparator(0, 0);
  placeFinderWithSeparator(0, size - 7);
  placeFinderWithSeparator(size - 7, 0);

  // Alignment pattern for Versions 2..6 at (size - 7, size - 7)
  if (version >= 2) {
    const center = size - 7;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        setFn(center + dr, center + dc, dist === 2 || dist === 0);
      }
    }
  }

  // Timing patterns
  for (let i = 8; i <= size - 9; i++) {
    const dark = i % 2 === 0;
    setFn(6, i, dark);
    setFn(i, 6, dark);
  }

  // Dark module at (4*version + 9, 8) = (size - 8, 8)
  setFn(size - 8, 8, true);

  // Reserve Format Information slots (actual bits are written per candidate mask)
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunction[8][i] = true;
      isFunction[i][8] = true;
    }
  }
  for (let i = 0; i < 7; i++) {
    isFunction[size - 1 - i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    isFunction[8][size - 8 + i] = true;
  }

  return { size, modules, isFunction };
}

function placeDataBits(
  modules: boolean[][],
  isFunction: boolean[][],
  dataBits: number[],
): void {
  const size = modules.length;
  let bitIndex = 0;
  let upward = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) {
      rightCol--;
    }
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let offset = 0; offset < 2; offset++) {
        const c = rightCol - offset;
        if (!isFunction[r][c]) {
          modules[r][c] = bitIndex < dataBits.length ? dataBits[bitIndex] === 1 : false;
          bitIndex++;
        }
      }
    }
    upward = !upward;
  }
}

function shouldInvertMask(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function writeFormatInfo(
  modules: boolean[][],
  eccLevel: QrEccLevel,
  mask: number,
): void {
  const size = modules.length;
  const eccBits = eccLevel === 'L' ? 0b01 : 0b00; // L=01, M=00
  const data = (eccBits << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  const formatBits = ((data << 10) | rem) ^ 0x5412;

  const getBit = (bitIndex: number): boolean => ((formatBits >> bitIndex) & 1) === 1;

  // Copy 1 (top-left): bit 0 (LSB) at (0, 8) .. bit 14 (MSB) at (8, 0)
  for (let i = 0; i <= 5; i++) modules[i][8] = getBit(i);
  modules[7][8] = getBit(6);
  modules[8][8] = getBit(7);
  modules[8][7] = getBit(8);
  for (let i = 9; i <= 14; i++) modules[8][14 - i] = getBit(i);

  // Copy 2 (top-right & bottom-left): bit 0..7 along row 8, bit 8..14 along col 8
  for (let i = 0; i <= 7; i++) modules[8][size - 1 - i] = getBit(i);
  for (let i = 8; i <= 14; i++) modules[size - 15 + i][8] = getBit(i);
}

function evaluatePenaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let score = 0;

  // N1: 5+ consecutive same-color modules in rows and columns
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }

  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }

  // N2: 2x2 blocks of same-color modules
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const color = modules[r][c];
      if (
        modules[r][c + 1] === color &&
        modules[r + 1][c] === color &&
        modules[r + 1][c + 1] === color
      ) {
        score += 3;
      }
    }
  }

  // N3: 1:1:3:1:1 finder-like patterns with 4-module quiet side in rows and columns
  const matchesFinderLike = (seq: boolean[], start: number): boolean => {
    const p1 = [true, false, true, true, true, false, true, false, false, false, false];
    const p2 = [false, false, false, false, true, false, true, true, true, false, true];
    let m1 = true;
    let m2 = true;
    for (let k = 0; k < 11; k++) {
      if (seq[start + k] !== p1[k]) m1 = false;
      if (seq[start + k] !== p2[k]) m2 = false;
      if (!m1 && !m2) return false;
    }
    return true;
  };

  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      if (matchesFinderLike(modules[r], c)) score += 40;
    }
  }

  const colBuf: boolean[] = Array(size).fill(false);
  for (let c = 0; c < size; c++) {
    for (let r = 0; r < size; r++) colBuf[r] = modules[r][c];
    for (let r = 0; r <= size - 11; r++) {
      if (matchesFinderLike(colBuf, r)) score += 40;
    }
  }

  // N4: Dark module balance around 50%
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) darkCount++;
    }
  }
  const total = size * size;
  const darkPct = (darkCount * 100) / total;
  const k = Math.floor(Math.abs(darkPct - 50) / 5);
  score += k * 10;

  return score;
}

/**
 * Generates an ISO/IEC 18004 Byte-mode QR Code boolean matrix (true = dark module)
 * across Versions 1..6 with Reed-Solomon ECC Level M (or Level L for 107..134 bytes).
 */
export function generateQrMatrix(text: string, options?: QrMatrixOptions): boolean[][] {
  const bytes = utf8ToBytes(text ?? '');
  const spec = selectQrVersionSpec(bytes.length, options?.eccLevel);
  const dataBits = encodeQrCodewords(bytes, spec);
  const { size, modules: baseModules, isFunction } = createQrFunctionGrid(spec.version);

  placeDataBits(baseModules, isFunction, dataBits);

  let bestMask = 0;
  let bestScore = Infinity;
  let bestMatrix: boolean[][] = baseModules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row, r) =>
      row.map((val, c) => (!isFunction[r][c] && shouldInvertMask(mask, r, c) ? !val : val)),
    );
    writeFormatInfo(candidate, spec.eccLevel, mask);
    const penalty = evaluatePenaltyScore(candidate);
    if (penalty < bestScore) {
      bestScore = penalty;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }

  // Ensure format info reflects bestMask (already written on bestMatrix)
  void bestMask;
  if (bestMatrix.length !== size) {
    throw new Error('Unexpected QR matrix dimensions.');
  }
  return bestMatrix;
}

export interface RenderQrSvgOptions extends QrMatrixOptions {
  fgColor?: string;
  bgColor?: string;
  quietZone?: number;
}

/**
 * Renders an ISO/IEC 18004 QR Code SVG string using `generateQrMatrix`.
 */
export function renderQrSvgString(
  text: string,
  size = 200,
  options?: RenderQrSvgOptions,
): string {
  const matrix = generateQrMatrix(text, options);
  const n = matrix.length;
  const quietZone = Math.max(0, Math.floor(options?.quietZone ?? 4));
  const totalModules = n + quietZone * 2;
  const fgColor = options?.fgColor || '#111827';
  const bgColor = options?.bgColor || '#ffffff';

  const pathParts: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        pathParts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${totalModules} ${totalModules}" shape-rendering="crispEdges"><rect width="${totalModules}" height="${totalModules}" fill="${bgColor}"/><path d="${pathParts.join('')}" fill="${fgColor}"/></svg>`;
}

/**
 * Returns { d, viewBoxSize } for declarative SVG / react-native-svg rendering.
 */
export function buildQrSvgPathData(
  text: string,
  options?: Pick<RenderQrSvgOptions, 'eccLevel' | 'quietZone'>,
): { d: string; viewBoxSize: number } {
  const matrix = generateQrMatrix(text, options);
  const n = matrix.length;
  const quietZone = Math.max(0, Math.floor(options?.quietZone ?? 4));
  const viewBoxSize = n + quietZone * 2;
  const pathParts: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        pathParts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }
  return { d: pathParts.join(''), viewBoxSize };
}

/**
 * Maps the JSONB payload from `public.get_my_referral_dashboard()` RPC into typed `ReferralDashboardData`.
 */
export function mapRpcReferralDashboard(raw: unknown): ReferralDashboardData {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const codeInfo = (data.code_info && typeof data.code_info === 'object' ? data.code_info : {}) as Record<string, any>;
  const prog = (data.program && typeof data.program === 'object' ? data.program : {}) as Record<string, any>;
  const balances = (data.balances && typeof data.balances === 'object' ? data.balances : {}) as Record<string, any>;
  const stats = (data.stats && typeof data.stats === 'object' ? data.stats : {}) as Record<string, any>;

  const referralCode = String(data.referral_code || codeInfo.code || '');
  const shareUrl = String(data.share_url || codeInfo.share_url || (referralCode ? buildReferralShareUrl(referralCode) : ''));

  const milestones: ReferralMilestone[] = Array.isArray(prog.milestones) && prog.milestones.length > 0
    ? prog.milestones.map((m: any) => ({
        count: Number(m?.count ?? 0),
        label: String(m?.label ?? ''),
        total_etb: Number(m?.total_etb ?? 0),
      }))
    : REFERRAL_MILESTONES;

  const program: ReferralProgramSettings = {
    default_reward_etb: Number(prog.default_reward_etb ?? DEFAULT_REFERRAL_REWARD_ETB),
    min_withdrawal_etb: Number(prog.min_withdrawal_etb ?? DEFAULT_MIN_WITHDRAWAL_ETB),
    min_qualifying_payment_etb: Number(prog.min_qualifying_payment_etb ?? DEFAULT_QUALIFYING_PAYMENT_ETB),
    qualify_tutor_listing: prog.qualify_tutor_listing !== false,
    qualify_company_listing: prog.qualify_company_listing !== false,
    qualify_parent_job_post: prog.qualify_parent_job_post !== false,
    require_profile_approval_for_tutor: prog.require_profile_approval_for_tutor !== false,
    require_profile_approval_for_company: prog.require_profile_approval_for_company !== false,
    require_admin_reward_approval: prog.require_admin_reward_approval !== false,
    payout_method: 'telebirr',
    is_active: prog.is_active !== false,
    milestones,
    updated_at: prog.updated_at ?? null,
  };

  const qualifiedConversions = Number(stats.qualified_referrals_count ?? stats.qualified_conversions ?? 0);
  const registrations = Number(stats.total_referrals_count ?? stats.registrations ?? 0);
  const pendingCount = Number(stats.pending_referrals_count ?? stats.pending_rewards_count ?? 0);

  const approvedEtb = Number(balances.approved_etb ?? balances.approved_total_etb ?? 0);
  const paidEtb = Number(balances.paid_rewards_etb ?? balances.paid_etb ?? 0);
  const pendingEtb = Number(balances.pending_etb ?? 0);
  const availableBalanceEtb = Number(balances.available_balance_etb ?? 0);
  const totalEarnedEtb = Number(balances.total_earned_etb ?? approvedEtb + paidEtb);
  const pendingPayoutEtb = Number(balances.reserved_payouts_etb ?? balances.pending_payout_etb ?? 0);

  const rawReferrals = Array.isArray(data.referrals)
    ? data.referrals
    : Array.isArray(data.recent_activity)
      ? data.recent_activity
      : [];

  const recent_activity: ReferralActivityItem[] = rawReferrals.map((r: any) => ({
    id: String(r?.id ?? ''),
    referred_user_id: String(r?.referred_user_id ?? ''),
    referred_name: String(r?.display_name ?? r?.referred_name ?? 'Eagle Member'),
    referred_role: r?.referred_role ?? null,
    referral_code: String(r?.referral_code ?? referralCode),
    status: (r?.status || 'registered') as ReferralStatus,
    reward_status: (r?.reward_status ?? null) as ReferralRewardStatus | null,
    reward_amount_etb: Number(r?.reward_amount_etb ?? 0),
    qualifying_event: (r?.qualifying_event_type ?? r?.qualifying_event ?? null) as ReferralQualifyingEventType | null,
    registered_at: String(r?.created_at ?? r?.registered_at ?? ''),
    qualified_at: r?.qualified_at ?? null,
    created_at: String(r?.created_at ?? r?.registered_at ?? ''),
  }));

  const rawPayouts = Array.isArray(data.payout_requests) ? data.payout_requests : [];
  const payout_requests: ReferralPayoutRequest[] = rawPayouts.map((p: any) => ({
    id: String(p?.id ?? ''),
    user_id: String(p?.user_id ?? ''),
    amount_etb: Number(p?.amount_etb ?? 0),
    payout_method: 'telebirr',
    telebirr_phone: String(p?.telebirr_phone ?? ''),
    account_name: String(p?.telebirr_account_name ?? p?.account_name ?? ''),
    status: (p?.status || 'pending') as ReferralPayoutStatus,
    transaction_ref: p?.payout_reference ?? p?.transaction_ref ?? null,
    admin_notes: p?.admin_notes ?? null,
    rejection_reason: p?.rejection_reason ?? null,
    reviewed_at: p?.reviewed_at ?? null,
    paid_at: p?.paid_at ?? null,
    created_at: String(p?.created_at ?? ''),
  }));

  return {
    referral_code: referralCode,
    share_url: shareUrl,
    program,
    stats: {
      clicks: Number(stats.clicks_count ?? codeInfo.clicks_count ?? stats.clicks ?? 0),
      registrations,
      qualified_conversions: qualifiedConversions,
      pending_rewards_count: pendingCount,
      approved_rewards_count: recent_activity.filter((r) => r.reward_status === 'approved').length,
      paid_rewards_count: recent_activity.filter((r) => r.reward_status === 'paid').length,
      pending_etb: pendingEtb,
      available_balance_etb: availableBalanceEtb,
      approved_total_etb: approvedEtb,
      paid_etb: paidEtb,
      total_earned_etb: totalEarnedEtb,
      pending_payout_etb: pendingPayoutEtb,
    },
    recent_activity,
    payout_requests,
    badge_label: stats.current_badge ?? getReferralBadgeLabel(qualifiedConversions, milestones),
  };
}

/**
 * Maps the JSONB payload from `public.get_referral_leaderboard()` RPC into typed `ReferralLeaderboardData`.
 */
export function mapRpcReferralLeaderboard(raw: unknown): ReferralLeaderboardData {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const period = (['weekly', 'monthly', 'all'].includes(data.period) ? data.period : 'all') as ReferralLeaderboardPeriod;

  const mapEntry = (e: any, idx: number): ReferralLeaderboardEntry => ({
    rank: Number(e?.rank ?? idx + 1),
    user_id: String(e?.user_id ?? ''),
    full_name: String(e?.display_name ?? e?.full_name ?? 'Eagle Member'),
    avatar_url: e?.avatar_url ?? null,
    role: e?.role ?? null,
    badge_label: e?.badge_label ?? null,
    qualified_conversions: Number(e?.conversions_count ?? e?.qualified_conversions ?? 0),
    total_earned_etb: Number(e?.earned_etb ?? e?.total_earned_etb ?? 0),
    is_current_user: Boolean(e?.is_me ?? e?.is_current_user),
  });

  const rawEntries = Array.isArray(data.entries) ? data.entries : [];
  const entries = rawEntries.map((e: any, idx: number) => mapEntry(e, idx));
  const rawMe = data.my_entry ?? data.current_user_entry;

  return {
    period,
    entries,
    current_user_entry: rawMe ? mapEntry(rawMe, 0) : null,
  };
}

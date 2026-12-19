export * from './types';
export * from './utils/theme';
export * from './utils/logger';
export * from './utils/passwordStrength';
export * from './utils/scoreValidation';
export * from './utils/documentValidation';
export * from './utils/referral';
export * from './constants/metadata';
export * from './constants/geography';
export * from './constants/taxonomy';
export * from './matching/engine';

export const formatDate = (dateString: string): string => {
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
};

export const formatCurrency = (amount: number, currency = 'USD'): string => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(amount);
};

export const truncateText = (text: string, maxLength: number): string => {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - 3) + '...';
};

export const getInitials = (name: string): string => {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map(part => part[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
};

export const calculateMatchScore = (user: {
  grade_level?: string;
  gpa?: number;
  gpa_max?: number;
  interested_subjects?: string[];
}, scholarship: {
  degree_levels: string[];
  min_gpa?: number;
  fields_of_study?: string[];
}): number => {
  let score = 30;
  
  const userLevel = (user.grade_level || '').toLowerCase();
  if (scholarship.degree_levels.some(l => l.toLowerCase() === userLevel || l.toLowerCase() === 'all')) {
    score += 35;
  }
  
  if (user.gpa && scholarship.min_gpa) {
    const scale = user.gpa_max || (user.gpa > 5 ? 700 : 4.0);
    const normalizedGpa = scale > 5 ? (user.gpa / scale) * 4.0 : user.gpa;
    if (normalizedGpa >= scholarship.min_gpa) {
      score += 20;
    } else {
      score -= 15;
    }
  } else {
    score += 10;
  }
  
  if (user.interested_subjects?.length && scholarship.fields_of_study?.length) {
    const matches = scholarship.fields_of_study.filter(f =>
      user.interested_subjects!.some(s => f.toLowerCase().includes(s.toLowerCase()))
    );
    score += matches.length * 10;
  }
  
  return Math.min(Math.max(score, 0), 100);
};

export const getStatusColor = (status: string): string => {
  const colors: Record<string, string> = {
    pending: '#ea580c',
    confirmed: '#16a34a',
    completed: '#16a34a',
    cancelled: '#dc2626',
    draft: '#6b7280',
    submitted: '#2563EB',
    accepted: '#16a34a',
    rejected: '#dc2626',
  };
  return colors[status] || '#6b7280';
};

export const validatePhone = (phone: string): boolean => {
  const ethiopianPhoneRegex = /^(\+251|251|0)?[79]\d{8}$/;
  return ethiopianPhoneRegex.test(phone.replace(/[\s-]/g, ''));
};

export const normalizeEthiopianPhone = (phone: string): string => {
  const digits = phone.replace(/\D/g, '');
  if (/^251[79]\d{8}$/.test(digits)) {
    return '0' + digits.slice(3);
  }
  if (/^[79]\d{8}$/.test(digits)) {
    return '0' + digits;
  }
  if (/^0[79]\d{8}$/.test(digits)) {
    return digits;
  }
  return phone.trim();
};

const EMAIL_TYPO_DOMAINS: Record<string, string> = {
  'gmail.chom': 'gmail.com',
  'gmail.comh': 'gmail.com',
  'gmail.comm': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.cmo': 'gmail.com',
  'gmail.ocm': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gimail.com': 'gmail.com',
  'yaho.com': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'yahoo.chom': 'yahoo.com',
  'yahoo.comh': 'yahoo.com',
  'outlok.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'hotmal.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
};

export const detectEmailTypo = (email: string): { suggestedEmail: string; message: string } | null => {
  const clean = email.trim().toLowerCase();
  const atIndex = clean.indexOf('@');
  if (atIndex <= 0 || atIndex === clean.length - 1) return null;
  const local = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex + 1);

  if (EMAIL_TYPO_DOMAINS[domain]) {
    const fixedDomain = EMAIL_TYPO_DOMAINS[domain];
    const suggestedEmail = `${local}@${fixedDomain}`;
    return {
      suggestedEmail,
      message: `Your email "${clean}" looks like a typo. Did you mean "${suggestedEmail}"?`,
    };
  }

  if (/\.(chom|comh|comm|cmo|ocm|con)$/.test(domain)) {
    const fixedDomain = domain.replace(/\.(chom|comh|comm|cmo|ocm|con)$/, '.com');
    const suggestedEmail = `${local}@${fixedDomain}`;
    return {
      suggestedEmail,
      message: `Your email "${clean}" appears to have a domain typo. Did you mean "${suggestedEmail}"?`,
    };
  }

  return null;
};

export const validateEmail = (email: string): boolean => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email.trim());
};

export const sleep = (ms: number): Promise<void> => {
  return new Promise(resolve => setTimeout(resolve, ms));
};

export const parseJson = <T>(content: string | undefined): T => {
  if (!content) throw new Error('AI provider returned an empty response.');
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('AI provider returned invalid JSON.');
  return JSON.parse(match[0]) as T;
};

export const getFlagEmoji = (flagOrName: string | undefined | null): string => {
  if (!flagOrName) return '🌍';
  const clean = flagOrName.trim().toLowerCase();
  
  const nameToFlag: Record<string, string> = {
    'united kingdom': '🇬🇧',
    'uk': '🇬🇧',
    'united states': '🇺🇸',
    'us': '🇺🇸',
    'usa': '🇺🇸',
    'canada': '🇨🇦',
    'australia': '🇦🇺',
    'china': '🇨🇳',
    'germany': '🇩🇪',
    'hungary': '🇭🇺',
    'turkey': '🇹🇷',
    'russia': '🇷🇺',
    'japan': '🇯🇵',
    'south korea': '🇰🇷',
    'france': '🇫🇷',
    'italy': '🇮🇹',
    'netherlands': '🇳🇱',
    'norway': '🇳🇴',
    'sweden': '🇸🇪',
    'ethiopia': '🇪🇹',
    'egypt': '🇪🇬',
    'south africa': '🇿🇦',
    'kenya': '🇰🇪',
    'nigeria': '🇳🇬',
    'ghana': '🇬🇭',
    'singapore': '🇸🇬',
    'malaysia': '🇲🇾',
    'india': '🇮🇳',
    'thailand': '🇹🇭',
    'vietnam': '🇻🇳',
    'indonesia': '🇮🇩',
    'philippines': '🇵🇭',
    'brazil': '🇧🇷',
    'mexico': '🇲🇽',
    'argentina': '🇦🇷',
    'spain': '🇪🇸',
    'portugal': '🇵🇹',
    'switzerland': '🇨🇭',
    'austria': '🇦🇹',
    'belgium': '🇧🇪',
    'poland': '🇵🇱',
  };

  if (nameToFlag[clean]) {
    return nameToFlag[clean];
  }

  if (flagOrName.length <= 4) {
    return flagOrName;
  }

  return '🌍';
};

export interface TutorProfileCheckUser {
  full_name?: string | null;
  phone?: string | null;
  phone_number?: string | null;
  living_address?: string | null;
  sub_city?: string | null;
  university_name?: string | null;
  cgpa?: string | number | null;
  telegram_username?: string | null;
  telegram_handle?: string | null;
  interested_subjects?: string[] | null;
  hourly_rate?: number | null;
}

export interface TutorProfileCheckApp {
  phone_number?: string | null;
  living_address?: string | null;
  university_name?: string | null;
  cgpa?: string | number | null;
  telegram_username?: string | null;
}

export interface TutorProfileCheckRecord {
  hourly_rate?: number | null;
  subjects?: string[] | null;
}

export const getTutorMissingFields = (
  user?: TutorProfileCheckUser | null,
  tutorApp?: TutorProfileCheckApp | null,
  tutorProfile?: TutorProfileCheckRecord | null,
): string[] => {
  const missing: string[] = [];
  const name = user?.full_name?.trim();
  const phone = (user?.phone_number || user?.phone || tutorApp?.phone_number || '').trim();
  const address = (user?.living_address || user?.sub_city || tutorApp?.living_address || '').trim();
  const uni = (user?.university_name || tutorApp?.university_name || '').trim();
  const cgpaRaw = user?.cgpa ?? tutorApp?.cgpa;
  const cgpa = cgpaRaw !== undefined && cgpaRaw !== null ? String(cgpaRaw).trim() : '';
  const tg = (user?.telegram_username || user?.telegram_handle || tutorApp?.telegram_username || '').trim();
  const rate = Number(tutorProfile?.hourly_rate ?? user?.hourly_rate ?? 0);
  const subjects =
    (Array.isArray(tutorProfile?.subjects) && tutorProfile!.subjects.length > 0
      ? tutorProfile!.subjects
      : Array.isArray(user?.interested_subjects) && user!.interested_subjects.length > 0
        ? user!.interested_subjects
        : []);

  if (!name) missing.push('Full Name');
  if (!phone) missing.push('Phone Number');
  if (!address) missing.push('Residence Address');
  if (!uni) missing.push('University Name');
  if (!cgpa) missing.push('CGPA');
  if (!tg) missing.push('Telegram Username');
  if (!rate || Number.isNaN(rate) || rate <= 0) missing.push('Hourly Rate');
  if (subjects.length === 0) missing.push('Subjects Taught');

  return missing;
};

// ─── TUTOR LISTING FEE & OFFICIAL PAYMENT ACCOUNTS ───────────────────────────
export const TUTOR_LISTING_FEE_ETB = 999;
export const JOB_POST_APPROVAL_FEE_ETB = 999;

export const EAGLE_OFFICIAL_PAYMENT_CHANNELS = {
  telebirr: {
    name: 'Genene',
    accountNumber: '0932508910',
    label: 'Telebirr',
  },
  cbe: {
    bankName: 'Commercial Bank of Ethiopia (CBE)',
    name: 'Genene Tise',
    accountNumber: '1000272681353',
    accountSuffix: '1353',
    label: 'CBE Bank',
  },
  telegram: {
    handle: '@eagle_tutorials_services',
    url: 'https://t.me/eagle_tutorials_services',
  },
} as const;

export const isTutorListingActive = (
  tutor?: { is_verified?: boolean | null; listing_payment_status?: string | null } | null,
): boolean => {
  if (!tutor) return false;
  return tutor.listing_payment_status === 'paid' && Boolean(tutor.is_verified);
};

export type TutorActivationDisplayState =
  | 'active'
  | 'revoked'
  | 'refunded'
  | 'pending'
  | 'failed'
  | 'unpaid';

/**
 * Resolves the authoritative UI state for a tutor's 999 ETB listing.
 * Prevents a paid tutor whose verification was revoked (`listing_payment_status === 'paid'`
 * and `is_verified === false`) from being misclassified as either "Active" or "Unpaid".
 */
export const getTutorActivationDisplayState = (
  tutor?: { is_verified?: boolean | null; listing_payment_status?: string | null } | null,
  latestPayment?: { status?: string | null; verification_status?: string | null } | null,
): TutorActivationDisplayState => {
  if (isTutorListingActive(tutor)) return 'active';
  if (tutor?.listing_payment_status === 'paid' && !tutor?.is_verified) {
    return 'revoked';
  }
  if (
    tutor?.listing_payment_status === 'refunded' ||
    latestPayment?.status === 'refunded' ||
    latestPayment?.verification_status === 'refunded'
  ) {
    return 'refunded';
  }
  if (tutor?.listing_payment_status === 'pending' || latestPayment?.status === 'pending') {
    return 'pending';
  }
  if (
    tutor?.listing_payment_status === 'failed' ||
    latestPayment?.status === 'failed' ||
    latestPayment?.status === 'rejected' ||
    latestPayment?.verification_status === 'rejected'
  ) {
    return 'failed';
  }
  return 'unpaid';
};

// ─── ZERO-COMMISSION BOOKING & LEDGER HELPERS ────────────────────────────────
export const NEW_CLIENT_COMMISSION_RATE = 0;

export type ClientAgreementScope = 'new_client' | 'existing_client';

export interface BookingBreakdown {
  subtotal: number;
  platformFee: number;
  totalAmount: number;
  commissionRate: number;
  clientScope: ClientAgreementScope;
}

/**
 * Computes transparent zero-commission booking pricing.
 * For new clients, platformFee is strictly 0. For existing student-tutor pairs,
 * prior recorded bookings stay untouched and no new fee policy is invented.
 */
export const calculateBookingBreakdown = (
  hourlyRate: number | null | undefined,
  durationHours: number,
  options?: { isExistingClient?: boolean },
): BookingBreakdown => {
  const safeRate = Math.max(0, Number(hourlyRate) || 0);
  const safeDuration = Math.max(0.5, Number(durationHours) || 1);
  const subtotal = Math.round(safeRate * safeDuration);
  const clientScope: ClientAgreementScope = options?.isExistingClient
    ? 'existing_client'
    : 'new_client';

  return {
    subtotal,
    platformFee: 0,
    totalAmount: subtotal,
    commissionRate: NEW_CLIENT_COMMISSION_RATE,
    clientScope,
  };
};

export interface TutorLedgerSummary {
  completedHours: number;
  completedGross: number;
  historicalRecordedFees: number;
  netEarned: number;
  pledgedOrPaidPayouts: number;
  completedPayouts: number;
  availableBalance: number;
}

/**
 * Computes tutor earnings and withdrawable payout balance from actual booking rows
 * and payout rows without applying any hardcoded 15% commission cut.
 * Preserves recorded `platform_fee` on historical bookings while granting 100% on
 * zero-commission bookings (`platform_fee = 0`).
 */
export const calculateTutorLedgerSummary = (
  bookings: Array<{
    status?: string | null;
    duration_hours?: number | null;
    total_amount?: number | null;
    amount?: number | null;
    platform_fee?: number | null;
  }> = [],
  payouts: Array<{
    status?: string | null;
    amount?: number | null;
  }> = [],
): TutorLedgerSummary => {
  let completedHours = 0;
  let completedGross = 0;
  let historicalRecordedFees = 0;

  for (const b of bookings) {
    if (b.status !== 'completed') continue;
    const gross = Math.max(0, Number(b.total_amount ?? b.amount ?? 0));
    const fee = Math.max(0, Number(b.platform_fee ?? 0));
    completedHours += Number(b.duration_hours) || 1;
    completedGross += gross;
    historicalRecordedFees += fee;
  }

  const netEarned = Math.max(0, completedGross - historicalRecordedFees);

  let pledgedOrPaidPayouts = 0;
  let completedPayouts = 0;
  for (const p of payouts) {
    const st = (p.status || '').toLowerCase();
    const amt = Math.max(0, Number(p.amount) || 0);
    if (st === 'pending' || st === 'processing' || st === 'completed' || st === 'paid' || st === 'approved') {
      pledgedOrPaidPayouts += amt;
    }
    if (st === 'completed' || st === 'paid') {
      completedPayouts += amt;
    }
  }

  return {
    completedHours,
    completedGross,
    historicalRecordedFees,
    netEarned,
    pledgedOrPaidPayouts,
    completedPayouts,
    availableBalance: Math.max(0, netEarned - pledgedOrPaidPayouts),
  };
};

export const TUTOR_JOB_PUBLIC_BASE_URL = 'https://web.eaglespathway.com/jobs';

export const getTutorJobShareUrl = (jobId: string): string => {
  const cleanId = (jobId || '').trim();
  return cleanId ? `${TUTOR_JOB_PUBLIC_BASE_URL}/${encodeURIComponent(cleanId)}` : TUTOR_JOB_PUBLIC_BASE_URL;
};

/**
 * Safely formats a tutor job `start_time` value without crashing or emitting `undefined`
 * on Ethiopian local time strings like `"11 LT"` or `"4:00 PM (10:00 LT)"`.
 * Legacy bare `HH:MM` (UTC) strings are converted to East Africa Time (UTC+3).
 */
export const formatJobStartTime = (timeStr?: string | null): string => {
  const trimmed = (timeStr || '').trim();
  if (!trimmed) return 'Flexible';

  const bare24hMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (bare24hMatch) {
    const hNum = parseInt(bare24hMatch[1], 10);
    const mins = bare24hMatch[2];
    if (!Number.isNaN(hNum) && hNum >= 0 && hNum <= 23) {
      const eatH = (hNum + 3) % 24;
      const period = eatH >= 12 ? 'PM' : 'AM';
      const displayH = eatH % 12 || 12;
      return `${displayH}:${mins} ${period} EAT`;
    }
  }

  return trimmed;
};

// ─── COMPANY HELPERS & CONSTANTS ─────────────────────────────────────────────
export const COMPANY_LISTING_FEE_ETB = 999;

export const COMPANY_ORGANIZATION_TYPE_LABELS: Record<string, string> = {
  tutoring_center: 'Tutoring Center',
  education_agency: 'Education Agency',
  school_academy: 'School / Academy',
  exam_prep: 'Exam Prep Center',
  other: 'Educational Organization',
};

export interface CompanyMissingFieldInput {
  company_name?: string | null;
  organization_type?: string | null;
  representative_name?: string | null;
  contact_phone?: string | null;
  contact_email?: string | null;
  city_location?: string | null;
  overview?: string | null;
}

/**
 * Validates strictly the mandatory Company onboarding fields.
 * Optional fields (representative_title, telegram_username, telegram_channel_url,
 * TIN, business license, logo) never block registration or verification.
 */
export const getCompanyMissingFields = (company?: CompanyMissingFieldInput | null): string[] => {
  const missing: string[] = [];
  if (!company?.company_name?.trim()) missing.push('Company / Organization Name');
  if (!company?.organization_type?.trim()) missing.push('Organization Type');
  if (!company?.representative_name?.trim()) missing.push('Representative Name');
  if (!company?.contact_phone?.trim()) missing.push('Official Phone');
  if (!company?.contact_email?.trim()) missing.push('Official Email');
  if (!company?.city_location?.trim()) missing.push('City / Location');
  if (!company?.overview?.trim()) missing.push('Organization Overview');
  return missing;
};

export const isCompanyActive = (
  company?: {
    is_verified?: boolean | null;
    verification_status?: string | null;
    listing_payment_status?: string | null;
  } | null,
  user?: { is_suspended?: boolean | null; is_archived?: boolean | null } | null,
): boolean => {
  if (!company) return false;
  if (user?.is_suspended || user?.is_archived) return false;
  return (
    company.listing_payment_status === 'paid' &&
    company.verification_status === 'approved' &&
    Boolean(company.is_verified)
  );
};

export type CompanyActivationDisplayState =
  | 'active'
  | 'suspended'
  | 'rejected'
  | 'refunded'
  | 'awaiting_profile_verification'
  | 'awaiting_payment'
  | 'payment_pending'
  | 'payment_failed'
  | 'pending_both';

export const getCompanyActivationDisplayState = (
  company?: {
    is_verified?: boolean | null;
    verification_status?: string | null;
    listing_payment_status?: string | null;
  } | null,
  latestPayment?: { status?: string | null; verification_status?: string | null } | null,
): CompanyActivationDisplayState => {
  if (!company) return 'pending_both';
  if (company.verification_status === 'suspended') return 'suspended';
  if (company.verification_status === 'rejected') return 'rejected';

  const isPaid = company.listing_payment_status === 'paid';
  const isRefunded =
    company.listing_payment_status === 'refunded' ||
    latestPayment?.status === 'refunded' ||
    latestPayment?.verification_status === 'refunded';

  if (isRefunded && !isPaid) return 'refunded';

  const isProfileApproved = company.verification_status === 'approved' && Boolean(company.is_verified);

  if (isPaid && isProfileApproved) return 'active';
  if (isPaid && !isProfileApproved) return 'awaiting_profile_verification';

  if (company.listing_payment_status === 'failed' || latestPayment?.status === 'rejected') {
    return 'payment_failed';
  }
  if (company.listing_payment_status === 'pending' || latestPayment?.status === 'pending') {
    return 'payment_pending';
  }
  if (isProfileApproved && !isPaid) return 'awaiting_payment';

  return 'pending_both';
};

export interface CompanyActivationMeta {
  state: CompanyActivationDisplayState;
  label: string;
  description: string;
}

const COMPANY_ACTIVATION_COPY: Record<CompanyActivationDisplayState, { label: string; description: string }> = {
  active: {
    label: 'Active & Verified Partner',
    description: 'Both your 999 ETB fee and Admin organization verification are approved.',
  },
  suspended: {
    label: 'Account Suspended',
    description: 'Your company access is currently suspended by administration.',
  },
  rejected: {
    label: 'Verification Declined',
    description: 'Update your company profile details and save to re-submit for Admin review.',
  },
  refunded: {
    label: 'Fee Refunded (Inactive)',
    description: 'Your listing fee was refunded. Pay 999 ETB via Telebirr/CBE and message @eagle_tutorials_services to re-activate.',
  },
  awaiting_profile_verification: {
    label: '999 ETB Paid · Awaiting Admin Review',
    description: 'Finance approved your 999 ETB payment. Admin is reviewing your organization profile.',
  },
  awaiting_payment: {
    label: 'Profile Verified · 999 ETB Fee Required',
    description: 'Admin verified your profile. Pay 999 ETB via Telebirr (0932508910) or CBE (1000272681353) and send screenshot to @eagle_tutorials_services.',
  },
  payment_pending: {
    label: 'Receipt Under Finance Review',
    description: 'Finance is verifying your 999 ETB payment alongside Admin profile review.',
  },
  payment_failed: {
    label: 'Payment Not Verified',
    description: 'Please send a clear 999 ETB Telebirr/CBE transfer screenshot to @eagle_tutorials_services on Telegram.',
  },
  pending_both: {
    label: 'Pending Verification & Fee',
    description: 'Complete your organization profile and send your 999 ETB transfer screenshot to @eagle_tutorials_services on Telegram.',
  },
};

export const getCompanyActivationMeta = (
  company?: {
    is_verified?: boolean | null;
    verification_status?: string | null;
    listing_payment_status?: string | null;
  } | null,
  latestPayment?: { status?: string | null; verification_status?: string | null } | null,
): CompanyActivationMeta => {
  const state = getCompanyActivationDisplayState(company, latestPayment);
  return { state, ...COMPANY_ACTIVATION_COPY[state] };
};

export interface ApplicationStatusMeta {
  status: 'pending' | 'contacted' | 'hired' | 'rejected';
  label: string;
  shortLabel: string;
  tone: 'amber' | 'blue' | 'emerald' | 'rose';
  description: string;
}

export const getApplicationStatusMeta = (
  status?: string | null
): ApplicationStatusMeta => {
  const normalized = (status || 'pending').toLowerCase();
  switch (normalized) {
    case 'contacted':
    case 'shortlisted':
      return {
        status: 'contacted',
        label: 'Shortlisted · In Discussion',
        shortLabel: 'Shortlisted',
        tone: 'blue',
        description: 'Shortlisted to chat directly and confirm fit & schedule before hiring.',
      };
    case 'hired':
      return {
        status: 'hired',
        label: 'Hired',
        shortLabel: 'Hired',
        tone: 'emerald',
        description: 'Selected and hired for this tutoring opportunity.',
      };
    case 'rejected':
      return {
        status: 'rejected',
        label: 'Not Selected',
        shortLabel: 'Declined',
        tone: 'rose',
        description: 'Another candidate was selected or the application was declined.',
      };
    default:
      return {
        status: 'pending',
        label: 'New Application',
        shortLabel: 'Pending',
        tone: 'amber',
        description: 'Awaiting review by the job poster or administrator.',
      };
  }
};



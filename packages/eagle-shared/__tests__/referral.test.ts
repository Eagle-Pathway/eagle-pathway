import { describe, it, expect } from 'vitest';
import {
  DEFAULT_REFERRAL_REWARD_ETB,
  DEFAULT_MIN_WITHDRAWAL_ETB,
  DEFAULT_QUALIFYING_PAYMENT_ETB,
  REFERRAL_PUBLIC_WEB_BASE_URL,
  REFERRAL_MILESTONES,
  normalizeReferralCode,
  extractReferralCodeFromInput,
  buildReferralShareUrl,
  buildReferralInviteMessage,
  buildTelegramShareUrl,
  buildWhatsAppShareUrl,
  getReferralMilestoneProgress,
  getReferralBadgeLabel,
  getReferralStatusMeta,
  getReferralPayoutStatusMeta,
  validateTelebirrPayoutInput,
  generateQrMatrix,
  renderQrSvgString,
  type NotificationType,
  type ReferralStatus,
  type ReferralPayoutStatus,
  type ReferralProgramSettings,
  type ReferralDashboardData,
  type ReferralLeaderboardData,
  type ReferralAuditLogItem,
} from '../src/index';

// ─── FULL ISO/IEC 18004 QR ROUND-TRIP VERIFIER FOR TESTS ─────────────────────

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_EXP[i + 255] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
})();

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function evalPoly(poly: number[], x: number): number {
  let res = 0;
  for (const coeff of poly) {
    res = gfMul(res, x) ^ coeff;
  }
  return res;
}

function decodeAndVerifyQrMatrix(matrix: boolean[][]): {
  version: number;
  eccLevel: 'L' | 'M';
  mask: number;
  text: string;
} {
  const size = matrix.length;
  expect(size).toBeGreaterThanOrEqual(21);
  expect((size - 17) % 4).toBe(0);
  for (const row of matrix) {
    expect(row.length).toBe(size);
  }
  const version = (size - 17) / 4;

  // 1. Verify all 3 finder patterns (7x7) and 1-module white separators
  const checkFinder = (topR: number, leftC: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = leftC + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        if (dr === -1 || dr === 7 || dc === -1 || dc === 7) {
          expect(matrix[r][c]).toBe(false);
        } else {
          const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const isInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          expect(matrix[r][c]).toBe(isBorder || isInner);
        }
      }
    }
  };
  checkFinder(0, 0);
  checkFinder(0, size - 7);
  checkFinder(size - 7, 0);

  // 2. Verify timing patterns
  for (let i = 8; i <= size - 9; i++) {
    expect(matrix[6][i]).toBe(i % 2 === 0);
    expect(matrix[i][6]).toBe(i % 2 === 0);
  }

  // 3. Verify dark module
  expect(matrix[size - 8][8]).toBe(true);

  // 4. Verify alignment pattern for versions 2..6
  if (version >= 2) {
    const center = size - 7;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        expect(matrix[center + dr][center + dc]).toBe(dist === 2 || dist === 0);
      }
    }
  }

  // 5. Read and verify both Format Information copies
  let fmt1 = 0;
  for (let c = 0; c <= 5; c++) fmt1 = (fmt1 << 1) | (matrix[8][c] ? 1 : 0);
  fmt1 = (fmt1 << 1) | (matrix[8][7] ? 1 : 0);
  fmt1 = (fmt1 << 1) | (matrix[8][8] ? 1 : 0);
  fmt1 = (fmt1 << 1) | (matrix[7][8] ? 1 : 0);
  for (let r = 5; r >= 0; r--) fmt1 = (fmt1 << 1) | (matrix[r][8] ? 1 : 0);

  let fmt2 = 0;
  for (let r = size - 1; r >= size - 7; r--) fmt2 = (fmt2 << 1) | (matrix[r][8] ? 1 : 0);
  for (let c = size - 8; c < size; c++) fmt2 = (fmt2 << 1) | (matrix[8][c] ? 1 : 0);

  expect(fmt1).toBe(fmt2);

  const unmaskedFmt = fmt1 ^ 0x5412;
  // Verify BCH(15, 5) remainder is 0
  let rem = unmaskedFmt;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  expect(rem).toBe(0);

  const data5 = unmaskedFmt >> 10;
  const eccBits = data5 >> 3;
  const mask = data5 & 0b111;
  expect([0b00, 0b01]).toContain(eccBits);
  const eccLevel: 'L' | 'M' = eccBits === 0b01 ? 'L' : 'M';

  // 6. Build function-module map and read zig-zag unmasked bits
  const isFn: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) isFn[r][c] = true;
  }
  for (let r = 0; r < 9; r++) {
    for (let c = size - 8; c < size; c++) isFn[r][c] = true;
  }
  for (let r = size - 8; r < size; r++) {
    for (let c = 0; c < 9; c++) isFn[r][c] = true;
  }
  for (let i = 8; i <= size - 9; i++) {
    isFn[6][i] = true;
    isFn[i][6] = true;
  }
  if (version >= 2) {
    const center = size - 7;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        isFn[center + dr][center + dc] = true;
      }
    }
  }

  const shouldInvert = (r: number, c: number): boolean => {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  };

  const bits: number[] = [];
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol--;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let offset = 0; offset < 2; offset++) {
        const c = rightCol - offset;
        if (!isFn[r][c]) {
          const val = shouldInvert(r, c) ? !matrix[r][c] : matrix[r][c];
          bits.push(val ? 1 : 0);
        }
      }
    }
    upward = !upward;
  }

  const blockTable: Record<string, { numBlocks: number; dataPerBlock: number; ecPerBlock: number }> = {
    '1-M': { numBlocks: 1, dataPerBlock: 16, ecPerBlock: 10 },
    '2-M': { numBlocks: 1, dataPerBlock: 28, ecPerBlock: 16 },
    '3-M': { numBlocks: 1, dataPerBlock: 44, ecPerBlock: 26 },
    '4-M': { numBlocks: 2, dataPerBlock: 32, ecPerBlock: 18 },
    '5-M': { numBlocks: 2, dataPerBlock: 43, ecPerBlock: 24 },
    '6-M': { numBlocks: 4, dataPerBlock: 27, ecPerBlock: 16 },
    '1-L': { numBlocks: 1, dataPerBlock: 19, ecPerBlock: 7 },
    '2-L': { numBlocks: 1, dataPerBlock: 34, ecPerBlock: 10 },
    '3-L': { numBlocks: 1, dataPerBlock: 55, ecPerBlock: 15 },
    '4-L': { numBlocks: 1, dataPerBlock: 80, ecPerBlock: 20 },
    '5-L': { numBlocks: 1, dataPerBlock: 108, ecPerBlock: 26 },
    '6-L': { numBlocks: 2, dataPerBlock: 68, ecPerBlock: 18 },
  };
  const cfg = blockTable[`${version}-${eccLevel}`];
  expect(cfg).toBeDefined();

  const totalCodewords = cfg.numBlocks * (cfg.dataPerBlock + cfg.ecPerBlock);
  const codewords: number[] = [];
  for (let i = 0; i < totalCodewords; i++) {
    let cw = 0;
    for (let b = 0; b < 8; b++) {
      cw = (cw << 1) | bits[i * 8 + b];
    }
    codewords.push(cw);
  }

  // De-interleave blocks and verify Reed-Solomon syndromes === 0 for every block
  const totalDataCw = cfg.numBlocks * cfg.dataPerBlock;
  const dataBlocks: number[][] = Array.from({ length: cfg.numBlocks }, () => []);
  const ecBlocks: number[][] = Array.from({ length: cfg.numBlocks }, () => []);

  for (let i = 0; i < totalDataCw; i++) {
    dataBlocks[i % cfg.numBlocks].push(codewords[i]);
  }
  for (let i = 0; i < cfg.numBlocks * cfg.ecPerBlock; i++) {
    ecBlocks[i % cfg.numBlocks].push(codewords[totalDataCw + i]);
  }

  for (let b = 0; b < cfg.numBlocks; b++) {
    const fullBlock = [...dataBlocks[b], ...ecBlocks[b]];
    for (let rootIdx = 0; rootIdx < cfg.ecPerBlock; rootIdx++) {
      expect(evalPoly(fullBlock, GF_EXP[rootIdx])).toBe(0);
    }
  }

  // Decode Byte-mode payload
  const dataStream: number[] = [];
  for (const b of dataBlocks) {
    for (const cw of b) {
      for (let bit = 7; bit >= 0; bit--) dataStream.push((cw >> bit) & 1);
    }
  }
  const readInt = (offset: number, len: number): number => {
    let v = 0;
    for (let i = 0; i < len; i++) v = (v << 1) | dataStream[offset + i];
    return v;
  };
  const mode = readInt(0, 4);
  expect(mode).toBe(0b0100); // Byte mode
  const charCount = readInt(4, 8);
  const rawBytes = new Uint8Array(charCount);
  for (let i = 0; i < charCount; i++) {
    rawBytes[i] = readInt(12 + i * 8, 8);
  }

  return {
    version,
    eccLevel,
    mask,
    text: new TextDecoder().decode(rawBytes),
  };
}

// ─── TESTS ───────────────────────────────────────────────────────────────────

describe('Referral constants & contracts', () => {
  it('exposes canonical ETB defaults, public web URL, and milestones', () => {
    expect(DEFAULT_REFERRAL_REWARD_ETB).toBe(100);
    expect(DEFAULT_MIN_WITHDRAWAL_ETB).toBe(100);
    expect(DEFAULT_QUALIFYING_PAYMENT_ETB).toBe(999);
    expect(REFERRAL_PUBLIC_WEB_BASE_URL).toBe('https://web.eaglespathway.com');
    expect(REFERRAL_MILESTONES).toEqual([
      { count: 5, label: 'Starter Ambassador', total_etb: 500 },
      { count: 10, label: 'Growth Partner', total_etb: 1000 },
      { count: 25, label: 'Senior Catalyst', total_etb: 2500 },
      { count: 50, label: 'Eagle Legend', total_etb: 5000 },
    ]);
  });

  it('includes referral notification types and strongly typed dashboard contracts', () => {
    const types: NotificationType[] = [
      'referral_signup',
      'referral_reward_earned',
      'referral_reward_approved',
      'referral_reward_reversed',
      'referral_payout_updated',
    ];
    expect(types).toHaveLength(5);

    const program: ReferralProgramSettings = {
      default_reward_etb: 100,
      min_withdrawal_etb: 100,
      min_qualifying_payment_etb: 999,
      qualify_tutor_listing: true,
      qualify_company_listing: true,
      qualify_parent_job_post: true,
      require_profile_approval_for_tutor: true,
      require_profile_approval_for_company: true,
      require_admin_reward_approval: true,
      payout_method: 'telebirr',
      is_active: true,
      milestones: REFERRAL_MILESTONES,
      updated_at: null,
    };

    const dashboard: ReferralDashboardData = {
      referral_code: 'EAGLE1',
      share_url: 'https://web.eaglespathway.com/register?ref=EAGLE1',
      program,
      stats: {
        clicks: 12,
        registrations: 4,
        qualified_conversions: 2,
        pending_rewards_count: 1,
        approved_rewards_count: 1,
        paid_rewards_count: 0,
        pending_etb: 100,
        available_balance_etb: 100,
        approved_total_etb: 100,
        paid_etb: 0,
        total_earned_etb: 200,
        pending_payout_etb: 0,
      },
      recent_activity: [],
      payout_requests: [],
    };
    const leaderboard: ReferralLeaderboardData = { period: 'weekly', entries: [] };
    const audit: ReferralAuditLogItem = {
      id: 'log-1',
      entity_type: 'reward',
      entity_id: 'rew-1',
      action: 'approved',
      created_at: '2026-01-01T00:00:00Z',
    };

    expect(dashboard.program.payout_method).toBe('telebirr');
    expect(leaderboard.period).toBe('weekly');
    expect(audit.entity_type).toBe('reward');
  });
});

describe('Referral code normalization & extraction', () => {
  it('normalizes valid 4-16 alphanumeric codes and rejects invalid inputs', () => {
    expect(normalizeReferralCode('abc123')).toBe('ABC123');
    expect(normalizeReferralCode('  eagle99  ')).toBe('EAGLE99');
    expect(normalizeReferralCode('ABCD')).toBe('ABCD');
    expect(normalizeReferralCode('A1B2C3D4E5F6G7H8')).toBe('A1B2C3D4E5F6G7H8');

    expect(normalizeReferralCode(null)).toBeNull();
    expect(normalizeReferralCode(undefined)).toBeNull();
    expect(normalizeReferralCode('')).toBeNull();
    expect(normalizeReferralCode('   ')).toBeNull();
    expect(normalizeReferralCode('ABC')).toBeNull();
    expect(normalizeReferralCode('A1B2C3D4E5F6G7H8I')).toBeNull();
    expect(normalizeReferralCode('ABC-123')).toBeNull();
    expect(normalizeReferralCode('ABC 123')).toBeNull();
  });

  it('extracts codes from raw strings, URLs, query parameters, and hash fragments', () => {
    expect(extractReferralCodeFromInput('abc123')).toBe('ABC123');
    expect(extractReferralCodeFromInput('https://web.eaglespathway.com/register?ref=eagle77')).toBe('EAGLE77');
    expect(extractReferralCodeFromInput('https://web.eaglespathway.com/register?utm_source=tg&referral_code=Tutor2026')).toBe('TUTOR2026');
    expect(extractReferralCodeFromInput('web.eaglespathway.com/register?ref=abebe1')).toBe('ABEBE1');
    expect(extractReferralCodeFromInput('?ref=selam88')).toBe('SELAM88');
    expect(extractReferralCodeFromInput('ref=selam88')).toBe('SELAM88');
    expect(extractReferralCodeFromInput('https://web.eaglespathway.com/register#ref=hash99')).toBe('HASH99');

    expect(extractReferralCodeFromInput(null)).toBeNull();
    expect(extractReferralCodeFromInput('')).toBeNull();
    expect(extractReferralCodeFromInput('https://web.eaglespathway.com/register?ref=ab')).toBeNull();
    expect(extractReferralCodeFromInput('https://web.eaglespathway.com/register')).toBeNull();
  });
});

describe('Referral share URLs & messaging', () => {
  it('builds canonical share URLs and supports custom baseUrl', () => {
    expect(buildReferralShareUrl('eagle1')).toBe('https://web.eaglespathway.com/register?ref=EAGLE1');
    expect(buildReferralShareUrl('  abebe22  ', 'https://staging.eaglespathway.com/')).toBe(
      'https://staging.eaglespathway.com/register?ref=ABEBE22',
    );
    expect(buildReferralShareUrl('')).toBe('https://web.eaglespathway.com/register');
  });

  it('builds concise bilingual invite messages without invented guarantees or scores', () => {
    const msg = buildReferralInviteMessage('EAGLE1');
    expect(msg).toContain('EAGLE1');
    expect(msg).toContain('https://web.eaglespathway.com/register?ref=EAGLE1');
    expect(msg).toContain('Eagle Pathway');
    expect(msg.toLowerCase()).not.toContain('guarantee');

    const customMsg = buildReferralInviteMessage('eagle1', 'https://custom.example/r/EAGLE1');
    expect(customMsg).toContain('https://custom.example/r/EAGLE1');
  });

  it('builds Telegram and WhatsApp share URLs cleanly', () => {
    const url = 'https://web.eaglespathway.com/register?ref=EAGLE1';
    const text = 'Join Eagle Pathway with code EAGLE1';

    const tg = buildTelegramShareUrl(url, text);
    expect(tg).toBe(
      `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
    );

    const wa1 = buildWhatsAppShareUrl(url, text);
    expect(wa1).toBe(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`);

    const msgWithUrl = buildReferralInviteMessage('EAGLE1', url);
    const wa2 = buildWhatsAppShareUrl(url, msgWithUrl);
    expect(decodeURIComponent(wa2.split('text=')[1])).toBe(msgWithUrl);
  });
});

describe('Referral milestones & badges', () => {
  it('computes milestone progress across all tiers', () => {
    expect(getReferralMilestoneProgress(0)).toEqual({
      currentMilestone: null,
      nextMilestone: { count: 5, label: 'Starter Ambassador', total_etb: 500 },
      unlockedMilestones: [],
      progressPct: 0,
      remainingToNext: 5,
    });

    expect(getReferralMilestoneProgress(3)).toEqual({
      currentMilestone: null,
      nextMilestone: { count: 5, label: 'Starter Ambassador', total_etb: 500 },
      unlockedMilestones: [],
      progressPct: 60,
      remainingToNext: 2,
    });

    expect(getReferralMilestoneProgress(5)).toEqual({
      currentMilestone: { count: 5, label: 'Starter Ambassador', total_etb: 500 },
      nextMilestone: { count: 10, label: 'Growth Partner', total_etb: 1000 },
      unlockedMilestones: [{ count: 5, label: 'Starter Ambassador', total_etb: 500 }],
      progressPct: 50,
      remainingToNext: 5,
    });

    expect(getReferralMilestoneProgress(50)).toEqual({
      currentMilestone: { count: 50, label: 'Eagle Legend', total_etb: 5000 },
      nextMilestone: null,
      unlockedMilestones: REFERRAL_MILESTONES,
      progressPct: 100,
      remainingToNext: 0,
    });

    expect(getReferralMilestoneProgress(-4).progressPct).toBe(0);
    expect(getReferralMilestoneProgress(120).progressPct).toBe(100);
    expect(getReferralMilestoneProgress(10, []).nextMilestone).toBeNull();
  });

  it('returns the appropriate badge label for conversion counts', () => {
    expect(getReferralBadgeLabel(0)).toBe('Eagle Referrer');
    expect(getReferralBadgeLabel(4)).toBe('Eagle Referrer');
    expect(getReferralBadgeLabel(5)).toBe('Starter Ambassador');
    expect(getReferralBadgeLabel(14)).toBe('Growth Partner');
    expect(getReferralBadgeLabel(25)).toBe('Senior Catalyst');
    expect(getReferralBadgeLabel(60)).toBe('Eagle Legend');
  });
});

describe('Referral status & payout status metadata', () => {
  it('returns label, tone, hex, and bgHex for all referral statuses', () => {
    const statuses: ReferralStatus[] = [
      'registered',
      'qualified',
      'reward_pending',
      'reward_approved',
      'reward_paid',
      'rejected',
      'reversed',
    ];
    for (const status of statuses) {
      const meta = getReferralStatusMeta(status);
      expect(meta.status).toBe(status);
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.hex).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(meta.bgHex).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(meta.description.length).toBeGreaterThan(0);
    }
    expect(getReferralStatusMeta(null).status).toBe('registered');
    expect(getReferralStatusMeta('unknown').status).toBe('registered');
  });

  it('returns label, tone, hex, and bgHex for all payout statuses', () => {
    const statuses: ReferralPayoutStatus[] = ['pending', 'approved', 'rejected', 'paid'];
    for (const status of statuses) {
      const meta = getReferralPayoutStatusMeta(status);
      expect(meta.status).toBe(status);
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.hex).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(meta.bgHex).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
    expect(getReferralPayoutStatusMeta(undefined).status).toBe('pending');
  });
});

describe('validateTelebirrPayoutInput', () => {
  it('accepts valid Ethiopian Telebirr inputs and normalizes phone number', () => {
    expect(validateTelebirrPayoutInput(200, 500, 100, '+251911223344', 'Abebe Kebede')).toEqual({
      valid: true,
      normalizedPhone: '0911223344',
    });
    expect(validateTelebirrPayoutInput(100, 100, 100, '711223344', 'Sara Tadesse')).toEqual({
      valid: true,
      normalizedPhone: '0711223344',
    });
    expect(validateTelebirrPayoutInput(150, 300, 100, '0932 508 910', 'Dawit Bekele')).toEqual({
      valid: true,
      normalizedPhone: '0932508910',
    });
  });

  it('rejects invalid amounts, insufficient balance, invalid phones, and empty names', () => {
    expect(validateTelebirrPayoutInput(0, 500, 100, '0911223344', 'Abebe').valid).toBe(false);
    expect(validateTelebirrPayoutInput(NaN, 500, 100, '0911223344', 'Abebe').valid).toBe(false);
    expect(validateTelebirrPayoutInput(50, 500, 100, '0911223344', 'Abebe')).toEqual({
      valid: false,
      error: 'Minimum Telebirr withdrawal amount is 100 ETB.',
    });
    expect(validateTelebirrPayoutInput(600, 500, 100, '0911223344', 'Abebe')).toEqual({
      valid: false,
      error: 'Requested amount exceeds your available balance of 500 ETB.',
    });
    expect(validateTelebirrPayoutInput(200, 500, 100, '12345', 'Abebe').valid).toBe(false);
    expect(validateTelebirrPayoutInput(200, 500, 100, '0911223344', ' ').valid).toBe(false);
  });
});

describe('Zero-dependency ISO/IEC 18004 QR Code matrix generator', () => {
  it('generates valid, scannable QR matrices across Versions 1..6 and decodes exact payloads', () => {
    const cases = [
      { text: '', expectedSize: 21, expectedEcc: 'M' as const },
      { text: 'EAGLE1', expectedSize: 21, expectedEcc: 'M' as const },
      { text: 'https://eaglespathway.com', expectedSize: 25, expectedEcc: 'M' as const },
      { text: 'https://web.eaglespathway.com/register?ref=EAGLE1', expectedSize: 33, expectedEcc: 'M' as const },
      { text: 'https://web.eaglespathway.com/register?ref=EAGLE2026AMBASSADOR', expectedSize: 33, expectedEcc: 'M' as const },
      { text: 'A'.repeat(84), expectedSize: 37, expectedEcc: 'M' as const },
      { text: 'B'.repeat(106), expectedSize: 41, expectedEcc: 'M' as const },
      { text: 'C'.repeat(120), expectedSize: 41, expectedEcc: 'L' as const },
      { text: 'ሰላም Eagle Pathway! ref=EAGLE1', expectedSize: 29, expectedEcc: 'M' as const },
    ];

    for (const c of cases) {
      const matrix = generateQrMatrix(c.text);
      expect(matrix.length).toBe(c.expectedSize);
      const decoded = decodeAndVerifyQrMatrix(matrix);
      expect(decoded.eccLevel).toBe(c.expectedEcc);
      expect(decoded.text).toBe(c.text);
    }
  });

  it('supports explicit ECC Level L and rejects payloads beyond Version 6 capacity', () => {
    const matrixL = generateQrMatrix('https://web.eaglespathway.com/register?ref=EAGLE1', {
      eccLevel: 'L',
    });
    expect(matrixL.length).toBe(29); // 48 bytes fits in V3-L (max 53 bytes)
    const decoded = decodeAndVerifyQrMatrix(matrixL);
    expect(decoded.eccLevel).toBe('L');
    expect(decoded.text).toBe('https://web.eaglespathway.com/register?ref=EAGLE1');

    expect(() => generateQrMatrix('X'.repeat(135))).toThrow();
    expect(() => generateQrMatrix('X'.repeat(107), { eccLevel: 'M' })).toThrow();
  });

  it('renders a valid crisp SVG string from generateQrMatrix', () => {
    const url = buildReferralShareUrl('EAGLE99');
    const svg = renderQrSvgString(url, 240);
    expect(svg).toContain('<svg ');
    expect(svg).toContain('width="240"');
    expect(svg).toContain('height="240"');
    expect(svg).toContain('viewBox="0 0 41 41"'); // 33 + 2*4 quiet zone
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain('<path d="M');
  });
});

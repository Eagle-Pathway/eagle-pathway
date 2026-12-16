import { describe, it, expect, vi } from 'vitest';

vi.mock('./supabase', () => ({
  supabase: {
    from: vi.fn(),
    rpc: vi.fn(),
    storage: { from: vi.fn() },
    functions: { invoke: vi.fn() },
  },
}));

vi.mock('expo-file-system/legacy', () => ({
  readAsStringAsync: vi.fn(),
}));

vi.mock('base64-arraybuffer', () => ({
  decode: vi.fn(),
}));

import { normalizeTelegramHandle, validateCompanyPositionsCount } from './company';

describe('companyService helpers', () => {
  it('strips leading @ from telegram handles cleanly', () => {
    expect(normalizeTelegramHandle('@horizon_agency')).toBe('horizon_agency');
    expect(normalizeTelegramHandle('  @@eagle_team  ')).toBe('eagle_team');
    expect(normalizeTelegramHandle('   ')).toBeNull();
  });

  it('enforces positions_count >= hired_count when editing vacancies', () => {
    expect(validateCompanyPositionsCount(3, 2)).toBe(3);
    expect(validateCompanyPositionsCount(2, 2)).toBe(2);
    expect(() => validateCompanyPositionsCount(1, 2)).toThrow(
      'Positions count cannot be lower than the 2 already hired tutor(s).'
    );
  });
});

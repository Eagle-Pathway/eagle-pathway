import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockFrom, mockInsert, mockSelect, mockSingle } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockInsert: vi.fn(),
  mockSelect: vi.fn(),
  mockSingle: vi.fn(),
}));

vi.mock('./supabase', () => ({
  supabase: {
    from: mockFrom,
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

import { companyService, normalizeTelegramHandle, validateCompanyPositionsCount } from './company';
import type { Company } from '@eagle-pathway/shared';

const MOCK_COMPANY = {
  id: 'comp-1',
  user_id: 'user-1',
  company_name: 'Horizon Test Academy',
  can_direct_publish: false,
} as Company;

describe('companyService helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSingle.mockResolvedValue({ data: { id: 'job-1', status: 'submitted' }, error: null });
    mockSelect.mockReturnValue({ single: mockSingle });
    mockInsert.mockReturnValue({ select: mockSelect });
    mockFrom.mockReturnValue({ insert: mockInsert });
  });

  it('strips leading @ from telegram handles cleanly', () => {
    expect(normalizeTelegramHandle('@horizon_agency')).toBe('horizon_agency');
    expect(normalizeTelegramHandle('  @@eagle_team  ')).toBe('eagle_team');
    expect(normalizeTelegramHandle('   ')).toBeNull();
  });

  it('enforces positions_count >= hired_count and <= 50 when creating/editing vacancies', () => {
    expect(validateCompanyPositionsCount(3, 2)).toBe(3);
    expect(validateCompanyPositionsCount(2, 2)).toBe(2);
    expect(() => validateCompanyPositionsCount(1, 2)).toThrow(
      'Positions count cannot be lower than the 2 already hired tutor(s).'
    );
    expect(() => validateCompanyPositionsCount(51, 0)).toThrow(
      'Positions count cannot exceed 50 per vacancy.'
    );
  });

  it('includes gender_preference default "both" and validates deadline on saveVacancy', async () => {
    const res = await companyService.saveVacancy('user-1', MOCK_COMPANY, {
      vacancy_title: 'Maths Tutor',
      employment_type: 'part_time',
      positions_count: 5,
      place: 'Bole, Addis Ababa',
      grade: 'Grades 9-12',
      mode: 'Hybrid',
      subjects: ['All Subjects'],
      session_hours: 2,
      days_per_week: 3,
      start_time: '4:00 PM',
      hourly_rate: 500,
    });

    expect(res).toEqual({ id: 'job-1', status: 'submitted', isEdit: false });
    expect(mockFrom).toHaveBeenCalledWith('tutor_job_posts');
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        poster_type: 'company',
        company_id: 'comp-1',
        posted_by: 'user-1',
        gender_preference: 'both',
        positions_count: 5,
        status: 'submitted',
      })
    );

    await expect(
      companyService.saveVacancy('user-1', MOCK_COMPANY, {
        vacancy_title: 'Maths Tutor',
        employment_type: 'part_time',
        positions_count: 1,
        place: 'Bole',
        grade: 'Grades 9-12',
        mode: 'Hybrid',
        subjects: ['Mathematics'],
        session_hours: 2,
        days_per_week: 3,
        start_time: '4:00 PM',
        hourly_rate: 500,
        application_deadline: '2026-02-30',
      })
    ).rejects.toThrow('valid calendar date');

    await expect(
      companyService.saveVacancy('user-1', MOCK_COMPANY, {
        vacancy_title: 'Maths Tutor',
        employment_type: 'part_time',
        positions_count: 1,
        place: 'Bole',
        grade: 'Grades 9-12',
        mode: 'Hybrid',
        subjects: ['Mathematics'],
        session_hours: 2,
        days_per_week: 8,
        start_time: '4:00 PM',
        hourly_rate: 500,
      })
    ).rejects.toThrow('Days per week must be a whole number between 1 and 7.');
  });
});

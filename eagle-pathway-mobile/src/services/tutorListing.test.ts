import { describe, it, expect, beforeEach, vi } from 'vitest';

const { mockSupabase, mockReadAsString } = vi.hoisted(() => ({
  mockSupabase: {
    from: vi.fn(),
    storage: { from: vi.fn() },
    functions: { invoke: vi.fn() },
  },
  mockReadAsString: vi.fn(),
}));

vi.mock('./supabase', () => ({ supabase: mockSupabase }));
vi.mock('expo-file-system/legacy', () => ({ readAsStringAsync: mockReadAsString }));
vi.mock('base64-arraybuffer', () => ({ decode: (s: string) => `decoded:${s}` }));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));

import { paymentsService } from './payments';
import { tutorJobsService } from './tutorJobs';

const COMPLETE_USER = {
  id: 'tutor-user-1',
  full_name: 'Abebe Kebede',
  phone: '+251911223344',
  living_address: 'Bole, Addis Ababa',
  university_name: 'Addis Ababa University',
  cgpa: '3.85',
  telegram_username: 'abebek',
  role: 'tutor',
};

const COMPLETE_TUTOR_PROFILE = {
  hourly_rate: 500,
  subjects: ['Mathematics', 'Physics'],
};

describe('Tutor Listing 799 ETB Access Control & Payment Verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockReadAsString.mockResolvedValue('RECEIPT_IMAGE_BYTES');
  });

  it('blocks unpaid, pending, and failed tutors from applying to jobs', () => {
    const unpaid = tutorJobsService.getTutorApprovalStatus(COMPLETE_USER, null, {
      ...COMPLETE_TUTOR_PROFILE,
      is_verified: false,
      listing_payment_status: 'unpaid',
    });
    expect(unpaid.canApply).toBe(false);
    expect(unpaid.status).toBe('payment_required');

    const pending = tutorJobsService.getTutorApprovalStatus(COMPLETE_USER, null, {
      ...COMPLETE_TUTOR_PROFILE,
      is_verified: false,
      listing_payment_status: 'pending',
    });
    expect(pending.canApply).toBe(false);
    expect(pending.status).toBe('payment_pending');

    const failed = tutorJobsService.getTutorApprovalStatus(COMPLETE_USER, null, {
      ...COMPLETE_TUTOR_PROFILE,
      is_verified: false,
      listing_payment_status: 'failed',
    });
    expect(failed.canApply).toBe(false);
    expect(failed.status).toBe('payment_failed');
  });

  it('allows tutors with complete profile AND backend-verified paid listing to apply', () => {
    const active = tutorJobsService.getTutorApprovalStatus(COMPLETE_USER, null, {
      ...COMPLETE_TUTOR_PROFILE,
      is_verified: true,
      listing_payment_status: 'paid',
    });
    expect(active.canApply).toBe(true);
    expect(active.status).toBe('can_apply');
  });

  it('submits 799 ETB tutor_listing receipt and forwards payment_type to verify-payment', async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: 'https://signed/tutor-receipt.png' },
      error: null,
    });
    (mockSupabase.storage.from as ReturnType<typeof vi.fn>).mockReturnValue({ upload, createSignedUrl });

    const insert = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: 'pay-799' }, error: null }),
      }),
    });
    (mockSupabase.from as ReturnType<typeof vi.fn>).mockReturnValue({ insert });
    (mockSupabase.functions.invoke as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { status: 'verified', reason: 'Confirmed' },
      error: null,
    });

    const res = await paymentsService.submitPaymentReceipt({
      userId: 'tutor-user-1',
      paymentType: 'tutor_listing',
      method: 'cbe',
      amount: 799,
      transactionId: 'FT26222VM9M4',
      fileUri: 'file:///tmp/cbe.png',
      fileName: 'cbe.png',
    });

    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_type: 'tutor_listing',
        method: 'cbe',
        amount: 799,
        status: 'pending',
      }),
    );
    expect(mockSupabase.functions.invoke).toHaveBeenCalledWith(
      'verify-payment',
      expect.objectContaining({
        body: expect.objectContaining({
          payment_id: 'pay-799',
          payment_type: 'tutor_listing',
          amount: 799,
        }),
      }),
    );
    expect(res.verification.status).toBe('verified');
  });

  it('maps duplicate active/pending tutor_listing constraint violation cleanly', async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: 'https://signed/receipt.png' },
      error: null,
    });
    (mockSupabase.storage.from as ReturnType<typeof vi.fn>).mockReturnValue({ upload, createSignedUrl });

    const insert = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: null,
          error: { message: 'duplicate key value violates unique constraint "idx_payments_one_active_tutor_listing"', code: '23505' },
        }),
      }),
    });
    (mockSupabase.from as ReturnType<typeof vi.fn>).mockReturnValue({ insert });

    await expect(
      paymentsService.submitPaymentReceipt({
        userId: 'tutor-user-1',
        paymentType: 'tutor_listing',
        method: 'telebirr',
        amount: 799,
        transactionId: 'DHB2P3E7LW',
        fileUri: 'file:///tmp/tele.png',
        fileName: 'tele.png',
      }),
    ).rejects.toThrow('already pending or completed');
  });
});

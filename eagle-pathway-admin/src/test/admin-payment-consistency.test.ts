import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { mockVerifyAdmin, mockRpc, mockFrom, mockSendApproval, mockSendRejection } = vi.hoisted(() => ({
  mockVerifyAdmin: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockSendApproval: vi.fn().mockResolvedValue(undefined),
  mockSendRejection: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/adminAuthGuard', () => ({
  verifyAdminRequest: mockVerifyAdmin,
  getStrictAdminClient: () => ({
    rpc: mockRpc,
    from: mockFrom,
  }),
}));

vi.mock('@/lib/resend', () => ({
  sendTutorApprovalEmail: mockSendApproval,
  sendTutorRejectionEmail: mockSendRejection,
}));

import { POST as tutorApprovalPost } from '../app/api/tutor-approval/route';
import { POST as tutorListingPaymentsPost } from '../app/api/admin/tutor-listing-payments/route';
import { POST as paymentsReviewPost } from '../app/api/admin/payments/review/route';
import { POST as jobPostPaymentsPost } from '../app/api/admin/job-post-payments/route';

function makeJsonReq(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/test', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Admin payment consistency, idempotency, and refund handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifyAdmin.mockResolvedValue({ authorized: true, userId: 'admin-1' });
  });

  it('blocks /api/tutor-approval from verifying an unpaid tutor', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { role: 'tutor' },
              }),
            }),
          }),
        };
      }
      if (table === 'tutors') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: 't-1', hourly_rate: 500, is_verified: false, listing_payment_status: 'unpaid' },
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const res = await tutorApprovalPost(makeJsonReq({ userId: 'tutor-user-1', isVerified: true }));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/999 ETB listing fee/i);
    expect(mockSendApproval).not.toHaveBeenCalled();
  });

  it('saves rejection reason and notifies when rejecting a pending unpaid tutor', async () => {
    const mockAppUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const mockAppUpdate = vi.fn().mockReturnValue({ eq: mockAppUpdateEq });
    const mockNotifInsert = vi.fn().mockResolvedValue({ error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { role: 'tutor' },
              }),
              single: vi.fn().mockResolvedValue({
                data: { email: 'tutor@example.com', full_name: 'Unpaid Tutor' },
              }),
            }),
          }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ error: null }),
          }),
        };
      }
      if (table === 'tutors') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: 't-1', hourly_rate: 500, is_verified: false, listing_payment_status: 'unpaid' },
              }),
            }),
          }),
        };
      }
      if (table === 'tutor_applications') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: 'app-1', status: 'pending', rejection_reason: null },
              }),
            }),
          }),
          update: mockAppUpdate,
        };
      }
      if (table === 'notifications') {
        return {
          insert: mockNotifInsert,
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const reasonText = 'No payment done (999 ETB listing fee not paid)';
    const res = await tutorApprovalPost(
      makeJsonReq({ userId: 'tutor-user-1', isVerified: false, reason: reasonText, category: reasonText })
    );
    expect(res.status).toBe(200);
    expect(mockAppUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'rejected',
        rejection_reason: reasonText,
        rejection_reason_category: reasonText,
      })
    );
    expect(mockNotifInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'tutor-user-1',
        type: 'tutor_application_update',
        body: expect.stringContaining(reasonText),
      })
    );
    expect(mockSendRejection).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'tutor@example.com',
        reason: reasonText,
      })
    );
  });

  it('does not send duplicate approval email when /tutors detects tutor already paid', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { role: 'tutor' },
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    mockRpc.mockResolvedValue({
      data: { outcome: 'already_active', paymentId: 'pay-1', paymentType: 'tutor_listing', userId: 'tutor-user-1' },
      error: null,
    });

    const res = await tutorListingPaymentsPost(
      makeJsonReq({ tutorUserId: 'tutor-user-1', action: 'activate', method: 'telebirr' })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.alreadyPaid).toBe(true);
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_process_fee_payment',
      expect.objectContaining({ p_action: 'approve', p_payment_type: 'tutor_listing', p_target_id: 'tutor-user-1' })
    );
    expect(mockSendApproval).not.toHaveBeenCalled();
  });

  it('returns 409 from /api/admin/payments/review when another path already activated the tutor/job', async () => {
    mockRpc.mockResolvedValue({
      data: { outcome: 'already_active', paymentId: 'pay-existing', paymentType: 'tutor_listing', userId: 'tutor-user-1' },
      error: null,
    });

    const res = await paymentsReviewPost(
      makeJsonReq({ paymentId: 'pay-second', action: 'approve' })
    );
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.alreadyActive).toBe(true);
    expect(mockSendApproval).not.toHaveBeenCalled();
  });

  it('routes /finance refunds through admin_process_fee_payment with first-class refund action', async () => {
    mockRpc.mockResolvedValue({
      data: { outcome: 'refunded', paymentId: 'pay-1', paymentType: 'tutor_listing', userId: 'tutor-user-1' },
      error: null,
    });

    const res = await paymentsReviewPost(makeJsonReq({ paymentId: 'pay-1', action: 'refund' }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.outcome).toBe('refunded');
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_process_fee_payment',
      expect.objectContaining({ p_action: 'refund', p_payment_id: 'pay-1' })
    );
  });

  it('routes /tutor-jobs Confirm 999 & Approve through admin_process_fee_payment', async () => {
    const updEq = vi.fn().mockResolvedValue({ error: null });
    const notifInsert = vi.fn().mockResolvedValue({ error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'tutor_job_posts') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: 'job-1', posted_by: 'parent-1', grade: '10', place: 'Bole', status: 'submitted', payment_status: 'unpaid' },
                error: null,
              }),
            }),
          }),
          update: vi.fn().mockReturnValue({ eq: updEq }),
        };
      }
      if (table === 'notifications') {
        return { insert: notifInsert };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    mockRpc.mockResolvedValue({
      data: { outcome: 'activated', paymentId: 'pay-job-1', paymentType: 'job_post_fee', userId: 'parent-1', referenceId: 'job-1' },
      error: null,
    });

    const res = await jobPostPaymentsPost(
      makeJsonReq({ jobPostId: 'job-1', method: 'telebirr', approveAndPublish: true })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe('open');
    expect(mockRpc).toHaveBeenCalledWith(
      'admin_process_fee_payment',
      expect.objectContaining({ p_action: 'approve', p_payment_type: 'job_post_fee', p_target_id: 'job-1', p_method: 'telebirr' })
    );
    expect(updEq).toHaveBeenCalledWith('id', 'job-1');
    expect(notifInsert).toHaveBeenCalledTimes(1);
  });

  it('promotes student-role tutor applicant to tutor role when activated via /api/admin/tutor-listing-payments', async () => {
    const usersUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const usersUpdate = vi.fn().mockReturnValue({ eq: usersUpdateEq });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        const userPayload = {
          data: {
            id: 'student-applicant-1',
            email: 'applicant@example.com',
            full_name: 'Ataklti Welay',
            role: 'student',
            active_role: 'student',
            living_address: null,
            university_name: null,
            phone: null,
            telegram_username: null,
            cgpa: null,
          },
          error: null,
        };
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue(userPayload),
              single: vi.fn().mockResolvedValue(userPayload),
            }),
          }),
          update: usersUpdate,
        };
      }
      if (table === 'tutor_applications') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: {
                      university_name: 'University of Gondar',
                      cgpa: '3.45',
                      living_address: 'Megenagna, Addis Ababa',
                      phone_number: '914831521',
                      telegram_username: '@Atakltiwe',
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              neq: vi.fn().mockResolvedValue({ error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    mockRpc.mockResolvedValue({
      data: { outcome: 'activated', paymentId: 'pay-999', paymentType: 'tutor_listing', userId: 'student-applicant-1' },
      error: null,
    });

    const res = await tutorListingPaymentsPost(
      makeJsonReq({
        tutorUserId: 'student-applicant-1',
        action: 'activate',
        method: 'telebirr',
        userUpdates: { university_name: 'University of Gondar' },
      })
    );

    expect(res.status).toBe(200);
    expect(usersUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'tutor',
        active_role: 'tutor',
        roles: ['tutor'],
        is_verified: true,
        university_name: 'University of Gondar',
        telegram_username: 'Atakltiwe',
      })
    );
    expect(usersUpdateEq).toHaveBeenCalledWith('id', 'student-applicant-1');
  });

  it('blocks tutor-approval and tutor-listing-payments from converting company or parent accounts', async () => {
    for (const protectedRole of ['company', 'parent'] as const) {
      mockFrom.mockImplementation((table: string) => {
        if (table === 'users') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({ data: { role: protectedRole } }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      });

      const approvalRes = await tutorApprovalPost(makeJsonReq({ userId: `${protectedRole}-1`, isVerified: true }));
      expect(approvalRes.status).toBe(400);

      const activationRes = await tutorListingPaymentsPost(
        makeJsonReq({ tutorUserId: `${protectedRole}-1`, action: 'activate', method: 'telebirr' })
      );
      expect(activationRes.status).toBe(400);
    }
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('syncs a pending tutor_applications row to approved in /api/tutor-approval even when tutors.is_verified is already true', async () => {
    const appUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const appUpdate = vi.fn().mockReturnValue({ eq: appUpdateEq });
    const usersUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const usersUpdate = vi.fn().mockReturnValue({ eq: usersUpdateEq });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'tutor' } }),
            }),
          }),
          update: usersUpdate,
        };
      }
      if (table === 'tutors') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: 't-1', hourly_rate: 500, is_verified: true, listing_payment_status: 'paid' },
              }),
            }),
          }),
        };
      }
      if (table === 'tutor_applications') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: 'app-1', status: 'pending' },
              }),
            }),
          }),
          update: appUpdate,
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const res = await tutorApprovalPost(
      makeJsonReq({ userId: 'tutor-user-1', isVerified: true, userUpdates: { university_name: 'University of Gondar' } })
    );
    expect(res.status).toBe(200);
    expect(appUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'approved',
        rejection_reason: null,
        rejection_reason_category: null,
      })
    );
    expect(appUpdateEq).toHaveBeenCalledWith('tutor_id', 'tutor-user-1');
    expect(usersUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ is_verified: true, university_name: 'University of Gondar' })
    );
    expect(mockSendApproval).not.toHaveBeenCalled();
  });
});

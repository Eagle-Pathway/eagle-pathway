import { describe, it, expect } from 'vitest';
import {
  calculateBookingBreakdown,
  calculateTutorLedgerSummary,
  getTutorActivationDisplayState,
  NEW_CLIENT_COMMISSION_RATE,
  formatJobStartTime,
  getTutorJobShareUrl,
  getCompanyMissingFields,
  isCompanyActive,
  getCompanyActivationDisplayState,
  validatePasswordStrength,
} from '@eagle-pathway/shared';
import { resolveNotificationRoute } from '../utils/deepLink';

describe('Zero-commission booking breakdown & historical ledger preservation', () => {
  it('charges 0% platform commission for new client arrangements', () => {
    expect(NEW_CLIENT_COMMISSION_RATE).toBe(0);
    const res = calculateBookingBreakdown(500, 1.5, { isExistingClient: false });
    expect(res).toEqual({
      subtotal: 750,
      platformFee: 0,
      totalAmount: 750,
      commissionRate: 0,
      clientScope: 'new_client',
    });
  });

  it('tags existing client agreements distinctly without inventing a new synthetic fee', () => {
    const res = calculateBookingBreakdown(400, 1, { isExistingClient: true });
    expect(res).toEqual({
      subtotal: 400,
      platformFee: 0,
      totalAmount: 400,
      commissionRate: 0,
      clientScope: 'existing_client',
    });
  });

  it('computes 100% tutor share on new bookings while preserving historical recorded fees and completed payouts', () => {
    const ledger = calculateTutorLedgerSummary(
      [
        // Historical booking with preserved 10% recorded fee
        { status: 'completed', duration_hours: 1, total_amount: 440, platform_fee: 40 },
        // New zero-commission booking
        { status: 'completed', duration_hours: 2, total_amount: 1000, platform_fee: 0 },
        // Non-completed sessions excluded
        { status: 'pending', duration_hours: 1, total_amount: 500, platform_fee: 0 },
        { status: 'cancelled', duration_hours: 1, total_amount: 500, platform_fee: 0 },
      ],
      [
        { status: 'completed', amount: 300 },
        { status: 'pending', amount: 150 },
        { status: 'rejected', amount: 999 },
      ]
    );

    expect(ledger.completedHours).toBe(3);
    expect(ledger.completedGross).toBe(1440);
    expect(ledger.historicalRecordedFees).toBe(40);
    expect(ledger.netEarned).toBe(1400); // 400 historical + 1000 new (no 15% deduction)
    expect(ledger.completedPayouts).toBe(300);
    expect(ledger.pledgedOrPaidPayouts).toBe(450);
    expect(ledger.availableBalance).toBe(950);
  });
});

describe('Tutor activation & revocation status state machine', () => {
  it('distinguishes paid+verified active tutors from paid+revoked tutors', () => {
    expect(getTutorActivationDisplayState({ is_verified: true, listing_payment_status: 'paid' })).toBe('active');
    expect(getTutorActivationDisplayState({ is_verified: false, listing_payment_status: 'paid' })).toBe('revoked');
    expect(getTutorActivationDisplayState({ is_verified: false, listing_payment_status: 'refunded' })).toBe('refunded');
    expect(getTutorActivationDisplayState({ is_verified: false, listing_payment_status: 'pending' })).toBe('pending');
    expect(getTutorActivationDisplayState({ is_verified: false, listing_payment_status: 'failed' })).toBe('failed');
    expect(getTutorActivationDisplayState({ is_verified: false, listing_payment_status: 'unpaid' })).toBe('unpaid');
  });
});

describe('Notification deep linking for tutor marketplace events', () => {
  it('routes tutor listing activation notifications to /tutor-jobs rather than /tracker', () => {
    expect(resolveNotificationRoute(null, 'tutor_listing_activated')).toEqual({
      pathname: '/tutor-jobs',
    });
  });

  it('routes tutor_job_posted with job_post_id to /tutor-job-detail', () => {
    expect(resolveNotificationRoute({ job_post_id: 'job-123' }, 'tutor_job_posted')).toEqual({
      pathname: '/tutor-job-detail',
      params: { jobId: 'job-123' },
    });
  });

  it('routes tutor_hired notifications to application detail or bookings cleanly', () => {
    expect(resolveNotificationRoute({ application_id: 'app-9' }, 'tutor_hired')).toEqual({
      pathname: '/application-detail',
      params: { applicationId: 'app-9' },
    });
    expect(resolveNotificationRoute({ job_post_id: 'job-9' }, 'tutor_hired')).toEqual({
      pathname: '/my-applications',
    });
    expect(resolveNotificationRoute(null, 'tutor_hired')).toEqual({
      pathname: '/(tabs)/bookings',
    });
  });
});

describe('Tutor job time formatting & public share links', () => {
  it('formats Ethiopian LT strings without undefined bugs while converting bare HH:MM to EAT', () => {
    expect(formatJobStartTime('11 LT')).toBe('11 LT');
    expect(formatJobStartTime('4:00 PM (10:00 LT)')).toBe('4:00 PM (10:00 LT)');
    expect(formatJobStartTime('14:30')).toBe('5:30 PM EAT');
    expect(formatJobStartTime('06:15:00')).toBe('9:15 AM EAT');
    expect(formatJobStartTime('')).toBe('Flexible');
    expect(formatJobStartTime(null)).toBe('Flexible');
  });

  it('builds valid public share URLs for tutor jobs', () => {
    expect(getTutorJobShareUrl('9f6bc929-d1d4-48ae-b3be-b516de939d16')).toBe(
      'https://web.eaglespathway.com/jobs/9f6bc929-d1d4-48ae-b3be-b516de939d16'
    );
    expect(getTutorJobShareUrl('  abc-123  ')).toBe('https://web.eaglespathway.com/jobs/abc-123');
    expect(getTutorJobShareUrl('')).toBe('https://web.eaglespathway.com/jobs');
  });
});

describe('Company activation state machine & deep linking', () => {
  it('requires mandatory organization details before profile approval', () => {
    expect(getCompanyMissingFields(null).length).toBe(7);
    expect(
      getCompanyMissingFields({
        company_name: 'Horizon Tutoring',
        organization_type: 'tutoring_center',
        representative_name: 'Abebe Bikila',
        contact_phone: '0911223344',
        contact_email: 'info@horizon.et',
        city_location: 'Addis Ababa',
        overview: 'STEM tutoring center',
      })
    ).toEqual([]);
  });

  it('requires BOTH Finance payment=paid AND Admin verification_status=approved/is_verified=true to activate', () => {
    expect(
      isCompanyActive({
        listing_payment_status: 'paid',
        verification_status: 'pending',
        is_verified: false,
      })
    ).toBe(false);
    expect(
      isCompanyActive({
        listing_payment_status: 'pending',
        verification_status: 'approved',
        is_verified: true,
      })
    ).toBe(false);
    expect(
      isCompanyActive({
        listing_payment_status: 'paid',
        verification_status: 'suspended',
        is_verified: false,
      })
    ).toBe(false);
    expect(
      isCompanyActive({
        listing_payment_status: 'paid',
        verification_status: 'approved',
        is_verified: true,
      })
    ).toBe(true);
  });

  it('exposes accurate decoupled activation display states and routes company notifications to Home', () => {
    expect(
      getCompanyActivationDisplayState({
        listing_payment_status: 'paid',
        verification_status: 'pending',
        is_verified: false,
      })
    ).toBe('awaiting_profile_verification');
    expect(
      getCompanyActivationDisplayState({
        listing_payment_status: 'unpaid',
        verification_status: 'approved',
        is_verified: true,
      })
    ).toBe('awaiting_payment');
    expect(
      getCompanyActivationDisplayState({
        listing_payment_status: 'paid',
        verification_status: 'approved',
        is_verified: true,
      })
    ).toBe('active');
    expect(resolveNotificationRoute(null, 'company_listing_activated')).toEqual({
      pathname: '/company-activation',
    });
    expect(resolveNotificationRoute(null, 'company_new_applicant')).toEqual({
      pathname: '/company-vacancies',
    });
    expect(resolveNotificationRoute({ job_post_id: 'vac-1' }, 'company_new_applicant')).toEqual({
      pathname: '/company-applicants',
      params: { jobId: 'vac-1' },
    });
  });

  it('enforces shared password security requirements consistently across Web and Mobile', () => {
    expect(validatePasswordStrength('short1!').isValid).toBe(false);
    expect(validatePasswordStrength('lowercase1!').isValid).toBe(false);
    expect(validatePasswordStrength('NoNumber!').isValid).toBe(false);
    expect(validatePasswordStrength('NoSpecial1').isValid).toBe(false);
    expect(validatePasswordStrength('Password1!').isValid).toBe(true);
  });
});

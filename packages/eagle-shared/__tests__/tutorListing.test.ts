import { describe, it, expect } from 'vitest';
import {
  TUTOR_LISTING_FEE_ETB,
  JOB_POST_APPROVAL_FEE_ETB,
  EAGLE_OFFICIAL_PAYMENT_CHANNELS,
  isTutorListingActive,
  getTutorMissingFields,
} from '../src/index';

describe('Tutor listing fee constants and activation helpers', () => {
  it('enforces 999 ETB fee and exact official Telebirr and Telegram details (no CBE)', () => {
    expect(TUTOR_LISTING_FEE_ETB).toBe(999);
    expect(JOB_POST_APPROVAL_FEE_ETB).toBe(999);
    expect(EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber).toBe('0932508910');
    expect(EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.name).toBe('Genene');
    expect('cbe' in EAGLE_OFFICIAL_PAYMENT_CHANNELS).toBe(false);
    expect(EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle).toBe('@eagle_tutorials_services');
    expect(EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url).toBe('https://t.me/eagle_tutorials_services');
  });

  it('activates listing ONLY when both listing_payment_status is paid AND is_verified is true', () => {
    expect(isTutorListingActive(null)).toBe(false);
    expect(isTutorListingActive(undefined)).toBe(false);
    expect(isTutorListingActive({ is_verified: false, listing_payment_status: 'unpaid' })).toBe(false);
    expect(isTutorListingActive({ is_verified: false, listing_payment_status: 'pending' })).toBe(false);
    expect(isTutorListingActive({ is_verified: true, listing_payment_status: 'pending' })).toBe(false);
    expect(isTutorListingActive({ is_verified: false, listing_payment_status: 'paid' })).toBe(false);
    expect(isTutorListingActive({ is_verified: true, listing_payment_status: 'failed' })).toBe(false);
    expect(isTutorListingActive({ is_verified: true, listing_payment_status: 'refunded' })).toBe(false);
    expect(isTutorListingActive({ is_verified: true, listing_payment_status: 'paid' })).toBe(true);
  });

  it('requires complete profile fields and hourly rate before listing activation', () => {
    const incomplete = getTutorMissingFields({ full_name: 'Abebe' }, null, null);
    expect(incomplete).toContain('Hourly Rate');
    expect(incomplete).toContain('Subjects Taught');

    const complete = getTutorMissingFields(
      {
        full_name: 'Abebe Kebede',
        phone: '+251911223344',
        living_address: 'Bole',
        university_name: 'AAU',
        cgpa: '3.8',
        telegram_username: 'abebe',
      },
      null,
      { hourly_rate: 500, subjects: ['Mathematics'] },
    );
    expect(complete).toEqual([]);
  });
});

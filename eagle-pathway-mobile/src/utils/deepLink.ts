export interface DeepLinkRoute {
  pathname: string;
  params?: Record<string, string>;
}

const REFERRAL_NOTIFICATION_TYPES = new Set([
  'referral_signup',
  'referral_reward_earned',
  'referral_reward_approved',
  'referral_reward_reversed',
  'referral_payout_updated',
]);

export function resolveNotificationRoute(
  data?: Record<string, any> | null,
  fallbackType?: string | null
): DeepLinkRoute | null {
  if (!data && !fallbackType) return null;

  const payload = data || {};
  const notifType = (payload.type || fallbackType || '').toLowerCase();

  // 1. Explicit Direct URL / Path
  const directUrl = payload.url || payload.path || payload.pathname;
  if (typeof directUrl === 'string' && directUrl.trim()) {
    const cleanUrl = directUrl.trim();

    // Map canonical web scholarship path (/scholarships/:id) into mobile screen
    const webScholarshipMatch = cleanUrl.match(/^\/scholarships\/([^/?#]+)/);
    if (webScholarshipMatch) {
      return {
        pathname: '/scholarship-detail',
        params: { scholarshipId: webScholarshipMatch[1] },
      };
    }

    // Parse query params if present (e.g. /scholarship-detail?scholarshipId=123 or ?id=123)
    if (cleanUrl.includes('?')) {
      const [pathname, queryString] = cleanUrl.split('?');
      const params: Record<string, string> = {};
      const pairs = queryString.split('&');
      for (const pair of pairs) {
        const [k, v] = pair.split('=');
        if (k) params[decodeURIComponent(k)] = decodeURIComponent(v || '');
      }

      // If mobile scholarship-detail received id param, populate scholarshipId
      if (pathname.includes('scholarship-detail') && params.id && !params.scholarshipId) {
        params.scholarshipId = params.id;
      }

      // Route company_new_applicant URLs (/company-vacancies?jobId=...) directly to native applicants screen
      if (
        pathname === '/company-vacancies' &&
        params.jobId &&
        notifType === 'company_new_applicant'
      ) {
        return { pathname: '/company-applicants', params: { jobId: params.jobId } };
      }

      // Route chat notification URLs (/chat?conversationId=... or /chat?userId=...) directly to chat room/thread
      if (pathname === '/chat') {
        if (params.conversationId) {
          return { pathname: `/chat/${params.conversationId}`, params: { id: params.conversationId, isRoom: '1' } };
        }
        if (params.userId) {
          return { pathname: `/chat/${params.userId}`, params: { id: params.userId } };
        }
        return { pathname: '/(tabs)/chat' };
      }

      return { pathname, params };
    }
    return { pathname: cleanUrl };
  }

  // 1b. Referral Growth Engine Notifications
  if (REFERRAL_NOTIFICATION_TYPES.has(notifType)) {
    return { pathname: '/referrals' };
  }

  // 2. Chat Notifications
  const conversationId = payload.conversation_id || payload.chat_id || payload.channel_id;
  if (notifType.includes('chat') || notifType.includes('message') || conversationId) {
    if (conversationId) {
      return {
        pathname: `/chat/${conversationId}`,
        params: {
          id: String(conversationId),
          ...(payload.kind === 'job_discussion' ? { isRoom: '1' } : {}),
        },
      };
    }
    if (payload.sender_id) {
      return { pathname: `/chat/${payload.sender_id}`, params: { id: String(payload.sender_id) } };
    }
    return { pathname: '/(tabs)/chat' };
  }

  // 3. Scholarship Notifications
  const scholarshipId = payload.scholarship_id || payload.scholarshipId || payload.id;
  if (notifType.includes('scholarship') || scholarshipId) {
    if (scholarshipId) {
      return {
        pathname: '/scholarship-detail',
        params: { scholarshipId: String(scholarshipId) },
      };
    }
    return { pathname: '/(tabs)/scholarships' };
  }

  // 4a. Company Notifications (Native Mobile Company Portal)
  if (
    notifType === 'company_listing_activated' ||
    notifType === 'company_verification_update'
  ) {
    return { pathname: '/company-activation' };
  }
  if (notifType === 'company_vacancy_approved') {
    return { pathname: '/company-vacancies' };
  }
  if (notifType === 'company_new_applicant') {
    if (payload.job_post_id || payload.job_id) {
      return {
        pathname: '/company-applicants',
        params: { jobId: String(payload.job_post_id || payload.job_id) },
      };
    }
    return { pathname: '/company-vacancies' };
  }

  // 4. Tutor Jobs, Listing Activation & Applications (must run BEFORE generic application_update -> /tracker)
  if (notifType === 'tutor_listing_activated' || notifType.includes('listing_activated')) {
    return { pathname: '/tutor-jobs' };
  }
  if (notifType === 'tutor_hired') {
    if (payload.application_id) {
      return { pathname: '/application-detail', params: { applicationId: String(payload.application_id) } };
    }
    return { pathname: payload.job_post_id ? '/my-applications' : '/(tabs)/bookings' };
  }
  const jobId = payload.job_id || payload.jobId || payload.job_post_id;
  if (
    notifType === 'tutor_job_posted' ||
    notifType.includes('tutor_job') ||
    notifType.includes('job_application') ||
    notifType.includes('tutor_job_feed') ||
    notifType === 'tutor_application_update'
  ) {
    if (jobId) {
      return {
        pathname: '/tutor-job-detail',
        params: { jobId: String(jobId) },
      };
    }
    return { pathname: '/tutor-jobs' };
  }

  // 5. Booking & Tutoring Sessions
  const bookingId = payload.booking_id || payload.bookingId || payload.session_id;
  if (
    notifType.includes('booking') ||
    notifType.includes('session') ||
    notifType === 'booking_confirmed' ||
    notifType === 'session_reminder'
  ) {
    if (payload.is_parent) {
      return { pathname: '/children-sessions' };
    }
    return { pathname: '/(tabs)/bookings', params: bookingId ? { bookingId: String(bookingId) } : undefined };
  }

  // 6. Application Tracker, SOP Reviews & Offers
  const applicationId = payload.application_id || payload.applicationId;
  if (
    notifType.includes('application') ||
    notifType.includes('sop') ||
    notifType.includes('offer') ||
    notifType === 'application_update' ||
    notifType === 'sop_reviewed' ||
    notifType === 'offer_received'
  ) {
    if (applicationId) {
      return {
        pathname: '/tracker',
        params: { applicationId: String(applicationId) },
      };
    }
    return { pathname: '/tracker' };
  }

  // 7. Documents & Verification
  if (notifType.includes('document') || notifType === 'document_approved' || notifType === 'document_rejected') {
    return { pathname: '/documents' };
  }

  // 8. Payments & Service Requests
  if (notifType.includes('payment') || notifType.includes('service_request') || notifType.includes('package')) {
    if (payload.package_id) {
      return { pathname: '/packages' };
    }
    return { pathname: '/service-request' };
  }

  // 9. Recommendations & Success Stories
  if (notifType.includes('recommendation')) {
    return { pathname: '/recommendations' };
  }
  if (notifType.includes('success_story') || notifType.includes('story')) {
    return { pathname: '/success-stories' };
  }

  // 10. Default fallback
  return { pathname: '/notifications' };
}

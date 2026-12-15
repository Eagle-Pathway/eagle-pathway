'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Dedicated route alias for /my-applications that opens the My Applications view
 * on /tutor-jobs so notification deep links and navigation items work identically on Web and Mobile.
 */
export default function MyApplicationsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/tutor-jobs?tab=applications');
  }, [router]);

  return null;
}

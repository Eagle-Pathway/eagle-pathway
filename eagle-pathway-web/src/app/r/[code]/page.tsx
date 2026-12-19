import { redirect } from 'next/navigation';
import { normalizeReferralCode } from '@eagle-pathway/shared';

export default async function ShortReferralRedirectPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { code } = await params;
  const sp = await searchParams;

  let decodedCode = code || '';
  try {
    decodedCode = decodeURIComponent(decodedCode);
  } catch {
    // Keep raw segment if malformed encoding
  }

  const normalized = normalizeReferralCode(decodedCode);
  const nextParams = new URLSearchParams();

  if (normalized) {
    nextParams.set('ref', normalized);
  }

  for (const [key, value] of Object.entries(sp || {})) {
    if (key === 'ref' || key === 'referral_code') continue;
    if (typeof value === 'string' && value.trim()) {
      nextParams.set(key, value);
    } else if (Array.isArray(value) && value[0]?.trim()) {
      nextParams.set(key, value[0]);
    }
  }

  if (!nextParams.has('source')) {
    nextParams.set('source', 'short_link');
  }

  const qs = nextParams.toString();
  redirect(qs ? `/register?${qs}` : '/register');
}

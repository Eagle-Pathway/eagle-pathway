import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const body = await req.json();
    const rawPath = String(body?.path || '').trim();
    if (!rawPath) {
      return NextResponse.json({ error: 'Missing document path.' }, { status: 400 });
    }

    if (rawPath.startsWith('http://') || rawPath.startsWith('https://')) {
      return NextResponse.json({ url: rawPath });
    }

    const cleanPath = rawPath.replace(/^company-documents\//, '');
    const adminSupabase = getStrictAdminClient();
    const { data, error } = await adminSupabase.storage
      .from('company-documents')
      .createSignedUrl(cleanPath, 3600);

    if (error || !data?.signedUrl) {
      throw error || new Error('Could not sign company document URL.');
    }

    return NextResponse.json({ url: data.signedUrl });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to sign company document.' },
      { status: 500 }
    );
  }
}

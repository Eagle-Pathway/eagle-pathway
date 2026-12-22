import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';

export async function POST(req: NextRequest) {
  try {
    const authResult = await verifyAdminRequest(req);
    if (!authResult.authorized) {
      return authResult.errorResponse!;
    }

    const { path, bucket = 'documents', urls } = await req.json();
    const supabaseAdmin = getStrictAdminClient();

    // 1. Batch signing multiple paths / URLs grouped per bucket (1 storage call per bucket instead of N)
    if (Array.isArray(urls) && urls.length > 0) {
      const resultsMap = new Map<number, string>();
      const groupedByBucket = new Map<string, Array<{ idx: number; cleanPath: string; raw: string }>>();

      urls.forEach((item: { id?: string; path?: string; url?: string; bucket?: string }, idx: number) => {
        const itemBucket = item.bucket || bucket;
        const raw = item.path || item.url || '';
        const cleanPath = extractPath(raw, itemBucket);
        if (!cleanPath) {
          resultsMap.set(idx, raw);
          return;
        }
        const list = groupedByBucket.get(itemBucket) || [];
        list.push({ idx, cleanPath, raw });
        groupedByBucket.set(itemBucket, list);
      });

      await Promise.all(
        Array.from(groupedByBucket.entries()).map(async ([itemBucket, entries]) => {
          try {
            const { data, error } = await supabaseAdmin.storage
              .from(itemBucket)
              .createSignedUrls(entries.map((e) => e.cleanPath), 3600);
            if (!error && Array.isArray(data)) {
              data.forEach((signedRow, i) => {
                const entry = entries[i];
                if (entry) {
                  resultsMap.set(entry.idx, signedRow?.signedUrl || entry.raw);
                }
              });
            } else {
              entries.forEach((e) => resultsMap.set(e.idx, e.raw));
            }
          } catch {
            entries.forEach((e) => resultsMap.set(e.idx, e.raw));
          }
        })
      );

      const signedUrls = urls.map((item: { id?: string; path?: string; url?: string }, idx: number) => ({
        id: item.id,
        signedUrl: resultsMap.get(idx) ?? (item.path || item.url || ''),
      }));

      return NextResponse.json({ results: signedUrls });
    }

    // 2. Single path signing
    const cleanPath = extractPath(path, bucket);
    if (!cleanPath) {
      return NextResponse.json({ signedUrl: path || '' });
    }

    const { data, error } = await supabaseAdmin.storage
      .from(bucket)
      .createSignedUrl(cleanPath, 3600);

    if (error || !data?.signedUrl) {
      console.warn('[AdminDocSign] Sign error:', error?.message);
      return NextResponse.json({ error: error?.message || 'Failed to sign URL', signedUrl: path }, { status: 200 });
    }

    return NextResponse.json({ signedUrl: data.signedUrl });
  } catch (err: any) {
    console.error('Error in /api/admin/documents/sign:', err);
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}

function extractPath(raw: string | null | undefined, bucket: string): string | null {
  if (!raw) return null;

  if (raw.includes('/storage/v1/object/')) {
    const afterObject = raw.split('/storage/v1/object/')[1] || '';
    const withoutQuery = afterObject.split('?')[0];
    const regex = new RegExp(`(?:sign|public|authenticated)/${bucket}/(.+)`, 'i');
    const match = withoutQuery.match(regex);
    if (match && match[1]) return decodeURIComponent(match[1]);

    const genericMatch = withoutQuery.match(/(?:sign|public|authenticated)\/[^/]+\/(.+)/i);
    if (genericMatch && genericMatch[1]) return decodeURIComponent(genericMatch[1]);
  }

  if (!raw.startsWith('http')) {
    if (raw.startsWith(`${bucket}/`)) {
      return raw.substring(bucket.length + 1);
    }
    return raw;
  }

  return null;
}

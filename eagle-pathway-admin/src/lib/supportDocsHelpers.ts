import type { SupabaseClient } from '@supabase/supabase-js';

export const SUPPORT_DOCS_BUCKET = 'support-documents';

export function buildSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `service-guide-${Date.now().toString(36)}`;
}

export async function ensureUniqueSlug(
  supabaseAdmin: SupabaseClient,
  desired: string,
  excludeId?: string
): Promise<string> {
  const base = buildSlug(desired);
  let candidate = base;
  let counter = 2;

  while (counter < 50) {
    let query = supabaseAdmin
      .from('service_documents')
      .select('id')
      .eq('slug', candidate)
      .limit(1);

    if (excludeId) {
      query = query.neq('id', excludeId);
    }

    const { data } = await query;
    if (!data || data.length === 0) {
      return candidate;
    }
    candidate = `${base}-${counter}`;
    counter += 1;
  }

  return `${base}-${Date.now().toString(36)}`;
}

export async function uploadSupportDocFile(
  supabaseAdmin: SupabaseClient,
  file: File,
  category: string
): Promise<{
  filePath: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  fileUrl: string;
}> {
  const safeFolder =
    category
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'general';
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const filePath = `${safeFolder}/${Date.now()}_${safeName}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  const mimeType = file.type || 'application/octet-stream';

  const { error: uploadError } = await supabaseAdmin.storage
    .from(SUPPORT_DOCS_BUCKET)
    .upload(filePath, buffer, {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`Storage upload failed: ${uploadError.message}`);
  }

  const { data: pubData } = supabaseAdmin.storage
    .from(SUPPORT_DOCS_BUCKET)
    .getPublicUrl(filePath);

  return {
    filePath,
    fileName: file.name,
    fileSize: file.size,
    mimeType,
    fileUrl: pubData.publicUrl,
  };
}

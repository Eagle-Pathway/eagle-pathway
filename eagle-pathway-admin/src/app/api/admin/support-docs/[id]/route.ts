import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';
import {
  SUPPORT_DOCS_BUCKET,
  ensureUniqueSlug,
  uploadSupportDocFile,
} from '@/lib/supportDocsHelpers';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const { id } = await context.params;
    const supabaseAdmin = getStrictAdminClient();

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('service_documents')
      .select('*')
      .eq('id', id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'Support document not found.' }, { status: 404 });
    }

    const contentType = req.headers.get('content-type') || '';
    const updates: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();

      if (formData.has('title')) updates.title = String(formData.get('title') || '').trim();
      if (formData.has('subtitle')) updates.subtitle = String(formData.get('subtitle') || '').trim() || null;
      if (formData.has('category')) updates.category = String(formData.get('category') || 'Visa Support').trim() || 'Visa Support';
      if (formData.has('country_badge')) updates.country_badge = String(formData.get('country_badge') || '').trim() || null;
      if (formData.has('timeline_label')) updates.timeline_label = String(formData.get('timeline_label') || '').trim() || null;
      if (formData.has('fee_summary')) updates.fee_summary = String(formData.get('fee_summary') || '').trim() || null;
      if (formData.has('summary')) updates.summary = String(formData.get('summary') || '').trim() || null;
      if (formData.has('content_markdown')) updates.content_markdown = String(formData.get('content_markdown') || '').trim() || null;
      if (formData.has('external_action_label')) updates.external_action_label = String(formData.get('external_action_label') || '').trim() || null;
      if (formData.has('external_action_url')) updates.external_action_url = String(formData.get('external_action_url') || '').trim() || null;
      if (formData.has('is_published')) updates.is_published = String(formData.get('is_published')) !== 'false';
      if (formData.has('sort_order')) updates.sort_order = Number(formData.get('sort_order') || 0) || 0;

      if (formData.has('slug')) {
        const requestedSlug = String(formData.get('slug') || '').trim();
        if (requestedSlug) {
          updates.slug = await ensureUniqueSlug(supabaseAdmin, requestedSlug, id);
        }
      }

      const removeExistingFile = String(formData.get('remove_file') || 'false') === 'true';
      const uploaded = formData.get('file');

      if (uploaded instanceof File && uploaded.size > 0) {
        if (existing.file_path) {
          await supabaseAdmin.storage.from(SUPPORT_DOCS_BUCKET).remove([existing.file_path]);
        }
        const cat = String(updates.category || existing.category || 'general');
        const res = await uploadSupportDocFile(supabaseAdmin, uploaded, cat);
        updates.file_path = res.filePath;
        updates.file_name = res.fileName;
        updates.file_size = res.fileSize;
        updates.mime_type = res.mimeType;
        updates.file_url = res.fileUrl;
      } else if (removeExistingFile && existing.file_path) {
        await supabaseAdmin.storage.from(SUPPORT_DOCS_BUCKET).remove([existing.file_path]);
        updates.file_path = null;
        updates.file_name = null;
        updates.file_size = null;
        updates.mime_type = null;
        updates.file_url = null;
      }
    } else {
      const body = await req.json();
      const allowedFields = [
        'title',
        'subtitle',
        'category',
        'country_badge',
        'timeline_label',
        'fee_summary',
        'summary',
        'content_markdown',
        'external_action_label',
        'external_action_url',
        'is_published',
        'sort_order',
      ];

      for (const field of allowedFields) {
        if (field in body) {
          updates[field] = body[field];
        }
      }

      if (typeof body.slug === 'string' && body.slug.trim()) {
        updates.slug = await ensureUniqueSlug(supabaseAdmin, body.slug.trim(), id);
      }
    }

    if ('title' in updates && !updates.title) {
      return NextResponse.json({ error: 'Title cannot be empty.' }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from('service_documents')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ document: data });
  } catch (err: any) {
    console.error('PATCH /api/admin/support-docs/[id] error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to update support document.' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const { id } = await context.params;
    const supabaseAdmin = getStrictAdminClient();

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('service_documents')
      .select('id, file_path')
      .eq('id', id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'Support document not found.' }, { status: 404 });
    }

    if (existing.file_path) {
      await supabaseAdmin.storage.from(SUPPORT_DOCS_BUCKET).remove([existing.file_path]);
    }

    const { error: deleteErr } = await supabaseAdmin
      .from('service_documents')
      .delete()
      .eq('id', id);

    if (deleteErr) {
      return NextResponse.json({ error: deleteErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('DELETE /api/admin/support-docs/[id] error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to delete support document.' }, { status: 500 });
  }
}

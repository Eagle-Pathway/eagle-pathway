import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';
import { ensureUniqueSlug, uploadSupportDocFile } from '@/lib/supportDocsHelpers';
import {
  findExistingDuplicate,
  formatDuplicateReasonLabel,
} from '@/lib/supportDocsDuplicates';

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const supabaseAdmin = getStrictAdminClient();
    const { data, error } = await supabaseAdmin
      .from('service_documents')
      .select('id, title, subtitle, slug, category, country_badge, timeline_label, fee_summary, summary, content_markdown, file_name, file_path, file_url, file_size, mime_type, external_action_label, external_action_url, is_published, sort_order, view_count, created_at, updated_at')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ documents: data || [] });
  } catch (err: any) {
    console.error('GET /api/admin/support-docs error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to load support documents.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const supabaseAdmin = getStrictAdminClient();
    const contentType = req.headers.get('content-type') || '';

    let title = '';
    let subtitle = '';
    let slugInput = '';
    let category = 'Visa Support';
    let countryBadge = '';
    let timelineLabel = '';
    let feeSummary = '';
    let summary = '';
    let contentMarkdown = '';
    let externalActionLabel = '';
    let externalActionUrl = '';
    let isPublished = true;
    let sortOrder = 0;
    let allowDuplicate = false;
    let file: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      title = String(formData.get('title') || '').trim();
      subtitle = String(formData.get('subtitle') || '').trim();
      slugInput = String(formData.get('slug') || '').trim();
      category = String(formData.get('category') || 'Visa Support').trim() || 'Visa Support';
      countryBadge = String(formData.get('country_badge') || '').trim();
      timelineLabel = String(formData.get('timeline_label') || '').trim();
      feeSummary = String(formData.get('fee_summary') || '').trim();
      summary = String(formData.get('summary') || '').trim();
      contentMarkdown = String(formData.get('content_markdown') || '').trim();
      externalActionLabel = String(formData.get('external_action_label') || '').trim();
      externalActionUrl = String(formData.get('external_action_url') || '').trim();
      isPublished = String(formData.get('is_published') ?? 'true') !== 'false';
      sortOrder = Number(formData.get('sort_order') || 0) || 0;
      allowDuplicate = String(formData.get('allow_duplicate') || 'false') === 'true';
      const uploaded = formData.get('file');
      if (uploaded instanceof File && uploaded.size > 0) {
        file = uploaded;
      }
    } else {
      const body = await req.json();
      title = String(body.title || '').trim();
      subtitle = String(body.subtitle || '').trim();
      slugInput = String(body.slug || '').trim();
      category = String(body.category || 'Visa Support').trim() || 'Visa Support';
      countryBadge = String(body.country_badge || '').trim();
      timelineLabel = String(body.timeline_label || '').trim();
      feeSummary = String(body.fee_summary || '').trim();
      summary = String(body.summary || '').trim();
      contentMarkdown = String(body.content_markdown || '').trim();
      externalActionLabel = String(body.external_action_label || '').trim();
      externalActionUrl = String(body.external_action_url || '').trim();
      isPublished = body.is_published !== false;
      sortOrder = Number(body.sort_order || 0) || 0;
      allowDuplicate = body.allow_duplicate === true || String(body.allow_duplicate || '') === 'true';
    }

    if (!title) {
      return NextResponse.json({ error: 'Document title is required.' }, { status: 400 });
    }

    if (!contentMarkdown && !file && !externalActionUrl) {
      return NextResponse.json(
        { error: 'Please provide readable web content, upload a PDF/DOCX file, or add an external link.' },
        { status: 400 }
      );
    }

    if (!allowDuplicate) {
      const { data: existingDocs, error: existingErr } = await supabaseAdmin
        .from('service_documents')
        .select('id, title, slug, file_name, file_size, is_published');

      if (!existingErr && existingDocs && existingDocs.length > 0) {
        const match = findExistingDuplicate(existingDocs, {
          title,
          fileName: file?.name || null,
          fileSize: file?.size ?? null,
        });

        if (match) {
          const reasonLabel = formatDuplicateReasonLabel(match.reason);
          return NextResponse.json(
            {
              error: `A support document titled "${match.existing.title}" already exists (${reasonLabel}).`,
              code: 'DUPLICATE_SUPPORT_DOCUMENT',
              duplicate: {
                id: match.existing.id,
                title: match.existing.title,
                slug: match.existing.slug,
                file_name: match.existing.file_name ?? null,
                is_published: Boolean(match.existing.is_published),
                reason: match.reason,
                exact_file_size_match: match.exactFileSizeMatch,
              },
            },
            { status: 409 }
          );
        }
      }
    }

    const slug = await ensureUniqueSlug(supabaseAdmin, slugInput || title);

    let fileMeta: {
      file_path: string | null;
      file_name: string | null;
      file_size: number | null;
      mime_type: string | null;
      file_url: string | null;
    } = {
      file_path: null,
      file_name: null,
      file_size: null,
      mime_type: null,
      file_url: null,
    };

    if (file) {
      const uploaded = await uploadSupportDocFile(supabaseAdmin, file, category);
      fileMeta = {
        file_path: uploaded.filePath,
        file_name: uploaded.fileName,
        file_size: uploaded.fileSize,
        mime_type: uploaded.mimeType,
        file_url: uploaded.fileUrl,
      };
    }

    const { data, error } = await supabaseAdmin
      .from('service_documents')
      .insert({
        slug,
        title,
        subtitle: subtitle || null,
        category,
        country_badge: countryBadge || null,
        timeline_label: timelineLabel || null,
        fee_summary: feeSummary || null,
        summary: summary || null,
        content_markdown: contentMarkdown || null,
        external_action_label: externalActionLabel || null,
        external_action_url: externalActionUrl || null,
        ...fileMeta,
        is_published: isPublished,
        sort_order: sortOrder,
      })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ document: data }, { status: 201 });
  } catch (err: any) {
    console.error('POST /api/admin/support-docs error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to save support document.' }, { status: 500 });
  }
}

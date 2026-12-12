import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/adminAuthGuard';
import { extractDocxToMarkdown } from '@/lib/docxExtractor';

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Please select a document file to extract.' }, { status: 400 });
    }

    const lowerName = file.name.toLowerCase();
    const buffer = Buffer.from(await file.arrayBuffer());

    if (lowerName.endsWith('.docx')) {
      const markdown = extractDocxToMarkdown(buffer);
      return NextResponse.json({
        extracted: true,
        format: 'docx',
        markdown,
        fileName: file.name,
      });
    }

    if (lowerName.endsWith('.txt') || lowerName.endsWith('.md')) {
      const markdown = buffer.toString('utf8').trim();
      return NextResponse.json({
        extracted: true,
        format: 'text',
        markdown,
        fileName: file.name,
      });
    }

    return NextResponse.json({
      extracted: false,
      format: lowerName.endsWith('.pdf') ? 'pdf' : 'other',
      markdown: '',
      message: 'PDF and image files are attached directly for inline viewing and download. You can optionally add a web summary or formatted text below.',
    });
  } catch (error: any) {
    console.error('Support doc extract error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to read document text.' },
      { status: 500 }
    );
  }
}

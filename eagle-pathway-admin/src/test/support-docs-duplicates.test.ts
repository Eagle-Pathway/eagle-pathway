import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  normalizeDocKey,
  findExistingDuplicate,
  findLibraryDuplicates,
  formatDuplicateReasonLabel,
  type SupportDocComparable,
} from '@/lib/supportDocsDuplicates';

const { mockVerifyAdmin, mockFrom, mockEnsureUniqueSlug, mockUploadSupportDocFile } = vi.hoisted(() => ({
  mockVerifyAdmin: vi.fn(),
  mockFrom: vi.fn(),
  mockEnsureUniqueSlug: vi.fn(),
  mockUploadSupportDocFile: vi.fn(),
}));

vi.mock('@/lib/adminAuthGuard', () => ({
  verifyAdminRequest: mockVerifyAdmin,
  getStrictAdminClient: () => ({
    from: mockFrom,
  }),
}));

vi.mock('@/lib/supportDocsHelpers', () => ({
  SUPPORT_DOCS_BUCKET: 'support-documents',
  ensureUniqueSlug: mockEnsureUniqueSlug,
  uploadSupportDocFile: mockUploadSupportDocFile,
}));

import { POST as supportDocsPost } from '../app/api/admin/support-docs/route';

const SAMPLE_DOCS: SupportDocComparable[] = [
  {
    id: 'doc-1',
    slug: 'germany-services-summary',
    title: 'Germany Services Summary',
    file_name: 'Work Visa to germany.docx',
    file_size: 19840,
    is_published: true,
  },
  {
    id: 'doc-2',
    slug: 'germany-services-summary-2',
    title: '  germany   services summary ',
    file_name: 'Germany copy.pdf',
    file_size: 24500,
    is_published: true,
  },
  {
    id: 'doc-3',
    slug: 'china',
    title: 'China',
    file_name: 'China.docx',
    file_size: 21094,
    is_published: true,
  },
];

describe('supportDocsDuplicates helpers', () => {
  it('normalizes whitespace and casing for comparisons', () => {
    expect(normalizeDocKey('  Germany   Services Summary  ')).toBe('germany services summary');
    expect(normalizeDocKey(null)).toBe('');
  });

  it('detects exact title and file matches and respects excludeId', () => {
    const match = findExistingDuplicate(SAMPLE_DOCS, {
      title: 'Germany Services Summary',
      fileName: 'Work Visa to germany.docx',
      fileSize: 19840,
    });
    expect(match?.existing.id).toBe('doc-1');
    expect(match?.reason).toBe('same_title_and_file');
    expect(match?.exactFileSizeMatch).toBe(true);

    const fileOnlyMatch = findExistingDuplicate(SAMPLE_DOCS, {
      title: 'China Guide Updated',
      fileName: 'china.docx',
      fileSize: 21094,
    });
    expect(fileOnlyMatch?.existing.id).toBe('doc-3');
    expect(fileOnlyMatch?.reason).toBe('same_file');

    // Excluding both Germany entries leaves no match for China title
    const selfExcluded = findExistingDuplicate(
      SAMPLE_DOCS,
      { title: 'China', fileName: 'China.docx' },
      'doc-3'
    );
    expect(selfExcluded).toBeNull();
  });

  it('groups duplicate titles and filenames in the existing library', () => {
    const summary = findLibraryDuplicates(SAMPLE_DOCS);
    expect(summary.duplicateIds.has('doc-1')).toBe(true);
    expect(summary.duplicateIds.has('doc-2')).toBe(true);
    expect(summary.duplicateIds.has('doc-3')).toBe(false);
    expect(summary.duplicateReasonsById.get('doc-1')).toEqual(['title']);
    expect(summary.sampleTitles).toContain('Germany Services Summary');
  });

  it('formats readable duplicate reason labels', () => {
    expect(formatDuplicateReasonLabel('same_title_and_file')).toBe('Same title & file name');
    expect(formatDuplicateReasonLabel('same_title')).toBe('Same document title');
    expect(formatDuplicateReasonLabel('same_file')).toBe('Same file name');
  });
});

describe('POST /api/admin/support-docs duplicate guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifyAdmin.mockResolvedValue({ authorized: true, user: { id: 'admin-1' } });
    mockEnsureUniqueSlug.mockResolvedValue('germany-services-summary-3');
  });

  it('returns 409 when a matching document exists and allow_duplicate is not true', async () => {
    mockFrom.mockReturnValue({
      select: vi.fn().mockResolvedValue({ data: SAMPLE_DOCS, error: null }),
    });

    const req = new NextRequest('http://localhost/api/admin/support-docs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Germany Services Summary',
        content_markdown: '# Details',
      }),
    });

    const res = await supportDocsPost(req);
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.code).toBe('DUPLICATE_SUPPORT_DOCUMENT');
    expect(json.duplicate.id).toBe('doc-1');
  });

  it('allows creating a separate copy when allow_duplicate is true', async () => {
    const insertSingle = vi.fn().mockResolvedValue({
      data: { id: 'doc-4', slug: 'germany-services-summary-3', title: 'Germany Services Summary' },
      error: null,
    });
    const insertSelect = vi.fn().mockReturnValue({ single: insertSingle });
    const insertMock = vi.fn().mockReturnValue({ select: insertSelect });

    mockFrom.mockReturnValue({
      insert: insertMock,
    });

    const req = new NextRequest('http://localhost/api/admin/support-docs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Germany Services Summary',
        content_markdown: '# Details',
        allow_duplicate: true,
      }),
    });

    const res = await supportDocsPost(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.document.id).toBe('doc-4');
  });
});

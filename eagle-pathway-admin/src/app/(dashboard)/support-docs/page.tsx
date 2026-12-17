'use client';

import { useState, useEffect, useRef } from 'react';
import { supabase, getAuthHeaders } from '@/lib/supabase';
import { useToast, useConfirm } from '@/components/ui/Feedback';
import {
  Plus,
  Edit2,
  Trash2,
  Eye,
  EyeOff,
  FileText,
  Upload,
  Globe,
  Clock,
  Wallet,
  Copy,
  ExternalLink,
  Search,
  Sparkles,
  X,
  Check,
  FileCheck2,
  AlertTriangle,
} from 'lucide-react';
import {
  findExistingDuplicate,
  findLibraryDuplicates,
  formatDuplicateReasonLabel,
  normalizeDocKey,
  type DuplicateMatchResult,
} from '@/lib/supportDocsDuplicates';

interface ServiceDocument {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  category: string;
  country_badge: string | null;
  timeline_label: string | null;
  fee_summary: string | null;
  summary: string | null;
  content_markdown: string | null;
  external_action_label: string | null;
  external_action_url: string | null;
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  mime_type: string | null;
  file_url: string | null;
  is_published: boolean;
  sort_order: number;
  view_count: number;
  created_at: string;
  updated_at: string;
}

const EMPTY_DOC: Partial<ServiceDocument> = {
  title: '',
  subtitle: '',
  slug: '',
  category: 'Visa Support',
  country_badge: '',
  timeline_label: '',
  fee_summary: '',
  summary: '',
  content_markdown: '',
  external_action_label: '',
  external_action_url: '',
  is_published: true,
  sort_order: 0,
};

const CATEGORIES = [
  'Work Visa Support',
  'Visit & E-Visa',
  'Application Support',
  'Visa Support',
  'General Advisory',
];

type BatchDuplicateAction = 'skip' | 'replace' | 'copy';

interface QueuedUploadItem {
  key: string;
  file: File;
  title: string;
  duplicateAction?: BatchDuplicateAction;
  error?: string;
}

const ACCEPTED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md', '.png', '.jpg', '.jpeg'];

function fileKey(file: File): string {
  return `${file.name}-${file.size}-${file.lastModified}`;
}

function deriveTitleFromFilename(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

function isSupportedSupportFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function getPublicBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location.hostname === 'localhost') {
    return 'http://localhost:3000';
  }
  return process.env.NEXT_PUBLIC_WEB_URL || 'https://web.eaglespathway.com';
}

function formatFileSize(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function SupportDocsAdminPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [docs, setDocs] = useState<ServiceDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState('All');
  const [showDuplicatesOnly, setShowDuplicatesOnly] = useState(false);

  // Modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<ServiceDocument> | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [uploadQueue, setUploadQueue] = useState<QueuedUploadItem[]>([]);
  const [isDropActive, setIsDropActive] = useState(false);
  const [isPageDragActive, setIsPageDragActive] = useState(false);
  const [attachOriginalFile, setAttachOriginalFile] = useState(true);
  const [removeExistingFile, setRemoveExistingFile] = useState(false);
  const [allowDuplicateCopy, setAllowDuplicateCopy] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractNotice, setExtractNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; fileName: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function getBearerOnlyHeaders(): Promise<Record<string, string>> {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
  }

  async function fetchDocs() {
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/support-docs', { headers });
      const json = await res.json();
      if (!res.ok) {
        toast('error', json.error || 'Could not load support documents.');
      } else {
        setDocs(json.documents || []);
      }
    } catch (err: any) {
      toast('error', err?.message || 'Network error loading support documents.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchDocs();
  }, []);

  const openNew = () => {
    setEditing({ ...EMPTY_DOC, sort_order: 0 });
    setPendingFile(null);
    setUploadQueue([]);
    setIsDropActive(false);
    setBatchProgress(null);
    setAttachOriginalFile(true);
    setRemoveExistingFile(false);
    setAllowDuplicateCopy(false);
    setExtractNotice('');
    setIsFormOpen(true);
  };

  const openEdit = (doc: ServiceDocument) => {
    setEditing({ ...doc });
    setPendingFile(null);
    setUploadQueue([]);
    setIsDropActive(false);
    setBatchProgress(null);
    setAttachOriginalFile(true);
    setRemoveExistingFile(false);
    setAllowDuplicateCopy(false);
    setExtractNotice('');
    setIsFormOpen(true);
  };

  const switchToEditingExisting = (existingDoc: ServiceDocument) => {
    setEditing((prev) => ({
      ...existingDoc,
      content_markdown:
        pendingFile && prev?.content_markdown?.trim()
          ? prev.content_markdown
          : existingDoc.content_markdown,
    }));
    setRemoveExistingFile(false);
    setAllowDuplicateCopy(false);
    toast('info', `Switched to updating "${existingDoc.title}".`);
  };

  const field = (key: keyof ServiceDocument, value: string | number | boolean) => {
    if (key === 'title') {
      setAllowDuplicateCopy(false);
    }
    setEditing((prev) => ({ ...(prev || {}), [key]: value }));
  };

  const extractDocumentMarkdown = async (
    file: File
  ): Promise<{ extracted: boolean; markdown: string; message?: string }> => {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.docx') && !lower.endsWith('.txt') && !lower.endsWith('.md')) {
      return { extracted: false, markdown: '' };
    }
    const formData = new FormData();
    formData.append('file', file);
    const headers = await getBearerOnlyHeaders();
    const res = await fetch('/api/admin/support-docs/extract', {
      method: 'POST',
      headers,
      body: formData,
    });
    const json = await res.json();
    if (res.ok && json.extracted && json.markdown) {
      return { extracted: true, markdown: json.markdown };
    }
    return { extracted: false, markdown: '', message: json.message };
  };

  const handleFilePicked = async (file: File | null) => {
    setPendingFile(file);
    setUploadQueue([]);
    setExtractNotice('');
    setAllowDuplicateCopy(false);
    if (!file) return;

    setRemoveExistingFile(false);
    const lower = file.name.toLowerCase();

    if (!editing?.title?.trim()) {
      field('title', deriveTitleFromFilename(file.name));
    }

    if (lower.endsWith('.docx') || lower.endsWith('.txt') || lower.endsWith('.md')) {
      setExtracting(true);
      try {
        const result = await extractDocumentMarkdown(file);
        if (result.extracted && result.markdown) {
          field('content_markdown', result.markdown);
          setExtractNotice(
            `Extracted readable text & tables from "${file.name}". Review or remove any internal notes below before saving.`
          );
          toast('success', 'Document text extracted into Web Content.');
        } else if (result.message) {
          setExtractNotice(result.message);
        }
      } catch {
        setExtractNotice('Could not auto-extract text, but you can still upload the file or type web content.');
      } finally {
        setExtracting(false);
      }
    } else if (lower.endsWith('.pdf')) {
      setAttachOriginalFile(true);
      setExtractNotice(
        'PDF selected — visitors will be able to read it in the embedded PDF viewer and download it. You can also add a short summary or text below.'
      );
    }
  };

  const handleFilesSelected = async (
    fileList: FileList | File[] | null,
    targetEditing?: Partial<ServiceDocument> | null
  ) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList);
    const valid = incoming.filter(isSupportedSupportFile);
    const skippedCount = incoming.length - valid.length;

    if (skippedCount > 0) {
      toast(
        'info',
        `Skipped ${skippedCount} unsupported file(s). Use PDF, DOCX, TXT, MD, PNG, or JPG.`
      );
    }
    if (valid.length === 0) return;

    const currentEditing = targetEditing ?? editing;
    if (currentEditing?.id) {
      await handleFilePicked(valid[0]);
      return;
    }

    // Merge with any existing single file or queue items (deduplicated)
    const existingMap = new Map<string, QueuedUploadItem>();
    if (uploadQueue.length > 0 && !targetEditing) {
      for (const item of uploadQueue) existingMap.set(item.key, item);
    } else if (pendingFile && !targetEditing) {
      existingMap.set(fileKey(pendingFile), {
        key: fileKey(pendingFile),
        file: pendingFile,
        title: currentEditing?.title?.trim() || deriveTitleFromFilename(pendingFile.name),
      });
    }

    for (const f of valid) {
      const k = fileKey(f);
      if (!existingMap.has(k)) {
        const derivedTitle = deriveTitleFromFilename(f.name);
        const libraryMatch = findExistingDuplicate(docs, {
          title: derivedTitle,
          fileName: f.name,
          fileSize: f.size,
        });
        existingMap.set(k, {
          key: k,
          file: f,
          title: derivedTitle,
          duplicateAction: libraryMatch ? 'skip' : undefined,
        });
      }
    }

    const merged = Array.from(existingMap.values());
    if (merged.length === 1) {
      await handleFilePicked(merged[0].file);
      return;
    }

    setPendingFile(null);
    setExtractNotice('');
    setAttachOriginalFile(true);
    setAllowDuplicateCopy(false);
    setUploadQueue(merged);
  };

  const handleRemoveQueuedItem = (key: string) => {
    const remaining = uploadQueue.filter((item) => item.key !== key);
    if (remaining.length === 1) {
      const single = remaining[0];
      setUploadQueue([]);
      setEditing((prev) => ({ ...(prev || {}), title: single.title }));
      handleFilePicked(single.file);
      return;
    }
    setUploadQueue(remaining);
  };

  const getQueueItemMatch = (
    item: QueuedUploadItem,
    index: number
  ): {
    libraryMatch: DuplicateMatchResult<ServiceDocument> | null;
    inQueueDuplicate: boolean;
  } => {
    const libraryMatch = findExistingDuplicate(docs, {
      title: item.title,
      fileName: item.file.name,
      fileSize: item.file.size,
    });
    const normTitle = normalizeDocKey(item.title);
    const inQueueDuplicate =
      Boolean(normTitle) &&
      uploadQueue.some((other, otherIdx) => otherIdx < index && normalizeDocKey(other.title) === normTitle);
    return { libraryMatch, inQueueDuplicate };
  };

  const handleBatchPublish = async () => {
    if (!editing || uploadQueue.length === 0) return;
    if (uploadQueue.some((item) => !item.title.trim())) {
      toast('error', 'Every queued file needs a document title.');
      return;
    }

    const activeItems = uploadQueue
      .map((item, idx) => ({ item, ...getQueueItemMatch(item, idx) }))
      .filter(({ item, libraryMatch, inQueueDuplicate }) => {
        const isDup = Boolean(libraryMatch) || inQueueDuplicate;
        const action: BatchDuplicateAction = item.duplicateAction || (isDup ? 'skip' : 'copy');
        return !isDup || action !== 'skip';
      });

    if (activeItems.length === 0) {
      toast('info', 'All queued files are duplicates marked as Skip. Choose Replace/Copy or add new files.');
      return;
    }

    setSaving(true);
    const headers = await getBearerOnlyHeaders();
    const failedItems: QueuedUploadItem[] = [];
    let successCount = 0;
    let replacedCount = 0;
    const skippedDuplicates = uploadQueue.length - activeItems.length;

    try {
      for (let i = 0; i < activeItems.length; i++) {
        const { item, libraryMatch, inQueueDuplicate } = activeItems[i];
        const isDup = Boolean(libraryMatch) || inQueueDuplicate;
        const action: BatchDuplicateAction = item.duplicateAction || (isDup ? 'skip' : 'copy');

        setBatchProgress({
          current: i + 1,
          total: activeItems.length,
          fileName: item.file.name,
        });

        try {
          let markdown = '';
          const lower = item.file.name.toLowerCase();
          if (lower.endsWith('.docx') || lower.endsWith('.txt') || lower.endsWith('.md')) {
            try {
              const extracted = await extractDocumentMarkdown(item.file);
              markdown = extracted.markdown || '';
            } catch {
              // Non-fatal: still attach file if extraction fails
            }
          }

          const shouldReplace = action === 'replace' && Boolean(libraryMatch?.existing.id);
          const formData = new FormData();
          formData.append('title', item.title.trim());
          formData.append('category', editing.category?.trim() || 'Visa Support');
          formData.append('is_published', String(editing.is_published ?? true));

          if (shouldReplace && libraryMatch) {
            if (editing.subtitle?.trim()) formData.append('subtitle', editing.subtitle.trim());
            if (editing.country_badge?.trim()) formData.append('country_badge', editing.country_badge.trim());
            if (editing.timeline_label?.trim()) formData.append('timeline_label', editing.timeline_label.trim());
            if (editing.fee_summary?.trim()) formData.append('fee_summary', editing.fee_summary.trim());
            if (editing.summary?.trim()) formData.append('summary', editing.summary.trim());
            if (markdown) formData.append('content_markdown', markdown);
          } else {
            formData.append('subtitle', editing.subtitle?.trim() || '');
            formData.append('country_badge', editing.country_badge?.trim() || '');
            formData.append('timeline_label', editing.timeline_label?.trim() || '');
            formData.append('fee_summary', editing.fee_summary?.trim() || '');
            formData.append('summary', editing.summary?.trim() || '');
            formData.append('content_markdown', markdown);
            formData.append('sort_order', '0');
            if (action === 'copy' && isDup) {
              formData.append('allow_duplicate', 'true');
            }
          }

          if (attachOriginalFile || !markdown) {
            formData.append('file', item.file);
          }

          const targetUrl =
            shouldReplace && libraryMatch
              ? `/api/admin/support-docs/${libraryMatch.existing.id}`
              : '/api/admin/support-docs';
          const res = await fetch(targetUrl, {
            method: shouldReplace ? 'PATCH' : 'POST',
            headers,
            body: formData,
          });
          const json = await res.json();
          if (!res.ok) {
            failedItems.push({ ...item, error: json.error || 'Upload failed' });
          } else {
            successCount++;
            if (shouldReplace) replacedCount++;
          }
        } catch (err: any) {
          failedItems.push({ ...item, error: err?.message || 'Upload failed' });
        }
      }

      await fetchDocs();

      if (failedItems.length === 0) {
        const parts: string[] = [];
        const createdCount = successCount - replacedCount;
        if (createdCount > 0) parts.push(`published ${createdCount}`);
        if (replacedCount > 0) parts.push(`updated ${replacedCount}`);
        if (skippedDuplicates > 0) parts.push(`skipped ${skippedDuplicates} duplicate(s)`);
        toast('success', `Completed batch: ${parts.join(', ')}.`);
        setIsFormOpen(false);
        setEditing(null);
        setUploadQueue([]);
      } else {
        setUploadQueue(failedItems);
        toast(
          'error',
          `Completed ${successCount} document(s); ${failedItems.length} failed — fix or retry below.`
        );
      }
    } finally {
      setBatchProgress(null);
      setSaving(false);
    }
  };

  const singleDuplicateMatch =
    isFormOpen && editing && uploadQueue.length <= 1
      ? findExistingDuplicate(
          docs,
          {
            title: editing.title,
            fileName: pendingFile?.name || null,
            fileSize: pendingFile?.size ?? null,
          },
          editing.id
        )
      : null;

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.title?.trim()) {
      toast('error', 'Title is required.');
      return;
    }

    const willUploadFile = Boolean(pendingFile && attachOriginalFile);
    const willHaveFile = willUploadFile || (Boolean(editing.file_url) && !removeExistingFile);
    if (!editing.content_markdown?.trim() && !willHaveFile && !editing.external_action_url?.trim()) {
      toast('error', 'Add readable Web Content, attach a file, or enter an external link.');
      return;
    }

    let allowDupFlag = allowDuplicateCopy;
    if (singleDuplicateMatch && !allowDuplicateCopy) {
      const reasonText = formatDuplicateReasonLabel(singleDuplicateMatch.reason);
      const ok = await confirm({
        title: 'Possible duplicate document',
        message: `"${singleDuplicateMatch.existing.title}" already exists in Support Docs (${reasonText}). To avoid duplicate cards on the public page, cancel and click "Edit Existing Instead", or continue to save a separate copy.`,
        confirmLabel: 'Save as Separate Copy',
      });
      if (!ok) return;
      allowDupFlag = true;
    }

    setSaving(true);
    try {
      const formData = new FormData();
      formData.append('title', editing.title.trim());
      formData.append('subtitle', editing.subtitle?.trim() || '');
      formData.append('slug', editing.slug?.trim() || '');
      formData.append('category', editing.category?.trim() || 'Visa Support');
      formData.append('country_badge', editing.country_badge?.trim() || '');
      formData.append('timeline_label', editing.timeline_label?.trim() || '');
      formData.append('fee_summary', editing.fee_summary?.trim() || '');
      formData.append('summary', editing.summary?.trim() || '');
      formData.append('content_markdown', editing.content_markdown?.trim() || '');
      formData.append('external_action_label', editing.external_action_label?.trim() || '');
      formData.append('external_action_url', editing.external_action_url?.trim() || '');
      formData.append('is_published', String(editing.is_published ?? true));
      formData.append('sort_order', String(Number(editing.sort_order ?? 0) || 0));
      if (!editing.id && allowDupFlag) {
        formData.append('allow_duplicate', 'true');
      }

      if (willUploadFile && pendingFile) {
        formData.append('file', pendingFile);
      }
      if (removeExistingFile) {
        formData.append('remove_file', 'true');
      }

      const headers = await getBearerOnlyHeaders();
      const url = editing.id
        ? `/api/admin/support-docs/${editing.id}`
        : '/api/admin/support-docs';
      const method = editing.id ? 'PATCH' : 'POST';

      const res = await fetch(url, { method, headers, body: formData });
      const json = await res.json();

      if (!res.ok) {
        toast('error', json.error || 'Failed to save support document.');
        return;
      }

      toast('success', editing.id ? 'Support document updated.' : 'Support document published.');
      setIsFormOpen(false);
      setEditing(null);
      setPendingFile(null);
      fetchDocs();
    } catch (err: any) {
      toast('error', err?.message || 'Unexpected error saving document.');
    } finally {
      setSaving(false);
    }
  };

  const togglePublished = async (doc: ServiceDocument) => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/support-docs/${doc.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ is_published: !doc.is_published }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast('error', json.error || 'Failed to update visibility.');
        return;
      }
      toast('success', `Document is now ${!doc.is_published ? 'published live' : 'hidden'}.`);
      fetchDocs();
    } catch (err: any) {
      toast('error', err?.message || 'Failed to update visibility.');
    }
  };

  const handleDelete = async (doc: ServiceDocument) => {
    const ok = await confirm({
      title: 'Delete this support document?',
      message: `"${doc.title}" will be removed from the public web page and its uploaded file deleted.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/support-docs/${doc.id}`, {
        method: 'DELETE',
        headers,
      });
      const json = await res.json();
      if (!res.ok) {
        toast('error', json.error || 'Failed to delete document.');
        return;
      }
      toast('success', 'Support document deleted.');
      fetchDocs();
    } catch (err: any) {
      toast('error', err?.message || 'Failed to delete document.');
    }
  };

  const copyPublicLink = async (doc: ServiceDocument) => {
    const link = `${getPublicBaseUrl()}/support-services?doc=${encodeURIComponent(doc.slug)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(doc.id);
      toast('success', 'Public visitor link copied to clipboard.');
      setTimeout(() => setCopiedId((curr) => (curr === doc.id ? null : curr)), 2000);
    } catch {
      toast('info', link);
    }
  };

  const libraryDuplicates = findLibraryDuplicates(docs);
  const categories = ['All', ...Array.from(new Set(docs.map((d) => d.category).filter(Boolean)))];
  const filtered = docs.filter((d) => {
    const matchesCat = filterCat === 'All' || d.category === filterCat;
    const matchesDup = !showDuplicatesOnly || libraryDuplicates.duplicateIds.has(d.id);
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      d.title.toLowerCase().includes(q) ||
      (d.country_badge || '').toLowerCase().includes(q) ||
      (d.summary || '').toLowerCase().includes(q) ||
      (d.file_name || '').toLowerCase().includes(q);
    return matchesCat && matchesDup && matchesSearch;
  });

  const publishedCount = docs.filter((d) => d.is_published).length;
  const hiddenCount = docs.length - publishedCount;
  const totalViews = docs.reduce((sum, d) => sum + (d.view_count || 0), 0);

  return (
    <div
      className="space-y-6 animate-in fade-in duration-200 relative"
      onDragOver={(e) => {
        if (!isFormOpen && e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          setIsPageDragActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (!isFormOpen && e.currentTarget === e.target) {
          setIsPageDragActive(false);
        }
      }}
      onDrop={(e) => {
        if (!isFormOpen && e.dataTransfer?.files?.length) {
          e.preventDefault();
          setIsPageDragActive(false);
          const freshEditing = { ...EMPTY_DOC, sort_order: 0 };
          setEditing(freshEditing);
          setAllowDuplicateCopy(false);
          setIsFormOpen(true);
          handleFilesSelected(e.dataTransfer.files, freshEditing);
        }
      }}
    >
      {isPageDragActive && !isFormOpen && (
        <div className="fixed inset-0 z-40 bg-brand-blue/10 backdrop-blur-2xs border-4 border-dashed border-brand-blue flex items-center justify-center pointer-events-none">
          <div className="bg-white rounded-2xl shadow-xl border border-blue-200 px-8 py-6 text-center space-y-2">
            <Upload className="w-8 h-8 text-brand-blue mx-auto" />
            <p className="text-sm font-bold text-slate-900">Drop PDF or Word files to upload</p>
            <p className="text-xs text-slate-500">Drop one or multiple files at once</p>
          </div>
        </div>
      )}
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Office &amp; Walk-In Visitor Portal
          </p>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
            Visa &amp; Support Documents
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Upload PDF/DOCX handouts or publish rich web guides. Live documents appear immediately at{' '}
            <a
              href={`${getPublicBaseUrl()}/support-services`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand-blue font-semibold hover:underline"
            >
              /support-services
            </a>{' '}
            with zero printing needed.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <a
            href={`${getPublicBaseUrl()}/support-services`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-200 text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 shadow-xs"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>View Public Page</span>
          </a>
          <button
            onClick={openNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-lg shadow-xs hover:bg-slate-800 transition-all text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>Upload Support Doc</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Total Docs</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">{docs.length}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Published Live</p>
          <p className="text-2xl font-bold text-emerald-700 mt-1">{publishedCount}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Hidden Drafts</p>
          <p className="text-2xl font-bold text-slate-700 mt-1">{hiddenCount}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Visitor Views</p>
          <p className="text-2xl font-bold text-brand-blue mt-1">{totalViews}</p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-xs flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, country, or keyword..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setFilterCat(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                filterCat === cat
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Duplicate Library Alert Banner */}
      {libraryDuplicates.duplicateIds.size > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <span className="font-bold">
                {libraryDuplicates.duplicateIds.size} documents share a duplicate title or file name
              </span>
              {libraryDuplicates.sampleTitles.length > 0 && (
                <span className="text-amber-800">
                  {' '}
                  (e.g. {libraryDuplicates.sampleTitles.map((t) => `"${t}"`).join(', ')})
                </span>
              )}
              <span className="text-amber-800"> — review and delete extra copies to keep /support-services clean.</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowDuplicatesOnly((prev) => !prev)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-all ${
              showDuplicatesOnly
                ? 'bg-amber-900 text-white'
                : 'bg-white border border-amber-300 text-amber-900 hover:bg-amber-100'
            }`}
          >
            {showDuplicatesOnly
              ? 'Show All Documents'
              : `Show Duplicates Only (${libraryDuplicates.duplicateIds.size})`}
          </button>
        </div>
      )}

      {/* Document Cards */}
      {loading ? (
        <div className="text-center text-slate-400 py-16 text-xs">Loading support documents…</div>
      ) : filtered.length === 0 ? (
        <div className="text-center text-slate-500 py-16 border border-dashed border-slate-200 rounded-xl bg-white text-xs space-y-2">
          <FileCheck2 className="w-8 h-8 mx-auto text-slate-300" />
          <p className="font-semibold text-slate-700">No support documents found.</p>
          <p className="text-slate-400">Upload a PDF, DOCX, or create a formatted web guide for office visitors.</p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((doc) => {
            const dupKinds = libraryDuplicates.duplicateReasonsById.get(doc.id);
            return (
            <div
              key={doc.id}
              className={`bg-white rounded-xl border p-5 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between gap-4 ${
                dupKinds?.length ? 'border-amber-300 ring-1 ring-amber-200/70' : 'border-slate-200/80'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-brand-blue border border-blue-200/70">
                      {doc.category}
                    </span>
                    {doc.country_badge && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                        <Globe className="w-3 h-3" />
                        {doc.country_badge}
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        doc.is_published
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {doc.is_published ? 'Published' : 'Hidden'}
                    </span>
                    {dupKinds?.length ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-300">
                        <AlertTriangle className="w-3 h-3 text-amber-600" />
                        Duplicate ({dupKinds.map((k) => (k === 'title' ? 'Same Title' : 'Same File')).join(' & ')})
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[11px] text-slate-400 font-medium shrink-0">
                    #{doc.sort_order} · {doc.view_count ?? 0} views
                  </span>
                </div>

                <div>
                  <h3 className="font-bold text-sm text-slate-900 leading-snug">{doc.title}</h3>
                  {doc.subtitle && <p className="text-xs text-slate-500 mt-0.5">{doc.subtitle}</p>}
                </div>

                {doc.summary && (
                  <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">{doc.summary}</p>
                )}

                <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 pt-1">
                  {doc.timeline_label && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {doc.timeline_label}
                    </span>
                  )}
                  {doc.fee_summary && (
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <Wallet className="w-3.5 h-3.5 text-amber-600" />
                      {doc.fee_summary}
                    </span>
                  )}
                  {doc.file_name && (
                    <span className="inline-flex items-center gap-1 text-brand-blue font-medium">
                      <FileText className="w-3.5 h-3.5" />
                      {doc.file_name} {doc.file_size ? `(${formatFileSize(doc.file_size)})` : ''}
                    </span>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-3 text-xs">
                <button
                  onClick={() => openEdit(doc)}
                  className="inline-flex items-center gap-1 font-semibold text-brand-blue hover:underline"
                >
                  <Edit2 className="w-3.5 h-3.5" /> Edit
                </button>
                <button
                  onClick={() => togglePublished(doc)}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:underline"
                >
                  {doc.is_published ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" /> Hide
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" /> Publish
                    </>
                  )}
                </button>
                <button
                  onClick={() => copyPublicLink(doc)}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                >
                  {copiedId === doc.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy Link
                    </>
                  )}
                </button>
                <a
                  href={`${getPublicBaseUrl()}/support-services?doc=${encodeURIComponent(doc.slug)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-brand-blue"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open
                </a>
                <button
                  onClick={() => handleDelete(doc)}
                  className="inline-flex items-center gap-1 font-medium text-rose-600 hover:underline ml-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {/* Upload / Edit Modal */}
      {isFormOpen && editing && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-2xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Support Service CMS
                </p>
                <h2 className="text-base font-bold text-slate-900">
                  {editing.id ? 'Edit Support Document' : 'Upload New Support Document'}
                </h2>
              </div>
              <button
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {/* Drag & Drop + Multi-File Upload Box */}
              <div
                onDragEnter={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDropActive(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!isDropActive) setIsDropActive(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setIsDropActive(false);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDropActive(false);
                  if (e.dataTransfer?.files?.length) {
                    handleFilesSelected(e.dataTransfer.files);
                  }
                }}
                className={`rounded-xl border-2 border-dashed p-4 space-y-2.5 transition-all ${
                  isDropActive
                    ? 'border-brand-blue bg-blue-50/70'
                    : 'border-slate-300 bg-slate-50/70 hover:border-slate-400'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Upload className="w-4 h-4 text-brand-blue" />
                      {editing.id
                        ? 'Drag & Drop or Choose File to Replace (Optional)'
                        : 'Drag & Drop or Select Multiple Files (PDF, DOCX, TXT, Image)'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Drop one file for full single-page editing, or drop multiple files to batch-publish them together.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-800 hover:border-brand-blue hover:text-brand-blue shrink-0"
                  >
                    {extracting
                      ? 'Reading file…'
                      : uploadQueue.length > 0
                      ? 'Add More Files'
                      : pendingFile
                      ? 'Add / Change File'
                      : editing.id
                      ? 'Choose File'
                      : 'Choose Files'}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple={!editing.id}
                    className="hidden"
                    accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg"
                    onChange={(e) => {
                      handleFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>

                {uploadQueue.length > 1 && (() => {
                  const queueMatchDetails = uploadQueue.map((item, idx) => ({
                    item,
                    idx,
                    ...getQueueItemMatch(item, idx),
                  }));
                  const duplicateItemsCount = queueMatchDetails.filter(
                    (d) => Boolean(d.libraryMatch) || d.inQueueDuplicate
                  ).length;
                  const existingDupCount = queueMatchDetails.filter((d) => Boolean(d.libraryMatch)).length;

                  return (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-brand-blue">
                          {uploadQueue.length} files queued for batch publish
                        </span>
                        {duplicateItemsCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-semibold">
                            <AlertTriangle className="w-3 h-3 text-amber-700" />
                            {duplicateItemsCount} duplicate{duplicateItemsCount === 1 ? '' : 's'} detected
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        {existingDupCount > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setUploadQueue((prev) =>
                                  prev.filter((q, qIdx) => {
                                    const m = getQueueItemMatch(q, qIdx);
                                    return !m.libraryMatch && !m.inQueueDuplicate;
                                  })
                                )
                              }
                              className="font-semibold text-amber-800 hover:underline"
                            >
                              Skip duplicates
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setUploadQueue((prev) =>
                                  prev.map((q, qIdx) => {
                                    const m = getQueueItemMatch(q, qIdx);
                                    return m.libraryMatch ? { ...q, duplicateAction: 'replace' } : q;
                                  })
                                )
                              }
                              className="font-semibold text-brand-blue hover:underline"
                            >
                              Replace all existing
                            </button>
                          </>
                        )}
                        <label className="inline-flex items-center gap-1.5 font-medium text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={attachOriginalFile}
                            onChange={(e) => setAttachOriginalFile(e.target.checked)}
                            className="rounded border-slate-300 text-brand-blue"
                          />
                          Keep downloadable files
                        </label>
                        <button
                          type="button"
                          onClick={() => setUploadQueue([])}
                          className="font-semibold text-rose-600 hover:underline"
                        >
                          Clear all
                        </button>
                      </div>
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                      {queueMatchDetails.map(({ item, idx, libraryMatch, inQueueDuplicate }) => {
                        const isDup = Boolean(libraryMatch) || inQueueDuplicate;
                        const activeAction: BatchDuplicateAction =
                          item.duplicateAction || (isDup ? 'skip' : 'copy');

                        return (
                        <div
                          key={item.key}
                          className={`bg-white border rounded-lg p-2.5 flex items-start gap-2.5 ${
                            item.error
                              ? 'border-rose-300 bg-rose-50/40'
                              : isDup
                              ? 'border-amber-300 bg-amber-50/40'
                              : 'border-slate-200'
                          }`}
                        >
                          <FileText className="w-4 h-4 text-brand-blue shrink-0 mt-1.5" />
                          <div className="flex-1 min-w-0 space-y-1">
                            <input
                              type="text"
                              value={item.title}
                              onChange={(e) => {
                                const val = e.target.value;
                                setUploadQueue((prev) =>
                                  prev.map((q, qIdx) => (qIdx === idx ? { ...q, title: val } : q))
                                );
                              }}
                              placeholder="Document title *"
                              className="w-full px-2 py-1 border border-slate-200 rounded text-xs font-semibold text-slate-900 focus:border-brand-blue focus:outline-none"
                            />
                            <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                              <span className="truncate">{item.file.name}</span>
                              <span>·</span>
                              <span className="shrink-0">{formatFileSize(item.file.size)}</span>
                              {item.error && (
                                <span className="text-rose-600 font-semibold truncate">
                                  — {item.error}
                                </span>
                              )}
                            </div>
                            {isDup && (
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <span className="text-[10px] font-semibold text-amber-800 inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                  {libraryMatch
                                    ? `Matches "${libraryMatch.existing.title}" (${formatDuplicateReasonLabel(libraryMatch.reason)})`
                                    : 'Duplicate title inside this batch'}
                                </span>
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setUploadQueue((prev) =>
                                        prev.map((q, qIdx) =>
                                          qIdx === idx ? { ...q, duplicateAction: 'skip' } : q
                                        )
                                      )
                                    }
                                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                      activeAction === 'skip'
                                        ? 'bg-slate-800 text-white border-slate-800'
                                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                                    }`}
                                  >
                                    Skip
                                  </button>
                                  {libraryMatch && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setUploadQueue((prev) =>
                                          prev.map((q, qIdx) =>
                                            qIdx === idx ? { ...q, duplicateAction: 'replace' } : q
                                          )
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                        activeAction === 'replace'
                                          ? 'bg-brand-blue text-white border-brand-blue'
                                          : 'bg-white text-brand-blue border-blue-200 hover:bg-blue-50'
                                      }`}
                                    >
                                      Replace existing
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setUploadQueue((prev) =>
                                        prev.map((q, qIdx) =>
                                          qIdx === idx ? { ...q, duplicateAction: 'copy' } : q
                                        )
                                      )
                                    }
                                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                      activeAction === 'copy'
                                        ? 'bg-amber-700 text-white border-amber-700'
                                        : 'bg-white text-amber-800 border-amber-300 hover:bg-amber-50'
                                    }`}
                                  >
                                    Save copy
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveQueuedItem(item.key)}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                            title="Remove file"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        );
                      })}
                    </div>
                  </div>
                  );
                })()}

                {uploadQueue.length === 0 && (pendingFile || (editing.file_name && !removeExistingFile)) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs">
                    <span className="font-medium text-slate-700 truncate">
                      Selected: {pendingFile ? pendingFile.name : editing.file_name}
                    </span>
                    <div className="flex items-center gap-3">
                      {pendingFile && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={attachOriginalFile}
                            onChange={(e) => setAttachOriginalFile(e.target.checked)}
                            className="rounded border-slate-300 text-brand-blue"
                          />
                          Keep downloadable file
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPendingFile(null);
                          setRemoveExistingFile(true);
                          setExtractNotice('');
                        }}
                        className="text-[11px] font-semibold text-rose-600 hover:underline"
                      >
                        Remove file
                      </button>
                    </div>
                  </div>
                )}

                {extractNotice && (
                  <div className="flex items-start gap-2 rounded-lg bg-blue-50 border border-blue-200/70 px-3 py-2 text-[11px] text-brand-blue font-medium">
                    <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{extractNotice}</span>
                  </div>
                )}

                {singleDuplicateMatch && (
                  <div className="rounded-lg bg-amber-50 border border-amber-300 px-3.5 py-2.5 space-y-2">
                    <div className="flex items-start gap-2 text-xs text-amber-950">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-bold">
                          Possible duplicate detected ({formatDuplicateReasonLabel(singleDuplicateMatch.reason)})
                        </p>
                        <p className="text-[11px] text-amber-900">
                          Matches existing{' '}
                          <span className="font-semibold">
                            {singleDuplicateMatch.existing.is_published ? 'Published' : 'Hidden'}
                          </span>{' '}
                          document:{' '}
                          <span className="font-semibold">&ldquo;{singleDuplicateMatch.existing.title}&rdquo;</span>
                          {singleDuplicateMatch.existing.file_name
                            ? ` (${singleDuplicateMatch.existing.file_name})`
                            : ''}
                          .
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
                      <button
                        type="button"
                        onClick={() => switchToEditingExisting(singleDuplicateMatch.existing)}
                        className="px-2.5 py-1 rounded-md bg-white border border-amber-400 text-[11px] font-semibold text-amber-950 hover:bg-amber-100"
                      >
                        Edit Existing Instead
                      </button>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-900 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowDuplicateCopy}
                          onChange={(e) => setAllowDuplicateCopy(e.target.checked)}
                          className="rounded border-amber-400 text-amber-700"
                        />
                        Save anyway as a separate copy
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Metadata Grid: Shared batch settings when 2+ files queued, full form otherwise */}
              {uploadQueue.length > 1 ? (
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Category (Applied to All)
                    </label>
                    <select
                      value={editing.category || 'Visa Support'}
                      onChange={(e) => field('category', e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Country / Destination Badge (Optional)
                    </label>
                    <input
                      type="text"
                      value={editing.country_badge || ''}
                      onChange={(e) => field('country_badge', e.target.value)}
                      placeholder="e.g. Germany, Romania, Albania"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Processing Timeline (Optional)
                    </label>
                    <input
                      type="text"
                      value={editing.timeline_label || ''}
                      onChange={(e) => field('timeline_label', e.target.value)}
                      placeholder="e.g. 3 Weeks / Up to 6 Months"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center pt-5">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editing.is_published ?? true}
                        onChange={(e) => field('is_published', e.target.checked)}
                        className="rounded border-slate-300 text-brand-blue"
                      />
                      Publish All Live to Visitors Immediately
                    </label>
                  </div>
                </div>
              ) : (
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Title *</label>
                  <input
                    type="text"
                    value={editing.title || ''}
                    onChange={(e) => field('title', e.target.value)}
                    placeholder="e.g. Germany Work Visa & Chancenkarte Guide"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Subtitle / Tagline</label>
                  <input
                    type="text"
                    value={editing.subtitle || ''}
                    onChange={(e) => field('subtitle', e.target.value)}
                    placeholder="e.g. Points-based Opportunity Card Guide"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={editing.category || 'Visa Support'}
                    onChange={(e) => field('category', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Country / Destination Badge</label>
                  <input
                    type="text"
                    value={editing.country_badge || ''}
                    onChange={(e) => field('country_badge', e.target.value)}
                    placeholder="e.g. Germany, Romania, Albania"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Processing Timeline</label>
                  <input
                    type="text"
                    value={editing.timeline_label || ''}
                    onChange={(e) => field('timeline_label', e.target.value)}
                    placeholder="e.g. 3 Weeks / Up to 6 Months"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Fee Summary Badge</label>
                  <input
                    type="text"
                    value={editing.fee_summary || ''}
                    onChange={(e) => field('fee_summary', e.target.value)}
                    placeholder="e.g. 250,000 ETB Package / 650,000 ETB"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">URL Slug (Optional)</label>
                  <input
                    type="text"
                    value={editing.slug || ''}
                    onChange={(e) => field('slug', e.target.value)}
                    placeholder="auto-generated from title"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Short Card Summary</label>
                  <textarea
                    rows={2}
                    value={editing.summary || ''}
                    onChange={(e) => field('summary', e.target.value)}
                    placeholder="1–2 sentence overview displayed in the service list card..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Web Content (Amharic / English Markdown — headings, bullets &amp; tables supported)
                  </label>
                  <textarea
                    rows={10}
                    value={editing.content_markdown || ''}
                    onChange={(e) => field('content_markdown', e.target.value)}
                    placeholder="# Service Title&#10;&#10;Write or paste full guide details, checklists, and fee tables here..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono leading-relaxed focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Action Button Label (Optional)</label>
                  <input
                    type="text"
                    value={editing.external_action_label || ''}
                    onChange={(e) => field('external_action_label', e.target.value)}
                    placeholder="e.g. Register Online Now"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Action Button URL (Optional)</label>
                  <input
                    type="url"
                    value={editing.external_action_url || ''}
                    onChange={(e) => field('external_action_url', e.target.value)}
                    placeholder="https://forms.gle/..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Display Order</label>
                  <input
                    type="number"
                    value={editing.sort_order ?? 0}
                    onChange={(e) => field('sort_order', Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-blue/20 focus:outline-none"
                  />
                </div>

                <div className="flex items-center pt-5">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editing.is_published ?? true}
                      onChange={(e) => field('is_published', e.target.checked)}
                      className="rounded border-slate-300 text-brand-blue"
                    />
                    Publish Live to Visitors Immediately
                  </label>
                </div>
              </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between gap-3 bg-slate-50/70">
              <div className="text-xs text-slate-500 truncate">
                {batchProgress
                  ? `Uploading ${batchProgress.current} of ${batchProgress.total}: ${batchProgress.fileName}`
                  : ''}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  disabled={saving}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-white disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={uploadQueue.length > 1 ? handleBatchPublish : handleSave}
                  disabled={saving || extracting}
                  className="px-5 py-2 rounded-xl bg-brand-blue text-white text-xs font-semibold hover:bg-brand-blue/90 disabled:opacity-50"
                >
                  {batchProgress
                    ? `Publishing ${batchProgress.current}/${batchProgress.total}…`
                    : saving
                    ? 'Saving…'
                    : uploadQueue.length > 1
                    ? `Publish ${uploadQueue.length} Documents`
                    : editing.id
                    ? 'Save Changes'
                    : 'Publish Document'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

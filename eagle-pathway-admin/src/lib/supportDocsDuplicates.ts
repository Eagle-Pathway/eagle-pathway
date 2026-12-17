export interface SupportDocComparable {
  id: string;
  slug?: string | null;
  title: string;
  file_name?: string | null;
  file_size?: number | null;
  is_published?: boolean;
}

export type DuplicateMatchReason = 'same_title_and_file' | 'same_title' | 'same_file';

export interface DuplicateMatchResult<T extends SupportDocComparable = SupportDocComparable> {
  existing: T;
  reason: DuplicateMatchReason;
  exactFileSizeMatch: boolean;
}

export interface LibraryDuplicatesSummary {
  duplicateIds: Set<string>;
  duplicateReasonsById: Map<string, ('title' | 'file')[]>;
  duplicateGroupCount: number;
  sampleTitles: string[];
}

/**
 * Normalizes a support document title or filename for case- and whitespace-insensitive comparison.
 */
export function normalizeDocKey(value?: string | null): string {
  return (value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Finds the strongest matching existing support document by normalized title and/or filename.
 */
export function findExistingDuplicate<T extends SupportDocComparable>(
  docs: readonly T[],
  candidate: {
    title?: string | null;
    fileName?: string | null;
    fileSize?: number | null;
  },
  excludeId?: string
): DuplicateMatchResult<T> | null {
  const candTitle = normalizeDocKey(candidate.title);
  const candFile = normalizeDocKey(candidate.fileName);

  if (!candTitle && !candFile) {
    return null;
  }

  let bestTitleOnly: DuplicateMatchResult<T> | null = null;
  let bestFileOnly: DuplicateMatchResult<T> | null = null;

  for (const doc of docs) {
    if (excludeId && doc.id === excludeId) continue;

    const titleMatch = Boolean(candTitle && normalizeDocKey(doc.title) === candTitle);
    const fileMatch = Boolean(candFile && normalizeDocKey(doc.file_name) === candFile);
    const exactFileSizeMatch = Boolean(
      fileMatch &&
        typeof candidate.fileSize === 'number' &&
        typeof doc.file_size === 'number' &&
        candidate.fileSize === doc.file_size
    );

    if (titleMatch && fileMatch) {
      return { existing: doc, reason: 'same_title_and_file', exactFileSizeMatch };
    }
    if (titleMatch && !bestTitleOnly) {
      bestTitleOnly = { existing: doc, reason: 'same_title', exactFileSizeMatch: false };
    }
    if (fileMatch && !bestFileOnly) {
      bestFileOnly = { existing: doc, reason: 'same_file', exactFileSizeMatch };
    }
  }

  return bestTitleOnly || bestFileOnly;
}

/**
 * Identifies existing support documents in the library that share a title or attached filename.
 */
export function findLibraryDuplicates<T extends SupportDocComparable>(
  docs: readonly T[]
): LibraryDuplicatesSummary {
  const byTitle = new Map<string, T[]>();
  const byFile = new Map<string, T[]>();

  for (const doc of docs) {
    const tKey = normalizeDocKey(doc.title);
    if (tKey) {
      const list = byTitle.get(tKey) || [];
      list.push(doc);
      byTitle.set(tKey, list);
    }

    const fKey = normalizeDocKey(doc.file_name);
    if (fKey) {
      const list = byFile.get(fKey) || [];
      list.push(doc);
      byFile.set(fKey, list);
    }
  }

  const duplicateIds = new Set<string>();
  const duplicateReasonsById = new Map<string, ('title' | 'file')[]>();
  const sampleTitles: string[] = [];
  let duplicateGroupCount = 0;

  const markGroup = (items: T[], kind: 'title' | 'file') => {
    duplicateGroupCount += 1;
    for (const item of items) {
      duplicateIds.add(item.id);
      const reasons = duplicateReasonsById.get(item.id) || [];
      if (!reasons.includes(kind)) {
        reasons.push(kind);
        duplicateReasonsById.set(item.id, reasons);
      }
    }
  };

  for (const group of byTitle.values()) {
    if (group.length > 1) {
      markGroup(group, 'title');
      if (sampleTitles.length < 3) {
        sampleTitles.push(group[0].title);
      }
    }
  }

  for (const group of byFile.values()) {
    if (group.length > 1) {
      markGroup(group, 'file');
      if (sampleTitles.length < 3 && !sampleTitles.includes(group[0].title)) {
        sampleTitles.push(group[0].title);
      }
    }
  }

  return {
    duplicateIds,
    duplicateReasonsById,
    duplicateGroupCount,
    sampleTitles,
  };
}

/**
 * Returns a concise human-readable label explaining why a document matched as a duplicate.
 */
export function formatDuplicateReasonLabel(reason: DuplicateMatchReason): string {
  switch (reason) {
    case 'same_title_and_file':
      return 'Same title & file name';
    case 'same_title':
      return 'Same document title';
    case 'same_file':
      return 'Same file name';
  }
}

export interface ExportHistoryEntry {
  id: string;
  projectId: string;
  projectName: string;
  fileName: string;
  resolution: string;
  fps: number;
  upscalePreset: string;
  exportedAt: number;

  // Metadata for the persisted rendered output.
  sizeBytes?: number;
  durationSec?: number;
  mimeType?: string;
  coverUrl?: string;
}

export const EXPORTS_OPFS_PROJECT_ID = '__vertex_exports__';

const STORAGE_KEY = 'vertex_export_history_v1';
const MAX_EXPORT_HISTORY = 25;

export function loadExportHistory(): ExportHistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];

    const parsed: unknown = JSON.parse(raw);

    if (!Array.isArray(parsed)) return [];

    return parsed.filter(
      (entry): entry is ExportHistoryEntry =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        typeof (entry as ExportHistoryEntry).id === 'string' &&
        typeof (entry as ExportHistoryEntry).fileName === 'string'
    );
  } catch {
    return [];
  }
}

export function recordExportEntry(
  entry: Omit<ExportHistoryEntry, 'exportedAt'>
): ExportHistoryEntry[] {
  const nextEntry: ExportHistoryEntry = {
    ...entry,
    exportedAt: Date.now(),
  };

  const previous = loadExportHistory();

  const updated = [
    nextEntry,
    ...previous.filter((item) => item.id !== nextEntry.id),
  ].slice(0, MAX_EXPORT_HISTORY);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Metadata storage failure must not crash the editor.
  }

  return updated;
}

export function removeExportHistoryEntries(
  ids: string[]
): ExportHistoryEntry[] {
  if (ids.length === 0) return loadExportHistory();

  const removeSet = new Set(ids);

  const remaining = loadExportHistory().filter(
    (entry) => !removeSet.has(entry.id)
  );

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
  } catch {
    // Ignore storage errors.
  }

  return remaining;
}

export function renameExportHistoryEntry(
  id: string,
  fileName: string
): ExportHistoryEntry[] {
  const trimmed = fileName.trim();

  if (!trimmed) return loadExportHistory();

  const updated = loadExportHistory().map((entry) =>
    entry.id === id
      ? { ...entry, fileName: trimmed }
      : entry
  );

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage errors.
  }

  return updated;
}

export function clearExportHistory(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
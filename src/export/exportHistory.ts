export interface ExportHistoryEntry {
  id: string;
  projectId: string;
  projectName: string;
  fileName: string;
  resolution: string;
  fps: number;
  upscalePreset: string;
  exportedAt: number;
}

const STORAGE_KEY = 'vertex_export_history_v1';

export function loadExportHistory(): ExportHistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordExportEntry(
  entry: Omit<ExportHistoryEntry, 'id' | 'exportedAt'>
): ExportHistoryEntry[] {
  const nextEntry: ExportHistoryEntry = {
    ...entry,
    id: crypto.randomUUID(),
    exportedAt: Date.now(),
  };
  const updated = [nextEntry, ...loadExportHistory()].slice(0, 25);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function clearExportHistory(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
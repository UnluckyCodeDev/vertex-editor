import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { ExportItem, ProjectFolder } from '../types';
import {
  EXPORTS_STORAGE_KEY,
  EXPORT_NAME_OVERRIDES_STORAGE_KEY,
} from '../mockDashboardData';
import {
  loadExportHistory,
  removeExportHistoryEntries,
  renameExportHistoryEntry,
} from '../../export/exportHistory';
import { useExportFolders } from '../useExportFolders';
import { ProjectFolderMoveModal } from '../ProjectFolderMoveModal';
import { ConfirmDeleteModal } from '../ConfirmDeleteModal';
import { TemplatesPagination } from './TemplatesPagination';
import { ExportPreviewModal } from '../ExportPreviewModal';

const PAGE_SIZE = 40;

export interface ExportsTabProps {
  exports?: ExportItem[];
  onOpenExport?: (item: ExportItem) => void;
  onRemoveExports?: (items: ExportItem[]) => void | Promise<void>;
  // TODO(cross-wiring chat): Wire cross-project/storage export rename persistence.
  onRenameExport?: (item: ExportItem, newName: string) => void | Promise<void>;
  onDownloadExport?: (item: ExportItem) => void | Promise<void>;
}

type StatusFilter = 'all' | 'completed' | 'processing' | 'failed';
type SortOrder = 'az' | 'za' | 'newest' | 'oldest';
type ViewMode = 'grid' | 'list';

interface FolderModalState {
  mode: 'create' | 'rename';
  folderId?: string;
  initialName: string;
  error: string | null;
}

interface PendingFolderDelete {
  folder: ProjectFolder;
  containedExportIds: string[];
}

function loadStoredExports(): ExportItem[] {
  try {
    const raw = window.localStorage.getItem(EXPORTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ExportItem[]) : [];
  } catch {
    return [];
  }
}

function loadNameOverrides(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(EXPORT_NAME_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatDuration(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec) || sec < 0) return '—';
  const total = Math.floor(sec);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const rem = total % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

interface ExportCoverThumbProps {
  item: ExportItem;
  compact?: boolean;
}

const ExportCoverThumb: React.FC<ExportCoverThumbProps> = ({ item, compact = false }) => {
  const durationLabel = formatDuration(item.durationSec);

  return (
    <div className={`dashboard-exports-cover ${compact ? 'is-compact' : ''}`}>
      {item.coverUrl ? (
        <>
          <img
            src={item.coverUrl}
            alt=""
            aria-hidden="true"
            className="dashboard-uploads-thumb-backdrop"
            loading="lazy"
          />
          <img
            src={item.coverUrl}
            alt={item.fileName}
            className="dashboard-uploads-thumb-contain"
            loading="lazy"
          />
        </>
      ) : (
        <div className="dashboard-exports-cover-fallback">
          {item.isAudioOnly ? (
            <svg width={compact ? '18' : '26'} height={compact ? '18' : '26'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 18V5l12-2v13" />
              <circle cx="6" cy="18" r="3" />
              <circle cx="18" cy="16" r="3" />
            </svg>
          ) : (
            <svg width={compact ? '18' : '26'} height={compact ? '18' : '26'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="5" width="15" height="14" rx="2" />
              <polygon points="17 9 22 6 22 18 17 15" />
            </svg>
          )}
          {!compact && <span className="dashboard-exports-cover-label">EXPORT</span>}
        </div>
      )}

      {!compact && (
        <span className="dashboard-exports-duration-pill dashboard-mono">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="2" y="5" width="15" height="14" rx="2" />
            <polygon points="17 9 22 6 22 18 17 15" />
          </svg>
          <span>{durationLabel}</span>
        </span>
      )}
    </div>
  );
};

export const ExportsTab: React.FC<ExportsTabProps> = ({
  exports: exportsProp,
  onOpenExport,
  onRemoveExports,
  onRenameExport,
  onDownloadExport,
}) => {
  const {
    folders,
    folderMap,
    createFolder,
    renameFolder,
    deleteFolder,
    deleteFolderTree,
    moveExportsToFolder,
    pruneDeletedExports,
  } = useExportFolders();

  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const [nameOverrides, setNameOverrides] = useState<Record<string, string>>(() => loadNameOverrides());

  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [menuFlipUp, setMenuFlipUp] = useState(false);

  const [folderModal, setFolderModal] = useState<FolderModalState | null>(null);
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [pendingFolderDelete, setPendingFolderDelete] = useState<PendingFolderDelete | null>(null);
  const [pendingDeleteItems, setPendingDeleteItems] = useState<ExportItem[] | null>(null);
  const [renameTarget, setRenameTarget] = useState<{
    item: ExportItem;
    name: string;
    error: string | null;
  } | null>(null);
  const [previewItem, setPreviewItem] = useState<ExportItem | null>(null);
  const closePreview = useCallback(() => {
    setPreviewItem(null);
  }, []);

  const [draggedIds, setDraggedIds] = useState<string[]>([]);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [historyTick, setHistoryTick] = useState(0);

  useEffect(() => {
    const closeMenus = () => {
      setMenuOpenId(null);
      setMenuFlipUp(false);
    };
    window.addEventListener('click', closeMenus);
    window.addEventListener('resize', closeMenus);
    window.addEventListener('scroll', closeMenus, true);
    return () => {
      window.removeEventListener('click', closeMenus);
      window.removeEventListener('resize', closeMenus);
      window.removeEventListener('scroll', closeMenus, true);
    };
  }, []);

  const allExports = useMemo<ExportItem[]>(() => {
    const historyItems: ExportItem[] = loadExportHistory().map((entry) => ({
      id: entry.id,
      projectId: entry.projectId,
      fileName: entry.fileName,
      projectName: entry.projectName,
      createdAt: entry.exportedAt,
      status: 'completed',
      sizeBytes: entry.sizeBytes,
      durationSec: entry.durationSec,
      coverUrl: entry.coverUrl,
      resolution: entry.resolution,
      fps: entry.fps,
    }));

    const base = exportsProp
      ? exportsProp
      : (() => {
        const stored = loadStoredExports();
        const merged = [...historyItems, ...stored];
        if (merged.length > 0) {
          const seen = new Set<string>();
          return merged.filter((item) => {
            if (seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
          });
        }
        return [];
      })();

    return base.map((exp) => {
      const overridden = nameOverrides[exp.id];
      return overridden ? { ...exp, fileName: overridden } : exp;
    });
  }, [exportsProp, nameOverrides, historyTick]);

  useEffect(() => {
    pruneDeletedExports(new Set(allExports.map((e) => e.id)));
  }, [allExports, pruneDeletedExports]);

  const activeExports = useMemo(
    () => allExports.filter((e) => !hiddenIds.has(e.id)),
    [allExports, hiddenIds]
  );

  const folderById = useMemo(() => {
    const map = new Map<string, ProjectFolder>();
    for (const f of folders) map.set(f.id, f);
    return map;
  }, [folders]);

  const breadcrumbs = useMemo(() => {
    const chain: ProjectFolder[] = [];
    const seen = new Set<string>();
    let cursor = currentFolderId;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const folder = folderById.get(cursor);
      if (!folder) break;
      chain.unshift(folder);
      cursor = folder.parentId;
    }
    return chain;
  }, [currentFolderId, folderById]);

  const folderItemCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of folders) {
      if (f.parentId) counts.set(f.parentId, (counts.get(f.parentId) ?? 0) + 1);
    }
    for (const item of activeExports) {
      const assigned = folderMap[item.id];
      if (assigned) counts.set(assigned, (counts.get(assigned) ?? 0) + 1);
    }
    return counts;
  }, [folders, activeExports, folderMap]);

  const compareBySort = (aName: string, bName: string, aTime: number, bTime: number) => {
    if (sortOrder === 'az') {
      return aName.localeCompare(bName, undefined, { sensitivity: 'base' });
    }
    if (sortOrder === 'za') {
      return bName.localeCompare(aName, undefined, { sensitivity: 'base' });
    }
    if (sortOrder === 'newest') return bTime - aTime;
    return aTime - bTime;
  };

  const visibleFolders = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? folders.filter((f) => f.name.toLowerCase().includes(q))
      : folders.filter((f) => f.parentId === currentFolderId);
    return [...list].sort((a, b) => compareBySort(a.name, b.name, a.createdAt, b.createdAt));
  }, [folders, currentFolderId, query, sortOrder]);

  const filteredExports = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = activeExports.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) {
        const assigned = folderMap[item.id] ?? null;
        return assigned === currentFolderId;
      }
      return (
        item.fileName.toLowerCase().includes(q) ||
        item.projectName.toLowerCase().includes(q)
      );
    });
    return [...matched].sort((a, b) =>
      compareBySort(a.fileName, b.fileName, a.createdAt, b.createdAt)
    );
  }, [activeExports, statusFilter, query, folderMap, currentFolderId, sortOrder]);

  type CombinedEntry =
    | { kind: 'folder'; folder: ProjectFolder }
    | { kind: 'export'; item: ExportItem };

  const combinedEntries = useMemo<CombinedEntry[]>(() => {
    const entries: CombinedEntry[] = [];
    for (const folder of visibleFolders) entries.push({ kind: 'folder', folder });
    for (const item of filteredExports) entries.push({ kind: 'export', item });
    return entries;
  }, [visibleFolders, filteredExports]);

  const totalPages = Math.max(1, Math.ceil(combinedEntries.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedEntries = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return combinedEntries.slice(start, start + PAGE_SIZE);
  }, [combinedEntries, safePage]);

  const pagedFolders = pagedEntries
    .filter((entry): entry is { kind: 'folder'; folder: ProjectFolder } => entry.kind === 'folder')
    .map((entry) => entry.folder);

  const pagedExports = pagedEntries
    .filter((entry): entry is { kind: 'export'; item: ExportItem } => entry.kind === 'export')
    .map((entry) => entry.item);

  const selectedItems = useMemo(
    () => activeExports.filter((e) => selectedIds.has(e.id)),
    [activeExports, selectedIds]
  );

  const resetPage = () => setPage(1);

  const enterFolder = (folderId: string | null) => {
    setCurrentFolderId(folderId);
    setSelectedIds(new Set());
    setPage(1);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const openPreview = (item: ExportItem) => {
    setMenuOpenId(null);
    setMenuFlipUp(false);
    setPreviewItem(item);
    onOpenExport?.(item);
  };

  const handleFolderModalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderModal) return;
    if (folderModal.mode === 'create') {
      const res = createFolder(folderModal.initialName, currentFolderId);
      if (res.ok === false) {
        setFolderModal({ ...folderModal, error: res.error });
        return;
      }
    } else if (folderModal.mode === 'rename' && folderModal.folderId) {
      const res = renameFolder(folderModal.folderId, folderModal.initialName);
      if (res.ok === false) {
        setFolderModal({ ...folderModal, error: res.error });
        return;
      }
    }
    setFolderModal(null);
  };

  const handleRequestFolderDelete = (folder: ProjectFolder) => {
    const treeIds = new Set<string>([folder.id]);
    let added = true;
    while (added) {
      added = false;
      for (const f of folders) {
        if (f.parentId && treeIds.has(f.parentId) && !treeIds.has(f.id)) {
          treeIds.add(f.id);
          added = true;
        }
      }
    }
    const containedExportIds = activeExports
      .filter((item) => {
        const assigned = folderMap[item.id];
        return assigned ? treeIds.has(assigned) : false;
      })
      .map((item) => item.id);

    setPendingFolderDelete({ folder, containedExportIds });
  };

  const handleConfirmFolderDelete = async (deleteContents: boolean) => {
    if (!pendingFolderDelete || busy) return;
    const { folder, containedExportIds } = pendingFolderDelete;
    setPendingFolderDelete(null);

    const treeIds = new Set<string>([folder.id]);
    let added = true;
    while (added) {
      added = false;
      for (const f of folders) {
        if (f.parentId && treeIds.has(f.parentId) && !treeIds.has(f.id)) {
          treeIds.add(f.id);
          added = true;
        }
      }
    }

    if (deleteContents) {
      const targets = activeExports.filter((item) => containedExportIds.includes(item.id));
      if (targets.length > 0) {
        setBusy(true);
        setNotice(null);
        try {
          removeExportHistoryEntries(targets.map((t) => t.id));
          setHistoryTick((n) => n + 1);

          if (onRemoveExports) {
            await onRemoveExports(targets);
          } else {
            setHiddenIds((prev) => {
              const next = new Set(prev);
              targets.forEach((t) => next.add(t.id));
              return next;
            });
          }
        } finally {
          setBusy(false);
        }
      }
      deleteFolderTree(folder.id);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        containedExportIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      deleteFolder(folder.id);
    }

    if (currentFolderId && treeIds.has(currentFolderId)) {
      enterFolder(folder.parentId);
    }
  };

  const handleRequestDelete = (items: ExportItem[]) => {
    if (items.length === 0) return;
    setMenuOpenId(null);
    setMenuFlipUp(false);
    setPendingDeleteItems(items);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteItems || pendingDeleteItems.length === 0 || busy) return;
    const targets = pendingDeleteItems;
    setPendingDeleteItems(null);
    setBusy(true);
    setNotice(null);

    try {
      if (onRemoveExports) {
        await onRemoveExports(targets);
        setHistoryTick((n) => n + 1);
        setNotice(`Removed ${targets.length} ${targets.length === 1 ? 'export' : 'exports'}.`);
      } else {
        setHiddenIds((prev) => {
          const next = new Set(prev);
          targets.forEach((t) => next.add(t.id));
          return next;
        });
        setNotice(
          `Hidden ${targets.length} ${targets.length === 1 ? 'export' : 'exports'} from view. Physical export deletion is pending storage-layer wiring.`
        );
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        targets.forEach((t) => next.delete(t.id));
        return next;
      });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to remove selected exports.');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || busy) return;
    const trimmed = renameTarget.name.trim();
    if (!trimmed) {
      setRenameTarget({ ...renameTarget, error: 'Export name cannot be empty.' });
      return;
    }

    const { item } = renameTarget;
    setRenameTarget(null);
    setNotice(null);

    const nextOverrides = { ...nameOverrides, [item.id]: trimmed };
    setNameOverrides(nextOverrides);
    try {
      window.localStorage.setItem(EXPORT_NAME_OVERRIDES_STORAGE_KEY, JSON.stringify(nextOverrides));
    } catch {
      // Ignore storage quota errors
    }

    renameExportHistoryEntry(item.id, trimmed);
    setHistoryTick((n) => n + 1);

    if (onRenameExport) {
      setBusy(true);
      try {
        await onRenameExport(item, trimmed);
        setNotice(`Renamed "${trimmed}".`);
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Failed to rename export.');
      } finally {
        setBusy(false);
      }
    } else {
      setNotice(`Renamed "${trimmed}".`);
    }
  };

  const handleDragStartExport = (e: React.DragEvent, exportId: string) => {
    const idsToMove = selectedIds.has(exportId) ? Array.from(selectedIds) : [exportId];
    setDraggedIds(idsToMove);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', idsToMove.join(','));
  };

  const handleDragEndExport = () => {
    setDraggedIds([]);
    setDropTargetKey(null);
  };

  const handleDropOnFolder = (e: React.DragEvent, targetFolderId: string | null) => {
    e.preventDefault();
    const ids =
      draggedIds.length > 0
        ? draggedIds
        : e.dataTransfer.getData('text/plain').split(',').filter(Boolean);
    setDraggedIds([]);
    setDropTargetKey(null);
    if (ids.length === 0) return;
    moveExportsToFolder(ids, targetFolderId);
    setSelectedIds(new Set());
  };

  const pendingDeleteLabel =
    pendingDeleteItems && pendingDeleteItems.length === 1
      ? pendingDeleteItems[0].fileName
      : pendingDeleteItems
        ? `${pendingDeleteItems.length} selected exports`
        : '';

  return (
    <div className="dashboard-tab dashboard-exports-tab">
      <section className="dashboard-home-section dashboard-exports-section">
        <div className="dashboard-section-header dashboard-home-section-header dashboard-exports-header">
          <div className="dashboard-home-section-title-wrap">
            <h3>Exports</h3>
            <span className="dashboard-home-section-rule" aria-hidden="true" />
            <span className="dashboard-exports-subtitle">
              Completed exports are saved locally and available for preview and download.
            </span>
          </div>
          <span className="dashboard-templates-count">
            {activeExports.length} {activeExports.length === 1 ? 'export' : 'exports'}
          </span>
        </div>

        <div className="dashboard-projects-action-bar">
          <div className="dashboard-projects-search-wrap">
            <input
              type="search"
              className="dashboard-templates-search"
              placeholder="Search exports, projects, or folders..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                resetPage();
              }}
              aria-label="Search exports"
            />
          </div>

          <div className="dashboard-projects-controls">
            <select
              className="dashboard-projects-sort-select"
              value={statusFilter}
              aria-label="Filter export status"
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                resetPage();
              }}
            >
              <option value="all">All</option>
              <option value="completed">Completed</option>
              <option value="processing">Processing</option>
              <option value="failed">Failed</option>
            </select>

            <select
              className="dashboard-projects-sort-select"
              value={sortOrder}
              aria-label="Sort exports"
              onChange={(e) => {
                setSortOrder(e.target.value as SortOrder);
                resetPage();
              }}
            >
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
              <option value="az">Sort: A–Z</option>
              <option value="za">Sort: Z–A</option>
            </select>

            <div className="dashboard-templates-view-toggle" role="group" aria-label="View mode">
              <button
                type="button"
                className={`dashboard-templates-view-btn ${viewMode === 'grid' ? 'active' : ''}`}
                aria-pressed={viewMode === 'grid'}
                aria-label="Grid view"
                onClick={() => {
                  setViewMode('grid');
                  resetPage();
                }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="7" height="7" />
                  <rect x="14" y="3" width="7" height="7" />
                  <rect x="14" y="14" width="7" height="7" />
                  <rect x="3" y="14" width="7" height="7" />
                </svg>
              </button>
              <button
                type="button"
                className={`dashboard-templates-view-btn ${viewMode === 'list' ? 'active' : ''}`}
                aria-pressed={viewMode === 'list'}
                aria-label="List view"
                onClick={() => {
                  setViewMode('list');
                  resetPage();
                }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="8" y1="6" x2="21" y2="6" />
                  <line x1="8" y1="12" x2="21" y2="12" />
                  <line x1="8" y1="18" x2="21" y2="18" />
                  <circle cx="4" cy="6" r="1" />
                  <circle cx="4" cy="12" r="1" />
                  <circle cx="4" cy="18" r="1" />
                </svg>
              </button>
            </div>

            <button
              type="button"
              className="btn-secondary btn-sm dashboard-projects-btn-icon"
              onClick={() => setFolderModal({ mode: 'create', initialName: '', error: null })}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                <line x1="12" y1="11" x2="12" y2="17" />
                <line x1="9" y1="14" x2="15" y2="14" />
              </svg>
              Create folder
            </button>
          </div>
        </div>

        <nav className="dashboard-projects-breadcrumb" aria-label="Exports folder path">
          <button
            type="button"
            className={`dashboard-projects-crumb ${currentFolderId === null ? 'is-current' : ''} ${dropTargetKey === 'root' ? 'is-drop-target' : ''
              }`}
            onClick={() => enterFolder(null)}
            onDragOver={(e) => {
              e.preventDefault();
              setDropTargetKey('root');
            }}
            onDragLeave={() => setDropTargetKey((prev) => (prev === 'root' ? null : prev))}
            onDrop={(e) => handleDropOnFolder(e, null)}
          >
            All Exports
          </button>
          {breadcrumbs.map((folder, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            const key = `crumb:${folder.id}`;
            return (
              <React.Fragment key={folder.id}>
                <span className="dashboard-projects-crumb-sep" aria-hidden="true">/</span>
                <button
                  type="button"
                  className={`dashboard-projects-crumb ${isLast ? 'is-current' : ''} ${dropTargetKey === key ? 'is-drop-target' : ''
                    }`}
                  onClick={() => enterFolder(folder.id)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropTargetKey(key);
                  }}
                  onDragLeave={() => setDropTargetKey((prev) => (prev === key ? null : prev))}
                  onDrop={(e) => handleDropOnFolder(e, folder.id)}
                >
                  {folder.name}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        {selectedItems.length > 0 && (
          <div className="dashboard-projects-selection-bar" role="region" aria-label="Selection actions">
            <span className="dashboard-projects-selection-count">
              {selectedItems.length} selected
            </span>
            <button type="button" className="btn-ghost btn-sm" onClick={clearSelection}>
              Clear selection
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setMoveModalOpen(true)}
            >
              Move selected
            </button>
            <button
              type="button"
              className="btn-danger btn-sm"
              disabled={busy}
              onClick={() => handleRequestDelete(selectedItems)}
            >
              Delete selected
            </button>
          </div>
        )}

        {notice && (
          <div className="dashboard-note" role="status">
            {notice}
          </div>
        )}

        {pagedFolders.length > 0 && (
          <div className="dashboard-projects-folders-grid">
            {pagedFolders.map((folder) => {
              const count = folderItemCounts.get(folder.id) ?? 0;
              const dropKey = `folder:${folder.id}`;
              return (
                <div
                  key={folder.id}
                  className={`dashboard-projects-folder-card ${dropTargetKey === dropKey ? 'is-drop-target' : ''
                    }`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropTargetKey(dropKey);
                  }}
                  onDragLeave={() => setDropTargetKey((prev) => (prev === dropKey ? null : prev))}
                  onDrop={(e) => handleDropOnFolder(e, folder.id)}
                >
                  <button
                    type="button"
                    className="dashboard-projects-folder-open"
                    onClick={() => enterFolder(folder.id)}
                  >
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                    </svg>
                    <span className="dashboard-projects-folder-name" title={folder.name}>
                      {folder.name}
                    </span>
                    <span className="dashboard-projects-folder-count">
                      {count} {count === 1 ? 'item' : 'items'}
                    </span>
                  </button>
                  <div className="dashboard-projects-folder-actions">
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() =>
                        setFolderModal({
                          mode: 'rename',
                          folderId: folder.id,
                          initialName: folder.name,
                          error: null,
                        })
                      }
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className="btn-danger btn-sm"
                      onClick={() => handleRequestFolderDelete(folder)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {pagedEntries.length === 0 ? (
          <div className="dashboard-empty">
            {activeExports.length === 0 && !query.trim() && statusFilter === 'all'
              ? 'No exports yet. Open a project in the editor and use the Export button.'
              : 'No exports match the current search, filter, or folder.'}
          </div>
        ) : pagedExports.length === 0 ? null : viewMode === 'grid' ? (
          <div className="dashboard-uploads-grid">
            {pagedExports.map((exp) => {
              const checked = selectedIds.has(exp.id);
              const isDragging = draggedIds.includes(exp.id);
              const menuOpen = menuOpenId === exp.id;
              return (
                <article
                  key={exp.id}
                  draggable
                  onDragStart={(e) => handleDragStartExport(e, exp.id)}
                  onDragEnd={handleDragEndExport}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const shouldFlipUp =
                      window.innerHeight - rect.bottom < 140 && rect.top > 140;
                    setMenuOpenId(exp.id);
                    setMenuFlipUp(shouldFlipUp);
                  }}
                  className={`dashboard-card dashboard-projects-card dashboard-uploads-card ${checked ? 'is-selected' : ''
                    } ${isDragging ? 'is-dragging' : ''} ${menuOpen ? 'is-menu-open' : ''}`}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    aria-pressed={checked}
                    aria-label={`Select ${exp.fileName}`}
                    className="dashboard-card-thumb dashboard-uploads-card-thumb"
                    onClick={(e) => {
                      if (e.detail > 0 && e.currentTarget instanceof HTMLElement) {
                        e.currentTarget.blur();
                      }
                      toggleSelect(exp.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleSelect(exp.id);
                      }
                    }}
                  >
                    <label
                      className="dashboard-projects-select-check"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={`Select ${exp.fileName}`}
                        onChange={() => toggleSelect(exp.id)}
                      />
                    </label>
                    <ExportCoverThumb item={exp} />
                  </div>

                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={`Open ${exp.fileName}`}
                    className="dashboard-card-body dashboard-uploads-card-body is-clickable"
                    onClick={() => openPreview(exp)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openPreview(exp);
                      }
                    }}
                  >
                    <div className="dashboard-uploads-card-title-row">
                      <h4 className="dashboard-card-title" title={exp.fileName}>
                        {exp.fileName}
                      </h4>
                      <div className="dashboard-uploads-menu-wrap" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="dashboard-uploads-menu-btn"
                          aria-label={`Actions for ${exp.fileName}`}
                          aria-expanded={menuOpen}
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const shouldFlipUp =
                              window.innerHeight - rect.bottom < 140 && rect.top > 140;
                            setMenuOpenId((prev) => {
                              const next = prev === exp.id ? null : exp.id;
                              setMenuFlipUp(next !== null && shouldFlipUp);
                              return next;
                            });
                          }}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <circle cx="12" cy="5" r="1.8" />
                            <circle cx="12" cy="12" r="1.8" />
                            <circle cx="12" cy="19" r="1.8" />
                          </svg>
                        </button>
                        {menuOpen && (
                          <div
                            className={`dashboard-uploads-card-menu ${menuFlipUp ? 'is-flipped' : ''}`}
                            role="menu"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              className="dashboard-uploads-dropdown-item"
                              onClick={() => openPreview(exp)}
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="dashboard-uploads-dropdown-item"
                              onClick={() => {
                                setMenuOpenId(null);
                                setRenameTarget({ item: exp, name: exp.fileName, error: null });
                              }}
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="dashboard-uploads-dropdown-item is-danger"
                              onClick={() => handleRequestDelete([exp])}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="dashboard-exports-card-meta-row">
                      <span className="dashboard-card-meta">
                        {new Date(exp.createdAt).toLocaleDateString()}
                        {' · '}
                        {formatDuration(exp.durationSec)}
                        {' · '}
                        {formatBytes(exp.sizeBytes)}
                        {exp.resolution ? ` · ${exp.resolution}` : ''}
                      </span>
                      <span className={`dashboard-status-badge ${exp.status}`}>
                        {exp.status}
                      </span>
                    </div>
                    <div className="dashboard-card-meta" title={`Project: ${exp.projectName}`}>
                      Project: {exp.projectName}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="dashboard-projects-list" role="list">
            {pagedExports.map((exp) => {
              const checked = selectedIds.has(exp.id);
              const isDragging = draggedIds.includes(exp.id);
              return (
                <div
                  key={exp.id}
                  role="listitem"
                  draggable
                  onDragStart={(e) => handleDragStartExport(e, exp.id)}
                  onDragEnd={handleDragEndExport}
                  className={`dashboard-projects-row dashboard-uploads-row ${checked ? 'is-selected' : ''
                    } ${isDragging ? 'is-dragging' : ''}`}
                >
                  <div className="dashboard-uploads-row-check-wrap">
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`Select ${exp.fileName}`}
                      onChange={() => toggleSelect(exp.id)}
                    />
                  </div>
                  <button
                    type="button"
                    className="dashboard-uploads-row-thumb-btn"
                    aria-label={`Select ${exp.fileName}`}
                    onClick={(e) => {
                      if (e.detail > 0 && e.currentTarget instanceof HTMLElement) {
                        e.currentTarget.blur();
                      }
                      toggleSelect(exp.id);
                    }}
                  >
                    <ExportCoverThumb item={exp} compact />
                  </button>
                  <div className="dashboard-projects-row-main">
                    <div className="dashboard-uploads-row-title-line">
                      <h4 className="dashboard-card-title" title={exp.fileName}>
                        {exp.fileName}
                      </h4>
                      <span className={`dashboard-status-badge ${exp.status}`}>
                        {exp.status}
                      </span>
                      <span className="dashboard-media-badge dashboard-mono">
                        {formatDuration(exp.durationSec)}
                      </span>
                    </div>
                    <div className="dashboard-card-meta">
                      Project: {exp.projectName}
                      {' · Created: '}
                      {new Date(exp.createdAt).toLocaleDateString()}
                      {' · Duration: '}
                      {formatDuration(exp.durationSec)}
                      {' · Size: '}
                      {formatBytes(exp.sizeBytes)}
                      {exp.resolution ? ` · ${exp.resolution}` : ''}
                      {exp.fps ? ` · ${exp.fps} FPS` : ''}
                    </div>
                  </div>
                  <div className="dashboard-card-actions">
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => openPreview(exp)}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => setRenameTarget({ item: exp, name: exp.fileName, error: null })}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className="btn-danger btn-sm"
                      onClick={() => handleRequestDelete([exp])}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <TemplatesPagination
          page={safePage}
          totalPages={totalPages}
          totalItems={combinedEntries.length}
          pageSize={PAGE_SIZE}
          onPageChange={(nextPage) => setPage(nextPage)}
        />
      </section>

      {folderModal && (
        <div
          className="dashboard-modal-backdrop"
          role="presentation"
          onClick={() => setFolderModal(null)}
        >
          <form
            className="dashboard-modal dashboard-confirm-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleFolderModalSubmit}
          >
            <h3 className="dashboard-confirm-title">
              {folderModal.mode === 'create' ? 'Create folder' : 'Rename folder'}
            </h3>
            <input
              type="text"
              className="dashboard-templates-search"
              placeholder="Folder name"
              value={folderModal.initialName}
              autoFocus
              onChange={(e) =>
                setFolderModal({ ...folderModal, initialName: e.target.value, error: null })
              }
            />
            {folderModal.error && (
              <div className="dashboard-projects-inline-error">{folderModal.error}</div>
            )}
            <div className="dashboard-confirm-actions">
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setFolderModal(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary btn-sm">
                {folderModal.mode === 'create' ? 'Create' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ProjectFolderMoveModal
        open={moveModalOpen}
        selectedCount={selectedItems.length}
        folders={folders}
        currentFolderId={currentFolderId}
        onCancel={() => setMoveModalOpen(false)}
        onConfirm={(targetFolderId) => {
          moveExportsToFolder(
            selectedItems.map((i) => i.id),
            targetFolderId
          );
          setMoveModalOpen(false);
          setSelectedIds(new Set());
        }}
      />

      {pendingFolderDelete && (
        <div
          className="dashboard-modal-backdrop"
          role="presentation"
          onClick={() => setPendingFolderDelete(null)}
        >
          <div
            className="dashboard-modal dashboard-confirm-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dashboard-confirm-header">
              <span className="dashboard-confirm-icon" aria-hidden="true">!</span>
              <h3 className="dashboard-confirm-title">Delete folder?</h3>
            </div>
            <p className="dashboard-confirm-body">
              {pendingFolderDelete.containedExportIds.length > 0 ? (
                <>
                  Remove{' '}
                  <strong className="dashboard-confirm-project-name">
                    {pendingFolderDelete.folder.name}
                  </strong>
                  . Unpack moves its contents up one level, or you can delete the folder and its exports together.
                </>
              ) : (
                <>
                  Remove empty folder{' '}
                  <strong className="dashboard-confirm-project-name">
                    {pendingFolderDelete.folder.name}
                  </strong>
                  . This action cannot be undone.
                </>
              )}
            </p>
            <div className="dashboard-confirm-actions">
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setPendingFolderDelete(null)}
              >
                Cancel
              </button>
              {pendingFolderDelete.containedExportIds.length > 0 ? (
                <>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => void handleConfirmFolderDelete(false)}
                  >
                    Unpack
                  </button>
                  <button
                    type="button"
                    className="btn-danger btn-sm"
                    onClick={() => void handleConfirmFolderDelete(true)}
                  >
                    Delete folder &amp; {pendingFolderDelete.containedExportIds.length}{' '}
                    {pendingFolderDelete.containedExportIds.length === 1 ? 'export' : 'exports'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn-danger btn-sm"
                  onClick={() => void handleConfirmFolderDelete(false)}
                >
                  Delete
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {renameTarget && (
        <div
          className="dashboard-modal-backdrop"
          role="presentation"
          onClick={() => setRenameTarget(null)}
        >
          <form
            className="dashboard-modal dashboard-confirm-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleRenameSubmit(e)}
          >
            <h3 className="dashboard-confirm-title">Rename export</h3>
            <input
              type="text"
              className="dashboard-templates-search"
              value={renameTarget.name}
              autoFocus
              onChange={(e) =>
                setRenameTarget({ ...renameTarget, name: e.target.value, error: null })
              }
            />
            {renameTarget.error && (
              <div className="dashboard-projects-inline-error">{renameTarget.error}</div>
            )}
            <div className="dashboard-confirm-actions">
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setRenameTarget(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary btn-sm">
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      <ExportPreviewModal
        item={previewItem}
        onClose={closePreview}
        onDownload={onDownloadExport}
      />

      <ConfirmDeleteModal
        open={pendingDeleteItems !== null}
        projectName={pendingDeleteLabel}
        onCancel={() => setPendingDeleteItems(null)}
        onConfirm={() => void handleConfirmDelete()}
        isDeleting={busy}
      />
    </div>
  );
};
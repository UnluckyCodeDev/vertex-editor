import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { VideoProject } from '../../types/project';
import type { ProjectFolder, UploadItem } from '../types';
import { TemplatesPagination } from './TemplatesPagination';
import { ConfirmDeleteModal } from '../ConfirmDeleteModal';
import { MediaPreviewModal } from '../MediaPreviewModal';
import { ProjectFolderMoveModal } from '../ProjectFolderMoveModal';
import { useUploadPreview } from '../useUploadMediaUrls';
import { useUploadFolders } from '../useUploadFolders';
import { RecordingModal } from '../RecordingModal';

const PAGE_SIZE = 40;

export interface UploadsTabProps {
  projects: VideoProject[];
  onOpenProject?: (project: VideoProject) => void;
  onRemoveUploads?: (items: UploadItem[]) => void | Promise<void>;
  onUploadMediaFiles?: (files: File[]) => void | Promise<void>;
  // TODO(cross-wiring chat): Wire cross-project MediaAsset rename persistence in App/storage.
  onRenameUpload?: (item: UploadItem, newName: string) => void | Promise<void>;
}

type MediaFilter = 'all' | 'video' | 'audio' | 'image';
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
  containedUploadIds: string[];
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatDuration(sec?: number): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return null;
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

interface UploadPreviewThumbProps {
  item: UploadItem;
  compact?: boolean;
}

const UploadPreviewThumb: React.FC<UploadPreviewThumbProps> = ({ item, compact = false }) => {
  const preview = useUploadPreview(item);
  const durationLabel = formatDuration(item.durationSec ?? item.asset.durationSec);

  if (item.asset.type === 'audio') {
    return (
      <div className={`dashboard-uploads-audio-thumb ${compact ? 'is-compact' : ''}`}>
        <svg
          width={compact ? '20' : '30'}
          height={compact ? '20' : '30'}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M9 18V5l12-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="16" r="3" />
        </svg>
        {!compact && <span className="dashboard-uploads-audio-bars" aria-hidden="true" />}
        <span className="dashboard-uploads-type-badge">{item.asset.type}</span>
      </div>
    );
  }

  return (
    <div className={`dashboard-uploads-media-thumb ${compact ? 'is-compact' : ''}`}>
      {preview.status === 'ready' && preview.url ? (
        <>
          <img
            src={preview.url}
            alt=""
            aria-hidden="true"
            className="dashboard-uploads-thumb-backdrop"
            loading="lazy"
          />
          <img
            src={preview.url}
            alt={item.asset.name}
            className="dashboard-uploads-thumb-contain"
            loading="lazy"
          />
        </>
      ) : (
        <div className="dashboard-uploads-thumb-fallback">
          {item.asset.type === 'video' ? (
            <svg width={compact ? '18' : '26'} height={compact ? '18' : '26'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="5" width="15" height="14" rx="2" />
              <polygon points="17 9 22 6 22 18 17 15" />
            </svg>
          ) : (
            <svg width={compact ? '18' : '26'} height={compact ? '18' : '26'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
          )}
        </div>
      )}
      {!compact && (
        <span className="dashboard-uploads-type-badge">{item.asset.type}</span>
      )}
      {item.asset.type === 'video' && durationLabel && (
        <span className="dashboard-uploads-duration-badge dashboard-mono">
          {durationLabel}
        </span>
      )}
    </div>
  );
};

export const UploadsTab: React.FC<UploadsTabProps> = ({
  projects,
  onRemoveUploads,
  onUploadMediaFiles,
  onRenameUpload,
}) => {
  const {
    folders,
    folderMap,
    createFolder,
    renameFolder,
    deleteFolder,
    deleteFolderTree,
    moveUploadsToFolder,
    pruneDeletedUploads,
  } = useUploadFolders();

  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [menuFlipUp, setMenuFlipUp] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  const [folderModal, setFolderModal] = useState<FolderModalState | null>(null);
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [pendingFolderDelete, setPendingFolderDelete] = useState<PendingFolderDelete | null>(null);
  const [pendingDeleteItems, setPendingDeleteItems] = useState<UploadItem[] | null>(null);
  const [renameTarget, setRenameTarget] = useState<{
    item: UploadItem;
    name: string;
    error: string | null;
  } | null>(null);
  const [nameOverrides, setNameOverrides] = useState<Record<string, string>>(() => {
    try {
      const raw = window.localStorage.getItem('vertex.uploadNameOverrides');
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, string>)
        : {};
    } catch {
      return {};
    }
  });
  const [previewItem, setPreviewItem] = useState<UploadItem | null>(null);
  const [recordingKind, setRecordingKind] = useState<
    'audio' | 'screen' | 'camera' | null
  >(null);

  const [draggedIds, setDraggedIds] = useState<string[]>([]);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const closeMenus = () => {
      setMenuOpenId(null);
      setMenuFlipUp(false);
      setAddMenuOpen(false);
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

  const allUploads = useMemo<UploadItem[]>(() => {
    const list: UploadItem[] = [];

    let bulkProjectId: string | null = null;

    try {
      bulkProjectId = localStorage.getItem('vertex.bulkUploadProjectId');
    } catch {
      // Ignore unavailable localStorage.
    }

    for (const project of projects) {
      const isBulkUpload = project.id === bulkProjectId;

      for (const asset of project.assets) {
        const id = `${project.id}:${asset.id}`;
        const overriddenName = nameOverrides[id];

        list.push({
          id,
          asset: overriddenName
            ? { ...asset, name: overriddenName }
            : asset,
          projectId: project.id,
          projectName: project.name,
          durationSec: asset.durationSec,
          isBulkUpload,
        });
      }
    }

    return list;
  }, [projects, nameOverrides]);

  useEffect(() => {
    const activeIds = new Set(allUploads.map((u) => u.id));
    pruneDeletedUploads(activeIds);
  }, [allUploads, pruneDeletedUploads]);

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

  const activeUploads = useMemo(
    () => allUploads.filter((u) => !hiddenIds.has(u.id)),
    [allUploads, hiddenIds]
  );

  const folderItemCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of folders) {
      if (f.parentId) {
        counts.set(f.parentId, (counts.get(f.parentId) ?? 0) + 1);
      }
    }
    for (const item of activeUploads) {
      const assigned = folderMap[item.id];
      if (assigned) {
        counts.set(assigned, (counts.get(assigned) ?? 0) + 1);
      }
    }
    return counts;
  }, [folders, activeUploads, folderMap]);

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

  const filteredUploads = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = activeUploads.filter((item) => {
      if (filter !== 'all' && item.asset.type !== filter) return false;
      if (!q) {
        const assigned = folderMap[item.id] ?? null;
        if (assigned !== currentFolderId) return false;
        return true;
      }
      return (
        item.asset.name.toLowerCase().includes(q) ||
        item.projectName.toLowerCase().includes(q)
      );
    });

    return [...matched].sort((a, b) =>
      compareBySort(a.asset.name, b.asset.name, a.asset.addedAt, b.asset.addedAt)
    );
  }, [activeUploads, filter, query, folderMap, currentFolderId, sortOrder]);

  type CombinedEntry =
    | { kind: 'folder'; folder: ProjectFolder }
    | { kind: 'upload'; item: UploadItem };

  const combinedEntries = useMemo<CombinedEntry[]>(() => {
    const entries: CombinedEntry[] = [];
    for (const folder of visibleFolders) entries.push({ kind: 'folder', folder });
    for (const item of filteredUploads) entries.push({ kind: 'upload', item });
    return entries;
  }, [visibleFolders, filteredUploads]);

  const totalPages = Math.max(1, Math.ceil(combinedEntries.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedEntries = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return combinedEntries.slice(start, start + PAGE_SIZE);
  }, [combinedEntries, safePage]);

  const selectedItems = useMemo(
    () => activeUploads.filter((u) => selectedIds.has(u.id)),
    [activeUploads, selectedIds]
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
    const containedUploadIds = activeUploads
      .filter((u) => {
        const assigned = folderMap[u.id];
        return assigned ? treeIds.has(assigned) : false;
      })
      .map((u) => u.id);

    setPendingFolderDelete({ folder, containedUploadIds });
  };

  const handleConfirmFolderDelete = async (deleteContents: boolean) => {
    if (!pendingFolderDelete || busy) return;
    const { folder, containedUploadIds } = pendingFolderDelete;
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
      const targets = activeUploads.filter((u) => containedUploadIds.includes(u.id));
      if (targets.length > 0) {
        setBusy(true);
        setNotice(null);
        try {
          if (onRemoveUploads) {
            await onRemoveUploads(targets);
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
        containedUploadIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      deleteFolder(folder.id);
    }

    if (currentFolderId && treeIds.has(currentFolderId)) {
      enterFolder(folder.parentId);
    }
  };

  const handleRequestDelete = (items: UploadItem[]) => {
    if (items.length === 0) return;
    setMenuOpenId(null);
    setPendingDeleteItems(items);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteItems || pendingDeleteItems.length === 0 || busy) return;
    const targets = pendingDeleteItems;
    setPendingDeleteItems(null);
    setBusy(true);
    setNotice(null);

    try {
      if (onRemoveUploads) {
        await onRemoveUploads(targets);
        setNotice(`Removed ${targets.length} ${targets.length === 1 ? 'item' : 'items'} via storage hook.`);
      } else {
        setHiddenIds((prev) => {
          const next = new Set(prev);
          targets.forEach((item) => next.add(item.id));
          return next;
        });
        setNotice(
          `Hidden ${targets.length} ${targets.length === 1 ? 'item' : 'items'} from view. OPFS media deletion is pending storage-layer wiring.`
        );
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        targets.forEach((item) => next.delete(item.id));
        return next;
      });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to remove selected uploads.');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || busy) return;
    const trimmed = renameTarget.name.trim();
    if (!trimmed) {
      setRenameTarget({ ...renameTarget, error: 'Media name cannot be empty.' });
      return;
    }

    const { item } = renameTarget;
    setRenameTarget(null);
    setNotice(null);

    const nextOverrides = { ...nameOverrides, [item.id]: trimmed };
    setNameOverrides(nextOverrides);
    try {
      window.localStorage.setItem('vertex.uploadNameOverrides', JSON.stringify(nextOverrides));
    } catch {
      // Ignore storage quota errors
    }

    if (onRenameUpload) {
      setBusy(true);
      try {
        await onRenameUpload(item, trimmed);
        setNotice(`Renamed "${trimmed}".`);
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Failed to rename media.');
      } finally {
        setBusy(false);
      }
    } else {
      setNotice(
        `Renamed "${trimmed}" in Uploads view only. Cross-project MediaAsset persistence is pending the cross-wiring chat.`
      );
    }
  };

  const handleMediaFileSelection = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setNotice(null);
    if (!onUploadMediaFiles) {
      setNotice(
        `Selected ${files.length} ${files.length === 1 ? 'file' : 'files'}. Global bulk upload storage is not wired yet; add media inside a project to store it in OPFS.`
      );
      return;
    }

    setBusy(true);
    try {
      await onUploadMediaFiles(files);
      setNotice(`Imported ${files.length} media ${files.length === 1 ? 'file' : 'files'}.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to import selected media files.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordedFile = async (file: File) => {
    setNotice(null);

    if (file.size <= 0) {
      setNotice('The browser returned an empty recording. Please record again.');
      return;
    }

    if (!onUploadMediaFiles) {
      setNotice('The recording was created, but media upload is not available in this session.');
      return;
    }

    setBusy(true);

    try {
      await onUploadMediaFiles([file]);
      setNotice(`Imported recording "${file.name}" into Bulk Uploads.`);
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : 'Failed to upload the recording.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDragStartUpload = (e: React.DragEvent, uploadId: string) => {
    const idsToMove = selectedIds.has(uploadId) ? Array.from(selectedIds) : [uploadId];
    setDraggedIds(idsToMove);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', idsToMove.join(','));
  };

  const handleDragEndUpload = () => {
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
    moveUploadsToFolder(ids, targetFolderId);
    setSelectedIds(new Set());
  };

  const pendingDeleteLabel =
    pendingDeleteItems && pendingDeleteItems.length === 1
      ? pendingDeleteItems[0].asset.name
      : pendingDeleteItems
        ? `${pendingDeleteItems.length} selected media items`
        : '';

  const pagedFolders = pagedEntries
    .filter((entry): entry is { kind: 'folder'; folder: ProjectFolder } => entry.kind === 'folder')
    .map((entry) => entry.folder);

  const pagedUploads = pagedEntries
    .filter((entry): entry is { kind: 'upload'; item: UploadItem } => entry.kind === 'upload')
    .map((entry) => entry.item);

  return (
    <div className="dashboard-tab dashboard-uploads-tab">
      <section className="dashboard-home-section dashboard-uploads-section">
        <div className="dashboard-section-header dashboard-home-section-header dashboard-uploads-header">
          <div className="dashboard-home-section-title-wrap">
            <h3>Uploads</h3>
            <span className="dashboard-home-section-rule" aria-hidden="true" />
          </div>
          <span className="dashboard-templates-count">
            {activeUploads.length} media {activeUploads.length === 1 ? 'item' : 'items'} across {projects.length} {projects.length === 1 ? 'project' : 'projects'}
          </span>
        </div>

        <div className="dashboard-projects-action-bar">
          <div className="dashboard-projects-search-wrap">
            <input
              type="search"
              className="dashboard-templates-search"
              placeholder="Search uploads or folders..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                resetPage();
              }}
              aria-label="Search uploads"
            />
          </div>

          <div className="dashboard-projects-controls">
            <select
              className="dashboard-projects-sort-select"
              value={filter}
              aria-label="Filter media type"
              onChange={(e) => {
                setFilter(e.target.value as MediaFilter);
                resetPage();
              }}
            >
              <option value="all">All</option>
              <option value="video">Video</option>
              <option value="audio">Audio</option>
              <option value="image">Image</option>
            </select>

            <select
              className="dashboard-projects-sort-select"
              value={sortOrder}
              aria-label="Sort uploads"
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

            <div className="dashboard-uploads-add-wrap" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="btn-primary btn-sm dashboard-uploads-add-btn"
                aria-expanded={addMenuOpen}
                onClick={() => {
                  setMenuOpenId(null);
                  setAddMenuOpen((prev) => !prev);
                }}
              >
                Add media
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {addMenuOpen && (
                <div className="dashboard-uploads-dropdown" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="dashboard-uploads-dropdown-item"
                    onClick={() => {
                      setAddMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="17 8 12 3 7 8" />
                      <line x1="12" y1="3" x2="12" y2="15" />
                    </svg>
                    <span>Upload</span>
                  </button>

                  <div className="dashboard-uploads-dropdown-divider" />
                  <div className="dashboard-uploads-dropdown-label">Record</div>

                  <button
                    type="button"
                    role="menuitem"
                    className="dashboard-uploads-dropdown-item"
                    onClick={() => {
                      setAddMenuOpen(false);
                      setRecordingKind('audio');
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="9" y="3" width="6" height="11" rx="3" />
                      <path d="M5 11a7 7 0 0 0 14 0" />
                      <line x1="12" y1="18" x2="12" y2="21" />
                    </svg>
                    <span>Record audio</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    className="dashboard-uploads-dropdown-item"
                    onClick={() => {
                      setAddMenuOpen(false);
                      setRecordingKind('screen');
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="4" width="18" height="13" rx="2" />
                      <path d="M8 21h8M12 17v4" />
                    </svg>
                    <span>Record screen</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    className="dashboard-uploads-dropdown-item"
                    onClick={() => {
                      setAddMenuOpen(false);
                      setRecordingKind('camera');
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="6" width="13" height="12" rx="2" />
                      <path d="m16 10 5-3v10l-5-3z" />
                    </svg>
                    <span>Record camera</span>
                  </button>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="video/*,audio/*,image/*"
                multiple
                hidden
                onChange={(e) => void handleMediaFileSelection(e)}
              />
            </div>
          </div>
        </div>

        <nav className="dashboard-projects-breadcrumb" aria-label="Uploads folder path">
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
            All Uploads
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
            {activeUploads.length === 0 && !query.trim() && filter === 'all'
              ? 'No media items found. Add media inside a project or use Add media to bulk-upload.'
              : 'No media items or folders match the current search or filter.'}
          </div>
        ) : pagedUploads.length === 0 ? null : viewMode === 'grid' ? (
          <div className="dashboard-uploads-grid">
            {pagedUploads.map((item) => {
              const checked = selectedIds.has(item.id);
              const isDragging = draggedIds.includes(item.id);
              const menuOpen = menuOpenId === item.id;
              const sourceLabel = item.isBulkUpload
                ? 'Bulk Uploads'
                : `Project: ${item.projectName}`;
              return (
                <article
                  key={item.id}
                  draggable
                  onDragStart={(e) => handleDragStartUpload(e, item.id)}
                  onDragEnd={handleDragEndUpload}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setAddMenuOpen(false);
                    setMenuOpenId(item.id);
                  }}
                  className={`dashboard-card dashboard-projects-card dashboard-uploads-card ${checked ? 'is-selected' : ''
                    } ${isDragging ? 'is-dragging' : ''} ${menuOpen ? 'is-menu-open' : ''}`}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    aria-pressed={checked}
                    aria-label={`Select ${item.asset.name}`}
                    className="dashboard-card-thumb dashboard-uploads-card-thumb"
                    onClick={(e) => {
                      if (e.detail > 0 && e.currentTarget instanceof HTMLElement) {
                        e.currentTarget.blur();
                      }
                      toggleSelect(item.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleSelect(item.id);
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
                        aria-label={`Select ${item.asset.name}`}
                        onChange={() => toggleSelect(item.id)}
                      />
                    </label>
                    <UploadPreviewThumb item={item} />
                  </div>

                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={`Open ${item.asset.name}`}
                    className="dashboard-card-body dashboard-uploads-card-body is-clickable"
                    onClick={() => {
                      setMenuOpenId(null);
                      setPreviewItem(item);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setMenuOpenId(null);
                        setPreviewItem(item);
                      }
                    }}
                  >
                    <div className="dashboard-uploads-card-title-row">
                      <h4 className="dashboard-card-title" title={item.asset.name}>
                        {item.asset.name}
                      </h4>
                      <div className="dashboard-uploads-menu-wrap" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="dashboard-uploads-menu-btn"
                          aria-label={`Actions for ${item.asset.name}`}
                          aria-expanded={menuOpen}
                          onClick={(e) => {
                            setAddMenuOpen(false);
                            const rect = e.currentTarget.getBoundingClientRect();
                            const estimatedMenuHeight = 104;
                            const shouldFlipUp =
                              window.innerHeight - rect.bottom < estimatedMenuHeight &&
                              rect.top > estimatedMenuHeight;
                            setMenuOpenId((prev) => {
                              const next = prev === item.id ? null : item.id;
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
                              onClick={() => {
                                setMenuOpenId(null);
                                setPreviewItem(item);
                              }}
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="dashboard-uploads-dropdown-item"
                              onClick={() => {
                                setMenuOpenId(null);
                                setRenameTarget({ item, name: item.asset.name, error: null });
                              }}
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="dashboard-uploads-dropdown-item is-danger"
                              onClick={() => handleRequestDelete([item])}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="dashboard-card-meta">
                      {formatBytes(item.asset.size)} · Added: {new Date(item.asset.addedAt).toLocaleDateString()}
                    </div>
                    <div className="dashboard-card-meta" title={sourceLabel}>
                      {sourceLabel}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="dashboard-projects-list" role="list">
            {pagedUploads.map((item) => {
              const checked = selectedIds.has(item.id);
              const isDragging = draggedIds.includes(item.id);
              const sourceLabel = item.isBulkUpload
                ? 'Bulk Uploads'
                : `Project: ${item.projectName}`;
              return (
                <div
                  key={item.id}
                  role="listitem"
                  draggable
                  onDragStart={(e) => handleDragStartUpload(e, item.id)}
                  onDragEnd={handleDragEndUpload}
                  className={`dashboard-projects-row dashboard-uploads-row ${checked ? 'is-selected' : ''
                    } ${isDragging ? 'is-dragging' : ''}`}
                >
                  <div className="dashboard-uploads-row-check-wrap">
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`Select ${item.asset.name}`}
                      onChange={() => toggleSelect(item.id)}
                    />
                  </div>
                  <button
                    type="button"
                    className="dashboard-uploads-row-thumb-btn"
                    aria-label={`Select ${item.asset.name}`}
                    onClick={(e) => {
                      if (e.detail > 0 && e.currentTarget instanceof HTMLElement) {
                        e.currentTarget.blur();
                      }
                      toggleSelect(item.id);
                    }}
                  >
                    <UploadPreviewThumb item={item} compact />
                  </button>
                  <div className="dashboard-projects-row-main">
                    <div className="dashboard-uploads-row-title-line">
                      <h4 className="dashboard-card-title" title={item.asset.name}>
                        {item.asset.name}
                      </h4>
                      <span className="dashboard-media-badge">{item.asset.type}</span>
                    </div>
                    <div className="dashboard-card-meta">
                      {formatBytes(item.asset.size)} · Added: {new Date(item.asset.addedAt).toLocaleDateString()} · {sourceLabel}
                    </div>
                  </div>
                  <div className="dashboard-card-actions">
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => setPreviewItem(item)}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      className="btn-danger btn-sm"
                      onClick={() => handleRequestDelete([item])}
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
          moveUploadsToFolder(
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
              {pendingFolderDelete.containedUploadIds.length > 0 ? (
                <>
                  Remove{' '}
                  <strong className="dashboard-confirm-project-name">
                    {pendingFolderDelete.folder.name}
                  </strong>
                  . Unpack moves its contents up one level, or you can delete the folder and its media together.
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
              {pendingFolderDelete.containedUploadIds.length > 0 ? (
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
                    Delete folder &amp; {pendingFolderDelete.containedUploadIds.length}{' '}
                    {pendingFolderDelete.containedUploadIds.length === 1 ? 'item' : 'items'}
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
            <h3 className="dashboard-confirm-title">Rename media</h3>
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

      <MediaPreviewModal
        item={previewItem}
        onClose={() => setPreviewItem(null)}
      />

      <ConfirmDeleteModal
        open={pendingDeleteItems !== null}
        projectName={pendingDeleteLabel}
        onCancel={() => setPendingDeleteItems(null)}
        onConfirm={() => void handleConfirmDelete()}
        isDeleting={busy}
      />

      <RecordingModal
        open={recordingKind !== null}
        kind={recordingKind ?? 'audio'}
        onClose={() => setRecordingKind(null)}
        onRecorded={handleRecordedFile}
      />
    </div>
  );
};
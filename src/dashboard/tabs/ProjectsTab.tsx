import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { VideoProject } from '../../types/project';
import type { ProjectFolder } from '../types';
import { TemplatesPagination } from './TemplatesPagination';
import { ConfirmDeleteModal } from '../ConfirmDeleteModal';
import { useProjectThumbnail } from '../useProjectThumbnail';
import { useProjectFolders } from '../useProjectFolders';
import { ProjectFolderMoveModal } from '../ProjectFolderMoveModal';
import { BlockingOverlay } from '../../components/BlockingOverlay';

const PAGE_SIZE = 40;

export interface ProjectsTabProps {
  projects: VideoProject[];
  onCreateProject: (name: string) => void;
  onOpenProject: (project: VideoProject) => void;
  onDeleteProject: (id: string) => void;
  onImportProjectFile: (file: File) => Promise<void>;
}

type SortOrder = 'az' | 'za' | 'newest' | 'oldest';
type ViewMode = 'grid' | 'list';

interface PendingDeleteState {
  mode: 'single' | 'bulk' | 'folder';
  projectIds: string[];
  folderId?: string;
  label: string;
}

interface ProjectCardProps {
  project: VideoProject;
  selected: boolean;
  isDragging: boolean;
  onToggleSelect: (id: string) => void;
  onOpenProject: (project: VideoProject) => void;
  onRequestDelete: (project: VideoProject) => void;
  onDragStartProject: (e: React.DragEvent, projectId: string) => void;
  onDragEndProject: () => void;
}

const ProjectCard: React.FC<ProjectCardProps> = ({
  project,
  selected,
  isDragging,
  onToggleSelect,
  onOpenProject,
  onRequestDelete,
  onDragStartProject,
  onDragEndProject,
}) => {
  const thumbnail = useProjectThumbnail(project);

  return (
    <article
      className={`dashboard-card dashboard-projects-card ${selected ? 'is-selected' : ''} ${
        isDragging ? 'is-dragging' : ''
      }`}
      draggable
      onDragStart={(e) => onDragStartProject(e, project.id)}
      onDragEnd={onDragEndProject}
    >
      <div
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        aria-label={`Toggle selection for ${project.name}`}
        className={`dashboard-card-thumb dashboard-projects-card-thumb ${
          thumbnail.mode === 'black' ? 'is-black' : ''
        }`}
        onClick={(e) => {
          if (e.detail > 0 && e.currentTarget instanceof HTMLElement) {
            e.currentTarget.blur();
          }
          onToggleSelect(project.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggleSelect(project.id);
          }
        }}
      >
        <label
          className="dashboard-projects-select-check"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={selected}
            aria-label={`Select ${project.name}`}
            onChange={() => onToggleSelect(project.id)}
          />
        </label>

        {thumbnail.status === 'ready' && thumbnail.url ? (
          <img
            src={thumbnail.url}
            alt={`${project.name} first frame`}
            className="dashboard-home-thumb-img"
            loading="lazy"
          />
        ) : thumbnail.mode === 'black' ? (
          <span className="dashboard-home-thumb-black-label" aria-hidden="true" />
        ) : (
          <span>
            {project.aspectRatio} · {project.assets.length} assets
          </span>
        )}
      </div>

      <div className="dashboard-card-body">
        <h4 className="dashboard-card-title" title={project.name}>
          {project.name}
        </h4>
        <div className="dashboard-card-meta">
          Modified {new Date(project.updatedAt).toLocaleString()}
        </div>
        <div className="dashboard-card-actions">
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => onOpenProject(project)}
          >
            Edit
          </button>
          <button
            type="button"
            className="btn-danger btn-sm"
            onClick={() => onRequestDelete(project)}
          >
            Delete
          </button>
        </div>
      </div>
    </article>
  );
};

interface ProjectRowProps {
  project: VideoProject;
  selected: boolean;
  isDragging: boolean;
  onToggleSelect: (id: string) => void;
  onOpenProject: (project: VideoProject) => void;
  onRequestDelete: (project: VideoProject) => void;
  onDragStartProject: (e: React.DragEvent, projectId: string) => void;
  onDragEndProject: () => void;
}

const ProjectRow: React.FC<ProjectRowProps> = ({
  project,
  selected,
  isDragging,
  onToggleSelect,
  onOpenProject,
  onRequestDelete,
  onDragStartProject,
  onDragEndProject,
}) => {
  const thumbnail = useProjectThumbnail(project);

  return (
    <div
      className={`dashboard-projects-row ${selected ? 'is-selected' : ''} ${
        isDragging ? 'is-dragging' : ''
      }`}
      role="listitem"
      draggable
      onDragStart={(e) => onDragStartProject(e, project.id)}
      onDragEnd={onDragEndProject}
    >
      <input
        type="checkbox"
        checked={selected}
        aria-label={`Select ${project.name}`}
        onChange={() => onToggleSelect(project.id)}
      />

      <div
        className={`dashboard-projects-row-thumb ${
          thumbnail.mode === 'black' ? 'is-black' : ''
        }`}
      >
        {thumbnail.status === 'ready' && thumbnail.url ? (
          <img
            src={thumbnail.url}
            alt={`${project.name} first frame`}
            className="dashboard-home-thumb-img"
            loading="lazy"
          />
        ) : thumbnail.mode === 'black' ? (
          <span className="dashboard-home-thumb-black-label" aria-hidden="true" />
        ) : (
          <span className="dashboard-templates-thumb-ratio">{project.aspectRatio}</span>
        )}
      </div>

      <div className="dashboard-projects-row-main">
        <h4 className="dashboard-card-title" title={project.name}>
          {project.name}
        </h4>
        <div className="dashboard-card-meta">
          Modified {new Date(project.updatedAt).toLocaleString()}
        </div>
      </div>

      <div className="dashboard-card-actions">
        <button
          type="button"
          className="btn-primary btn-sm"
          onClick={() => onOpenProject(project)}
        >
          Edit
        </button>
        <button
          type="button"
          className="btn-danger btn-sm"
          onClick={() => onRequestDelete(project)}
        >
          Delete
        </button>
      </div>
    </div>
  );
};

export const ProjectsTab: React.FC<ProjectsTabProps> = ({
  projects,
  onCreateProject,
  onOpenProject,
  onDeleteProject,
  onImportProjectFile,
}) => {
  const {
    folders,
    folderMap,
    createFolder,
    renameFolder,
    deleteFolder,
    deleteFolderTree,
    moveProjectsToFolder,
    pruneDeletedProjects,
  } = useProjectFolders();

  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('az');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [page, setPage] = useState<number>(1);

  const [newName, setNewName] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [folderModalMode, setFolderModalMode] = useState<'create' | 'rename' | null>(null);
  const [folderTargetId, setFolderTargetId] = useState<string | null>(null);
  const [folderNameInput, setFolderNameInput] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDeleteState | null>(null);

  const [draggedProjectId, setDraggedProjectId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | '__root__' | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const activeIds = new Set(projects.map((p) => p.id));
    pruneDeletedProjects(activeIds);
    setSelectedIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => activeIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [projects, pruneDeletedProjects]);

  const folderById = useMemo(() => {
    return new Map(folders.map((f) => [f.id, f]));
  }, [folders]);

  const breadcrumbs = useMemo<ProjectFolder[]>(() => {
    const chain: ProjectFolder[] = [];
    let cursor = currentFolderId;
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      const folder = folderById.get(cursor);
      if (!folder) break;
      chain.unshift(folder);
      cursor = folder.parentId;
    }
    return chain;
  }, [currentFolderId, folderById]);

  const folderItemCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const folder of folders) {
      counts.set(folder.id, 0);
    }
    for (const folder of folders) {
      if (folder.parentId && counts.has(folder.parentId)) {
        counts.set(folder.parentId, (counts.get(folder.parentId) ?? 0) + 1);
      }
    }
    for (const proj of projects) {
      const fid = folderMap[proj.id];
      if (fid && counts.has(fid)) {
        counts.set(fid, (counts.get(fid) ?? 0) + 1);
      }
    }
    return counts;
  }, [folders, folderMap, projects]);

  const visibleFolders = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = folders.filter((f) => {
      if ((f.parentId ?? null) !== currentFolderId) return false;
      if (!q) return true;
      return f.name.toLowerCase().includes(q);
    });
    return [...filtered].sort((a, b) => {
      const cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      if (sortOrder === 'az') return cmp;
      if (sortOrder === 'za') return -cmp;
      if (sortOrder === 'newest') return b.updatedAt - a.updatedAt;
      return a.updatedAt - b.updatedAt;
    });
  }, [folders, currentFolderId, query, sortOrder]);

  const visibleProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = projects.filter((p) => {
      const assigned = folderMap[p.id] ?? null;
      if (q) {
        return p.name.toLowerCase().includes(q);
      }
      return assigned === currentFolderId;
    });

    return [...filtered].sort((a, b) => {
      if (sortOrder === 'az') {
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      }
      if (sortOrder === 'za') {
        return b.name.localeCompare(a.name, undefined, { sensitivity: 'base' });
      }
      if (sortOrder === 'newest') {
        return b.updatedAt - a.updatedAt;
      }
      return a.updatedAt - b.updatedAt;
    });
  }, [projects, folderMap, currentFolderId, query, sortOrder]);

  const combinedEntries = useMemo<
    Array<{ kind: 'folder'; folder: ProjectFolder } | { kind: 'project'; project: VideoProject }>
  >(() => {
    return [
      ...visibleFolders.map((folder) => ({ kind: 'folder' as const, folder })),
      ...visibleProjects.map((project) => ({ kind: 'project' as const, project })),
    ];
  }, [visibleFolders, visibleProjects]);

  const totalPages = Math.max(1, Math.ceil(combinedEntries.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedEntries = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return combinedEntries.slice(start, start + PAGE_SIZE);
  }, [combinedEntries, safePage]);

  const pagedFolders = useMemo(
    () => pagedEntries.filter((e) => e.kind === 'folder').map((e) => e.folder),
    [pagedEntries]
  );
  const pagedProjects = useMemo(
    () => pagedEntries.filter((e) => e.kind === 'project').map((e) => e.project),
    [pagedEntries]
  );

  const resetPage = () => setPage(1);

  const handleNavigateFolder = (folderId: string | null) => {
    setCurrentFolderId(folderId);
    setSelectedIds(new Set());
    resetPage();
  };

  const handleCreateProjectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateProject(newName.trim() || 'Untitled Project');
    setNewName('');
    setCreateOpen(false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await onImportProjectFile(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import .vproj file');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const openCreateFolderModal = () => {
    setFolderModalMode('create');
    setFolderTargetId(null);
    setFolderNameInput('');
    setFolderError(null);
  };

  const openRenameFolderModal = (folder: ProjectFolder) => {
    setFolderModalMode('rename');
    setFolderTargetId(folder.id);
    setFolderNameInput(folder.name);
    setFolderError(null);
  };

  const handleFolderModalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (folderModalMode === 'create') {
      const res = createFolder(folderNameInput, currentFolderId);
      if (res.ok === false) {
        setFolderError(res.error);
        return;
      }
    } else if (folderModalMode === 'rename' && folderTargetId) {
      const res = renameFolder(folderTargetId, folderNameInput);
      if (res.ok === false) {
        setFolderError(res.error);
        return;
      }
    }
    setFolderModalMode(null);
    setFolderTargetId(null);
    setFolderNameInput('');
    setFolderError(null);
  };

  const toggleSelectProject = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleConfirmMove = (targetFolderId: string | null) => {
    const ids = Array.from(selectedIds);
    moveProjectsToFolder(ids, targetFolderId);
    setMoveModalOpen(false);
    setSelectedIds(new Set());
  };

  const handleDragStartProject = (e: React.DragEvent, projectId: string) => {
    setDraggedProjectId(projectId);
    try {
      e.dataTransfer.setData('text/plain', projectId);
      e.dataTransfer.effectAllowed = 'move';
    } catch {
      // Ignore clipboard/drag restrictions in synthetic events
    }
  };

  const handleDragEndProject = () => {
    setDraggedProjectId(null);
    setDropTargetId(null);
  };

  const handleDropOnFolder = (e: React.DragEvent, targetFolderId: string | null) => {
    e.preventDefault();
    const sourceId = draggedProjectId || e.dataTransfer.getData('text/plain');
    setDraggedProjectId(null);
    setDropTargetId(null);
    if (!sourceId) return;

    const idsToMove = selectedIds.has(sourceId) ? Array.from(selectedIds) : [sourceId];
    moveProjectsToFolder(idsToMove, targetFolderId);
    if (selectedIds.has(sourceId)) {
      setSelectedIds(new Set());
    }
  };

  const handleRequestSingleDelete = (project: VideoProject) => {
    setPendingDelete({
      mode: 'single',
      projectIds: [project.id],
      label: project.name || 'Untitled Project',
    });
  };

  const handleRequestBulkDelete = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const names = projects
      .filter((p) => selectedIds.has(p.id))
      .map((p) => p.name)
      .slice(0, 3)
      .join(', ');
    const suffix = ids.length > 3 ? ` and ${ids.length - 3} more` : '';
    setPendingDelete({
      mode: 'bulk',
      projectIds: ids,
      label: `${ids.length} projects (${names}${suffix})`,
    });
  };

  const collectDescendantFolderIds = (rootFolderId: string): Set<string> => {
    const ids = new Set<string>([rootFolderId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of folders) {
        if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) {
          ids.add(f.id);
          added = true;
        }
      }
    }
    return ids;
  };

  const handleRequestFolderDelete = (folder: ProjectFolder) => {
    const folderTreeIds = collectDescendantFolderIds(folder.id);
    const containedProjectIds = projects
      .filter((p) => {
        const assigned = folderMap[p.id];
        return assigned ? folderTreeIds.has(assigned) : false;
      })
      .map((p) => p.id);

    setPendingDelete({
      mode: 'folder',
      projectIds: containedProjectIds,
      folderId: folder.id,
      label: folder.name,
    });
  };

  const handleConfirmDelete = (deleteContainedProjects = false) => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);

    if (target.mode === 'single') {
      for (const id of target.projectIds) {
        onDeleteProject(id);
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of target.projectIds) next.delete(id);
        return next;
      });
    } else if (target.mode === 'bulk') {
      for (const id of target.projectIds) {
        onDeleteProject(id);
      }
      setSelectedIds(new Set());
    } else if (target.mode === 'folder' && target.folderId) {
      const folderTreeIds = collectDescendantFolderIds(target.folderId);
      if (deleteContainedProjects) {
        for (const id of target.projectIds) {
          onDeleteProject(id);
        }
        deleteFolderTree(target.folderId);
        setSelectedIds((prev) => {
          const next = new Set<string>();
          for (const id of prev) {
            if (!target.projectIds.includes(id)) next.add(id);
          }
          return next;
        });
      } else {
        deleteFolder(target.folderId);
      }
      if (currentFolderId && folderTreeIds.has(currentFolderId)) {
        const parentId = folderById.get(target.folderId)?.parentId ?? null;
        setCurrentFolderId(parentId);
      }
    }
  };

  const selectedCount = selectedIds.size;

  return (
    <div className="dashboard-tab dashboard-projects-tab">
      <section className="dashboard-home-section dashboard-projects-section">
        <div className="dashboard-section-header dashboard-home-section-header dashboard-projects-header">
          <div className="dashboard-home-section-title-wrap">
            <h3>Projects</h3>
            <span className="dashboard-home-section-rule" aria-hidden="true" />
          </div>
          <span className="dashboard-templates-count">
            {projects.length} {projects.length === 1 ? 'project' : 'projects'} saved locally
          </span>
        </div>

        <div className="dashboard-projects-action-bar">
          <div className="dashboard-projects-search-wrap">
            <input
              type="search"
              className="dashboard-templates-search"
              placeholder="Search projects or folders..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                resetPage();
              }}
              aria-label="Search projects"
            />
          </div>

          <div className="dashboard-projects-controls">
            <select
              className="dashboard-projects-sort-select"
              value={sortOrder}
              aria-label="Sort projects"
              onChange={(e) => {
                setSortOrder(e.target.value as SortOrder);
                resetPage();
              }}
            >
              <option value="az">Sort: A–Z</option>
              <option value="za">Sort: Z–A</option>
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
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
              className="btn-secondary btn-sm"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              {busy ? 'Importing...' : 'Upload Project (.vproj)'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".vproj,application/zip"
              hidden
              onChange={handleFileUpload}
            />

            <button
              type="button"
              className="btn-secondary btn-sm dashboard-projects-btn-icon"
              onClick={openCreateFolderModal}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                <line x1="12" y1="11" x2="12" y2="17" />
                <line x1="9" y1="14" x2="15" y2="14" />
              </svg>
              Create folder
            </button>

            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => setCreateOpen((prev) => !prev)}
            >
              + Create project
            </button>
          </div>
        </div>

        {createOpen && (
          <form className="dashboard-inline-form dashboard-projects-create-drawer" onSubmit={handleCreateProjectSubmit}>
            <input
              type="text"
              placeholder="New project title..."
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              aria-label="New project title"
              autoFocus
            />
            <button type="submit" className="btn-primary btn-sm">
              Create New
            </button>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => {
                setCreateOpen(false);
                setNewName('');
              }}
            >
              Cancel
            </button>
          </form>
        )}

        {selectedCount > 0 && (
          <div
            className="dashboard-projects-selection-bar"
            role="region"
            aria-label="Selection actions"
          >
            <span className="dashboard-projects-selection-count">
              {selectedCount} selected
            </span>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={clearSelection}
            >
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
              onClick={handleRequestBulkDelete}
            >
              Delete selected
            </button>
          </div>
        )}

        <nav className="dashboard-projects-breadcrumb" aria-label="Folder breadcrumb">
          <button
            type="button"
            className={`dashboard-projects-crumb ${currentFolderId === null ? 'is-current' : ''} ${
              dropTargetId === '__root__' ? 'is-drop-target' : ''
            }`}
            onClick={() => handleNavigateFolder(null)}
            onDragOver={(e) => {
              e.preventDefault();
              setDropTargetId('__root__');
            }}
            onDragLeave={() => setDropTargetId((prev) => (prev === '__root__' ? null : prev))}
            onDrop={(e) => handleDropOnFolder(e, null)}
          >
            All Projects
          </button>
          {breadcrumbs.map((folder) => {
            const isCurrent = folder.id === currentFolderId;
            return (
              <React.Fragment key={folder.id}>
                <span className="dashboard-projects-crumb-sep" aria-hidden="true">/</span>
                <button
                  type="button"
                  className={`dashboard-projects-crumb ${isCurrent ? 'is-current' : ''} ${
                    dropTargetId === folder.id ? 'is-drop-target' : ''
                  }`}
                  onClick={() => handleNavigateFolder(folder.id)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropTargetId(folder.id);
                  }}
                  onDragLeave={() => setDropTargetId((prev) => (prev === folder.id ? null : prev))}
                  onDrop={(e) => handleDropOnFolder(e, folder.id)}
                >
                  {folder.name}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        {error && (
          <div className="dashboard-empty" style={{ color: '#ff94a5' }}>
            {error}
          </div>
        )}

        {pagedEntries.length === 0 ? (
          <div className="dashboard-empty">
            {query.trim()
              ? 'No folders or projects match your search.'
              : currentFolderId
                ? 'This folder is empty. Drag projects here or use Move selected.'
                : 'No projects saved yet. Create a project, create a folder, or upload a .vproj file.'}
          </div>
        ) : (
          <>
            {pagedFolders.length > 0 && (
              <div className="dashboard-projects-folders-grid" role="list" aria-label="Folders">
                {pagedFolders.map((folder) => {
                  const count = folderItemCounts.get(folder.id) ?? 0;
                  const isDropTarget = dropTargetId === folder.id;
                  return (
                    <div
                      key={folder.id}
                      role="listitem"
                      className={`dashboard-projects-folder-card ${isDropTarget ? 'is-drop-target' : ''}`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDropTargetId(folder.id);
                      }}
                      onDragLeave={() => setDropTargetId((prev) => (prev === folder.id ? null : prev))}
                      onDrop={(e) => handleDropOnFolder(e, folder.id)}
                    >
                      <button
                        type="button"
                        className="dashboard-projects-folder-open"
                        onClick={() => handleNavigateFolder(folder.id)}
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
                          onClick={() => openRenameFolderModal(folder)}
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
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

            {pagedProjects.length > 0 &&
              (viewMode === 'grid' ? (
                <div className="dashboard-card-grid dashboard-projects-grid">
                  {pagedProjects.map((proj) => (
                    <ProjectCard
                      key={proj.id}
                      project={proj}
                      selected={selectedIds.has(proj.id)}
                      isDragging={draggedProjectId === proj.id}
                      onToggleSelect={toggleSelectProject}
                      onOpenProject={onOpenProject}
                      onRequestDelete={handleRequestSingleDelete}
                      onDragStartProject={handleDragStartProject}
                      onDragEndProject={handleDragEndProject}
                    />
                  ))}
                </div>
              ) : (
                <div className="dashboard-projects-list" role="list">
                  {pagedProjects.map((proj) => (
                    <ProjectRow
                      key={proj.id}
                      project={proj}
                      selected={selectedIds.has(proj.id)}
                      isDragging={draggedProjectId === proj.id}
                      onToggleSelect={toggleSelectProject}
                      onOpenProject={onOpenProject}
                      onRequestDelete={handleRequestSingleDelete}
                      onDragStartProject={handleDragStartProject}
                      onDragEndProject={handleDragEndProject}
                    />
                  ))}
                </div>
              ))}
          </>
        )}

        <TemplatesPagination
          page={safePage}
          totalPages={totalPages}
          totalItems={combinedEntries.length}
          pageSize={PAGE_SIZE}
          onPageChange={(nextPage) => setPage(nextPage)}
        />
      </section>

      {folderModalMode && (
        <div
          className="dashboard-modal-backdrop"
          role="presentation"
          onClick={() => setFolderModalMode(null)}
        >
          <form
            className="dashboard-modal dashboard-confirm-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleFolderModalSubmit}
          >
            <h3 className="dashboard-confirm-title">
              {folderModalMode === 'create' ? 'Create folder' : 'Rename folder'}
            </h3>
            <input
              type="text"
              value={folderNameInput}
              onChange={(e) => {
                setFolderNameInput(e.target.value);
                setFolderError(null);
              }}
              placeholder="Folder name..."
              aria-label="Folder name"
              autoFocus
            />
            {folderError && (
              <div className="dashboard-projects-inline-error">{folderError}</div>
            )}
            <div className="dashboard-confirm-actions">
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setFolderModalMode(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary btn-sm">
                {folderModalMode === 'create' ? 'Create' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ProjectFolderMoveModal
        open={moveModalOpen}
        selectedCount={selectedCount}
        folders={folders}
        currentFolderId={currentFolderId}
        onCancel={() => setMoveModalOpen(false)}
        onConfirm={handleConfirmMove}
      />

      {pendingDelete?.mode === 'folder' ? (
        <div
          className="dashboard-modal-backdrop"
          role="presentation"
          onClick={() => setPendingDelete(null)}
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
              {pendingDelete.projectIds.length > 0 ? (
                <>
                  Remove <strong className="dashboard-confirm-project-name">{pendingDelete.label}</strong>.
                  Unpack moves its contents up one level, or you can delete the folder and its projects together.
                </>
              ) : (
                <>
                  Remove empty folder{' '}
                  <strong className="dashboard-confirm-project-name">{pendingDelete.label}</strong>.
                  This action cannot be undone.
                </>
              )}
            </p>
            <div className="dashboard-confirm-actions">
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setPendingDelete(null)}
              >
                Cancel
              </button>
              {pendingDelete.projectIds.length > 0 ? (
                <>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => handleConfirmDelete(false)}
                  >
                    Unpack
                  </button>
                  <button
                    type="button"
                    className="btn-danger btn-sm"
                    onClick={() => handleConfirmDelete(true)}
                  >
                    Delete folder &amp; {pendingDelete.projectIds.length}{' '}
                    {pendingDelete.projectIds.length === 1 ? 'project' : 'projects'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn-danger btn-sm"
                  onClick={() => handleConfirmDelete(false)}
                >
                  Delete
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <ConfirmDeleteModal
          open={pendingDelete !== null}
          projectName={pendingDelete?.label ?? ''}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => handleConfirmDelete(false)}
        />
      )}

      <BlockingOverlay open={busy} label="Importing project..." />
    </div>
  );
};
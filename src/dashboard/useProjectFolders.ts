import { useCallback, useEffect, useState } from 'react';
import type { ProjectFolder, ProjectFolderMap } from './types';
import {
  PROJECT_FOLDERS_STORAGE_KEY,
  PROJECT_FOLDER_MAP_STORAGE_KEY,
} from './mockDashboardData';

function readFoldersFromStorage(): ProjectFolder[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(PROJECT_FOLDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ProjectFolder =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as ProjectFolder).id === 'string' &&
        typeof (item as ProjectFolder).name === 'string' &&
        ((item as ProjectFolder).parentId === null ||
          typeof (item as ProjectFolder).parentId === 'string')
    );
  } catch {
    return [];
  }
}

function readFolderMapFromStorage(): ProjectFolderMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(PROJECT_FOLDER_MAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const map: ProjectFolderMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof key === 'string' && typeof value === 'string') {
        map[key] = value;
      }
    }
    return map;
  } catch {
    return {};
  }
}

function writeFoldersToStorage(folders: ProjectFolder[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PROJECT_FOLDERS_STORAGE_KEY, JSON.stringify(folders));
  } catch {
    // Ignore quota or private-mode storage errors
  }
}

function writeFolderMapToStorage(folderMap: ProjectFolderMap): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PROJECT_FOLDER_MAP_STORAGE_KEY, JSON.stringify(folderMap));
  } catch {
    // Ignore quota or private-mode storage errors
  }
}

function createFolderId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `folder-${crypto.randomUUID()}`;
  }
  return `folder-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface UseProjectFoldersResult {
  folders: ProjectFolder[];
  folderMap: ProjectFolderMap;
  createFolder: (name: string, parentId?: string | null) => { ok: true; folder: ProjectFolder } | { ok: false; error: string };
  renameFolder: (folderId: string, name: string) => { ok: true } | { ok: false; error: string };
  deleteFolder: (folderId: string) => void;
  deleteFolderTree: (folderId: string) => void;
  moveProjectsToFolder: (projectIds: string[], targetFolderId: string | null) => void;
  moveFolderToParent: (folderId: string, targetParentId: string | null) => { ok: true } | { ok: false; error: string };
  pruneDeletedProjects: (activeProjectIds: Set<string>) => void;
}

export function useProjectFolders(): UseProjectFoldersResult {
  const [folders, setFolders] = useState<ProjectFolder[]>(() => readFoldersFromStorage());
  const [folderMap, setFolderMap] = useState<ProjectFolderMap>(() => readFolderMapFromStorage());

  useEffect(() => {
    writeFoldersToStorage(folders);
  }, [folders]);

  useEffect(() => {
    writeFolderMapToStorage(folderMap);
  }, [folderMap]);

  const createFolder = useCallback(
    (name: string, parentId: string | null = null) => {
      const trimmed = name.trim();
      if (!trimmed) {
        return { ok: false as const, error: 'Folder name cannot be empty.' };
      }
      const duplicate = folders.some(
        (f) =>
          (f.parentId ?? null) === (parentId ?? null) &&
          f.name.localeCompare(trimmed, undefined, { sensitivity: 'base' }) === 0
      );
      if (duplicate) {
        return { ok: false as const, error: 'A folder with that name already exists here.' };
      }
      const now = Date.now();
      const folder: ProjectFolder = {
        id: createFolderId(),
        name: trimmed,
        parentId: parentId ?? null,
        createdAt: now,
        updatedAt: now,
      };
      setFolders((prev) => [...prev, folder]);
      return { ok: true as const, folder };
    },
    [folders]
  );

  const renameFolder = useCallback(
    (folderId: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) {
        return { ok: false as const, error: 'Folder name cannot be empty.' };
      }
      const target = folders.find((f) => f.id === folderId);
      if (!target) {
        return { ok: false as const, error: 'Folder not found.' };
      }
      const duplicate = folders.some(
        (f) =>
          f.id !== folderId &&
          (f.parentId ?? null) === (target.parentId ?? null) &&
          f.name.localeCompare(trimmed, undefined, { sensitivity: 'base' }) === 0
      );
      if (duplicate) {
        return { ok: false as const, error: 'A folder with that name already exists here.' };
      }
      setFolders((prev) =>
        prev.map((f) =>
          f.id === folderId ? { ...f, name: trimmed, updatedAt: Date.now() } : f
        )
      );
      return { ok: true as const };
    },
    [folders]
  );

  const deleteFolder = useCallback((folderId: string) => {
    setFolders((prev) => {
      const target = prev.find((f) => f.id === folderId);
      const fallbackParent = target?.parentId ?? null;
      return prev
        .filter((f) => f.id !== folderId)
        .map((f) =>
          f.parentId === folderId ? { ...f, parentId: fallbackParent } : f
        );
    });

    setFolderMap((prev) => {
      const targetFolder = readFoldersFromStorage().find((f) => f.id === folderId);
      const fallbackParent = targetFolder?.parentId ?? null;
      const next: ProjectFolderMap = {};
      for (const [projectId, assignedId] of Object.entries(prev)) {
        if (assignedId === folderId) {
          if (fallbackParent) {
            next[projectId] = fallbackParent;
          }
        } else {
          next[projectId] = assignedId;
        }
      }
      return next;
    });
  }, []);

  const deleteFolderTree = useCallback((folderId: string) => {
    setFolders((prev) => {
      const toRemove = new Set<string>([folderId]);
      let added = true;
      while (added) {
        added = false;
        for (const f of prev) {
          if (f.parentId && toRemove.has(f.parentId) && !toRemove.has(f.id)) {
            toRemove.add(f.id);
            added = true;
          }
        }
      }
      return prev.filter((f) => !toRemove.has(f.id));
    });

    setFolderMap((prev) => {
      const currentFolders = readFoldersFromStorage();
      const toRemove = new Set<string>([folderId]);
      let added = true;
      while (added) {
        added = false;
        for (const f of currentFolders) {
          if (f.parentId && toRemove.has(f.parentId) && !toRemove.has(f.id)) {
            toRemove.add(f.id);
            added = true;
          }
        }
      }
      const next: ProjectFolderMap = {};
      for (const [projectId, assignedId] of Object.entries(prev)) {
        if (!toRemove.has(assignedId)) {
          next[projectId] = assignedId;
        }
      }
      return next;
    });
  }, []);

  const moveProjectsToFolder = useCallback(
    (projectIds: string[], targetFolderId: string | null) => {
      if (projectIds.length === 0) return;
      setFolderMap((prev) => {
        const next: ProjectFolderMap = { ...prev };
        for (const id of projectIds) {
          if (targetFolderId) {
            next[id] = targetFolderId;
          } else {
            delete next[id];
          }
        }
        return next;
      });
    },
    []
  );

  const moveFolderToParent = useCallback(
    (folderId: string, targetParentId: string | null) => {
      if (folderId === targetParentId) {
        return { ok: false as const, error: 'Cannot move a folder into itself.' };
      }
      // Prevent cycles
      const byId = new Map(folders.map((f) => [f.id, f]));
      let cursor: string | null = targetParentId;
      while (cursor) {
        if (cursor === folderId) {
          return { ok: false as const, error: 'Cannot move a folder into one of its subfolders.' };
        }
        cursor = byId.get(cursor)?.parentId ?? null;
      }
      setFolders((prev) =>
        prev.map((f) =>
          f.id === folderId
            ? { ...f, parentId: targetParentId, updatedAt: Date.now() }
            : f
        )
      );
      return { ok: true as const };
    },
    [folders]
  );

  const pruneDeletedProjects = useCallback((activeProjectIds: Set<string>) => {
    setFolderMap((prev) => {
      let changed = false;
      const next: ProjectFolderMap = {};
      for (const [projectId, folderId] of Object.entries(prev)) {
        if (activeProjectIds.has(projectId)) {
          next[projectId] = folderId;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  return {
    folders,
    folderMap,
    createFolder,
    renameFolder,
    deleteFolder,
    deleteFolderTree,
    moveProjectsToFolder,
    moveFolderToParent,
    pruneDeletedProjects,
  };
}
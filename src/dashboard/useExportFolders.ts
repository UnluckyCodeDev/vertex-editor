import { useCallback, useEffect, useState } from 'react';
import type { ProjectFolder, ProjectFolderMap } from './types';
import {
  EXPORT_FOLDERS_STORAGE_KEY,
  EXPORT_FOLDER_MAP_STORAGE_KEY,
} from './mockDashboardData';

export type ExportFolderMutationResult =
  | { ok: true; folder: ProjectFolder }
  | { ok: false; error: string };

function readFolders(): ProjectFolder[] {
  try {
    const raw = window.localStorage.getItem(EXPORT_FOLDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ProjectFolder =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as ProjectFolder).id === 'string' &&
        typeof (item as ProjectFolder).name === 'string' &&
        ((item as ProjectFolder).parentId === null ||
          typeof (item as ProjectFolder).parentId === 'string')
    );
  } catch {
    return [];
  }
}

function readFolderMap(): ProjectFolderMap {
  try {
    const raw = window.localStorage.getItem(EXPORT_FOLDER_MAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const clean: ProjectFolderMap = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'string' && val.length > 0) {
        clean[key] = val;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeFolders(folders: ProjectFolder[]): void {
  try {
    window.localStorage.setItem(EXPORT_FOLDERS_STORAGE_KEY, JSON.stringify(folders));
  } catch {
    // Ignore storage quota errors
  }
}

function writeFolderMap(map: ProjectFolderMap): void {
  try {
    window.localStorage.setItem(EXPORT_FOLDER_MAP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function useExportFolders() {
  const [folders, setFolders] = useState<ProjectFolder[]>(() => readFolders());
  const [folderMap, setFolderMap] = useState<ProjectFolderMap>(() => readFolderMap());

  useEffect(() => {
    writeFolders(folders);
  }, [folders]);

  useEffect(() => {
    writeFolderMap(folderMap);
  }, [folderMap]);

  const createFolder = useCallback(
    (name: string, parentId: string | null = null): ExportFolderMutationResult => {
      const trimmed = name.trim();
      if (!trimmed) return { ok: false, error: 'Folder name cannot be empty.' };
      const duplicate = folders.some(
        (f) => f.parentId === parentId && f.name.toLowerCase() === trimmed.toLowerCase()
      );
      if (duplicate) {
        return { ok: false, error: 'A folder with that name already exists here.' };
      }
      const now = Date.now();
      const folder: ProjectFolder = {
        id: `ef_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        name: trimmed,
        parentId,
        createdAt: now,
        updatedAt: now,
      };
      setFolders((prev) => [...prev, folder]);
      return { ok: true, folder };
    },
    [folders]
  );

  const renameFolder = useCallback(
    (folderId: string, name: string): ExportFolderMutationResult => {
      const trimmed = name.trim();
      if (!trimmed) return { ok: false, error: 'Folder name cannot be empty.' };
      const target = folders.find((f) => f.id === folderId);
      if (!target) return { ok: false, error: 'Folder not found.' };
      const duplicate = folders.some(
        (f) =>
          f.id !== folderId &&
          f.parentId === target.parentId &&
          f.name.toLowerCase() === trimmed.toLowerCase()
      );
      if (duplicate) {
        return { ok: false, error: 'A folder with that name already exists here.' };
      }
      const updated: ProjectFolder = { ...target, name: trimmed, updatedAt: Date.now() };
      setFolders((prev) => prev.map((f) => (f.id === folderId ? updated : f)));
      return { ok: true, folder: updated };
    },
    [folders]
  );

  const deleteFolder = useCallback((folderId: string) => {
    setFolders((prev) => {
      const target = prev.find((f) => f.id === folderId);
      const fallbackParent = target?.parentId ?? null;
      return prev
        .filter((f) => f.id !== folderId)
        .map((f) => (f.parentId === folderId ? { ...f, parentId: fallbackParent } : f));
    });

    setFolderMap((prev) => {
      const current = readFolders();
      const target = current.find((f) => f.id === folderId);
      const fallbackParent = target?.parentId ?? null;
      const next: ProjectFolderMap = {};
      for (const [exportId, assignedId] of Object.entries(prev)) {
        if (assignedId === folderId) {
          if (fallbackParent) next[exportId] = fallbackParent;
        } else {
          next[exportId] = assignedId;
        }
      }
      return next;
    });
  }, []);

  const deleteFolderTree = useCallback((folderId: string) => {
    const collect = (list: ProjectFolder[]) => {
      const toRemove = new Set<string>([folderId]);
      let added = true;
      while (added) {
        added = false;
        for (const f of list) {
          if (f.parentId && toRemove.has(f.parentId) && !toRemove.has(f.id)) {
            toRemove.add(f.id);
            added = true;
          }
        }
      }
      return toRemove;
    };

    setFolders((prev) => {
      const toRemove = collect(prev);
      return prev.filter((f) => !toRemove.has(f.id));
    });

    setFolderMap((prev) => {
      const toRemove = collect(readFolders());
      const next: ProjectFolderMap = {};
      for (const [exportId, assignedId] of Object.entries(prev)) {
        if (!toRemove.has(assignedId)) {
          next[exportId] = assignedId;
        }
      }
      return next;
    });
  }, []);

  const moveExportsToFolder = useCallback(
    (exportIds: string[], targetFolderId: string | null) => {
      if (exportIds.length === 0) return;
      setFolderMap((prev) => {
        const next = { ...prev };
        for (const id of exportIds) {
          if (targetFolderId) next[id] = targetFolderId;
          else delete next[id];
        }
        return next;
      });
    },
    []
  );

  const pruneDeletedExports = useCallback((activeIds: Set<string>) => {
    setFolderMap((prev) => {
      let changed = false;
      const next: ProjectFolderMap = {};
      for (const [id, folderId] of Object.entries(prev)) {
        if (activeIds.has(id)) next[id] = folderId;
        else changed = true;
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
    moveExportsToFolder,
    pruneDeletedExports,
  };
}
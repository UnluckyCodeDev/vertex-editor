import { PROJECT_SCHEMA_VERSION } from '../types/project';
import type { VideoProject } from '../types/project';
import { deleteProjectMediaDir } from './opfs';

const DB_NAME = 'web-video-editor-db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const LAST_PROJECT_KEY = 'wve_last_active_project_id';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function createDefaultProject(name = 'Untitled Project'): VideoProject {
  const now = Date.now();
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: crypto.randomUUID(),
    name,
    createdAt: now,
    updatedAt: now,
    aspectRatio: '16:9',
    assets: [],
    tracks: [
      { id: 'track-overlay', name: 'Text & Overlays', kind: 'overlay', muted: false, locked: false },
      { id: 'track-main', name: 'Main Video', kind: 'video', muted: false, locked: false },
      { id: 'track-audio', name: 'Bg Audio', kind: 'audio', muted: false, locked: false },
    ],
    clips: [],
    exportPreferences: {
      width: 1280,
      height: 720,
      fps: 30,
      upscalePreset: 'none',
      format: 'mp4',
    },
  };
}

export async function saveProject(project: VideoProject): Promise<VideoProject> {
  const db = await openDB();
  const updated: VideoProject = { ...project, updatedAt: Date.now() };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  try {
    localStorage.setItem(LAST_PROJECT_KEY, updated.id);
  } catch {
    // Ignore storage quota/private mode errors
  }
  return updated;
}

export async function getProject(id: string): Promise<VideoProject | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).get(id);
    req.onsuccess = () => resolve(req.result as VideoProject | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function listProjects(): Promise<VideoProject[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).getAll();
    req.onsuccess = () => {
      const items = (req.result as VideoProject[]) || [];
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteProject(id: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  await deleteProjectMediaDir(id);
  if (localStorage.getItem(LAST_PROJECT_KEY) === id) {
    localStorage.removeItem(LAST_PROJECT_KEY);
  }
}

export function getLastActiveProjectId(): string | null {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
}

export function setLastActiveProjectId(id: string | null): void {
  try {
    if (id) localStorage.setItem(LAST_PROJECT_KEY, id);
    else localStorage.removeItem(LAST_PROJECT_KEY);
  } catch {
    // Ignore storage quota/private mode errors
  }
}
export type NotificationKind = 'export' | 'system' | 'info' | 'warning' | 'success';

export interface VertexNotification {
  id: string;
  title: string;
  message: string;
  createdAt: number;
  read: boolean;
  kind?: NotificationKind;
  source?: string;
}

export interface SendNotificationInput {
  title: string;
  message: string;
  kind?: NotificationKind;
  source?: string;
  read?: boolean;
}

export type NotificationListener = () => void;

export const NOTIFICATIONS_STORAGE_KEY = 'vertex.notifications';
export const NOTIFICATIONS_SEEDED_KEY = 'vertex.notifications.seeded.v1';
const MAX_NOTIFICATIONS = 100;

const INITIAL_SEED_NOTIFICATIONS: VertexNotification[] = [
  {
    id: 'notif-seed-export-completed',
    title: 'Exported video was completed',
    message: 'Your project export finished successfully and is ready in Exports.',
    createdAt: Date.now() - 15 * 60 * 1000,
    read: false,
    kind: 'export',
    source: 'exporter',
  },
  {
    id: 'notif-seed-local-storage',
    title: 'Local-first storage ready',
    message: 'Projects and media are stored locally in this browser via OPFS.',
    createdAt: Date.now() - 3 * 60 * 60 * 1000,
    read: true,
    kind: 'info',
    source: 'system',
  },
];

function createNotificationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `notif-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isValidKind(val: unknown): val is NotificationKind {
  return (
    val === 'export' ||
    val === 'system' ||
    val === 'info' ||
    val === 'warning' ||
    val === 'success'
  );
}

function sanitizeNotifications(raw: unknown): VertexNotification[] {
  if (!Array.isArray(raw)) return [];
  const valid: VertexNotification[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || typeof record.title !== 'string' || typeof record.message !== 'string') {
      continue;
    }
    const createdAt =
      typeof record.createdAt === 'number' && Number.isFinite(record.createdAt)
        ? record.createdAt
        : Date.now();
    valid.push({
      id: record.id,
      title: record.title,
      message: record.message,
      createdAt,
      read: Boolean(record.read),
      kind: isValidKind(record.kind) ? record.kind : 'info',
      source: typeof record.source === 'string' ? record.source : undefined,
    });
  }
  return valid.slice(0, MAX_NOTIFICATIONS);
}

function readFromStorage(): { items: VertexNotification[]; wasSeeded: boolean } {
  try {
    if (typeof localStorage === 'undefined') {
      return { items: [], wasSeeded: false };
    }
    const seededFlag = localStorage.getItem(NOTIFICATIONS_SEEDED_KEY) === '1';
    const rawText = localStorage.getItem(NOTIFICATIONS_STORAGE_KEY);
    if (!rawText) {
      return { items: [], wasSeeded: seededFlag };
    }
    const parsed: unknown = JSON.parse(rawText);
    return { items: sanitizeNotifications(parsed), wasSeeded: seededFlag };
  } catch {
    return { items: [], wasSeeded: false };
  }
}

function writeToStorage(items: VertexNotification[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_NOTIFICATIONS)));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function markSeededFlag(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(NOTIFICATIONS_SEEDED_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

function initializeStore(): VertexNotification[] {
  const { items, wasSeeded } = readFromStorage();
  if (items.length > 0) {
    return items;
  }
  if (!wasSeeded) {
    markSeededFlag();
    writeToStorage(INITIAL_SEED_NOTIFICATIONS);
    return INITIAL_SEED_NOTIFICATIONS;
  }
  return [];
}

let state: VertexNotification[] = initializeStore();
const listeners = new Set<NotificationListener>();

function emit(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function updateState(next: VertexNotification[]): void {
  state = next.slice(0, MAX_NOTIFICATIONS);
  writeToStorage(state);
  emit();
}

/**
 * Universal notification entry point safe to call from any module (editor,
 * exporter, importer, or non-React code).
 */
export function sendNotification(input: SendNotificationInput): VertexNotification {
  const notification: VertexNotification = {
    id: createNotificationId(),
    title: input.title,
    message: input.message,
    createdAt: Date.now(),
    read: input.read ?? false,
    kind: input.kind ?? 'info',
    source: input.source,
  };
  updateState([notification, ...state]);
  return notification;
}

export function getNotifications(): VertexNotification[] {
  return state;
}

export function markNotificationRead(id: string): void {
  let changed = false;
  const next = state.map((item) => {
    if (item.id === id && !item.read) {
      changed = true;
      return { ...item, read: true };
    }
    return item;
  });
  if (changed) {
    updateState(next);
  }
}

export function markAllNotificationsRead(): void {
  if (!state.some((item) => !item.read)) return;
  updateState(state.map((item) => ({ ...item, read: true })));
}

export function removeNotification(id: string): void {
  const next = state.filter((item) => item.id !== id);
  if (next.length !== state.length) {
    updateState(next);
  }
}

export function clearNotifications(): void {
  markSeededFlag();
  if (state.length === 0) return;
  updateState([]);
}

export function subscribeNotifications(listener: NotificationListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

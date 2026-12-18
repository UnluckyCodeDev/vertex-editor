import type { FeedbackEntry } from '../dashboard/types';

export const FEEDBACK_LOG_STORAGE_KEY = 'vertex.feedbackLog';
export const FEEDBACK_COUNT_STORAGE_KEY = 'vertex.feedbackSubmittedCount';
export const MAX_FEEDBACK_SUBMISSIONS = 3;
export const MAX_FEEDBACK_WORDS = 400;

const MAX_FEEDBACK_LOG = 50;

export interface SubmitFeedbackInput {
  message: string;
  email?: string;
}

export interface SubmitFeedbackResult {
  delivered: boolean;
  error?: string;
  entry: FeedbackEntry;
  remaining: number;
}

export function countFeedbackWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function createFeedbackId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `fb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getFeedbackSubmissionCount(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(FEEDBACK_COUNT_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return Math.floor(parsed);
      }
    }
  } catch {
    // Ignore storage read issues
  }
  return loadFeedbackLog().length;
}

export function getRemainingFeedbackSubmissions(): number {
  return Math.max(0, MAX_FEEDBACK_SUBMISSIONS - getFeedbackSubmissionCount());
}

function incrementFeedbackSubmissionCount(): number {
  const next = getFeedbackSubmissionCount() + 1;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FEEDBACK_COUNT_STORAGE_KEY, String(next));
    }
  } catch {
    // Ignore storage write issues
  }
  return next;
}

export function loadFeedbackLog(): FeedbackEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(FEEDBACK_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FeedbackEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as FeedbackEntry).id === 'string' &&
        typeof (item as FeedbackEntry).message === 'string' &&
        typeof (item as FeedbackEntry).createdAt === 'number'
    );
  } catch {
    return [];
  }
}

export function saveFeedbackLog(entries: FeedbackEntry[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      FEEDBACK_LOG_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_FEEDBACK_LOG))
    );
  } catch {
    // Ignore storage failures in private mode or restricted environments
  }
}

export async function submitFeedback(
  input: SubmitFeedbackInput
): Promise<SubmitFeedbackResult> {
  if (getFeedbackSubmissionCount() >= MAX_FEEDBACK_SUBMISSIONS) {
    throw new Error(`Feedback limit reached (${MAX_FEEDBACK_SUBMISSIONS} maximum per user).`);
  }

  const trimmedMessage = input.message.trim();
  if (!trimmedMessage) {
    throw new Error('Feedback message must not be empty.');
  }

  const wordCount = countFeedbackWords(trimmedMessage);
  if (wordCount > MAX_FEEDBACK_WORDS) {
    throw new Error(
      `Feedback exceeds the ${MAX_FEEDBACK_WORDS}-word maximum (${wordCount} words entered).`
    );
  }

  const trimmedEmail = input.email?.trim() || undefined;
  const entry: FeedbackEntry = {
    id: createFeedbackId(),
    message: trimmedMessage,
    email: trimmedEmail,
    createdAt: Date.now(),
    delivered: false,
    deliveryError: 'Webhook paused for now; saved locally',
  };

  incrementFeedbackSubmissionCount();

  const existing = loadFeedbackLog();
  const nextLog = [entry, ...existing].slice(0, MAX_FEEDBACK_LOG);
  saveFeedbackLog(nextLog);

  return {
    delivered: false,
    error: entry.deliveryError,
    entry,
    remaining: getRemainingFeedbackSubmissions(),
  };
}
import type { FeedbackEntry } from '../dashboard/types';
import {
  decryptWebhookUrlWithDetails,
  getConfiguredEncryptedWebhook,
} from './feedbackCrypto';

export const FEEDBACK_LOG_STORAGE_KEY = 'vertex.feedbackLog';
export const FEEDBACK_COUNT_STORAGE_KEY = 'vertex.feedbackSubmittedCount';
export const DEV_UNLIMITED_FEEDBACK_STORAGE_KEY = 'vertex.devUnlimitedFeedback';
export const MAX_FEEDBACK_SUBMISSIONS = 3;
export const MAX_FEEDBACK_WORDS = 400;

const MAX_FEEDBACK_LOG = 50;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_RETRIES = 1;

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

export function isDevEnvironment(): boolean {
  return Boolean(
    typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
  );
}

export function isDevUnlimitedFeedbackEnabled(): boolean {
  if (!isDevEnvironment()) return false;
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(DEV_UNLIMITED_FEEDBACK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDevUnlimitedFeedbackEnabled(enabled: boolean): void {
  if (!isDevEnvironment()) return;
  try {
    if (typeof localStorage === 'undefined') return;
    if (enabled) {
      localStorage.setItem(DEV_UNLIMITED_FEEDBACK_STORAGE_KEY, '1');
    } else {
      localStorage.removeItem(DEV_UNLIMITED_FEEDBACK_STORAGE_KEY);
    }
  } catch {
    // Ignore storage write issues
  }
}

export function resetFeedbackSubmissionCount(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(FEEDBACK_COUNT_STORAGE_KEY, '0');
  } catch {
    // Ignore storage write issues
  }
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
  if (isDevUnlimitedFeedbackEnabled()) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.max(0, MAX_FEEDBACK_SUBMISSIONS - getFeedbackSubmissionCount());
}

function incrementFeedbackSubmissionCount(): number {
  const next = getFeedbackSubmissionCount() + 1;
  try {
    if (typeof localStorage === 'undefined') return next;
    localStorage.setItem(FEEDBACK_COUNT_STORAGE_KEY, String(next));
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
    // Ignore storage failures
  }
}

function buildDeliveryPayload(
  url: string,
  entry: FeedbackEntry
): Record<string, unknown> {
  const isDiscord =
    /https?:\/\/(ptb\.|canary\.)?discord(app)?\.com\/api\/webhooks\//i.test(url);

  if (isDiscord) {
    const wordCount = countFeedbackWords(entry.message);
    const fields: Array<{ name: string; value: string; inline?: boolean }> = [];

    if (entry.email) {
      fields.push({
        name: 'From',
        value: entry.email.slice(0, 256),
        inline: true,
      });
    }

    fields.push({
      name: 'Words',
      value: `${wordCount} / ${MAX_FEEDBACK_WORDS}`,
      inline: true,
    });

    return {
      embeds: [
        {
          title: 'VERTEX Feedback',
          description: entry.message.slice(0, 4096),
          color: 0x18a5bd,
          fields,
          timestamp: new Date(entry.createdAt).toISOString(),
          footer: {
            text: 'VERTEX Editor · Feedback Log',
          },
        },
      ],
    };
  }

  return {
    source: 'VERTEX Dashboard',
    message: entry.message,
    email: entry.email,
    createdAt: entry.createdAt,
  };
}

async function postJsonWithRetry(
  url: string,
  payload: Record<string, unknown>,
  retries: number = MAX_RETRIES
): Promise<{ ok: boolean; error?: string }> {
  let lastError = 'Delivery failed';

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.ok) return { ok: true };
      lastError = `Endpoint responded with HTTP ${response.status}`;
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === 'AbortError') {
        lastError = `Request timed out after ${REQUEST_TIMEOUT_MS}ms`;
      } else {
        const msg =
          err instanceof Error ? err.message : 'Network error sending feedback';
        lastError = `${msg} (check CORS / endpoint reachability)`;
      }
    }
  }

  return { ok: false, error: lastError };
}

export async function submitFeedback(
  input: SubmitFeedbackInput
): Promise<SubmitFeedbackResult> {
  const unlimited = isDevUnlimitedFeedbackEnabled();
  if (!unlimited && getFeedbackSubmissionCount() >= MAX_FEEDBACK_SUBMISSIONS) {
    throw new Error(
      `Feedback limit reached (${MAX_FEEDBACK_SUBMISSIONS} maximum per user).`
    );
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

  const entry: FeedbackEntry = {
    id: createFeedbackId(),
    message: trimmedMessage,
    email: input.email?.trim() || undefined,
    createdAt: Date.now(),
    delivered: false,
  };

  const encryptedPayload = getConfiguredEncryptedWebhook();
  const decrypted = await decryptWebhookUrlWithDetails(encryptedPayload);

  if (decrypted.url) {
    const payload = buildDeliveryPayload(decrypted.url, entry);
    const result = await postJsonWithRetry(decrypted.url, payload, MAX_RETRIES);
    entry.delivered = result.ok;
    if (!result.ok) {
      entry.deliveryError = result.error;
    }
  } else if (decrypted.reason === 'decrypt_failed') {
    entry.deliveryError = 'Unable to decrypt endpoint configuration';
  } else if (decrypted.reason === 'malformed') {
    entry.deliveryError = 'Invalid endpoint token format';
  } else if (decrypted.reason === 'invalid_scheme') {
    entry.deliveryError = 'Endpoint URL must start with http:// or https://';
  } else {
    entry.deliveryError = 'Endpoint not configured';
  }

  incrementFeedbackSubmissionCount();

  const existing = loadFeedbackLog();
  const nextLog = [entry, ...existing].slice(0, MAX_FEEDBACK_LOG);
  saveFeedbackLog(nextLog);

  return {
    delivered: entry.delivered,
    error: entry.deliveryError,
    entry,
    remaining: getRemainingFeedbackSubmissions(),
  };
}
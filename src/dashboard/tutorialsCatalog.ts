export interface TutorialManifestChapter {
  title: string;
  timestampSec: number;
}

export interface TutorialManifestEntry {
  id: string;
  title: string;
  description: string;
  category: string;
  durationSec: number;
  videoUrl: string;
  thumbnailUrl: string;
  addedAt: string;
  chapters?: TutorialManifestChapter[];
}

export interface TutorialManifest {
  version: number | string;
  updatedAt: string;
  tutorials: TutorialManifestEntry[];
}

const CACHE_KEY = 'vertex.tutorialManifest.v1';
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_MANIFEST_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 10_000;

interface CachedManifest {
  fetchedAt: number;
  manifestUrl: string;
  manifest: TutorialManifest;
}

function getManifestUrl(): string {
  const configuredBase = import.meta.env.BASE_URL || '/';
  const base = configuredBase.endsWith('/')
    ? configuredBase
    : `${configuredBase}/`;

  return new URL(
    `${base}tutorials/manifest.json`,
    document.baseURI
  ).toString();
}

export function getBuiltInTutorialManifestUrl(): string {
  return getManifestUrl();
}

function isNonEmptyString(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0
  );
}

function isValidEntry(value: unknown): value is TutorialManifestEntry {
  if (!value || typeof value !== 'object') return false;

  const entry = value as Record<string, unknown>;

  return (
    isNonEmptyString(entry.id) &&
    isNonEmptyString(entry.title) &&
    isNonEmptyString(entry.description) &&
    isNonEmptyString(entry.category) &&
    typeof entry.durationSec === 'number' &&
    Number.isFinite(entry.durationSec) &&
    entry.durationSec >= 0 &&
    isNonEmptyString(entry.videoUrl) &&
    isNonEmptyString(entry.thumbnailUrl) &&
    isNonEmptyString(entry.addedAt) &&
    (
      entry.chapters === undefined ||
      (
        Array.isArray(entry.chapters) &&
        entry.chapters.every(isValidChapter)
      )
    )
  );
}

function isValidChapter(value: unknown): value is TutorialManifestChapter {
  if (!value || typeof value !== 'object') return false;

  const chapter = value as Record<string, unknown>;

  return (
    isNonEmptyString(chapter.title) &&
    typeof chapter.timestampSec === 'number' &&
    Number.isFinite(chapter.timestampSec) &&
    chapter.timestampSec >= 0
  );
}

function isValidManifest(value: unknown): value is TutorialManifest {
  if (!value || typeof value !== 'object') return false;

  const manifest = value as Record<string, unknown>;

  return (
    (typeof manifest.version === 'number' ||
      typeof manifest.version === 'string') &&
    isNonEmptyString(manifest.updatedAt) &&
    Array.isArray(manifest.tutorials) &&
    manifest.tutorials.every(isValidEntry)
  );
}

function resolveAssetUrl(
  manifestUrl: string,
  rawUrl: string
): string {
  const resolved = new URL(rawUrl.trim(), manifestUrl);

  if (
    resolved.protocol !== 'https:' &&
    resolved.protocol !== 'http:'
  ) {
    throw new Error('Unsupported tutorial asset URL.');
  }

  return resolved.toString();
}

function normalizeManifest(
  manifest: TutorialManifest,
  manifestUrl: string
): TutorialManifest {
  return {
    version: manifest.version,
    updatedAt: manifest.updatedAt,
    tutorials: manifest.tutorials.map((entry) => ({
      ...entry,
      videoUrl: resolveAssetUrl(manifestUrl, entry.videoUrl),
      thumbnailUrl: resolveAssetUrl(manifestUrl, entry.thumbnailUrl),
    })),
  };
}

function readCachedManifest(
  manifestUrl: string
): TutorialManifest | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;

    const cached = JSON.parse(raw) as CachedManifest;

    if (
      !cached ||
      typeof cached.fetchedAt !== 'number' ||
      cached.manifestUrl !== manifestUrl ||
      !isValidManifest(cached.manifest)
    ) {
      return null;
    }

    if (Date.now() - cached.fetchedAt > CACHE_TTL_MS) {
      sessionStorage.removeItem(CACHE_KEY);
      return null;
    }

    return cached.manifest;
  } catch {
    return null;
  }
}

function writeCachedManifest(
  manifestUrl: string,
  manifest: TutorialManifest
): void {
  try {
    sessionStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        fetchedAt: Date.now(),
        manifestUrl,
        manifest,
      } satisfies CachedManifest)
    );
  } catch {
    // Ignore unavailable or full session storage.
  }
}

export function clearBuiltInTutorialManifestCache(): void {
  try {
    sessionStorage.removeItem(CACHE_KEY);
  } catch {
    // Ignore unavailable session storage.
  }
}

export async function fetchBuiltInTutorialManifest(
  options?: { forceRefresh?: boolean }
): Promise<TutorialManifest | null> {
  const manifestUrl = getManifestUrl();

  if (options?.forceRefresh) {
    clearBuiltInTutorialManifestCache();
  } else {
    const cached = readCachedManifest(manifestUrl);
    if (cached) return cached;
  }

  const controller = new AbortController();

  const timeout = window.setTimeout(
    () => controller.abort(),
    FETCH_TIMEOUT_MS
  );

  try {
    const response = await fetch(manifestUrl, {
      signal: controller.signal,
      cache: options?.forceRefresh ? 'no-store' : 'default',
      headers: {
        Accept: 'application/json',
      },
    });

    if (!response.ok) return null;

    const contentLength = Number(
      response.headers.get('content-length') ?? '0'
    );

    if (contentLength > MAX_MANIFEST_BYTES) return null;

    const rawText = await response.text();

    if (rawText.length > MAX_MANIFEST_BYTES) return null;

    const parsed: unknown = JSON.parse(rawText);

    if (!isValidManifest(parsed)) return null;

    const normalized = normalizeManifest(
      parsed,
      manifestUrl
    );

    writeCachedManifest(manifestUrl, normalized);

    return normalized;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}
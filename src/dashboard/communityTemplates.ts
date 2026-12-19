import type { TemplateItem } from './types';

export interface CommunityManifestEntry {
  id: string;
  title: string;
  category: string;
  previewUrl: string;
  vprojUrl: string;
  aspectRatio?: string;
  durationLabel?: string;
  durationSec?: number;
  author?: string;
  description?: string;
  sizeBytes?: number;
  createdAt?: string;
  addedAt?: string;
}

export interface CommunityManifest {
  version: number | string;
  generatedAt?: string;
  updatedAt?: string;
  templates: CommunityManifestEntry[];
}

const MANIFEST_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_VPROJ_BYTES = 50 * 1024 * 1024; // 50 MB
const FETCH_TIMEOUT_MS = 10_000;

interface CachedManifestRecord {
  fetchedAt: number;
  manifest: CommunityManifest;
}

function getManifestCacheKey(url: string): string {
  return `vertex.communityManifest.v1:${url}`;
}

function readCachedManifest(url: string): CommunityManifest | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(getManifestCacheKey(url));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedManifestRecord;
    if (!parsed || typeof parsed.fetchedAt !== 'number' || !parsed.manifest) {
      return null;
    }
    if (Date.now() - parsed.fetchedAt > MANIFEST_CACHE_TTL_MS) {
      sessionStorage.removeItem(getManifestCacheKey(url));
      return null;
    }
    return isValidManifest(parsed.manifest) ? parsed.manifest : null;
  } catch {
    return null;
  }
}

function writeCachedManifest(url: string, manifest: CommunityManifest): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const record: CachedManifestRecord = {
      fetchedAt: Date.now(),
      manifest,
    };
    sessionStorage.setItem(getManifestCacheKey(url), JSON.stringify(record));
  } catch {
    // Ignore quota or private-mode storage errors
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidManifestEntry(value: unknown): value is CommunityManifestEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    isNonEmptyString(entry.id) &&
    isNonEmptyString(entry.title) &&
    isNonEmptyString(entry.category) &&
    //isNonEmptyString(entry.previewUrl) &&
    isNonEmptyString(entry.vprojUrl)
  );
}

function isValidManifest(value: unknown): value is CommunityManifest {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.version === undefined || candidate.version === null) return false;
  if (!Array.isArray(candidate.templates)) return false;
  return candidate.templates.every(isValidManifestEntry);
}

/**
 * Resolves a template asset path relative to the manifest URL.
 */
export function resolveCommunityUrl(baseManifestUrl: string, relativeUrl: string): string {
  const trimmed = relativeUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  try {
    const base = new URL(baseManifestUrl);
    const normalizedRel = trimmed.startsWith('/') ? trimmed.slice(1) : trimmed;
    return new URL(normalizedRel, base).toString();
  } catch {
    const cleanBase = baseManifestUrl.replace(/\/[^/]*$/, '');
    const cleanRel = trimmed.replace(/^\/+/, '');
    return `${cleanBase}/${cleanRel}`;
  }
}

/**
 * Fetches and validates the community templates manifest with sessionStorage TTL caching.
 * Security note: community manifests are untrusted third-party metadata; callers must still
 * treat downloaded .vproj archives as untrusted bundles.
 */
export async function fetchCommunityManifest(
  url: string,
  options?: { forceRefresh?: boolean }
): Promise<CommunityManifest | null> {
  const trimmedUrl = url.trim();
  if (!trimmedUrl) return null;

  if (!options?.forceRefresh) {
    const cached = readCachedManifest(trimmedUrl);
    if (cached) return cached;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(trimmedUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;

    const contentLength = Number(response.headers.get('content-length') ?? '0');
    if (contentLength > MAX_MANIFEST_BYTES) return null;

    const text = await response.text();
    if (text.length > MAX_MANIFEST_BYTES) return null;

    const parsed: unknown = JSON.parse(text);
    if (!isValidManifest(parsed)) return null;

    const normalized: CommunityManifest = {
      version: parsed.version,
      generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : undefined,
      templates: parsed.templates.map((entry) => ({
        ...entry,
        previewUrl: resolveCommunityUrl(trimmedUrl, entry.previewUrl),
        vprojUrl: resolveCommunityUrl(trimmedUrl, entry.vprojUrl),
      })),
    };

    writeCachedManifest(trimmedUrl, normalized);
    return normalized;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Maps validated manifest entries into Dashboard TemplateItem records.
 */
const formatDuration = (sec?: number): string | undefined => {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return undefined;
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
};

export function mapManifestToTemplateItems(
  manifest: CommunityManifest,
  manifestUrl: string
): TemplateItem[] {
  return manifest.templates.map((entry) => ({
    id: `community-${entry.id}`,
    title: entry.title,
    category: entry.category,
    source: 'community',
    aspectRatio: entry.aspectRatio ?? '16:9',
    //durationLabel: entry.durationLabel ?? formatDuration(entry.durationSec),
    durationLabel: entry.durationLabel?.trim() || formatDuration(entry.durationSec),
    author: entry.author ?? 'VERTEX Community',
    previewUrl: entry.previewUrl,
    description: entry.description,
    importUrl: entry.vprojUrl,
    sizeBytes: entry.sizeBytes,
    manifestUrl,
  }));
}

function validateVprojUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Unsupported template URL protocol.');
  }
  if (!parsed.pathname.toLowerCase().endsWith('.vproj')) {
    throw new Error('Template bundle must end with .vproj.');
  }
  return parsed;
}

/**
 * Downloads a community .vproj template bundle after validating extension and size.
 * Security caveat: .vproj files are untrusted third-party bundles. VERTEX only parses
 * project.json and stores media blobs in OPFS (no code execution), but static clients
 * cannot verify cryptographic integrity beyond basic checks.
 */
export async function fetchCommunityTemplateFile(
  entry: Pick<TemplateItem, 'id' | 'title' | 'importUrl' | 'sizeBytes'>
): Promise<File> {
  if (!entry.importUrl) {
    throw new Error('Template does not specify a .vproj bundle URL.');
  }

  const targetUrl = validateVprojUrl(entry.importUrl);
  if (typeof entry.sizeBytes === 'number' && entry.sizeBytes > MAX_VPROJ_BYTES) {
    throw new Error('Template bundle exceeds the 50 MB size limit.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS * 2);

  try {
    const response = await fetch(targetUrl.toString(), { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Failed to download template (${response.status}).`);
    }

    const headerLength = Number(response.headers.get('content-length') ?? '0');
    if (headerLength > MAX_VPROJ_BYTES) {
      throw new Error('Template bundle exceeds the 50 MB size limit.');
    }

    const blob = await response.blob();
    if (blob.size > MAX_VPROJ_BYTES) {
      throw new Error('Template bundle exceeds the 50 MB size limit.');
    }

    const rawName = targetUrl.pathname.split('/').pop() || `${entry.id}.vproj`;
    const safeName = rawName.toLowerCase().endsWith('.vproj') ? rawName : `${rawName}.vproj`;
    return new File([blob], safeName, { type: 'application/zip' });
  } finally {
    clearTimeout(timer);
  }
}
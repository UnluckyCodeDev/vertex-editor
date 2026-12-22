import { useEffect, useState } from 'react';
import type { UploadItem } from './types';
import { loadMediaFile } from '../storage/opfs';

export type UploadPreviewState =
  | { status: 'idle'; url: null }
  | { status: 'loading'; url: null }
  | { status: 'ready'; url: string }
  | { status: 'error'; url: null };

const MAX_CACHE_SIZE = 120;
const PREVIEW_CACHE = new Map<string, string>();
const IN_FLIGHT = new Map<string, Promise<string | null>>();

const CAPTURE_WIDTH = 320;
const CAPTURE_HEIGHT = 180;
const VIDEO_TIMEOUT_MS = 4000;

function setPreviewCache(key: string, url: string): void {
  if (PREVIEW_CACHE.has(key)) {
    PREVIEW_CACHE.delete(key);
  }
  PREVIEW_CACHE.set(key, url);
  if (PREVIEW_CACHE.size > MAX_CACHE_SIZE) {
    const oldest = PREVIEW_CACHE.keys().next().value;
    if (oldest !== undefined) {
      PREVIEW_CACHE.delete(oldest);
    }
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('FileReader result was not a string'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(file);
  });
}

function captureVideoFirstFrame(objectUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const timer = window.setTimeout(() => {
      finishReject(new Error('Video frame probe timed out'));
    }, VIDEO_TIMEOUT_MS);

    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener('loadeddata', onLoadedData);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      video.removeAttribute('src');
      video.load();
    };

    const finishResolve = (url: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(url);
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const drawFrame = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = CAPTURE_WIDTH;
        canvas.height = CAPTURE_HEIGHT;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finishReject(new Error('Canvas context unavailable'));
          return;
        }
        const vw = video.videoWidth || CAPTURE_WIDTH;
        const vh = video.videoHeight || CAPTURE_HEIGHT;
        const scale = Math.max(CAPTURE_WIDTH / vw, CAPTURE_HEIGHT / vh);
        const drawW = vw * scale;
        const drawH = vh * scale;
        const dx = (CAPTURE_WIDTH - drawW) / 2;
        const dy = (CAPTURE_HEIGHT - drawH) / 2;

        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, CAPTURE_WIDTH, CAPTURE_HEIGHT);
        ctx.drawImage(video, dx, dy, drawW, drawH);
        finishResolve(canvas.toDataURL('image/jpeg', 0.8));
      } catch (err) {
        finishReject(err);
      }
    };

    const onLoadedData = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      if (duration > 0.2 && video.currentTime < 0.05) {
        try {
          video.currentTime = Math.min(0.1, duration * 0.1);
          return;
        } catch {
          // fall through to draw current frame
        }
      }
      drawFrame();
    };

    const onSeeked = () => drawFrame();
    const onError = () => finishReject(new Error('Video failed to decode'));

    video.addEventListener('loadeddata', onLoadedData, { once: true });
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.src = objectUrl;
  });
}

export function useUploadPreview(item: UploadItem): UploadPreviewState {
  const isVisual = item.asset.type === 'image' || item.asset.type === 'video';
  const cacheKey = `${item.id}:${item.asset.size}:${item.asset.addedAt}`;

  const [state, setState] = useState<UploadPreviewState>(() => {
    if (!isVisual) return { status: 'idle', url: null };
    if (item.previewUrl) return { status: 'ready', url: item.previewUrl };
    const cached = PREVIEW_CACHE.get(cacheKey);
    if (cached) return { status: 'ready', url: cached };
    return { status: 'loading', url: null };
  });

  useEffect(() => {
    if (!isVisual) {
      setState({ status: 'idle', url: null });
      return;
    }
    if (item.previewUrl) {
      setState({ status: 'ready', url: item.previewUrl });
      return;
    }
    const cached = PREVIEW_CACHE.get(cacheKey);
    if (cached) {
      setState({ status: 'ready', url: cached });
      return;
    }

    let cancelled = false;
    let promise = IN_FLIGHT.get(cacheKey);

    if (!promise) {
      promise = (async (): Promise<string | null> => {
        let objectUrl: string | null = null;
        try {
          const file = await loadMediaFile(item.projectId, item.asset.id);
          if (!file) return null;

          if (item.asset.type === 'image') {
            return await fileToDataUrl(file);
          }

          const mimeType =
            item.asset.mimeType && item.asset.mimeType !== 'application/octet-stream'
              ? item.asset.mimeType
              : file.type && file.type !== 'application/octet-stream'
                ? file.type
                : 'video/mp4';
          const blob = new Blob([file], { type: mimeType });
          objectUrl = URL.createObjectURL(blob);
          return await captureVideoFirstFrame(objectUrl);
        } catch {
          return null;
        } finally {
          if (objectUrl) {
            URL.revokeObjectURL(objectUrl);
          }
        }
      })().then((url) => {
        IN_FLIGHT.delete(cacheKey);
        if (url) setPreviewCache(cacheKey, url);
        return url;
      });

      IN_FLIGHT.set(cacheKey, promise);
    }

    promise.then((url) => {
      if (cancelled) return;
      if (url) setState({ status: 'ready', url });
      else setState({ status: 'error', url: null });
    });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, isVisual, item.asset.id, item.asset.mimeType, item.asset.type, item.previewUrl, item.projectId]);

  return state;
}

/**
 * Loads a live OPFS object URL for the MediaPreviewModal viewer and revokes it on cleanup.
 */
export function useUploadObjectUrl(item: UploadItem | null): {
  url: string | null;
  loading: boolean;
  error: string | null;
} {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) {
      setUrl(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);

    loadMediaFile(item.projectId, item.asset.id)
      .then((file) => {
        if (cancelled) return;
        if (!file) {
          setError('Media file was not found in local OPFS storage.');
          return;
        }
        const mimeType =
          item.asset.mimeType && item.asset.mimeType !== 'application/octet-stream'
            ? item.asset.mimeType
            : file.type && file.type !== 'application/octet-stream'
              ? file.type
              : undefined;
        const blob = mimeType ? new Blob([file], { type: mimeType }) : file;
        createdUrl = URL.createObjectURL(blob);
        setUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setError('Unable to load media file from local OPFS storage.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [item]);

  return { url, loading, error };
}
import { useEffect, useMemo, useState } from 'react';
import type { MediaAsset, TimelineClip, VideoProject } from '../types/project';
import { loadMediaFile } from '../storage/opfs';

export type ProjectThumbnailState =
  | { status: 'loading'; url: null; mode: 'placeholder' | 'black' }
  | { status: 'ready'; url: string; mode: 'image' }
  | { status: 'black'; url: null; mode: 'black' }
  | { status: 'placeholder'; url: null; mode: 'placeholder' };

type CachedThumbnail =
  | { status: 'ready'; url: string }
  | { status: 'black' }
  | { status: 'placeholder' };

const MAX_CACHE_SIZE = 64;
const THUMBNAIL_CACHE = new Map<string, CachedThumbnail>();
const IN_FLIGHT = new Map<string, Promise<CachedThumbnail>>();

const CAPTURE_WIDTH = 320;
const CAPTURE_HEIGHT = 180;
const VIDEO_TIMEOUT_MS = 4000;

function setCache(key: string, value: CachedThumbnail): void {
  if (THUMBNAIL_CACHE.has(key)) {
    THUMBNAIL_CACHE.delete(key);
  }
  THUMBNAIL_CACHE.set(key, value);
  if (THUMBNAIL_CACHE.size > MAX_CACHE_SIZE) {
    const oldest = THUMBNAIL_CACHE.keys().next().value;
    if (oldest !== undefined) {
      THUMBNAIL_CACHE.delete(oldest);
    }
  }
}

function findEarliestVisualClip(
  project: VideoProject
): { clip: TimelineClip; asset: MediaAsset } | null {
  const assetsById = new Map<string, MediaAsset>();
  for (const asset of project.assets ?? []) {
    assetsById.set(asset.id, asset);
  }

  const tracksById = new Map(
    (project.tracks ?? []).map((t) => [t.id, t])
  );

  const clips = Array.isArray(project.clips) ? project.clips : [];
  const visualClips = clips
    .map((clip) => {
      const asset = assetsById.get(clip.assetId);
      if (!asset) return null;
      if (asset.type !== 'video' && asset.type !== 'image') return null;

      const track = tracksById.get(clip.trackId);
      if (track && track.kind === 'audio') return null;

      return { clip, asset };
    })
    .filter((entry): entry is { clip: TimelineClip; asset: MediaAsset } => entry !== null);

  if (visualClips.length === 0) return null;

  visualClips.sort((a, b) => {
    const startDiff = (a.clip.startSec ?? 0) - (b.clip.startSec ?? 0);
    if (startDiff !== 0) return startDiff;
    return (a.clip.inPointSec ?? 0) - (b.clip.inPointSec ?? 0);
  });

  return visualClips[0];
}

function captureVideoFrameDataUrl(objectUrl: string, seekSec: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const timer = window.setTimeout(() => {
      finishReject(new Error('Thumbnail video probe timed out'));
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

    let triedFallbackSeek = false;

    const isMostlyBlack = (ctx: CanvasRenderingContext2D): boolean => {
      const sample = ctx.getImageData(0, 0, CAPTURE_WIDTH, CAPTURE_HEIGHT).data;
      let sum = 0;
      const step = 16; // sample every 4th pixel
      let count = 0;
      for (let i = 0; i < sample.length; i += 4 * step) {
        sum += sample[i] + sample[i + 1] + sample[i + 2];
        count++;
      }
      return count > 0 && sum / (count * 3) < 4;
    };

    const drawFrame = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = CAPTURE_WIDTH;
        canvas.height = CAPTURE_HEIGHT;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finishReject(new Error('2D canvas context unavailable'));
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

        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        if (
          !triedFallbackSeek &&
          seekSec <= 0.05 &&
          duration > 0.6 &&
          isMostlyBlack(ctx)
        ) {
          triedFallbackSeek = true;
          video.currentTime = Math.min(0.5, duration * 0.25);
          return;
        }

        const finalize = () => finishResolve(canvas.toDataURL('image/jpeg', 0.82));
        const rvfc = (video as HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: () => void) => number;
        }).requestVideoFrameCallback;
        if (typeof rvfc === 'function') {
          rvfc.call(video, () => {
            ctx.drawImage(video, dx, dy, drawW, drawH);
            finalize();
          });
        } else {
          requestAnimationFrame(finalize);
        }
      } catch (err) {
        finishReject(err);
      }
    };

    const onLoadedData = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const targetTime =
        duration > 0
          ? Math.min(Math.max(0, seekSec), Math.max(0, duration - 0.05))
          : Math.max(0, seekSec);

      if (Math.abs(video.currentTime - targetTime) < 0.02 && video.readyState >= 2) {
        drawFrame();
        return;
      }

      try {
        video.currentTime = targetTime;
      } catch {
        drawFrame();
      }
    };

    const onSeeked = () => drawFrame();
    const onError = () => finishReject(new Error('Video element failed to decode'));

    video.addEventListener('loadeddata', onLoadedData, { once: true });
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.src = objectUrl;
  });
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

function toState(cached: CachedThumbnail): ProjectThumbnailState {
  if (cached.status === 'ready') {
    return { status: 'ready', url: cached.url, mode: 'image' };
  }
  if (cached.status === 'placeholder') {
    return { status: 'placeholder', url: null, mode: 'placeholder' };
  }
  return { status: 'black', url: null, mode: 'black' };
}

export function useProjectThumbnail(project: VideoProject): ProjectThumbnailState {
  const clipsSignature = useMemo(
    () =>
      (project.clips ?? [])
        .map((c) => `${c.id}:${c.assetId}:${c.trackId}:${c.startSec}:${c.inPointSec}`)
        .join('|'),
    [project.clips]
  );

  const assetsSignature = useMemo(
    () => (project.assets ?? []).map((a) => `${a.id}:${a.type}`).join('|'),
    [project.assets]
  );

  const cacheKey = `${project.id}:${project.updatedAt}:${clipsSignature}:${assetsSignature}`;

  const [state, setState] = useState<ProjectThumbnailState>(() => {
    const cached = THUMBNAIL_CACHE.get(cacheKey);
    if (cached) return toState(cached);

    // Reuse the most recent ready frame for this project while the new revision decodes
    for (const [key, entry] of Array.from(THUMBNAIL_CACHE.entries()).reverse()) {
      if (key.startsWith(`${project.id}:`) && entry.status === 'ready') {
        return { status: 'ready', url: entry.url, mode: 'image' };
      }
    }

    return { status: 'loading', url: null, mode: 'placeholder' };
  });

  useEffect(() => {
    const cached = THUMBNAIL_CACHE.get(cacheKey);
    if (cached) {
      setState(toState(cached));
      return;
    }

    let cancelled = false;
    let promise = IN_FLIGHT.get(cacheKey);

    if (!promise) {
      promise = (async (): Promise<CachedThumbnail> => {
        const hasAnyClips = (project.clips?.length ?? 0) > 0;
        const earliest = findEarliestVisualClip(project);

        if (!earliest) {
          return hasAnyClips ? { status: 'black' } : { status: 'placeholder' };
        }

        const startsAtZero = (earliest.clip.startSec ?? 0) <= 0.001;
        if (!startsAtZero) {
          return { status: 'black' };
        }

        let objectUrl: string | null = null;
        try {
          const file = await loadMediaFile(project.id, earliest.asset.id);
          if (!file) return { status: 'black' };

          if (earliest.asset.type === 'image') {
            const dataUrl = await fileToDataUrl(file);
            return { status: 'ready', url: dataUrl };
          }

          const mimeType =
            earliest.asset.mimeType && earliest.asset.mimeType !== 'application/octet-stream'
              ? earliest.asset.mimeType
              : file.type && file.type !== 'application/octet-stream'
                ? file.type
                : '';
          const playableBlob = mimeType ? new Blob([file], { type: mimeType }) : file;
          objectUrl = URL.createObjectURL(playableBlob);
          const frameUrl = await captureVideoFrameDataUrl(
            objectUrl,
            earliest.clip.inPointSec ?? 0
          );
          return { status: 'ready', url: frameUrl };
        } catch {
          return { status: 'black' };
        } finally {
          if (objectUrl) {
            URL.revokeObjectURL(objectUrl);
          }
        }
      })()
        .then((result) => {
          IN_FLIGHT.delete(cacheKey);
          setCache(cacheKey, result);
          return result;
        })
        .catch(() => {
          IN_FLIGHT.delete(cacheKey);
          const fallback: CachedThumbnail = { status: 'black' };
          setCache(cacheKey, fallback);
          return fallback;
        });

      IN_FLIGHT.set(cacheKey, promise);
    }

    promise.then((result) => {
      if (cancelled) return;

      if (result.status === 'ready') {
        setState(toState(result));
        return;
      }

      setState((prev) => {
        if (prev.status === 'ready' && prev.url) {
          return prev;
        }
        return toState(result);
      });
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  return state;
}
import { useEffect, useState } from 'react';
import type { MediaAsset, TimelineClip, VideoProject } from '../types/project';
import { loadMediaFile } from '../storage/opfs';

export type ProjectThumbnailState =
  | { status: 'loading'; url: null; mode: 'placeholder' | 'black' }
  | { status: 'ready'; url: string; mode: 'image' }
  | { status: 'black'; url: null; mode: 'black' }
  | { status: 'placeholder'; url: null; mode: 'placeholder' };

type ClipLike = TimelineClip & {
  mediaId?: string;
  sourceId?: string;
  trackId?: string;
  inSec?: number;
  start?: number;
};

const THUMBNAIL_CACHE = new Map<string, { url: string; kind: 'video' | 'image' }>();
const CAPTURE_WIDTH = 320;
const CAPTURE_HEIGHT = 180;

function getCacheKey(project: VideoProject): string {
  return `${project.id}:${project.updatedAt}`;
}

function getClipStartSec(clip: ClipLike): number {
  if (typeof clip.startSec === 'number') return clip.startSec;
  if (typeof clip.start === 'number') return clip.start;
  return 0;
}

function getClipInSec(clip: ClipLike): number {
  if (typeof clip.inPointSec === 'number') return clip.inPointSec;
  if (typeof clip.inSec === 'number') return clip.inSec;
  return 0;
}

function getAllClips(project: VideoProject): ClipLike[] {
  const projectRecord = project as unknown as {
    tracks?: Array<{ clips?: unknown }>;
    clips?: unknown;
  };
  const clips: ClipLike[] = [];

  if (Array.isArray(projectRecord.tracks)) {
    for (const track of projectRecord.tracks) {
      if (track && Array.isArray(track.clips)) {
        clips.push(...(track.clips as ClipLike[]));
      }
    }
  }

  if (clips.length === 0 && Array.isArray(projectRecord.clips)) {
    clips.push(...(projectRecord.clips as ClipLike[]));
  }

  return clips;
}

function findEarliestVisualClip(
  clips: ClipLike[],
  assetsById: Map<string, MediaAsset>
): { clip: ClipLike; asset: MediaAsset } | null {
  const visualClips = clips
    .map((clip) => {
      const assetId = clip.assetId ?? clip.mediaId ?? clip.sourceId;
      if (!assetId) return null;
      const asset = assetsById.get(assetId);
      if (!asset) return null;
      if (asset.type !== 'video' && asset.type !== 'image') return null;
      return { clip, asset };
    })
    .filter((entry): entry is { clip: ClipLike; asset: MediaAsset } => entry !== null);

  if (visualClips.length === 0) return null;

  visualClips.sort((a, b) => {
    const aStart = getClipStartSec(a.clip);
    const bStart = getClipStartSec(b.clip);
    if (aStart !== bStart) return aStart - bStart;
    return getClipInSec(a.clip) - getClipInSec(b.clip);
  });

  return visualClips[0];
}

function waitForDecodedFrame(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    const anyVideo = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    };
    if (typeof anyVideo.requestVideoFrameCallback === 'function') {
      anyVideo.requestVideoFrameCallback(() => resolve());
      return;
    }
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

function captureVideoFrameDataUrl(objectUrl: string, seekSec: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const cleanup = () => {
      video.removeEventListener('loadeddata', onLoadedData);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      video.src = '';
      video.load();
    };

    const finishResolve = (value: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const drawFrame = async () => {
      try {
        await waitForDecodedFrame(video);

        const canvas = document.createElement('canvas');
        canvas.width = CAPTURE_WIDTH;
        canvas.height = CAPTURE_HEIGHT;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finishReject(new Error('Canvas 2D context unavailable'));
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

        finishResolve(canvas.toDataURL('image/jpeg', 0.82));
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
        void drawFrame();
        return;
      }

      try {
        video.currentTime = targetTime;
      } catch {
        void drawFrame();
      }
    };

    const onSeeked = () => {
      void drawFrame();
    };

    const onError = () => {
      finishReject(new Error('Failed to load video frame for thumbnail'));
    };

    video.addEventListener('loadeddata', onLoadedData, { once: true });
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.src = objectUrl;
  });
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('FileReader did not return a data URL'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(file);
  });
}

export function useProjectThumbnail(project: VideoProject): ProjectThumbnailState {
  const cacheKey = getCacheKey(project);
  const allClips = getAllClips(project);
  const hasAnyClips = allClips.length > 0;

  const assetsById = new Map<string, MediaAsset>();
  for (const asset of project.assets ?? []) {
    assetsById.set(asset.id, asset);
  }

  const earliestVisual = findEarliestVisualClip(allClips, assetsById);
  const startsAtZero =
    earliestVisual !== null && getClipStartSec(earliestVisual.clip) <= 0.001;

  const cached = THUMBNAIL_CACHE.get(cacheKey);

  const [state, setState] = useState<ProjectThumbnailState>(() => {
    if (cached) {
      return { status: 'ready', url: cached.url, mode: 'image' };
    }
    if (!earliestVisual) {
      return hasAnyClips
        ? { status: 'black', url: null, mode: 'black' }
        : { status: 'placeholder', url: null, mode: 'placeholder' };
    }
    if (!startsAtZero) {
      return { status: 'black', url: null, mode: 'black' };
    }
    return { status: 'loading', url: null, mode: 'black' };
  });

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    const existing = THUMBNAIL_CACHE.get(cacheKey);
    if (existing) {
      setState({ status: 'ready', url: existing.url, mode: 'image' });
      return () => {
        cancelled = true;
      };
    }

    if (!earliestVisual) {
      if (import.meta.env?.DEV && hasAnyClips) {
        console.debug('[useProjectThumbnail] no visual clip matched assets', {
          projectId: project.id,
          clipsCount: allClips.length,
          assetsCount: project.assets?.length ?? 0,
        });
      }
      setState(
        hasAnyClips
          ? { status: 'black', url: null, mode: 'black' }
          : { status: 'placeholder', url: null, mode: 'placeholder' }
      );
      return () => {
        cancelled = true;
      };
    }

    if (!startsAtZero) {
      if (import.meta.env?.DEV) {
        console.debug('[useProjectThumbnail] earliest visual clip does not start at 0', {
          projectId: project.id,
          startSec: getClipStartSec(earliestVisual.clip),
        });
      }
      setState({ status: 'black', url: null, mode: 'black' });
      return () => {
        cancelled = true;
      };
    }

    setState({ status: 'loading', url: null, mode: 'black' });

    const { clip, asset } = earliestVisual;
    const inPointSec = getClipInSec(clip);

    (async () => {
      try {
        const file = await loadMediaFile(project.id, asset.id);
        if (cancelled) return;

        if (!file) {
          if (import.meta.env?.DEV) {
            console.debug('[useProjectThumbnail] loadMediaFile returned null/empty', {
              projectId: project.id,
              assetId: asset.id,
            });
          }
          setState({ status: 'black', url: null, mode: 'black' });
          return;
        }

        if (asset.type === 'image') {
          const dataUrl = await fileToDataUrl(file);
          if (cancelled) return;
          THUMBNAIL_CACHE.set(cacheKey, { url: dataUrl, kind: 'image' });
          setState({ status: 'ready', url: dataUrl, mode: 'image' });
          return;
        }

        objectUrl = URL.createObjectURL(file);
        const frameUrl = await captureVideoFrameDataUrl(objectUrl, inPointSec);
        if (cancelled) return;

        THUMBNAIL_CACHE.set(cacheKey, { url: frameUrl, kind: 'video' });
        setState({ status: 'ready', url: frameUrl, mode: 'image' });
      } catch (err) {
        if (import.meta.env?.DEV) {
          console.debug('[useProjectThumbnail] capture failed', {
            projectId: project.id,
            assetId: asset.id,
            err,
          });
        }
        if (!cancelled) {
          setState({ status: 'black', url: null, mode: 'black' });
        }
      } finally {
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
          objectUrl = null;
        }
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    };
  }, [cacheKey, earliestVisual, hasAnyClips, project.id, project.assets?.length, allClips.length, startsAtZero]);

  return state;
}
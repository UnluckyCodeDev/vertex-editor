import type { TimelineClip, TimelineTrack, ClipTransform } from '../types/project';
import type { VideoProject } from '../types/project';

export const DEFAULT_PIXELS_PER_SEC = 48;

export const DEFAULT_CLIP_TRANSFORM: ClipTransform = {
  x: 0.5,
  y: 0.5,
  scale: 1,
};

export function secToPx(sec: number, pixelsPerSec = DEFAULT_PIXELS_PER_SEC): number {
  return Math.max(0, sec * pixelsPerSec);
}

export function pxToSec(px: number, pixelsPerSec = DEFAULT_PIXELS_PER_SEC): number {
  return Math.max(0, px / pixelsPerSec);
}

export function snapToGrid(sec: number, stepSec = 0.25): number {
  if (stepSec <= 0) return Math.max(0, Number(sec.toFixed(2)));
  return Math.max(0, Number((Math.round(sec / stepSec) * stepSec).toFixed(2)));
}

export function moveClipOnTimeline(
  clips: TimelineClip[],
  clipId: string,
  targetStartSec: number,
  targetTrackId?: string,
  snapStepSec = 0.25
): TimelineClip[] {
  const snappedStart = snapToGrid(targetStartSec, snapStepSec);
  return clips.map((clip) => {
    if (clip.id !== clipId) return clip;
    return {
      ...clip,
      startSec: snappedStart,
      trackId: targetTrackId ?? clip.trackId,
    };
  });
}

export function createNextTrack(tracks: TimelineTrack[]): TimelineTrack {
  const index = tracks.length + 1;
  return {
    id: `track-${crypto.randomUUID().slice(0, 8)}`,
    name: `Track ${index}`,
    kind: 'overlay',
    muted: false,
    locked: false,
  };
}

export function getAspectRatioDimensions(
  aspectRatio: VideoProject['aspectRatio']
): { width: number; height: number; cssRatio: string } {
  switch (aspectRatio) {
    case '9:16':
      return { width: 450, height: 800, cssRatio: '9 / 16' };
    case '1:1':
      return { width: 600, height: 600, cssRatio: '1 / 1' };
    case '4:3':
      return { width: 640, height: 480, cssRatio: '4 / 3' };
    case '16:9':
    default:
      return { width: 800, height: 450, cssRatio: '16 / 9' };
  }
}

export function getClipStageRect(
  clip: TimelineClip,
  mediaWidth: number,
  mediaHeight: number,
  canvasWidth: number,
  canvasHeight: number
): { x: number; y: number; width: number; height: number } {
  const tr = clip.transform ?? DEFAULT_CLIP_TRANSFORM;
  const safeW = Math.max(1, mediaWidth || canvasWidth);
  const safeH = Math.max(1, mediaHeight || canvasHeight);

  // Fit inside canvas first if larger than stage, otherwise preserve native pixel size
  const fitRatio = Math.min(1, canvasWidth / safeW, canvasHeight / safeH);
  const baseW = safeW * fitRatio;
  const baseH = safeH * fitRatio;

  const width = Math.max(24, baseW * tr.scale);
  const height = Math.max(24, baseH * tr.scale);
  const x = tr.x * canvasWidth - width / 2;
  const y = tr.y * canvasHeight - height / 2;

  return { x, y, width, height };
}

export function formatRulerTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor((safe % 1) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(cs).padStart(2, '0')}`;
}

export function getRulerStepSeconds(pixelsPerSec: number): number {
  if (pixelsPerSec >= 600) return 0.1;  // millisecond / decisecond view
  if (pixelsPerSec >= 250) return 0.5;
  if (pixelsPerSec >= 120) return 1;
  if (pixelsPerSec >= 65) return 2;
  return 5;
}

/**
 * Choose the label/major tick interval so labels never overlap at a given zoom.
 * Returns the major step in seconds; minor ticks subdivide it by 4.
 */
export function getTimecodeLabelStepSec(pixelsPerSec: number): number {
  const candidates = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  const minLabelPx = 78; // width needed for "00:00:00" style label + padding
  for (const step of candidates) {
    if (step * pixelsPerSec >= minLabelPx) return step;
  }
  return 600;
}

/** MM:SS (or H:MM:SS when needed) label for the ruler. */
export function formatRulerTickLabel(sec: number): string {
  const safe = Math.max(0, sec);
  const totalSec = Math.floor(safe + 1e-6);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getTrackIdAtClientY(
  tracks: TimelineTrack[],
  trackRowElements: Array<{ trackId: string; top: number; bottom: number }>,
  clientY: number,
  fallbackTrackId: string
): string {
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  for (const row of trackRowElements) {
    if (clientY >= row.top && clientY <= row.bottom) {
      const target = trackMap.get(row.trackId);
      if (target && !target.locked) return target.id;
      return fallbackTrackId;
    }
  }
  return fallbackTrackId;
}
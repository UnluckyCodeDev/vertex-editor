import type { TextOverlayStyle } from '../effects/textOverlay';
import type { ClipTransitionConfig } from '../effects/transitions';
import type { ClipEnvelopes } from '../timeline/envelopeUtils';

export const PROJECT_SCHEMA_VERSION = 1;

export type MediaType = 'video' | 'audio' | 'image';

export interface MediaAsset {
  id: string;
  name: string;
  type: MediaType;
  mimeType: string;
  size: number;
  durationSec?: number;
  width?: number;
  height?: number;
  opfsPath: string;
  addedAt: number;
}

export interface TimelineTrack {
  id: string;
  name: string;
  kind: 'video' | 'overlay' | 'audio';
  muted: boolean;
  locked: boolean;
}

export interface ExportPreferences {
  width: number;
  height: number;
  fps: number;
  upscalePreset: 'none' | '1920x1440' | '2k' | '4k';
  format: 'mp4' | 'webm';
}

export interface VideoProject {
  schemaVersion: number;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  aspectRatio: '16:9' | '9:16' | '1:1' | '4:3';
  assets: MediaAsset[];
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  exportPreferences: ExportPreferences;
}

export interface TimelineClip {
  id: string;
  assetId: string;
  trackId: string;
  startSec: number;
  durationSec: number;
  inPointSec: number;
  opacity: number; // 0 to 1
  volume: number;  // 0 to 2
  label?: string;
  overlayStyle?: TextOverlayStyle;
  transition?: ClipTransitionConfig;
  transform?: ClipTransform;
}

export interface ClipTransform {
  x: number;     // 0 to 1 (0.5 = horizontal center)
  y: number;     // 0 to 1 (0.5 = vertical center)
  scale: number; // 1 = native size scaled cleanly to stage
}

export interface TimelineClip {
  // ...existing fields...
  envelopes?: ClipEnvelopes;
}
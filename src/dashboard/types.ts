import type { MediaAsset, VideoProject } from '../types/project';
import type { VertexNotification } from '../notifications/notificationStore';

export type DashboardTabId =
  | 'home'
  | 'tutorials'
  | 'templates'
  | 'projects'
  | 'uploads'
  | 'exports';

export type ProjectPresetKind = 'video' | 'recording' | 'podcast' | 'storyboard';

export interface PresetOption {
  kind: ProjectPresetKind;
  label: string;
  description: string;
  defaultName: string;
}

export interface QuickActionItem {
  id: string;
  kind: ProjectPresetKind | 'upload';
  label: string;
  description: string;
}

export interface QuickTemplateItem {
  id: string;
  title: string;
  category: string;
  accent: string;
  durationLabel?: string;
}

export interface TutorialChapter {
  label: string;
  startSec: number;
}

export interface TutorialGuide {
  id: string;
  title: string;
  description: string;
  category?: string;
  durationLabel: string;
  durationSec?: number;
  addedAt?: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  chapters?: Array<string | TutorialChapter>;
}

export type TemplateSource = 'builtin' | 'online' | 'community';

export type TemplateCategory =
  | 'All'
  | 'Education'
  | 'Intro'
  | 'Promo'
  | 'Tutorial'
  | 'Social Media'
  | 'Celebration'
  | 'Demo'
  | 'Influencer'
  | 'Layout'
  | 'Outro'
  | 'Real Estate'
  | 'Seasonal'
  | 'Community'
  | 'Meme';

export interface TemplateItem {
  id: string;
  title: string;
  category: string;
  source: TemplateSource;
  aspectRatio?: string;
  durationLabel?: string;
  author?: string;
  previewUrl?: string;
  description?: string;
  /** Local or relative .vproj path (e.g. /templates/sample.vproj) for built-in templates. */
  importUrl?: string;
  /** Optional bundle size metadata in bytes (primarily from community manifests). */
  sizeBytes?: number;
  /** Source manifest URL for community templates. */
  manifestUrl?: string;
}

export interface UploadItem {
  id: string;
  asset: MediaAsset;
  projectId: string;
  projectName: string;
  previewUrl?: string;
  durationSec?: number;
  isBulkUpload?: boolean;
}

export interface ExportItem {
  id: string;
  projectId?: string;
  fileName: string;
  projectName: string;
  createdAt: number;
  sizeBytes?: number;
  durationSec?: number;
  resolution?: string;
  fps?: number;
  status: 'completed' | 'processing' | 'failed';
  coverUrl?: string;
  downloadUrl?: string;
  isAudioOnly?: boolean;
}

export type NotificationItem = VertexNotification;

export interface KeybindHelpItem {
  keys: string;
  action: string;
}

export interface HelpSection {
  title: string;
  items: KeybindHelpItem[];
}

export interface FeedbackEntry {
  id: string;
  message: string;
  email?: string;
  createdAt: number;
  delivered: boolean;
  deliveryError?: string;
}

export interface ProjectFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
}

export type ProjectFolderMap = Record<string, string>;

export interface DashboardShellProps {
  projects: VideoProject[];
  resumeProject: VideoProject | null;
  onDismissResume: () => void;
  onCreateProject: (name: string) => void;
  onOpenProject: (project: VideoProject) => void;
  onDeleteProject: (id: string) => void;
  onImportProjectFile: (file: File) => Promise<void>;

  // Optional extensions (backwards compatible with existing App wiring)
  onCreateProjectWithPreset?: (name: string, preset: ProjectPresetKind, files?: File[]) => void | Promise<void>;
  onRemoveUploads?: (items: UploadItem[]) => void | Promise<void>;
  onUploadMediaFiles?: (files: File[]) => void | Promise<void>;
  onRenameUpload?: (item: UploadItem, newName: string) => void | Promise<void>;
  onOpenExport?: (item: ExportItem) => void;
  onRemoveExports?: (items: ExportItem[]) => void | Promise<void>;
  onRenameExport?: (item: ExportItem, newName: string) => void | Promise<void>;
  onDownloadExport?: (item: ExportItem) => void | Promise<void>;
  onImportTemplateFile?: (file: File) => Promise<void>;
  onUseTemplate?: (template: TemplateItem) => void;
}
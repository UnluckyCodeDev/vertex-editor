import type {
  ExportItem,
  HelpSection,
  KeybindHelpItem,
  NotificationItem,
  PresetOption,
  QuickActionItem,
  QuickTemplateItem,
  TemplateItem,
  TutorialGuide,
  TemplateCategory,
} from './types';

export const SAMPLE_TEMPLATE_VPROJ_PATH = '/templates/sample.vproj';

export const PRESET_OPTIONS: PresetOption[] = [
  {
    kind: 'video',
    label: 'Video',
    description: 'Standard timeline project with video, audio and overlays.',
    defaultName: 'Untitled Project',
  },
  {
    kind: 'recording',
    label: 'Recording',
    description: 'Project preset ready for screen / webcam recordings.',
    defaultName: 'Untitled Recording',
  },
  {
    kind: 'podcast',
    label: 'Podcast',
    description: 'Audio-first project preset with stacked audio tracks.',
    defaultName: 'Untitled Podcast',
  },
  {
    kind: 'storyboard',
    label: 'Storyboard',
    description: 'Storyboard-style project preset for rapid scene planning.',
    defaultName: 'Untitled Storyboard',
  },
];

export const QUICK_ACTIONS: QuickActionItem[] = [
  { id: 'qa-video', kind: 'video', label: 'Video', description: 'Edit videos in minutes' },
  { id: 'qa-recording', kind: 'recording', label: 'Recording', description: 'Screen and camera capture workflow' },
  { id: 'qa-podcast', kind: 'podcast', label: 'Podcast', description: 'Audio-first project setup' },
  { id: 'qa-storyboard', kind: 'storyboard', label: 'Storyboard', description: 'Plan scenes before editing' },
  { id: 'qa-upload', kind: 'upload', label: 'Upload', description: 'Import a .vproj or create from Projects' },
];

export const QUICK_TEMPLATES: QuickTemplateItem[] = [
  { id: 'qt-1', title: 'Video Vocab Card', category: 'Education', accent: '#18a5bd', durationLabel: '00:20' },
  { id: 'qt-2', title: 'Design Your Name', category: 'Intro', accent: '#a855f7', durationLabel: '00:12' },
  { id: 'qt-3', title: 'Science Explainer', category: 'Tutorial', accent: '#22c55e', durationLabel: '01:30' },
  { id: 'qt-4', title: 'Book Trailer', category: 'Promo', accent: '#f59e0b', durationLabel: '00:45' },
];

export const TUTORIAL_GUIDES: TutorialGuide[] = [
  {
    id: 'tut-1',
    title: 'Getting started with the VERTEX timeline',
    description:
      'Learn how to import local media from your device, place clips onto video and overlay tracks, drag with magnetic snapping, trim clip edges accurately, and split footage at the playhead without leaving the browser.',
    durationLabel: '04:20',
    addedAt: '11/06/2026',
    chapters: ['Adding media', 'Timeline basics', 'Trimming and splitting'],
  },
  {
    id: 'tut-2',
    title: 'Working with track headers and track sizes',
    description:
      'Create video, audio, and overlay tracks, adjust per-track volume, mute or lock tracks during complex edits, reorder lanes, and switch track heights between Small, Medium, and Large.',
    durationLabel: '03:15',
    addedAt: '11/12/2026',
    chapters: ['Adding tracks', 'Track headers', 'Small / Medium / Large'],
  },
  {
    id: 'tut-3',
    title: 'Captions, opacity and audio envelopes',
    description:
      'Configure caption overlays in the clip inspector and keyframe timeline envelopes to fade opacity in and out or duck background music smoothly behind voiceovers.',
    durationLabel: '05:05',
    addedAt: '11/24/2026',
    chapters: ['Caption overlay', 'Opacity envelope', 'Audio envelope'],
  },
  {
    id: 'tut-4',
    title: 'Exporting and importing .vproj bundles',
    description:
      'Package a project and its referenced local media into a portable .vproj bundle for backup or handoff, then restore it into another browser session or workspace.',
    durationLabel: '02:40',
    addedAt: '12/05/2026',
    chapters: ['Raw bundle export', 'Project upload'],
  },
];

const PUBLIC_BASE_URL: string =
  typeof import.meta !== 'undefined' &&
  typeof (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL === 'string'
    ? (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL
    : '/';

const publicAssetUrl = (relativePath: string): string => {
  const normalizedBase = PUBLIC_BASE_URL.endsWith('/')
    ? PUBLIC_BASE_URL
    : `${PUBLIC_BASE_URL}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
};

export const BUILTIN_TEMPLATES: TemplateItem[] = [
  { id: 'tpl-1', title: 'Animal Fact Sheet', category: 'Education', source: 'builtin', aspectRatio: '16:9', durationLabel: '00:30', author: 'VERTEX Community', previewUrl: publicAssetUrl('templates/Animal_Fact_Sheet.png'), description: 'Image + fact text layout with caption overlay.', importUrl: publicAssetUrl('templates/Animal_Fact_Sheet.vproj') },
  { id: 'tpl-2', title: 'Assignment Presentation', category: 'Education', source: 'builtin', aspectRatio: '16:9', durationLabel: '01:00', author: 'VERTEX Community', previewUrl: publicAssetUrl('templates/Assignment_Presentation.png'), description: 'Structured slide and narration starter.', importUrl: publicAssetUrl('templates/Assignment_Presentation.vproj') },
  { id: 'tpl-3', title: 'Book Trailer', category: 'Promo', source: 'builtin', aspectRatio: '16:9', durationLabel: '00:45', author: 'VERTEX Community', previewUrl: publicAssetUrl('templates/Book_Trailer.png'), description: 'Cinematic title sequence with music-friendly pacing.', importUrl: publicAssetUrl('templates/Book_Trailer.vproj') },
  { id: 'tpl-4', title: 'Design Your Name', category: 'Intro', source: 'builtin', aspectRatio: '16:9', durationLabel: '00:12', author: 'VERTEX Community', previewUrl: publicAssetUrl('templates/Design_Your_Name.png'), description: 'Bold animated name opener.', importUrl: publicAssetUrl('templates/Design_Your_Name.vproj') },
  { id: 'tpl-5', title: 'Main Template Card', category: 'Layout', source: 'builtin', aspectRatio: '16:9', durationLabel: '00:15', author: 'VERTEX Community', previewUrl: publicAssetUrl('templates/Main_Template_Card.png'), description: 'Core VERTEX card layout for titles and callouts.', importUrl: publicAssetUrl('templates/Main_Template_Card.vproj') },
  { id: 'tpl-6', title: 'Ratio Remix Math Cook Show', category: 'Social Media', source: 'builtin', aspectRatio: '9:16', durationLabel: '00:35', author: 'VERTEX Community', previewUrl: publicAssetUrl('templates/Ratio_Remix_Math_Cook_Show.png'), description: 'Vertical short-form layout with bold captions.', importUrl: publicAssetUrl('templates/Ratio_Remix_Math_Cook_Show.vproj') },
  { id: 'tpl-7', title: 'Science Explainer Video', category: 'Tutorial', source: 'builtin', aspectRatio: '16:9', durationLabel: '01:30', author: 'VERTEX Community', previewUrl: publicAssetUrl('templates/Science_Explainer_Video.png'), description: 'Multi-section explainer with title and side notes.', importUrl: publicAssetUrl('templates/Science_Explainer_Video.vproj') },
  { id: 'tpl-8', title: 'Sea Food Boil', category: 'Social Media', source: 'builtin', aspectRatio: '16:9', durationLabel: '00:40', author: 'VERTEX Community', previewUrl: publicAssetUrl('templates/Sea_Food_Boil.png'), description: 'Fast-paced food showcase timeline.', importUrl: publicAssetUrl('templates/Sea_Food_Boil.vproj') },
  { id: 'tpl-9', title: 'Video Vocab Card', category: 'Education', source: 'builtin', aspectRatio: '16:9', durationLabel: '00:20', author: 'VERTEX Community', previewUrl: publicAssetUrl('templates/Video_Vocab_Card.png'), description: 'Title card with definition text and background footage slot.', importUrl: publicAssetUrl('templates/Video_Vocab_Card.vproj') },
];

export const ONLINE_TEMPLATE_PLACEHOLDERS: TemplateItem[] = [
  {
    id: 'online-1',
    title: 'Community .vproj - School Announcement',
    category: 'Community',
    source: 'online',
    aspectRatio: '16:9',
    durationLabel: '00:25',
    author: 'VERTEX Community',
    description: 'Legacy placeholder entry; superseded by community manifest fetch.',
  },
  {
    id: 'online-2',
    title: 'Community .vproj - Event Recap',
    category: 'Community',
    source: 'online',
    aspectRatio: '16:9',
    durationLabel: '01:10',
    author: 'VERTEX Community',
    description: 'Legacy placeholder entry; superseded by community manifest fetch.',
  },
];

export const DEFAULT_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'notif-export-1',
    title: 'Exported video was completed',
    message: 'Your project export finished successfully and is ready in Exports.',
    createdAt: Date.now() - 15 * 60 * 1000,
    read: false,
    kind: 'export',
  },
  {
    id: 'notif-info-1',
    title: 'Local-first storage ready',
    message: 'Projects and media are stored locally in this browser via OPFS.',
    createdAt: Date.now() - 3 * 60 * 60 * 1000,
    read: true,
    kind: 'info',
  },
];

const KEYBIND_ITEMS: KeybindHelpItem[] = [
  { keys: 'Space', action: 'Play / Pause timeline preview' },
  { keys: 'Delete / Backspace', action: 'Delete selected clip' },
  { keys: 'Ctrl/Cmd + Z', action: 'Undo' },
  { keys: 'Ctrl/Cmd + Shift + Z / Ctrl/Cmd + Y', action: 'Redo' },
  { keys: 'Escape', action: 'Deselect clip / close track menu' },
  { keys: 'Drag clip edges', action: 'Trim clip start or end' },
  { keys: 'Drag clip body', action: 'Move clip across time and tracks' },
];

export const HELP_SECTIONS: HelpSection[] = [
  { title: 'Timeline & Editing', items: KEYBIND_ITEMS },
  {
    title: 'Track Controls',
    items: [
      { keys: 'Track speaker button', action: 'Mute / unmute track' },
      { keys: 'Volume % box', action: 'Type or adjust track volume (0–100)' },
      { keys: 'Track menu (three dots)', action: 'Move, lock, resize, rename, delete track' },
      { keys: 'Right-click track header', action: 'Open the same track menu' },
    ],
  },
  {
    title: 'Media & Projects',
    items: [
      { keys: 'Upload Project (.vproj)', action: 'Import a project bundle' },
      { keys: 'Download Raw (.vproj)', action: 'Export current project bundle from editor' },
      { keys: 'Drag bin tile to timeline', action: 'Drop asset at hovered track and snapped time' },
    ],
  },
];

export const MOCK_EXPORTS: ExportItem[] = [
  {
    id: 'exp-1',
    projectId: 'mock-project-1',
    projectName: 'Sample Project',
    fileName: 'sample-project-export.mp4',
    createdAt: Date.now() - 2 * 24 * 60 * 60 * 1000,
    durationSec: 30,
    sizeBytes: 12_400_000,
    status: 'completed',
  },
];

export const COMMUNITY_TEMPLATES_MANIFEST_URL: string =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string> }).env
      ?.VITE_COMMUNITY_TEMPLATES_MANIFEST_URL) ||
  'https://raw.githubusercontent.com/POLTERGEIST0001/VERTEX-Community/main/manifest.json';

export const TEMPLATE_CATEGORIES: readonly TemplateCategory[] = [
  'All',
  'Celebration',
  'Demo',
  'Education',
  'Influencer',
  'Intro',
  'Layout',
  'Meme',
  'Outro',
  'Promo',
  'Real Estate',
  'Seasonal',
  'Social Media',
  'Tutorial',
  'Community',
] as const;

export const EXPORTS_STORAGE_KEY = 'vertex.exports';
export const FEEDBACK_STORAGE_KEY = 'vertex.feedbackLog';
export const PROJECT_FOLDERS_STORAGE_KEY = 'vertex.projectFolders';
export const PROJECT_FOLDER_MAP_STORAGE_KEY = 'vertex.projectFolderMap';
export const UPLOAD_FOLDERS_STORAGE_KEY = 'vertex.uploadFolders';
export const UPLOAD_FOLDER_MAP_STORAGE_KEY = 'vertex.uploadFolderMap';
export const UPLOAD_NAME_OVERRIDES_STORAGE_KEY = 'vertex.uploadNameOverrides';
export const EXPORT_FOLDERS_STORAGE_KEY = 'vertex.exportFolders';
export const EXPORT_FOLDER_MAP_STORAGE_KEY = 'vertex.exportFolderMap';
export const EXPORT_NAME_OVERRIDES_STORAGE_KEY = 'vertex.exportNameOverrides';

/**
 * Feedback webhook URL placeholder.
 * Read at runtime from VITE_FEEDBACK_WEBHOOK_URL if present.
 * NOTE: on a static site any client-side webhook URL is visible in the bundle.
 * Do not place secrets in VITE_* variables; route through a server proxy in production.
 */
export const FEEDBACK_WEBHOOK_URL: string =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_FEEDBACK_WEBHOOK_URL) ||
  '';
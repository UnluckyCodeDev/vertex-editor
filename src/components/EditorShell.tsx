import React, { useRef, useState } from 'react';
import type { MediaAsset, MediaType, VideoProject } from '../types/project';
import { saveMediaFile } from '../storage/opfs';
import { exportRawProjectBundle } from '../storage/bundle';

interface EditorShellProps {
  project: VideoProject;
  onUpdateProject: (updated: VideoProject) => Promise<void>;
  onCloseToDashboard: () => void;
  onGoToExport: () => void;
}

function detectMediaType(mime: string): MediaType {
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'image';
}

export const EditorShell: React.FC<EditorShellProps> = ({
  project,
  onUpdateProject,
  onCloseToDashboard,
  onGoToExport,
}) => {
  const [title, setTitle] = useState(project.name);
  const [status, setStatus] = useState('Saved locally');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleTitleBlur = async () => {
    if (title.trim() && title !== project.name) {
      setStatus('Saving...');
      await onUpdateProject({ ...project, name: title.trim() });
      setStatus('Saved locally');
    }
  };

  const handleAddMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setStatus('Storing media in OPFS...');

    const addedAssets: MediaAsset[] = [];
    for (const file of files) {
      const assetId = crypto.randomUUID();
      const opfsPath = await saveMediaFile(project.id, assetId, file);
      addedAssets.push({
        id: assetId,
        name: file.name,
        type: detectMediaType(file.type),
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        opfsPath,
        addedAt: Date.now(),
      });
    }

    await onUpdateProject({
      ...project,
      assets: [...project.assets, ...addedAssets],
    });
    setStatus('Saved locally');
    e.target.value = '';
  };

  const handleDownloadRaw = async () => {
    setStatus('Packaging .vproj...');
    await exportRawProjectBundle(project);
    setStatus('Saved locally');
  };

  return (
    <div className="editor-layout">
      <header className="editor-topbar">
        <div className="topbar-left">
          <button className="btn-ghost" onClick={onCloseToDashboard}>
            ← Dashboard
          </button>
          <input
            className="project-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={handleTitleBlur}
          />
          <span className="save-badge">{status}</span>
        </div>
        <div className="topbar-right">
          <button className="btn-secondary" onClick={handleDownloadRaw}>
            Download Raw (.vproj)
          </button>
          <button className="btn-primary" onClick={onGoToExport}>
            Export
          </button>
        </div>
      </header>

      <div className="editor-workspace">
        <aside className="project-bin">
          <div className="bin-header">
            <strong>Project Bin</strong>
            <button
              className="btn-primary btn-sm"
              onClick={() => fileInputRef.current?.click()}
            >
              + Add Media
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,audio/*,image/*"
              multiple
              hidden
              onChange={handleAddMedia}
            />
          </div>

          <div className="asset-list">
            {project.assets.length === 0 ? (
              <p className="muted">Import video, audio, or images to test persistence.</p>
            ) : (
              project.assets.map((a) => (
                <div key={a.id} className="asset-item">
                  <span className="asset-badge">{a.type.toUpperCase()}</span>
                  <div className="asset-info">
                    <div className="asset-name">{a.name}</div>
                    <small>{(a.size / (1024 * 1024)).toFixed(2)} MB</small>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        <section className="preview-stage">
          <div className="preview-canvas-placeholder">
            Preview Canvas & Playback Monitor (Phase 2)
          </div>
        </section>
      </div>

      <footer className="timeline-dock">
        {project.tracks.map((track) => (
          <div key={track.id} className="timeline-track-row">
            <div className="track-label">{track.name}</div>
            <div className="track-lane">Timeline lane ready for Phase 2 clips</div>
          </div>
        ))}
      </footer>
    </div>
  );
};
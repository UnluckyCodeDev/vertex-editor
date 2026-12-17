import React, { useRef, useState } from 'react';
import type { VideoProject } from '../../types/project';

export interface ProjectsTabProps {
  projects: VideoProject[];
  onCreateProject: (name: string) => void;
  onOpenProject: (project: VideoProject) => void;
  onDeleteProject: (id: string) => void;
  onImportProjectFile: (file: File) => Promise<void>;
}

export const ProjectsTab: React.FC<ProjectsTabProps> = ({
  projects,
  onCreateProject,
  onOpenProject,
  onDeleteProject,
  onImportProjectFile,
}) => {
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateProject(newName.trim() || 'Untitled Project');
    setNewName('');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await onImportProjectFile(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import .vproj file');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  return (
    <div className="dashboard-tab">
      <div className="dashboard-tab-header">
        <h2>Projects</h2>
        <span className="dashboard-card-meta">{projects.length} saved locally</span>
      </div>

      <div className="dashboard-toolbar-row">
        <form className="dashboard-inline-form" onSubmit={handleCreate}>
          <input
            type="text"
            placeholder="New project title..."
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            aria-label="New project title"
          />
          <button type="submit" className="btn-primary btn-sm">
            + Create New
          </button>
        </form>

        <button
          type="button"
          className="btn-secondary btn-sm"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
        >
          {busy ? 'Importing...' : 'Upload Project (.vproj)'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".vproj,application/zip"
          hidden
          onChange={handleFileUpload}
        />
      </div>

      {error && (
        <div className="dashboard-empty" style={{ color: '#ff94a5' }}>
          {error}
        </div>
      )}

      {projects.length === 0 ? (
        <div className="dashboard-empty">
          No projects saved yet. Create a new project or upload a .vproj file.
        </div>
      ) : (
        <div className="dashboard-card-grid">
          {projects.map((proj) => (
            <div key={proj.id} className="dashboard-card">
              <div className="dashboard-card-thumb">
                {proj.aspectRatio} · {proj.assets.length} assets
              </div>
              <div className="dashboard-card-body">
                <h4 className="dashboard-card-title" title={proj.name}>
                  {proj.name}
                </h4>
                <div className="dashboard-card-meta">
                  Modified {new Date(proj.updatedAt).toLocaleString()}
                </div>
                <div className="dashboard-card-actions">
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={() => onOpenProject(proj)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn-danger btn-sm"
                    onClick={() => onDeleteProject(proj.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
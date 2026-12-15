import { useEffect, useState } from 'react';
import {
  createDefaultProject,
  deleteProject,
  getLastActiveProjectId,
  listProjects,
  saveProject,
  setLastActiveProjectId,
} from './storage/db';
import { importRawProjectBundle } from './storage/bundle';
import type { VideoProject } from './types/project';
import { Dashboard } from './components/Dashboard';
import { EditorShell } from './components/EditorShell';
import './App.css';

type Screen = 'dashboard' | 'editor' | 'export';

export function App() {
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [projects, setProjects] = useState<VideoProject[]>([]);
  const [activeProject, setActiveProject] = useState<VideoProject | null>(null);
  const [resumeCandidate, setResumeCandidate] = useState<VideoProject | null>(null);

  useEffect(() => {
    (async () => {
      const all = await listProjects();
      setProjects(all);
      const lastId = getLastActiveProjectId();
      if (lastId) {
        const found = all.find((p) => p.id === lastId) || null;
        setResumeCandidate(found);
      }
    })();
  }, []);

  const refreshProjects = async () => {
    setProjects(await listProjects());
  };

  const handleCreateProject = async (name: string) => {
    const created = await saveProject(createDefaultProject(name));
    await refreshProjects();
    setActiveProject(created);
    setResumeCandidate(null);
    setScreen('editor');
  };

  const handleOpenProject = (project: VideoProject) => {
    setLastActiveProjectId(project.id);
    setActiveProject(project);
    setResumeCandidate(null);
    setScreen('editor');
  };

  const handleUpdateProject = async (updated: VideoProject) => {
    const saved = await saveProject(updated);
    setActiveProject(saved);
    await refreshProjects();
  };

  const handleDeleteProject = async (id: string) => {
    await deleteProject(id);
    if (resumeCandidate?.id === id) setResumeCandidate(null);
    await refreshProjects();
  };

  const handleImportProjectFile = async (file: File) => {
    const imported = await importRawProjectBundle(file);
    await refreshProjects();
    setActiveProject(imported);
    setResumeCandidate(null);
    setScreen('editor');
  };

  if (screen === 'editor' && activeProject) {
    return (
      <EditorShell
        project={activeProject}
        onUpdateProject={handleUpdateProject}
        onCloseToDashboard={() => setScreen('dashboard')}
        onGoToExport={() => setScreen('export')}
      />
    );
  }

  if (screen === 'export' && activeProject) {
    const prefs = activeProject.exportPreferences;
    return (
      <div className="export-page">
        <div className="export-card">
          <h2>Export Settings — {activeProject.name}</h2>
          <label>
            Resolution Preset
            <select
              value={`${prefs.width}x${prefs.height}`}
              onChange={(e) => {
                const [w, h] = e.target.value.split('x').map(Number);
                handleUpdateProject({
                  ...activeProject,
                  exportPreferences: { ...prefs, width: w, height: h },
                });
              }}
            >
              <option value="720x560">720 × 560 (SD)</option>
              <option value="1280x720">1280 × 720 (HD 720p)</option>
              <option value="1920x1080">1920 × 1080 (Full HD 1080p)</option>
            </select>
          </label>

          <label>
            AI Enhanced Upscale
            <select
              value={prefs.upscalePreset}
              onChange={(e) =>
                handleUpdateProject({
                  ...activeProject,
                  exportPreferences: {
                    ...prefs,
                    upscalePreset: e.target.value as typeof prefs.upscalePreset,
                  },
                })
              }
            >
              <option value="none">None (Native Resolution)</option>
              <option value="1920x1440">1920 × 1440 (Enhanced)</option>
              <option value="2k">2560 × 1440 (2K QHD)</option>
              <option value="4k">3840 × 2160 (4K UHD)</option>
            </select>
          </label>

          <label>
            Frame Rate (FPS)
            <select
              value={prefs.fps}
              onChange={(e) =>
                handleUpdateProject({
                  ...activeProject,
                  exportPreferences: { ...prefs, fps: Number(e.target.value) },
                })
              }
            >
              <option value={25}>25 FPS</option>
              <option value={30}>30 FPS</option>
              <option value={60}>60 FPS</option>
            </select>
          </label>

          <div className="card-actions">
            <button className="btn-ghost" onClick={() => setScreen('editor')}>
              Back to Editor
            </button>
            <button
              className="btn-primary"
              onClick={() => alert('Render engine connects here in Phase 3!')}
            >
              Start Export
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Dashboard
      projects={projects}
      resumeProject={resumeCandidate}
      onDismissResume={() => setResumeCandidate(null)}
      onCreateProject={handleCreateProject}
      onOpenProject={handleOpenProject}
      onDeleteProject={handleDeleteProject}
      onImportProjectFile={handleImportProjectFile}
    />
  );
}

export default App;
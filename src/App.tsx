import { useEffect, useRef, useState } from 'react';
import { renderAndDownloadProject } from './export/exporter';
import type { ExportProgress } from './export/exporter';
import { clearExportHistory, loadExportHistory } from './export/exportHistory';
import type { ExportHistoryEntry } from './export/exportHistory';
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
import { BlockingOverlay } from './components/BlockingOverlay';
import { EditorShell } from './components/EditorShell';
import './App.css';

type Screen = 'dashboard' | 'editor' | 'export';

export function App() {
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [projects, setProjects] = useState<VideoProject[]>([]);
  const [activeProject, setActiveProject] = useState<VideoProject | null>(null);
  const [resumeCandidate, setResumeCandidate] = useState<VideoProject | null>(null);
  const [exportHistory, setExportHistory] = useState<ExportHistoryEntry[]>(() =>
    loadExportHistory()
  );

  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [blockingLabel, setBlockingLabel] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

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
    setBlockingLabel('Creating project...');
    try {
      const created = await saveProject(createDefaultProject(name));
      await refreshProjects();
      setActiveProject(created);
      setResumeCandidate(null);
      setScreen('editor');
    } finally {
      setBlockingLabel(null);
    }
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
    setBlockingLabel('Importing project...');
    try {
      const imported = await importRawProjectBundle(file);
      await refreshProjects();
      setActiveProject(imported);
      setResumeCandidate(null);
      setScreen('editor');
    } finally {
      setBlockingLabel(null);
    }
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

    const handleStartExport = async () => {
      setExportError(null);
      setIsExporting(true);
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        await renderAndDownloadProject(
          activeProject,
          (prog) => setExportProgress(prog),
          controller.signal
        );
        setExportHistory(loadExportHistory());
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setExportError(err instanceof Error ? err.message : 'Export failed.');
        } else {
          setExportProgress(null);
        }
      } finally {
        setIsExporting(false);
        abortControllerRef.current = null;
      }
    };

    return (
      <div className="export-page">
        <div className="export-card">
          <h2>Export Settings — {activeProject.name}</h2>

          <label>
            Resolution Preset
            <select
              disabled={isExporting}
              value={`${prefs.width}x${prefs.height}`}
              onChange={(e) => {
                const [w, h] = e.target.value.split('x').map(Number);
                void handleUpdateProject({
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
              disabled={isExporting}
              value={prefs.upscalePreset}
              onChange={(e) =>
                void handleUpdateProject({
                  ...activeProject,
                  exportPreferences: {
                    ...prefs,
                    upscalePreset: e.target.value as typeof prefs.upscalePreset,
                  },
                })
              }
            >
              <option value="none">None (Native Resolution)</option>
              <option value="1920x1440">1920 × 1440 (Enhanced Upscale)</option>
              <option value="2k">2560 × 1440 (2K QHD Upscale)</option>
              <option value="4k">3840 × 2160 (4K UHD Upscale)</option>
            </select>
          </label>

          <label>
            Frame Rate (FPS)
            <select
              disabled={isExporting}
              value={prefs.fps}
              onChange={(e) =>
                void handleUpdateProject({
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

          {exportProgress && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <small>{exportProgress.message} ({exportProgress.percent}%)</small>
              <progress value={exportProgress.percent} max={100} style={{ width: '100%' }} />
            </div>
          )}

          {exportError && (
            <p style={{ color: '#ff8a8a', margin: 0, fontSize: '0.88rem' }}>
              {exportError}
            </p>
          )}

          <div className="card-actions">
            <button
              className="btn-ghost"
              disabled={isExporting}
              onClick={() => {
                setExportProgress(null);
                setExportError(null);
                setScreen('editor');
              }}
            >
              Back to Editor
            </button>

            {isExporting ? (
              <button
                className="btn-danger"
                onClick={() => abortControllerRef.current?.abort()}
              >
                Cancel Export
              </button>
            ) : (
              <button className="btn-primary" onClick={() => void handleStartExport()}>
                Start Export
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <Dashboard
        projects={projects}
        resumeProject={resumeCandidate}
        onDismissResume={() => setResumeCandidate(null)}
        onCreateProject={handleCreateProject}
        onOpenProject={handleOpenProject}
        onDeleteProject={handleDeleteProject}
        onImportProjectFile={handleImportProjectFile}
        onImportTemplateFile={handleImportProjectFile}
      />
      <BlockingOverlay open={blockingLabel !== null} label={blockingLabel ?? 'Processing...'} />

      {exportHistory.length > 0 && (
        <section style={{ maxWidth: '960px', margin: '0 auto 2.5rem', padding: '0 1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <h3 style={{ margin: 0 }}>Recent Exports</h3>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => {
                clearExportHistory();
                setExportHistory([]);
              }}
            >
              Clear Log
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {exportHistory.map((item) => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  background: '#1c2229',
                  border: '1px solid #2d3742',
                  borderRadius: '6px',
                  padding: '0.65rem 0.9rem',
                  fontSize: '0.85rem',
                }}
              >
                <div>
                  <strong>{item.fileName}</strong>{' '}
                  <span style={{ color: '#8f9ba8' }}>({item.projectName})</span>
                </div>
                <div style={{ color: '#8f9ba8' }}>
                  {item.resolution} · {item.fps} FPS
                  {item.upscalePreset !== 'none' ? ` · Upscale: ${item.upscalePreset}` : ''} ·{' '}
                  {new Date(item.exportedAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

export default App;
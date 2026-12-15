import React, { useRef, useState } from 'react';
import type { VideoProject } from '../types/project';

interface DashboardProps {
    projects: VideoProject[];
    resumeProject: VideoProject | null;
    onDismissResume: () => void;
    onCreateProject: (name: string) => void;
    onOpenProject: (project: VideoProject) => void;
    onDeleteProject: (id: string) => void;
    onImportProjectFile: (file: File) => Promise<void>;
}

export const Dashboard: React.FC<DashboardProps> = ({
    projects,
    resumeProject,
    onDismissResume,
    onCreateProject,
    onOpenProject,
    onDeleteProject,
    onImportProjectFile,
}) => {
    const [newName, setNewName] = useState('');
    const [busy, setBusy] = useState(false);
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
        try {
            await onImportProjectFile(file);
        } catch (err) {
            alert(err instanceof Error ? err.message : 'Failed to import .vproj file');
        } finally {
            setBusy(false);
            e.target.value = '';
        }
    };

    return (
        <div className="dashboard-layout">
            <aside className="sidebar">
                <div className="brand">StudioCut</div>
                <form onSubmit={handleCreate} className="create-box">
                    <input
                        type="text"
                        placeholder="New project title..."
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                    />
                    <button type="submit" className="btn-primary">
                        + Create New
                    </button>
                </form>

                <button
                    type="button"
                    className="btn-secondary"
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

                <nav className="nav-links">
                    <div className="nav-item active">Home & Projects</div>
                    <div className="nav-item disabled">Templates (Phase 4)</div>
                    <div className="nav-item disabled">Exports (Phase 3)</div>
                </nav>
            </aside>

            <main className="dashboard-main">
                {resumeProject && (
                    <div className="resume-banner">
                        <div>
                            <strong>Continue where you left off?</strong>
                            <p>
                                Last active session: <span>{resumeProject.name}</span> (
                                {resumeProject.assets.length} media files)
                            </p>
                        </div>
                        <div className="banner-actions">
                            <button
                                className="btn-primary"
                                onClick={() => onOpenProject(resumeProject)}
                            >
                                Continue Working
                            </button>
                            <button className="btn-ghost" onClick={onDismissResume}>
                                Stay on Dashboard
                            </button>
                        </div>
                    </div>
                )}

                <header className="section-header">
                    <h2>Recent Projects</h2>
                    <span>{projects.length} saved locally</span>
                </header>

                {projects.length === 0 ? (
                    <div className="empty-state">
                        <p>No projects saved yet. Create a new project or upload a .vproj file.</p>
                    </div>
                ) : (
                    <div className="project-grid">
                        {projects.map((proj) => (
                            <div key={proj.id} className="project-card">
                                <div className="project-thumb">
                                    <span>{proj.aspectRatio}</span>
                                    <small>{proj.assets.length} assets</small>
                                </div>
                                <div className="project-meta">
                                    <h3>{proj.name}</h3>
                                    <p>Modified {new Date(proj.updatedAt).toLocaleString()}</p>
                                    <div className="card-actions">
                                        <button
                                            className="btn-primary"
                                            onClick={() => onOpenProject(proj)}
                                        >
                                            Edit
                                        </button>
                                        <button
                                            className="btn-danger"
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
            </main>
        </div>
    );
};
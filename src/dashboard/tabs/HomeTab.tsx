 import React, { useMemo } from 'react';
import type { VideoProject } from '../../types/project';
import type { ProjectPresetKind } from '../types';
import { QUICK_ACTIONS, QUICK_TEMPLATES } from '../mockDashboardData';

export interface HomeTabProps {
  projects: VideoProject[];
  resumeProject: VideoProject | null;
  onDismissResume: () => void;
  onOpenProject: (project: VideoProject) => void;
  onDeleteProject: (id: string) => void;
  onCreatePreset: (preset: ProjectPresetKind) => void;
  onNavigateToProjects: () => void;
}

export const HomeTab: React.FC<HomeTabProps> = ({
  projects,
  resumeProject,
  onDismissResume,
  onOpenProject,
  onDeleteProject,
  onCreatePreset,
  onNavigateToProjects,
}) => {
  const recentProjects = useMemo(() => {
    return [...projects]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 10);
  }, [projects]);

  return (
    <div className="dashboard-tab">
      {resumeProject && (
        <div className="dashboard-resume-banner">
          <div>
            <strong>Continue where you left off?</strong>
            <p>
              Last active session: <span>{resumeProject.name}</span> ({resumeProject.assets.length} media files)
            </p>
          </div>
          <div className="dashboard-card-actions">
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => onOpenProject(resumeProject)}
            >
              Continue Working
            </button>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={onDismissResume}
            >
              Stay on Dashboard
            </button>
          </div>
        </div>
      )}

      <section>
        <div className="dashboard-section-header">
          <h3>Quick actions</h3>
        </div>
        <div className="dashboard-quick-actions">
          {QUICK_ACTIONS.map((action) => (
            <button
              key={action.id}
              type="button"
              className="dashboard-quick-action-btn"
              onClick={() => {
                if (action.kind === 'upload') {
                  onNavigateToProjects();
                } else {
                  onCreatePreset(action.kind);
                }
              }}
            >
              <span className="dashboard-quick-action-label">{action.label}</span>
              <span className="dashboard-quick-action-desc">{action.description}</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="dashboard-section-header">
          <h3>Quick templates</h3>
          <button
            type="button"
            className="btn-ghost btn-xs"
            onClick={onNavigateToProjects}
            title="Open Templates tab from the sidebar"
          >
            Browse
          </button>
        </div>
        <div className="dashboard-template-strip">
          {QUICK_TEMPLATES.map((tpl) => (
            <div key={tpl.id} className="dashboard-template-chip-card">
              <div
                className="dashboard-template-chip-preview"
                style={{ background: `linear-gradient(135deg, ${tpl.accent}, #111827)` }}
              >
                {tpl.title}
              </div>
              <div className="dashboard-template-chip-meta">
                <span className="dashboard-template-chip-title">{tpl.title}</span>
                <span className="dashboard-template-chip-cat">
                  {tpl.category} {tpl.durationLabel ? `· ${tpl.durationLabel}` : ''}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="dashboard-section-header">
          <h3>Recent Projects</h3>
          <span>
            Showing {recentProjects.length} of {projects.length} (max 10)
          </span>
          <button
            type="button"
            className="btn-ghost btn-xs"
            onClick={onNavigateToProjects}
          >
            View all projects
          </button>
        </div>

        {recentProjects.length === 0 ? (
          <div className="dashboard-empty">
            No projects saved yet. Use Quick actions or Create to start a new project.
          </div>
        ) : (
          <div className="dashboard-card-grid">
            {recentProjects.map((proj) => (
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
      </section>
    </div>
  );
};
import React, { useMemo, useState } from 'react';
import type { VideoProject } from '../../types/project';
import type { ProjectPresetKind, QuickActionItem, TemplateItem } from '../types';
import { BUILTIN_TEMPLATES, QUICK_ACTIONS } from '../mockDashboardData';
import { ConfirmDeleteModal } from '../ConfirmDeleteModal';
import { useProjectThumbnail } from '../useProjectThumbnail';

export interface HomeTabProps {
  projects: VideoProject[];
  resumeProject: VideoProject | null;
  onDismissResume: () => void;
  onOpenProject: (project: VideoProject) => void;
  onDeleteProject: (id: string) => void;
  onCreatePreset: (preset: ProjectPresetKind) => void;
  onUseTemplate?: (template: TemplateItem) => void;
  onNavigateToProjects: () => void;
  onNavigateToTemplates?: () => void;
}

const QuickActionIcon: React.FC<{ kind: QuickActionItem['kind'] }> = ({ kind }) => {
  switch (kind) {
    case 'video':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2" y="5" width="15" height="14" rx="2.5" />
          <polygon points="17 9 22 6.5 22 17.5 17 15" />
        </svg>
      );
    case 'recording':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'podcast':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0" />
          <line x1="12" y1="18" x2="12" y2="21" />
          <line x1="8.5" y1="21" x2="15.5" y2="21" />
        </svg>
      );
    case 'storyboard':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="8" height="7" rx="1.5" />
          <rect x="13" y="4" width="8" height="7" rx="1.5" />
          <rect x="3" y="13" width="8" height="7" rx="1.5" />
          <rect x="13" y="13" width="8" height="7" rx="1.5" />
        </svg>
      );
    case 'upload':
      return (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </svg>
      );
  }
};

interface RecentProjectCardProps {
  project: VideoProject;
  onOpenProject: (project: VideoProject) => void;
  onRequestDelete: (project: VideoProject) => void;
}

const RecentProjectCard: React.FC<RecentProjectCardProps> = ({
  project,
  onOpenProject,
  onRequestDelete,
}) => {
  const thumbnail = useProjectThumbnail(project);

  return (
    <div className="dashboard-card dashboard-home-project-card">
      <div
        className={`dashboard-card-thumb dashboard-projects-card-thumb dashboard-home-card-thumb ${
          thumbnail.mode === 'black' ? 'is-black' : ''
        }`}
      >
        {thumbnail.status === 'ready' && thumbnail.url ? (
          <img
            src={thumbnail.url}
            alt={`${project.name} first frame`}
            className="dashboard-home-thumb-img"
            loading="lazy"
          />
        ) : thumbnail.mode === 'black' ? (
          <span className="dashboard-home-thumb-black-label" aria-hidden="true" />
        ) : (
          <span>
            {project.aspectRatio} · {project.assets.length} assets
          </span>
        )}
      </div>

      <div className="dashboard-card-body">
        <h4 className="dashboard-card-title" title={project.name}>
          {project.name}
        </h4>
        <div className="dashboard-card-meta">
          Modified {new Date(project.updatedAt).toLocaleString()}
        </div>
        <div className="dashboard-card-actions">
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => onOpenProject(project)}
          >
            Edit
          </button>
          <button
            type="button"
            className="btn-danger btn-sm"
            onClick={() => onRequestDelete(project)}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
};

export const HomeTab: React.FC<HomeTabProps> = ({
  projects,
  resumeProject,
  onDismissResume,
  onOpenProject,
  onDeleteProject,
  onCreatePreset,
  onUseTemplate,
  onNavigateToProjects,
  onNavigateToTemplates,
}) => {
  const [pendingDelete, setPendingDelete] = useState<VideoProject | null>(null);

  const recentProjects = useMemo(() => {
    return [...projects]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 10);
  }, [projects]);

  const handleBrowseTemplates = () => {
    if (onNavigateToTemplates) {
      onNavigateToTemplates();
    } else {
      onNavigateToProjects();
    }
  };

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    const id = pendingDelete.id;
    setPendingDelete(null);
    onDeleteProject(id);
  };

  return (
    <div className="dashboard-tab dashboard-home-tab">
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

      <section className="dashboard-home-section">
        <div className="dashboard-section-header dashboard-home-section-header">
          <div className="dashboard-home-section-title-wrap">
            <h3>Quick actions</h3>
            <span className="dashboard-home-section-rule" aria-hidden="true" />
          </div>
        </div>
        <div className="dashboard-quick-actions dashboard-home-quick-actions">
          {QUICK_ACTIONS.map((action) => (
            <button
              key={action.id}
              type="button"
              className="dashboard-quick-action-btn dashboard-home-quick-action-btn"
              onClick={() => {
                if (action.kind === 'upload') {
                  onNavigateToProjects();
                } else {
                  onCreatePreset(action.kind);
                }
              }}
            >
              <span className="dashboard-home-quick-action-icon" aria-hidden="true">
                <QuickActionIcon kind={action.kind} />
              </span>
              <span className="dashboard-quick-action-label dashboard-home-quick-action-label">
                {action.label}
              </span>
              <span className="dashboard-quick-action-desc dashboard-home-quick-action-desc">
                {action.description}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="dashboard-home-section">
        <div className="dashboard-section-header dashboard-home-section-header">
          <div className="dashboard-home-section-title-wrap">
            <h3>Quick templates</h3>
            <span className="dashboard-home-section-rule" aria-hidden="true" />
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm dashboard-home-section-link"
            onClick={handleBrowseTemplates}
            title="Browse all templates"
          >
            Browse
          </button>
        </div>
        <div className="dashboard-template-strip dashboard-home-template-strip">
          {BUILTIN_TEMPLATES.slice(0, 4).map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="dashboard-template-chip-card dashboard-home-template-card"
              onClick={() => onUseTemplate?.(tpl)}
              aria-label={`Use ${tpl.title} template`}
            >
              <div className="dashboard-template-chip-preview dashboard-home-template-preview">
                {tpl.previewUrl ? (
                  <img
                    src={tpl.previewUrl}
                    alt={`${tpl.title} preview`}
                    className="dashboard-home-template-img"
                    loading="lazy"
                  />
                ) : (
                  <span className="dashboard-home-template-placeholder">
                    {tpl.title}
                  </span>
                )}
              </div>

              <div className="dashboard-template-chip-meta dashboard-home-template-meta">
                <span className="dashboard-template-chip-title dashboard-home-template-title">
                  {tpl.title}
                </span>
                <span className="dashboard-template-chip-cat dashboard-home-template-cat">
                  {tpl.category} · {tpl.durationLabel}
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="dashboard-home-section">
        <div className="dashboard-section-header dashboard-home-section-header">
          <div className="dashboard-home-section-title-wrap">
            <h3>Recent Projects</h3>
            <span className="dashboard-home-section-rule" aria-hidden="true" />
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm dashboard-home-section-link"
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
          <div className="dashboard-card-grid dashboard-home-card-grid">
            {recentProjects.map((proj) => (
              <RecentProjectCard
                key={proj.id}
                project={proj}
                onOpenProject={onOpenProject}
                onRequestDelete={(project) => setPendingDelete(project)}
              />
            ))}
          </div>
        )}
      </section>

      <ConfirmDeleteModal
        open={pendingDelete !== null}
        projectName={pendingDelete?.name ?? ''}
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
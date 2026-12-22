import React, { useCallback, useEffect, useState } from 'react';
import type { DashboardShellProps, DashboardTabId, ProjectPresetKind } from './types';
import { PRESET_OPTIONS } from './mockDashboardData';
import { DashboardTopbar } from './DashboardTopbar';
import { DashboardActionsDock } from './DashboardActionsDock';
import { HomeTab } from './tabs/HomeTab';
import { ProjectsTab } from './tabs/ProjectsTab';
import { TutorialsTab } from './tabs/TutorialsTab';
import { TemplatesTab } from './tabs/TemplatesTab';
import { UploadsTab } from './tabs/UploadsTab';
import { ExportsTab } from './tabs/ExportsTab';
import { RecordingModal } from './RecordingModal';
import { PresetRecordingModal } from './PresetRecordingModal';
import { sendNotification } from '../notifications/notificationStore';
import './dashboard.css';

export const DashboardShell: React.FC<DashboardShellProps> = ({
  projects,
  resumeProject,
  onDismissResume,
  onCreateProject,
  onOpenProject,
  onDeleteProject,
  onImportProjectFile,
  onCreateProjectWithPreset,
  onRemoveUploads,
  onUploadMediaFiles,
  onRenameUpload,
  onOpenExport,
  onRemoveExports,
  onRenameExport,
  onDownloadExport,
  onImportTemplateFile,
  onUseTemplate,
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTabId>('home');
  const [recordingPresetOpen, setRecordingPresetOpen] = useState(false);
  const [podcastRecordingOpen, setPodcastRecordingOpen] = useState(false);

  /**
   * Bulk Uploads is a hidden container project. Keep it in storage and in the
   * complete project list for Uploads, but hide it from Home and Projects.
   */
  const [bulkUploadProjectId, setBulkUploadProjectId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('vertex.bulkUploadProjectId');
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const syncBulkUploadProjectId = () => {
      try {
        setBulkUploadProjectId(localStorage.getItem('vertex.bulkUploadProjectId'));
      } catch {
        setBulkUploadProjectId(null);
      }
    };

    // Also catches same-tab updates after App refreshes the projects list.
    syncBulkUploadProjectId();

    // Keep this correct if another browser tab changes the hidden project ID.
    window.addEventListener('storage', syncBulkUploadProjectId);
    return () => window.removeEventListener('storage', syncBulkUploadProjectId);
  }, [projects]);

  const visibleProjects = React.useMemo(() => {
    if (!bulkUploadProjectId) return projects;
    return projects.filter((project) => project.id !== bulkUploadProjectId);
  }, [projects, bulkUploadProjectId]);

  const handleCreatePreset = useCallback(
    (preset: ProjectPresetKind) => {
      const option = PRESET_OPTIONS.find(
        (item) => item.kind === preset
      );

      const name = option?.defaultName ?? 'Untitled Project';

      // Recording uses the multiple-source recording wizard.
      if (preset === 'recording') {
        setRecordingPresetOpen(true);
        return;
      }

      // Podcast records microphone audio only.
      if (preset === 'podcast') {
        setPodcastRecordingOpen(true);
        return;
      }

      if (onCreateProjectWithPreset) {
        void onCreateProjectWithPreset(name, preset);
      } else {
        onCreateProject(name);
      }
    },
    [onCreateProject, onCreateProjectWithPreset]
  );

  const handleCreateRecordedProject = useCallback(
    async (files: File[]) => {
      const option = PRESET_OPTIONS.find(
        (item) => item.kind === 'recording'
      );

      const name = option?.defaultName ?? 'Untitled Recording';

      if (onCreateProjectWithPreset) {
        await onCreateProjectWithPreset(
          name,
          'recording',
          files
        );
      } else {
        onCreateProject(name);
      }
    },
    [onCreateProject, onCreateProjectWithPreset]
  );

  const handlePodcastRecorded = useCallback(
    async (file: File) => {
      const option = PRESET_OPTIONS.find(
        (item) => item.kind === 'podcast'
      );

      const name = option?.defaultName ?? 'Untitled Podcast';

      try {
        if (onCreateProjectWithPreset) {
          await onCreateProjectWithPreset(
            name,
            'podcast',
            [file]
          );
        } else {
          onCreateProject(name);
        }
      } catch (err) {
        sendNotification({
          title: 'Podcast project creation failed',
          message:
            err instanceof Error
              ? err.message
              : 'The recording could not be saved to the project.',
          kind: 'warning',
          source: 'dashboard',
        });
      }
    },
    [onCreateProject, onCreateProjectWithPreset]
  );

  const handleNavigateToProjects = useCallback(() => {
    setActiveTab('projects');
  }, []);

  const handleNavigateToTemplates = useCallback(() => {
    setActiveTab('templates');
  }, []);

  return (
    <div className="dashboard-shell">
      <DashboardTopbar />

      <div className="dashboard-body">
        <DashboardActionsDock
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          onCreatePreset={handleCreatePreset}
        />

        <main className="dashboard-main">
          {activeTab === 'home' && (
            <HomeTab
              projects={visibleProjects}
              resumeProject={
                resumeProject?.id === bulkUploadProjectId
                  ? null
                  : resumeProject
              }
              onDismissResume={onDismissResume}
              onOpenProject={onOpenProject}
              onDeleteProject={onDeleteProject}
              onCreatePreset={handleCreatePreset}
              onUseTemplate={onUseTemplate}
              onNavigateToProjects={handleNavigateToProjects}
              onNavigateToTemplates={handleNavigateToTemplates}
            />
          )}

          {activeTab === 'projects' && (
            <ProjectsTab
              projects={visibleProjects}
              onCreateProject={onCreateProject}
              onOpenProject={onOpenProject}
              onDeleteProject={onDeleteProject}
              onImportProjectFile={onImportProjectFile}
            />
          )}

          {activeTab === 'tutorials' && <TutorialsTab />}

          {activeTab === 'templates' && (
            <TemplatesTab
              onImportTemplateFile={onImportTemplateFile}
              onUseTemplate={onUseTemplate}
            />
          )}

          {activeTab === 'uploads' && (
            <UploadsTab
              projects={projects}
              onOpenProject={onOpenProject}
              onRemoveUploads={onRemoveUploads}
              onUploadMediaFiles={onUploadMediaFiles}
              onRenameUpload={onRenameUpload}
            />
          )}

          {activeTab === 'exports' && (
            <ExportsTab
              onOpenExport={onOpenExport}
              onRemoveExports={onRemoveExports}
              onRenameExport={onRenameExport}
              onDownloadExport={onDownloadExport}
            />
          )}
        </main>
      </div>

      <PresetRecordingModal
        open={recordingPresetOpen}
        onClose={() => setRecordingPresetOpen(false)}
        onCreateProject={handleCreateRecordedProject}
      />

      <RecordingModal
        open={podcastRecordingOpen}
        kind="audio"
        onClose={() => setPodcastRecordingOpen(false)}
        onRecorded={handlePodcastRecorded}
      />
    </div>
  );
};
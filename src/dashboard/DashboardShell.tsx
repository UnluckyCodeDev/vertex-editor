import React, { useCallback, useState } from 'react';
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
  onOpenExport,
  onImportTemplateFile,
  onUseTemplate,
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTabId>('home');

  const handleCreatePreset = useCallback(
    (preset: ProjectPresetKind) => {
      const option = PRESET_OPTIONS.find((o) => o.kind === preset);
      const name = option?.defaultName ?? 'Untitled Project';
      if (onCreateProjectWithPreset) {
        onCreateProjectWithPreset(name, preset);
      } else {
        onCreateProject(name);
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
              projects={projects}
              resumeProject={resumeProject}
              onDismissResume={onDismissResume}
              onOpenProject={onOpenProject}
              onDeleteProject={onDeleteProject}
              onCreatePreset={handleCreatePreset}
              onNavigateToProjects={handleNavigateToProjects}
              onNavigateToTemplates={handleNavigateToTemplates}
            />
          )}

          {activeTab === 'projects' && (
            <ProjectsTab
              projects={projects}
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
            />
          )}

          {activeTab === 'exports' && (
            <ExportsTab onOpenExport={onOpenExport} />
          )}
        </main>
      </div>
    </div>
  );
};
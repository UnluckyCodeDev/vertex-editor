import React, { useEffect } from 'react';
import type { VideoProject } from '../types/project';
import { DashboardShell } from '../dashboard/DashboardShell';
import { getNotifications } from '../notifications/notificationStore';
import type {
    ExportItem,
    ProjectPresetKind,
    TemplateItem,
    UploadItem,
} from '../dashboard/types';

export interface DashboardProps {
    projects: VideoProject[];
    resumeProject: VideoProject | null;
    onDismissResume: () => void;
    onCreateProject: (name: string) => void;
    onOpenProject: (project: VideoProject) => void;
    onDeleteProject: (id: string) => void;
    onImportProjectFile: (file: File) => Promise<void>;

    // Optional extensions (backwards compatible)
    onCreateProjectWithPreset?: (name: string, preset: ProjectPresetKind) => void;
    onRemoveUploads?: (items: UploadItem[]) => void | Promise<void>;
    onOpenExport?: (item: ExportItem) => void;
    onImportTemplateFile?: (file: File) => Promise<void>;
    onUseTemplate?: (template: TemplateItem) => void;
}

export const Dashboard: React.FC<DashboardProps> = (props) => {
    useEffect(() => {
        getNotifications();
    }, []);

    return <DashboardShell {...props} />;
};
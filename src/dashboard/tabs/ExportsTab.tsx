import React, { useMemo } from 'react';
import type { ExportItem } from '../types';
import { EXPORTS_STORAGE_KEY, MOCK_EXPORTS } from '../mockDashboardData';

export interface ExportsTabProps {
  exports?: ExportItem[];
  onOpenExport?: (item: ExportItem) => void;
}

function loadStoredExports(): ExportItem[] {
  try {
    const raw = localStorage.getItem(EXPORTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ExportItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatDuration(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec) || sec < 0) return '—';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const ExportsTab: React.FC<ExportsTabProps> = ({
  exports: exportsProp,
  onOpenExport,
}) => {
  const items = useMemo(() => {
    if (exportsProp) return exportsProp;
    const stored = loadStoredExports();
    return stored.length > 0 ? stored : MOCK_EXPORTS;
  }, [exportsProp]);

  return (
    <div className="dashboard-tab">
      <div className="dashboard-tab-header">
        <h2>Exports</h2>
        <span className="dashboard-card-meta">
          Final rendered exports placeholder list ({items.length})
        </span>
      </div>

      <div className="dashboard-note">
        Export rendering pipeline is a later phase. This tab lists completed export records when
        available and provides a placeholder UI for final rendered files.
      </div>

      {items.length === 0 ? (
        <div className="dashboard-empty">
          No exports yet. Open a project in the editor and use the Export action to create one.
        </div>
      ) : (
        <div className="dashboard-card-grid">
          {items.map((exp) => (
            <article key={exp.id} className="dashboard-card">
              <div className="dashboard-card-thumb">
                EXPORT · {formatDuration(exp.durationSec)}
              </div>
              <div className="dashboard-card-body">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <h4 className="dashboard-card-title" title={exp.fileName}>
                    {exp.fileName}
                  </h4>
                  <span className={`dashboard-status-badge ${exp.status}`}>
                    {exp.status}
                  </span>
                </div>
                <div className="dashboard-card-meta">
                  Project: {exp.projectName}
                  <br />
                  Created: {new Date(exp.createdAt).toLocaleString()}
                  <br />
                  Size: {formatBytes(exp.sizeBytes)}
                </div>
                <div className="dashboard-card-actions">
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => onOpenExport?.(exp)}
                    disabled={!onOpenExport}
                    title="Open export hook placeholder"
                  >
                    Open
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
import React, { useMemo, useState } from 'react';
import type { VideoProject } from '../../types/project';
import type { UploadItem } from '../types';

export interface UploadsTabProps {
  projects: VideoProject[];
  onOpenProject?: (project: VideoProject) => void;
  onRemoveUploads?: (items: UploadItem[]) => void | Promise<void>;
}

type MediaFilter = 'all' | 'video' | 'audio' | 'image';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export const UploadsTab: React.FC<UploadsTabProps> = ({
  projects,
  onOpenProject,
  onRemoveUploads,
}) => {
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const allUploads = useMemo<UploadItem[]>(() => {
    const list: UploadItem[] = [];
    for (const project of projects) {
      for (const asset of project.assets) {
        list.push({
          id: `${project.id}:${asset.id}`,
          asset,
          projectId: project.id,
          projectName: project.name,
        });
      }
    }
    return list.sort((a, b) => b.asset.addedAt - a.asset.addedAt);
  }, [projects]);

  const visibleUploads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allUploads.filter((item) => {
      if (hiddenIds.has(item.id)) return false;
      if (filter !== 'all' && item.asset.type !== filter) return false;
      if (!q) return true;
      return (
        item.asset.name.toLowerCase().includes(q) ||
        item.projectName.toLowerCase().includes(q)
      );
    });
  }, [allUploads, hiddenIds, filter, query]);

  const selectedItems = useMemo(
    () => allUploads.filter((u) => selectedIds.has(u.id)),
    [allUploads, selectedIds]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedIds(new Set(visibleUploads.map((v) => v.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleBulkClear = async () => {
    if (selectedItems.length === 0 || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      if (onRemoveUploads) {
        await onRemoveUploads(selectedItems);
        setNotice(`Removed ${selectedItems.length} item(s) via storage hook.`);
      } else {
        setHiddenIds((prev) => {
          const next = new Set(prev);
          selectedItems.forEach((item) => next.add(item.id));
          return next;
        });
        setNotice(
          `Removed ${selectedItems.length} item(s) from view. (OPFS media deletion hook is not wired in this phase.)`
        );
      }
      setSelectedIds(new Set());
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to remove selected uploads.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dashboard-tab">
      <div className="dashboard-tab-header">
        <h2>Uploads</h2>
        <span className="dashboard-card-meta">
          {visibleUploads.length} media item(s) across {projects.length} project(s)
        </span>
      </div>

      <div className="dashboard-toolbar-row">
        <div className="dashboard-filter-pills">
          {(['all', 'video', 'audio', 'image'] as const).map((f) => (
            <button
              key={f}
              type="button"
              className={`dashboard-filter-pill ${filter === f ? 'active' : ''}`}
              onClick={() => setFilter(f)}
            >
              {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>

        <input
          type="text"
          placeholder="Search uploads..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search uploads"
        />

        <button type="button" className="btn-ghost btn-sm" onClick={selectAllVisible}>
          Select all visible
        </button>
        <button type="button" className="btn-ghost btn-sm" onClick={clearSelection}>
          Clear selection
        </button>
        <button
          type="button"
          className="btn-danger btn-sm"
          disabled={selectedItems.length === 0 || busy}
          onClick={() => void handleBulkClear()}
        >
          {busy ? 'Removing...' : `Bulk clear (${selectedItems.length})`}
        </button>
      </div>

      {notice && <div className="dashboard-note">{notice}</div>}

      {visibleUploads.length === 0 ? (
        <div className="dashboard-empty">
          No media items found. Add media inside a project to see uploads across projects.
        </div>
      ) : (
        <div className="dashboard-upload-grid">
          {visibleUploads.map((item) => {
            const checked = selectedIds.has(item.id);
            const project = projects.find((p) => p.id === item.projectId);
            return (
              <div
                key={item.id}
                className={`dashboard-upload-card ${checked ? 'selected' : ''}`}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.74rem' }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelect(item.id)}
                    />
                    <span className="dashboard-media-badge">{item.asset.type}</span>
                  </label>
                  <span className="dashboard-card-meta">{formatBytes(item.asset.size)}</span>
                </div>

                <div className="dashboard-card-title" title={item.asset.name}>
                  {item.asset.name}
                </div>

                <div className="dashboard-card-meta">
                  Project: {item.projectName}
                  <br />
                  Added: {new Date(item.asset.addedAt).toLocaleString()}
                </div>

                <div className="dashboard-card-actions">
                  {project && onOpenProject && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => onOpenProject(project)}
                    >
                      Open Project
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
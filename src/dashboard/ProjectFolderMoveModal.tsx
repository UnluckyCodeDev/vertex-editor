import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ProjectFolder } from './types';

export interface ProjectFolderMoveModalProps {
  open: boolean;
  selectedCount: number;
  folders: ProjectFolder[];
  currentFolderId: string | null;
  onCancel: () => void;
  onConfirm: (targetFolderId: string | null) => void;
}

interface FolderNodeOption {
  id: string | null;
  label: string;
  depth: number;
}

function buildHierarchyOptions(folders: ProjectFolder[]): FolderNodeOption[] {
  const childrenByParent = new Map<string | null, ProjectFolder[]>();
  for (const folder of folders) {
    const parentKey = folder.parentId ?? null;
    const list = childrenByParent.get(parentKey) ?? [];
    list.push(folder);
    childrenByParent.set(parentKey, list);
  }

  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  const options: FolderNodeOption[] = [
    { id: null, label: 'All Projects (Root)', depth: 0 },
  ];

  const visit = (parentId: string | null, depth: number) => {
    const children = childrenByParent.get(parentId) ?? [];
    for (const child of children) {
      options.push({ id: child.id, label: child.name, depth });
      visit(child.id, depth + 1);
    }
  };

  visit(null, 1);
  return options;
}

export const ProjectFolderMoveModal: React.FC<ProjectFolderMoveModalProps> = ({
  open,
  selectedCount,
  folders,
  currentFolderId,
  onCancel,
  onConfirm,
}) => {
  const titleId = useId();
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(currentFolderId);

  useEffect(() => {
    if (!open) return;
    setSelectedTargetId(currentFolderId);
    cancelBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, currentFolderId, onCancel]);

  const options = useMemo(() => buildHierarchyOptions(folders), [folders]);

  if (!open) return null;

  return (
    <div
      className="dashboard-modal-backdrop"
      role="presentation"
      onClick={onCancel}
    >
      <div
        className="dashboard-modal dashboard-projects-move-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dashboard-confirm-header">
          <span className="dashboard-projects-move-icon" aria-hidden="true">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </svg>
          </span>
          <h3 id={titleId} className="dashboard-confirm-title">
            Move {selectedCount} {selectedCount === 1 ? 'project' : 'projects'}
          </h3>
        </div>

        <p className="dashboard-confirm-body">
          Choose a destination folder for the selected projects.
        </p>

        <div
          className="dashboard-projects-move-list"
          role="listbox"
          aria-label="Destination folders"
        >
          {options.map((opt) => {
            const isSelected = selectedTargetId === opt.id;
            return (
              <button
                key={opt.id ?? '__root__'}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`dashboard-projects-move-option ${isSelected ? 'active' : ''}`}
                style={{ paddingLeft: `${12 + opt.depth * 18}px` }}
                onClick={() => setSelectedTargetId(opt.id)}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                </svg>
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <div className="dashboard-confirm-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn-ghost btn-sm"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => onConfirm(selectedTargetId)}
          >
            Move here
          </button>
        </div>
      </div>
    </div>
  );
};
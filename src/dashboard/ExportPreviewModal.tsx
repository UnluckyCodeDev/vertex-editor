import React, { useEffect, useId, useRef } from 'react';
import type { ExportItem } from './types';

export interface ExportPreviewModalProps {
  item: ExportItem | null;
  onClose: () => void;
  onDownload?: (item: ExportItem) => void | Promise<void>;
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
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const rem = total % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const ExportPreviewModal: React.FC<ExportPreviewModalProps> = ({
  item,
  onClose,
  onDownload,
}) => {
  const titleId = useId();
  const doneBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!item) return;
    doneBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const hasPlayableFile = Boolean(item.downloadUrl);

  return (
    <div
      className="dashboard-modal-backdrop dashboard-uploads-viewer-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="dashboard-uploads-viewer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dashboard-uploads-viewer-header">
          <div className="dashboard-uploads-viewer-title-wrap">
            <span className={`dashboard-status-badge ${item.status}`}>
              {item.status}
            </span>
            <h3 id={titleId} className="dashboard-uploads-viewer-title" title={item.fileName}>
              Viewing - {item.fileName}
            </h3>
          </div>

          <div className="dashboard-uploads-viewer-header-actions">
            {hasPlayableFile && onDownload && (
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => void onDownload(item)}
              >
                Download
              </button>
            )}
            <button
              ref={doneBtnRef}
              type="button"
              className="btn-primary btn-sm"
              onClick={onClose}
            >
              Done
            </button>
          </div>
        </div>

        <div className="dashboard-uploads-viewer-stage">
          {hasPlayableFile ? (
            <video
              src={item.downloadUrl}
              controls
              playsInline
              className="dashboard-uploads-viewer-video"
            />
          ) : (
            <div className="dashboard-exports-viewer-placeholder">
              {item.coverUrl && (
                <>
                  <img
                    src={item.coverUrl}
                    alt=""
                    aria-hidden="true"
                    className="dashboard-uploads-thumb-backdrop"
                  />
                  <img
                    src={item.coverUrl}
                    alt={item.fileName}
                    className="dashboard-exports-viewer-cover"
                  />
                </>
              )}
              <div className="dashboard-exports-viewer-notice">
                <strong>Rendered file playback unavailable</strong>
                <span>
                  Final rendered export playback and download are pending export pipeline storage wiring.
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="dashboard-uploads-viewer-meta">
          <span>Project: {item.projectName}</span>
          <span>Status: {item.status.toUpperCase()}</span>
          <span>Duration: {formatDuration(item.durationSec)}</span>
          <span>Size: {formatBytes(item.sizeBytes)}</span>
          <span>Created: {new Date(item.createdAt).toLocaleString()}</span>
        </div>
      </div>
    </div>
  );
};
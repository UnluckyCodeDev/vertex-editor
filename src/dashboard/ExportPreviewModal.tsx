import React, {
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import type { ExportItem } from './types';

import { loadMediaFile } from '../storage/opfs';
import { EXPORTS_OPFS_PROJECT_ID } from '../export/exportHistory';

export interface ExportPreviewModalProps {
  item: ExportItem | null;
  onClose: () => void;
  onDownload?: (item: ExportItem) => void | Promise<void>;
}

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) {
    return '—';
  }

  const units = ['B', 'KB', 'MB', 'GB'];

  let idx = 0;
  let value = bytes;

  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }

  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatDuration(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec) || sec < 0) {
    return '—';
  }

  const total = Math.floor(sec);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;

  if (hours > 0) {
    return [
      String(hours).padStart(2, '0'),
      String(minutes).padStart(2, '0'),
      String(seconds).padStart(2, '0'),
    ].join(':');
  }

  return [
    String(minutes).padStart(2, '0'),
    String(seconds).padStart(2, '0'),
  ].join(':');
}

export const ExportPreviewModal: React.FC<
  ExportPreviewModalProps
> = ({
  item,
  onClose,
  onDownload,
}) => {
  const titleId = useId();
  const doneBtnRef = useRef<HTMLButtonElement | null>(null);

  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) {
      setPlaybackUrl(null);
      setLoading(false);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;

    setPlaybackUrl(null);
    setLoading(true);
    setLoadError(null);

    doneBtnRef.current?.focus();

    loadMediaFile(EXPORTS_OPFS_PROJECT_ID, item.id)
      .then((file) => {
        if (cancelled) return;

        if (!file) {
          setLoadError(
            'This export is not stored in local preview storage. Exports created before persistent export storage was enabled must be exported again.'
          );
          return;
        }

        createdUrl = URL.createObjectURL(file);
        setPlaybackUrl(createdUrl);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(
            error instanceof Error
              ? error.message
              : 'Unable to load the saved export.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      cancelled = true;
      window.removeEventListener('keydown', handleKeyDown);

      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [item?.id, onClose]);

  if (!item) return null;

  const hasPlayableFile = Boolean(playbackUrl);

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
        onClick={(event) => event.stopPropagation()}
      >
        <div className="dashboard-uploads-viewer-header">
          <div className="dashboard-uploads-viewer-title-wrap">
            <span className={`dashboard-status-badge ${item.status}`}>
              {item.status}
            </span>

            <h3
              id={titleId}
              className="dashboard-uploads-viewer-title"
              title={item.fileName}
            >
              {item.fileName}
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
              src={playbackUrl ?? undefined}
              controls
              playsInline
              preload="metadata"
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
                {loading ? (
                  <>
                    <strong>Loading export...</strong>
                    <span>
                      Retrieving the rendered file from local storage.
                    </span>
                  </>
                ) : (
                  <>
                    <strong>Playback unavailable</strong>
                    <span>
                      {loadError ?? 'The rendered video could not be loaded.'}
                    </span>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="dashboard-uploads-viewer-meta">
          <span>Project: {item.projectName}</span>
          <span>Status: {item.status.toUpperCase()}</span>
          <span>Duration: {formatDuration(item.durationSec)}</span>
          <span>Size: {formatBytes(item.sizeBytes)}</span>

          {item.resolution && (
            <span>Resolution: {item.resolution}</span>
          )}

          {item.fps && (
            <span>Frame rate: {item.fps} FPS</span>
          )}

          <span>
            Created: {new Date(item.createdAt).toLocaleString()}
          </span>
        </div>
      </div>
    </div>
  );
};
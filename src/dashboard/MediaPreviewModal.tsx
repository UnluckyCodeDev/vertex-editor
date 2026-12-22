import React, { useEffect, useId, useRef, useState } from 'react';
import type { UploadItem } from './types';
import { useUploadObjectUrl } from './useUploadMediaUrls';

export interface MediaPreviewModalProps {
  item: UploadItem | null;
  onClose: () => void;
}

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

function formatDuration(sec?: number): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return null;
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const MediaPreviewModal: React.FC<MediaPreviewModalProps> = ({
  item,
  onClose,
}) => {
  const titleId = useId();
  const doneBtnRef = useRef<HTMLButtonElement | null>(null);
  const { url, loading, error } = useUploadObjectUrl(item);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null);

  useEffect(() => {
    if (!item) return;
    setZoom(1);
    setPan({ x: 0, y: 0 });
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

  const durationLabel = formatDuration(item.durationSec ?? item.asset.durationSec);
  const sourceLabel = item.isBulkUpload
  ? 'Bulk Uploads'
  : `Project: ${item.projectName}`;

  const handleZoomOut = () => {
    setZoom((prev) => {
      const next = Math.max(0.5, Number((prev - 0.25).toFixed(2)));
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleZoomIn = () => {
    setZoom((prev) => Math.min(4, Number((prev + 0.25).toFixed(2))));
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      originX: pan.x,
      originY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    setPan({
      x: dragStartRef.current.originX + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.originY + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    dragStartRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already released
    }
  };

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
            <span className="dashboard-media-badge">{item.asset.type}</span>
            <h3 id={titleId} className="dashboard-uploads-viewer-title" title={item.asset.name}>
              Viewing - {item.asset.name}
            </h3>
          </div>

          <div className="dashboard-uploads-viewer-header-actions">
            {item.asset.type === 'image' && (
              <div className="dashboard-uploads-zoom-controls" role="group" aria-label="Image zoom controls">
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={handleZoomOut}
                  aria-label="Zoom out"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    <line x1="8" y1="11" x2="14" y2="11" />
                  </svg>
                </button>
                <span className="dashboard-uploads-zoom-readout dashboard-mono">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={handleZoomIn}
                  aria-label="Zoom in"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    <line x1="11" y1="8" x2="11" y2="14" />
                    <line x1="8" y1="11" x2="14" y2="11" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={handleResetView}
                >
                  Fit
                </button>
              </div>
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
          {loading ? (
            <div className="dashboard-uploads-viewer-status">Loading media...</div>
          ) : error || !url ? (
            <div className="dashboard-uploads-viewer-status is-error">
              {error ?? 'Media preview unavailable.'}
            </div>
          ) : item.asset.type === 'image' ? (
            <div
              className={`dashboard-uploads-image-pan ${zoom > 1 ? 'is-zoomed' : ''}`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              <img
                src={url}
                alt={item.asset.name}
                className="dashboard-uploads-viewer-img"
                draggable={false}
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                }}
              />
            </div>
          ) : item.asset.type === 'video' ? (
            <video
              src={url}
              controls
              playsInline
              className="dashboard-uploads-viewer-video"
            />
          ) : (
            <div className="dashboard-uploads-viewer-audio-stage">
              <div className="dashboard-uploads-audio-icon-lg" aria-hidden="true">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 18V5l12-2v13" />
                  <circle cx="6" cy="18" r="3" />
                  <circle cx="18" cy="16" r="3" />
                </svg>
              </div>
              <div className="dashboard-uploads-viewer-audio-name">{item.asset.name}</div>
              <div className="dashboard-card-meta">
                {formatBytes(item.asset.size)}
                {durationLabel ? ` · ${durationLabel}` : ''}
              </div>
              <audio src={url} controls className="dashboard-uploads-viewer-audio" />
            </div>
          )}
        </div>

        <div className="dashboard-uploads-viewer-meta">
          <span>Type: {item.asset.type.toUpperCase()}</span>
          <span>Size: {formatBytes(item.asset.size)}</span>
          {durationLabel && <span>Duration: {durationLabel}</span>}
          <span>Added: {new Date(item.asset.addedAt).toLocaleString()}</span>
          <span>{sourceLabel}</span>
        </div>
      </div>
    </div>
  );
};
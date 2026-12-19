import React from 'react';

export interface BlockingOverlayProps {
  open: boolean;
  label?: string;
}

export const BlockingOverlay: React.FC<BlockingOverlayProps> = ({
  open,
  label = 'Processing...',
}) => {
  if (!open) return null;

  return (
    <div
      className="vertex-blocking-overlay"
      role="dialog"
      aria-modal="true"
      aria-busy="true"
      aria-label={label}
    >
      <div className="vertex-blocking-card">
        <span className="vertex-blocking-spinner" aria-hidden="true" />
        <span className="vertex-blocking-label">{label}</span>
      </div>
    </div>
  );
};
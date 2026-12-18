import React from 'react';

export interface VertexLogoProps {
  size?: number;
  withWordmark?: boolean;
  className?: string;
}

export const VertexLogo: React.FC<VertexLogoProps> = ({
  size = 32,
  withWordmark = false,
  className = '',
}) => {
  return (
    <span
      className={`vertex-logo ${className}`.trim()}
      aria-label={withWordmark ? undefined : 'VERTEX'}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: withWordmark ? 10 : 0,
        userSelect: 'none',
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect
          x="2"
          y="2"
          width="28"
          height="28"
          rx="7"
          fill="var(--bg-elevated, #181f2b)"
          stroke="var(--border-strong, #334155)"
          strokeWidth="1.5"
        />
        <path
          d="M8 9L16 24L24 9"
          stroke="var(--text-primary, #eef2f7)"
          strokeWidth="2.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M11.5 9L16 17.5L20.5 9"
          stroke="var(--accent, #18a5bd)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="24" r="1.8" fill="#18a5bd" />
      </svg>
      {withWordmark && (
        <span
          style={{
            fontSize: '1.05rem',
            fontWeight: 800,
            letterSpacing: '0.12em',
            color: 'var(--accent, #18a5bd)',
            lineHeight: 1,
          }}
        >
          VERTEX
        </span>
      )}
    </span>
  );
};
import React, { useMemo, useRef, useState } from 'react';
import type { TutorialChapter, TutorialGuide } from '../types';
import { TUTORIAL_GUIDES } from '../mockDashboardData';

export interface TutorialsTabProps {
  guides?: TutorialGuide[];
}

function parseTimestampSec(raw: string): number | null {
  const match = raw.trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const mins = Number(match[2]);
  const secs = Number(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(mins) || !Number.isFinite(secs)) return null;
  return hours * 3600 + mins * 60 + secs;
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function normalizeChapters(chapters?: TutorialGuide['chapters']): TutorialChapter[] {
  if (!chapters || chapters.length === 0) return [];
  return chapters.map((ch, idx) => {
    if (typeof ch !== 'string') {
      return {
        label: ch.label || `Chapter ${idx + 1}`,
        startSec: Math.max(0, Number.isFinite(ch.startSec) ? ch.startSec : 0),
      };
    }
    const parsed = parseTimestampSec(ch);
    return {
      label: ch,
      startSec: parsed ?? 0,
    };
  });
}

const TutorialGuideRow: React.FC<{ guide: TutorialGuide }> = ({ guide }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [mediaError, setMediaError] = useState(false);
  const [detectedDurationSec, setDetectedDurationSec] = useState<number | null>(null);
  const [activeChapterIdx, setActiveChapterIdx] = useState<number | null>(null);

  const chapters = useMemo(() => normalizeChapters(guide.chapters), [guide.chapters]);
  const effectiveDurationLabel =
    detectedDurationSec && detectedDurationSec > 0
      ? formatClock(detectedDurationSec)
      : guide.durationSec && guide.durationSec > 0
        ? formatClock(guide.durationSec)
        : guide.durationLabel;

  const seekToChapter = (chapter: TutorialChapter, idx: number) => {
    setActiveChapterIdx(idx);
    const el = videoRef.current;
    if (!el || mediaError) return;
    const maxSec =
      Number.isFinite(el.duration) && el.duration > 0
        ? Math.max(0, el.duration - 0.1)
        : chapter.startSec;
    const targetSec = Math.min(Math.max(0, chapter.startSec), maxSec);
    try {
      el.currentTime = targetSec;
      void el.play().catch(() => {
        // Autoplay may be blocked until user interaction
      });
    } catch {
      // Ignore seek errors before metadata loads
    }
  };

  return (
    <article className="dashboard-tutorial-row" role="listitem">
      <div className="dashboard-tutorial-node-col" aria-hidden="true">
        <span className="dashboard-tutorial-connector" />
        <span className="dashboard-tutorial-node" />
      </div>

      <div className="dashboard-tutorial-preview-wrap">
        <div className="dashboard-tutorial-preview">
          {guide.videoUrl && !mediaError ? (
            <video
              ref={videoRef}
              controls
              preload="metadata"
              poster={guide.thumbnailUrl}
              src={guide.videoUrl}
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) {
                  setDetectedDurationSec(dur);
                }
              }}
              onError={() => setMediaError(true)}
            />
          ) : (
            <div className="dashboard-tutorial-placeholder">
              <span className="dashboard-tutorial-play-btn" aria-hidden="true">
                <svg
                  width="26"
                  height="26"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polygon points="6 4 20 12 6 20 6 4" />
                </svg>
              </span>
              <span className="dashboard-tutorial-duration">
                {mediaError ? 'Video unavailable' : effectiveDurationLabel}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="dashboard-tutorial-content">
        <h4 className="dashboard-tutorial-title">{guide.title}</h4>
        <p className="dashboard-tutorial-desc">{guide.description}</p>

        {chapters.length > 0 && (
          <div className="dashboard-tutorial-chapters" role="group" aria-label={`Chapters for ${guide.title}`}>
            {chapters.map((ch, idx) => (
              <button
                key={`${guide.id}-ch-${idx}`}
                type="button"
                className={`dashboard-tutorial-chapter-btn ${activeChapterIdx === idx ? 'is-active' : ''}`}
                onClick={() => seekToChapter(ch, idx)}
              >
                {ch.label}
              </button>
            ))}
          </div>
        )}

        <div className="dashboard-tutorial-meta">
          Duration: {effectiveDurationLabel} &bull; Added &bull; {guide.addedAt ?? '11/06/2026'}
        </div>
      </div>
    </article>
  );
};

export const TutorialsTab: React.FC<TutorialsTabProps> = ({
  guides = TUTORIAL_GUIDES,
}) => {
  return (
    <div className="dashboard-tab dashboard-tutorials-tab">
      <section className="dashboard-home-section dashboard-tutorials-section">
        <div className="dashboard-section-header dashboard-home-section-header dashboard-tutorials-header">
          <div className="dashboard-home-section-title-wrap">
            <h3>Creator Tutorials</h3>
            <span className="dashboard-home-section-rule" aria-hidden="true" />
          </div>
          <span className="dashboard-tutorials-count">
            {guides.length} {guides.length === 1 ? 'guide' : 'guides'}
          </span>
        </div>

        {guides.length === 0 ? (
          <div className="dashboard-empty">
            No tutorial guides available yet.
          </div>
        ) : (
          <div className="dashboard-tutorials-timeline" role="list" aria-label="Creator tutorials timeline">
            {guides.map((guide) => (
              <TutorialGuideRow key={guide.id} guide={guide} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
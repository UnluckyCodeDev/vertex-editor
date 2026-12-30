import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { TutorialChapter, TutorialGuide } from '../types';
import type { TutorialManifestEntry } from '../tutorialsCatalog';

import { TUTORIAL_GUIDES } from '../mockDashboardData';

import {
  clearBuiltInTutorialManifestCache,
  fetchBuiltInTutorialManifest,
} from '../tutorialsCatalog';

export interface TutorialsTabProps {
  guides?: TutorialGuide[];
}

type CatalogStatus = 'loading' | 'loaded' | 'fallback';

function parseTimestampSec(raw: string): number | null {
  const match = raw.trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})/);

  if (!match) return null;

  const hours = match[1] ? Number(match[1]) : 0;
  const mins = Number(match[2]);
  const secs = Number(match[3]);

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(mins) ||
    !Number.isFinite(secs)
  ) {
    return null;
  }

  return hours * 3600 + mins * 60 + secs;
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';

  const total = Math.floor(sec);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;

  return hours > 0
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function normalizeChapters(
  chapters?: TutorialGuide['chapters']
): TutorialChapter[] {
  if (!chapters || chapters.length === 0) return [];

  return chapters.map((chapter, index) => {
    if (typeof chapter !== 'string') {
      return {
        label: chapter.label || `Chapter ${index + 1}`,
        startSec: Math.max(
          0,
          Number.isFinite(chapter.startSec)
            ? chapter.startSec
            : 0
        ),
      };
    }

    return {
      label: chapter,
      startSec: parseTimestampSec(chapter) ?? 0,
    };
  });
}

function mapManifestToGuides(
  entries: TutorialManifestEntry[]
): TutorialGuide[] {
  return entries.map((entry) => ({
    id: entry.id,
    title: entry.title,
    description: entry.description,
    category: entry.category,
    durationSec: entry.durationSec,
    durationLabel:
      entry.durationSec > 0
        ? formatClock(entry.durationSec)
        : 'Duration pending',
    videoUrl: entry.videoUrl,
    thumbnailUrl: entry.thumbnailUrl,
    addedAt: entry.addedAt,
    chapters: entry.chapters?.map((chapter) => ({
      label: chapter.title,
      startSec: chapter.timestampSec,
    })),
  }));
}

const TutorialGuideRow: React.FC<{
  guide: TutorialGuide;
}> = ({ guide }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [mediaError, setMediaError] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [detectedDurationSec, setDetectedDurationSec] =
    useState<number | null>(null);

  const [activeChapterIdx, setActiveChapterIdx] =
    useState<number | null>(null);

  const chapters = useMemo(
    () => normalizeChapters(guide.chapters),
    [guide.chapters]
  );

  useEffect(() => {
    setMediaError(false);
    setShowControls(false);
    setDetectedDurationSec(null);
    setActiveChapterIdx(null);
  }, [guide.videoUrl]);

  const effectiveDurationLabel =
    detectedDurationSec !== null && detectedDurationSec > 0
      ? formatClock(detectedDurationSec)
      : guide.durationSec && guide.durationSec > 0
        ? formatClock(guide.durationSec)
        : guide.durationLabel;

  const seekToChapter = (
    chapter: TutorialChapter,
    index: number
  ) => {
    setActiveChapterIdx(index);
    setShowControls(true);

    const video = videoRef.current;

    if (!video || mediaError) return;

    const seekAndPlay = () => {
      const maxSec =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.max(0, video.duration - 0.1)
          : chapter.startSec;

      const targetSec = Math.min(
        Math.max(0, chapter.startSec),
        maxSec
      );

      if (Math.abs(video.currentTime - targetSec) < 0.02) {
        void video.play().catch(() => { });
        return;
      }

      video.addEventListener(
        'seeked',
        () => {
          void video.play().catch(() => { });
        },
        { once: true }
      );

      video.currentTime = targetSec;
    };

    if (video.readyState >= 1) {
      seekAndPlay();
    } else {
      video.addEventListener(
        'loadedmetadata',
        seekAndPlay,
        { once: true }
      );
    }
  };

  const handleStartPlayback = () => {
    const video = videoRef.current;

    if (!video || mediaError) return;

    setShowControls(true);

    void video.play().catch(() => {
      // Native controls remain available if automatic playback is blocked.
    });
  };

  return (
    <article
      className="dashboard-tutorial-row"
      role="listitem"
    >
      <div
        className="dashboard-tutorial-node-col"
        aria-hidden="true"
      >
        <span className="dashboard-tutorial-connector" />
        <span className="dashboard-tutorial-node" />
      </div>

      <div className="dashboard-tutorial-preview-wrap">
        <div className="dashboard-tutorial-preview">
          {guide.videoUrl && !mediaError ? (
            <div className="dashboard-tutorial-player">
              <video
                key={guide.videoUrl}
                ref={videoRef}
                controls={showControls}
                playsInline
                preload="metadata"
                poster={guide.thumbnailUrl}
                src={guide.videoUrl}
                onLoadedMetadata={(event) => {
                  const duration = event.currentTarget.duration;

                  if (
                    Number.isFinite(duration) &&
                    duration > 0
                  ) {
                    setDetectedDurationSec(duration);
                  }
                }}
                onError={() => setMediaError(true)}
              />

              {!showControls && (
                <div className="dashboard-tutorial-player-overlay">
                  <button
                    type="button"
                    className="dashboard-tutorial-play-btn"
                    onClick={handleStartPlayback}
                    aria-label={`Play ${guide.title}`}
                  >
                    <svg
                      width="26"
                      height="26"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polygon points="6 4 20 12 6 20 6 4" />
                    </svg>
                  </button>

                  <span className="dashboard-tutorial-duration">
                    {effectiveDurationLabel}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="dashboard-tutorial-placeholder">
              {guide.thumbnailUrl && (
                <img
                  src={guide.thumbnailUrl}
                  alt=""
                  className="dashboard-tutorial-fallback-image"
                />
              )}

              <span className="dashboard-tutorial-duration">
                {mediaError
                  ? 'Video unavailable'
                  : effectiveDurationLabel}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="dashboard-tutorial-content">
        <h4 className="dashboard-tutorial-title">
          {guide.title}
        </h4>

        <p className="dashboard-tutorial-desc">
          {guide.description}
        </p>

        {chapters.length > 0 && (
          <div
            className="dashboard-tutorial-chapters"
            role="group"
            aria-label={`Chapters for ${guide.title}`}
          >
            {chapters.map((chapter, index) => (
              <button
                key={`${guide.id}-ch-${index}`}
                type="button"
                className={`dashboard-tutorial-chapter-btn ${activeChapterIdx === index ? 'is-active' : ''
                  }`}
                onClick={() => seekToChapter(chapter, index)}
              >
                {chapter.label}
              </button>
            ))}
          </div>
        )}

        <div className="dashboard-tutorial-meta">
          {guide.category ? `${guide.category} · ` : ''}
          Duration: {effectiveDurationLabel}
          {' · Added · '}
          {guide.addedAt ?? 'Date unavailable'}
        </div>
      </div>
    </article>
  );
};

export const TutorialsTab: React.FC<TutorialsTabProps> = ({
  guides,
}) => {
  const [manifestGuides, setManifestGuides] =
    useState<TutorialGuide[] | null>(null);

  const [catalogStatus, setCatalogStatus] =
    useState<CatalogStatus>('loading');

  const [isRefreshing, setIsRefreshing] = useState(false);

  const isMountedRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadTutorials = useCallback(async (forceRefresh: boolean) => {
    setCatalogStatus('loading');

    if (forceRefresh) {
      clearBuiltInTutorialManifestCache();
    }

    const manifest = await fetchBuiltInTutorialManifest({
      forceRefresh,
    });

    if (!isMountedRef.current) return;

    if (manifest && manifest.tutorials.length > 0) {
      setManifestGuides(
        mapManifestToGuides(manifest.tutorials)
      );

      setCatalogStatus('loaded');
    } else {
      setManifestGuides(TUTORIAL_GUIDES);
      setCatalogStatus('fallback');
    }
  }, []);

  useEffect(() => {
    if (guides !== undefined) {
      setCatalogStatus('loaded');
      return;
    }

    void loadTutorials(false);
  }, [guides, loadTutorials]);

  const handleRefresh = async () => {
    if (isRefreshing || guides !== undefined) return;

    setIsRefreshing(true);

    try {
      await loadTutorials(true);
    } finally {
      if (isMountedRef.current) {
        setIsRefreshing(false);
      }
    }
  };

  const displayedGuides =
    guides ?? manifestGuides ?? [];

  const isLoading =
    guides === undefined &&
    catalogStatus === 'loading' &&
    manifestGuides === null;

  const showingFallback =
    guides === undefined &&
    catalogStatus === 'fallback';

  return (
    <div className="dashboard-tab dashboard-tutorials-tab">
      <section className="dashboard-home-section dashboard-tutorials-section">
        <div className="dashboard-section-header dashboard-home-section-header dashboard-tutorials-header">
          <div className="dashboard-home-section-title-wrap">
            <h3>Creator Tutorials</h3>
            <span
              className="dashboard-home-section-rule"
              aria-hidden="true"
            />
          </div>

          <div className="dashboard-tutorials-header-actions">
            <span className="dashboard-tutorials-count">
              {isLoading
                ? 'Loading tutorials...'
                : `${displayedGuides.length} ${displayedGuides.length === 1
                  ? 'guide'
                  : 'guides'
                }`}
            </span>

            {guides === undefined && (
              <button
                type="button"
                className="btn-secondary btn-sm dashboard-tutorials-refresh-btn"
                disabled={isRefreshing || isLoading}
                onClick={() => void handleRefresh()}
                title="Refresh local tutorial manifest"
                aria-label="Refresh tutorials"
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
                  className={isRefreshing ? 'is-spinning' : ''}
                  aria-hidden="true"
                >
                  <path d="M20 7v5h-5" />
                  <path d="M4 17v-5h5" />
                  <path d="M5.64 9A7 7 0 0 1 18.36 6L20 12" />
                  <path d="M18.36 15A7 7 0 0 1 5.64 18L4 12" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {showingFallback && (
          <div
            className="dashboard-tutorials-notice"
            role="status"
          >
            The local tutorial manifest could not be loaded.
            Showing the built-in fallback guides instead.
          </div>
        )}

        {isLoading ? (
          <div
            className="dashboard-tutorials-loading"
            role="status"
            aria-live="polite"
          >
            <span className="dashboard-tutorials-spinner" />
            Loading local tutorials...
          </div>
        ) : displayedGuides.length === 0 ? (
          <div className="dashboard-empty">
            No tutorial guides available yet.
          </div>
        ) : (
          <div
            className="dashboard-tutorials-timeline"
            role="list"
            aria-label="Creator tutorials timeline"
          >
            {displayedGuides.map((guide) => (
              <TutorialGuideRow
                key={guide.id}
                guide={guide}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
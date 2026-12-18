import React from 'react';
import type { TutorialGuide } from '../types';
import { TUTORIAL_GUIDES } from '../mockDashboardData';

export interface TutorialsTabProps {
  guides?: TutorialGuide[];
}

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
              <article key={guide.id} className="dashboard-tutorial-row" role="listitem">
                <div className="dashboard-tutorial-node-col" aria-hidden="true">
                  <span className="dashboard-tutorial-connector" />
                  <span className="dashboard-tutorial-node" />
                </div>

                <div className="dashboard-tutorial-preview-wrap">
                  <div className="dashboard-tutorial-preview">
                    {guide.videoUrl ? (
                      <video
                        controls
                        preload="metadata"
                        poster={guide.thumbnailUrl}
                        src={guide.videoUrl}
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
                          {guide.durationLabel}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="dashboard-tutorial-content">
                  <h4 className="dashboard-tutorial-title">{guide.title}</h4>
                  <p className="dashboard-tutorial-desc">{guide.description}</p>
                  {guide.chapters && guide.chapters.length > 0 && (
                    <div className="dashboard-tutorial-chapters">
                      Chapters: {guide.chapters.join(' · ')}
                    </div>
                  )}
                  <div className="dashboard-tutorial-meta">
                    Added &bull; {guide.addedAt ?? '11/06/2026'}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
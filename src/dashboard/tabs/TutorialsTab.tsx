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
    <div className="dashboard-tab">
      <div className="dashboard-tab-header">
        <h2>Creator Tutorials</h2>
        <span className="dashboard-card-meta">{guides.length} guides</span>
      </div>

      <div className="dashboard-card-grid">
        {guides.map((guide) => (
          <article key={guide.id} className="dashboard-card">
            <div className="dashboard-video-frame">
              {guide.videoUrl ? (
                <video
                  controls
                  preload="metadata"
                  poster={guide.thumbnailUrl}
                  src={guide.videoUrl}
                />
              ) : (
                <div className="dashboard-placeholder-preview">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <polygon points="6 4 20 12 6 20 6 4" />
                  </svg>
                  <span>Video preview placeholder</span>
                  <span>{guide.durationLabel}</span>
                </div>
              )}
            </div>
            <div className="dashboard-card-body">
              <h4 className="dashboard-card-title" title={guide.title}>
                {guide.title}
              </h4>
              <div className="dashboard-card-meta">{guide.description}</div>
              {guide.chapters && guide.chapters.length > 0 && (
                <div className="dashboard-card-meta">
                  Chapters: {guide.chapters.join(' · ')}
                </div>
              )}
              <div className="dashboard-card-actions">
                <span className="dashboard-media-badge">{guide.durationLabel}</span>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
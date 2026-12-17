import React, { useState } from 'react';
import type { DashboardTabId, ProjectPresetKind } from './types';
import { PRESET_OPTIONS } from './mockDashboardData';

export interface DashboardActionsDockProps {
  activeTab: DashboardTabId;
  onChangeTab: (tab: DashboardTabId) => void;
  onCreatePreset: (preset: ProjectPresetKind) => void;
}

const NAV_ITEMS: Array<{ id: DashboardTabId; label: string; icon: React.ReactNode }> = [
  {
    id: 'home',
    label: 'Home',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        <polyline points="9 22 9 12 15 12 15 22" />
      </svg>
    ),
  },
  {
    id: 'tutorials',
    label: 'Tutorials',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
    ),
  },
  {
    id: 'templates',
    label: 'Templates',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="3" y="3" width="7" height="7" />
        <rect x="14" y="3" width="7" height="7" />
        <rect x="14" y="14" width="7" height="7" />
        <rect x="3" y="14" width="7" height="7" />
      </svg>
    ),
  },
  {
    id: 'projects',
    label: 'Projects',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
      </svg>
    ),
  },
  {
    id: 'uploads',
    label: 'Uploads',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="17 8 12 3 7 8" />
        <line x1="12" y1="3" x2="12" y2="15" />
      </svg>
    ),
  },
  {
    id: 'exports',
    label: 'Exports',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="2" y="2" width="20" height="20" rx="2.18" />
        <line x1="7" y1="2" x2="7" y2="22" />
        <line x1="17" y1="2" x2="17" y2="22" />
        <line x1="2" y1="12" x2="22" y2="12" />
      </svg>
    ),
  },
];

export const DashboardActionsDock: React.FC<DashboardActionsDockProps> = ({
  activeTab,
  onChangeTab,
  onCreatePreset,
}) => {
  const [createMenuOpen, setCreateMenuOpen] = useState(false);

  const handleMainCreate = () => {
    setCreateMenuOpen(false);
    onCreatePreset('video');
  };

  const handlePreset = (preset: ProjectPresetKind) => {
    setCreateMenuOpen(false);
    onCreatePreset(preset);
  };

  return (
    <aside className="dashboard-actions-dock" aria-label="Dashboard actions and sections">
      <div className="dashboard-create-split">
        <button
          type="button"
          className="btn-primary dashboard-create-main"
          onClick={handleMainCreate}
          title="Create a new standard video project"
        >
          Create
        </button>
        <button
          type="button"
          className="btn-primary dashboard-create-chevron"
          aria-label="Choose project preset"
          aria-expanded={createMenuOpen}
          onClick={() => setCreateMenuOpen((v) => !v)}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

        {createMenuOpen && (
          <div className="dashboard-preset-menu" role="menu">
            {PRESET_OPTIONS.map((option) => (
              <button
                key={option.kind}
                type="button"
                role="menuitem"
                className="dashboard-preset-item"
                onClick={() => handlePreset(option.kind)}
              >
                <span className="dashboard-preset-label">{option.label}</span>
                <span className="dashboard-preset-desc">{option.description}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <nav className="dashboard-nav" aria-label="Dashboard tabs">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`dashboard-nav-item ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => onChangeTab(item.id)}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </nav>
    </aside>
  );
};
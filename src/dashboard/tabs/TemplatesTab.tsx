import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TemplateItem } from '../types';
import {
  BUILTIN_TEMPLATES,
  COMMUNITY_TEMPLATES_MANIFEST_URL,
  TEMPLATE_CATEGORIES,
} from '../mockDashboardData';
import {
  fetchCommunityManifest,
  fetchCommunityTemplateFile,
  mapManifestToTemplateItems,
} from '../communityTemplates';
import { TemplatesPagination } from './TemplatesPagination';
import { BlockingOverlay } from '../../components/BlockingOverlay';

const PAGE_SIZE = 40;
//const MAX_LOCAL_VPROJ_BYTES = 50 * 1024 * 1024;
const REFRESH_COOLDOWN_MS = 5000;

export interface TemplatesTabProps {
  templates?: TemplateItem[];
  onImportTemplateFile?: (file: File) => Promise<void>;
  onUseTemplate?: (template: TemplateItem) => void;
  onRefreshCommunity?: () => Promise<void>;
}

type SortOrder = 'az' | 'za';
type ViewMode = 'grid' | 'list';
type SourceFilter = 'all' | 'builtin' | 'community';
type CommunityStatus = 'idle' | 'loading' | 'loaded' | 'offline' | 'error';

function formatSourceLabel(source: TemplateItem['source']): string {
  return source === 'builtin' ? 'Built-in' : 'Community';
}

export const TemplatesTab: React.FC<TemplatesTabProps> = ({
  templates,
  onImportTemplateFile,
  onUseTemplate,
  onRefreshCommunity,
}) => {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('az');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [page, setPage] = useState<number>(1);

  const [communityTemplates, setCommunityTemplates] = useState<TemplateItem[]>([]);
  const [communityStatus, setCommunityStatus] = useState<CommunityStatus>('idle');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshCooldown, setRefreshCooldown] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const cooldownTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (cooldownTimerRef.current !== null) {
        window.clearTimeout(cooldownTimerRef.current);
      }
    };
  }, []);

  const loadCommunityManifest = useCallback(async (forceRefresh: boolean) => {
    setCommunityStatus('loading');
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const manifest = await fetchCommunityManifest(COMMUNITY_TEMPLATES_MANIFEST_URL, {
      forceRefresh,
    });
    if (!isMountedRef.current) return;

    if (manifest) {
      setCommunityTemplates(
        mapManifestToTemplateItems(manifest, COMMUNITY_TEMPLATES_MANIFEST_URL)
      );
      setCommunityStatus('loaded');
    } else {
      setCommunityTemplates([]);
      setCommunityStatus(isOffline ? 'offline' : 'error');
    }
  }, []);

  useEffect(() => {
    void loadCommunityManifest(false);
  }, [loadCommunityManifest]);

  const handleRefreshCommunity = async () => {
    if (isRefreshing || refreshCooldown) return;
    setIsRefreshing(true);
    setRefreshCooldown(true);
    setStatusMessage(null);

    try {
      await loadCommunityManifest(true);
      await onRefreshCommunity?.();
    } finally {
      if (isMountedRef.current) {
        setIsRefreshing(false);
        if (cooldownTimerRef.current !== null) {
          window.clearTimeout(cooldownTimerRef.current);
        }
        cooldownTimerRef.current = window.setTimeout(() => {
          if (isMountedRef.current) {
            setRefreshCooldown(false);
          }
        }, REFRESH_COOLDOWN_MS);
      }
    }
  };

  const allTemplates = useMemo<TemplateItem[]>(() => {
    const base = templates && templates.length > 0 ? templates : BUILTIN_TEMPLATES;
    return [...base, ...communityTemplates];
  }, [templates, communityTemplates]);

  const categories = useMemo<string[]>(() => {
    const seen = new Set<string>(TEMPLATE_CATEGORIES);
    for (const tpl of allTemplates) {
      if (tpl.category && tpl.category.trim()) {
        seen.add(tpl.category.trim());
      }
    }
    return Array.from(seen);
  }, [allTemplates]);

  const filteredTemplates = useMemo<TemplateItem[]>(() => {
    const q = query.trim().toLowerCase();

    const matched = allTemplates.filter((tpl) => {
      if (sourceFilter === 'builtin' && tpl.source !== 'builtin') return false;
      if (sourceFilter === 'community' && tpl.source === 'builtin') return false;
      if (selectedCategory !== 'All' && tpl.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        tpl.title.toLowerCase().includes(q) ||
        tpl.category.toLowerCase().includes(q) ||
        (tpl.author ?? '').toLowerCase().includes(q) ||
        (tpl.description ?? '').toLowerCase().includes(q)
      );
    });

    return [...matched].sort((a, b) => {
      const cmp = a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
      return sortOrder === 'az' ? cmp : -cmp;
    });
  }, [allTemplates, query, selectedCategory, sourceFilter, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(filteredTemplates.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedTemplates = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredTemplates.slice(start, start + PAGE_SIZE);
  }, [filteredTemplates, safePage]);

  const resetPage = () => setPage(1);

  const handleSelectCategory = (category: string) => {
    setSelectedCategory(category);
    if (category === 'Community' && sourceFilter === 'builtin') {
      setSourceFilter('all');
    }
    resetPage();
  };

  const handleUseTemplate = async (tpl: TemplateItem) => {
    setStatusMessage(null);
    const isCommunity = tpl.source === 'community' || tpl.source === 'online';

    if (isCommunity) {
      if (!onImportTemplateFile) {
        setStatusMessage('Template instantiation is not wired yet in this build.');
        onUseTemplate?.(tpl);
        return;
      }
      setActiveTemplateId(tpl.id);
      try {
        const bundle = await fetchCommunityTemplateFile(tpl);
        await onImportTemplateFile(bundle);
      } catch (err) {
        setStatusMessage(
          err instanceof Error ? err.message : 'Unable to download community template.'
        );
      } finally {
        setActiveTemplateId(null);
      }
      return;
    }

    // const resolveBuiltinUrl = (importUrl: string): string => {
    //   if (/^https?:\/\//i.test(importUrl)) return importUrl;
    //   const base =
    //     typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
    //       ? import.meta.env.BASE_URL
    //       : '/';
    //   const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    //   return `${normalizedBase}${importUrl.replace(/^\/+/, '')}`;
    // };

    if (tpl.importUrl && onImportTemplateFile) {
      setActiveTemplateId(tpl.id);
      try {
        const res = await fetch(tpl.importUrl);
        if (!res.ok) {
          throw new Error(`Unable to load built-in template (${res.status}) from ${tpl.importUrl}.`);
        }
        const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
        if (contentType.includes('text/html')) {
          throw new Error(`Expected .vproj bundle at ${tpl.importUrl}, got HTML instead.`);
        }
        const blob = await res.blob();
        if (blob.size < 22) {
          throw new Error(`Built-in template bundle is empty or invalid (${blob.size} bytes).`);
        }
        const fileName = tpl.importUrl.split('/').pop() || `${tpl.id}.vproj`;
        const file = new File([blob], fileName, { type: 'application/zip' });
        await onImportTemplateFile(file);
      } catch (err) {
        setStatusMessage(
          err instanceof Error ? err.message : 'Failed to load built-in template.'
        );
      } finally {
        setActiveTemplateId(null);
      }
      return;
    }

    if (onUseTemplate) {
      onUseTemplate(tpl);
    } else {
      setStatusMessage('Template instantiation is not wired yet in this build.');
    }
  };

  return (
    <div className="dashboard-tab dashboard-templates-tab">
      <section className="dashboard-home-section dashboard-templates-section">
        <div className="dashboard-section-header dashboard-home-section-header dashboard-templates-header">
          <div className="dashboard-home-section-title-wrap">
            <h3>Templates</h3>
            <span className="dashboard-home-section-rule" aria-hidden="true" />
          </div>
          <span className="dashboard-templates-count">
            {filteredTemplates.length} {filteredTemplates.length === 1 ? 'template' : 'templates'}
          </span>
        </div>

        <div className="dashboard-templates-toolbar">
          <div className="dashboard-templates-toolbar-top">
            <div className="dashboard-templates-search-wrap" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                className="btn-secondary btn-sm dashboard-templates-refresh-btn"
                disabled={isRefreshing || refreshCooldown}
                onClick={() => void handleRefreshCommunity()}
                title={
                  isRefreshing
                    ? 'Refreshing templates...'
                    : refreshCooldown
                      ? 'Please wait before refreshing again'
                      : 'Refresh community templates'
                }
                aria-label="Refresh community templates"
                style={{ flex: '0 0 auto', height: '36px', width: '36px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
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
                  aria-hidden="true"
                >
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <polyline points="21 3 21 9 15 9" />
                </svg>
              </button>
              <input
                type="search"
                className="dashboard-templates-search"
                placeholder="Search templates by title, category, author, or description..."
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  resetPage();
                }}
                aria-label="Search templates"
              />
            </div>

            <div className="dashboard-templates-controls">
              <div className="dashboard-templates-source-group" role="group" aria-label="Template source">
                {(
                  [
                    ['all', 'All Sources'],
                    ['builtin', 'Built-in'],
                    ['community', 'Community'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`dashboard-filter-pill dashboard-templates-source-pill ${sourceFilter === value ? 'active' : ''}`}
                    onClick={() => {
                      setSourceFilter(value);
                      resetPage();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="btn-secondary btn-sm dashboard-templates-sort-btn"
                onClick={() => {
                  setSortOrder((prev) => (prev === 'az' ? 'za' : 'az'));
                  resetPage();
                }}
                aria-label={`Sort templates ${sortOrder === 'az' ? 'Z to A' : 'A to Z'}`}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h12" />
                  <path d="M3 12h9" />
                  <path d="M3 18h6" />
                  <path d="m17 16 3 3 3-3" />
                  <path d="M20 8v11" />
                </svg>
                {sortOrder === 'az' ? 'A-Z' : 'Z-A'}
              </button>

              <div className="dashboard-templates-view-toggle" role="group" aria-label="View mode">
                <button
                  type="button"
                  className={`dashboard-templates-view-btn ${viewMode === 'grid' ? 'active' : ''}`}
                  aria-pressed={viewMode === 'grid'}
                  aria-label="Grid view"
                  onClick={() => {
                    setViewMode('grid');
                    resetPage();
                  }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="7" height="7" />
                    <rect x="14" y="3" width="7" height="7" />
                    <rect x="14" y="14" width="7" height="7" />
                    <rect x="3" y="14" width="7" height="7" />
                  </svg>
                </button>
                <button
                  type="button"
                  className={`dashboard-templates-view-btn ${viewMode === 'list' ? 'active' : ''}`}
                  aria-pressed={viewMode === 'list'}
                  aria-label="List view"
                  onClick={() => {
                    setViewMode('list');
                    resetPage();
                  }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="8" y1="6" x2="21" y2="6" />
                    <line x1="8" y1="12" x2="21" y2="12" />
                    <line x1="8" y1="18" x2="21" y2="18" />
                    <circle cx="4" cy="6" r="1" />
                    <circle cx="4" cy="12" r="1" />
                    <circle cx="4" cy="18" r="1" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          <div className="dashboard-templates-category-row" role="tablist" aria-label="Template categories">
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                role="tab"
                aria-selected={selectedCategory === category}
                className={`dashboard-templates-category-pill ${selectedCategory === category ? 'active' : ''
                  }`}
                onClick={() => handleSelectCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>
        </div>

        <div className="dashboard-templates-community-bar">
          <div className="dashboard-templates-community-status">
            {communityStatus === 'loading' && (
              <span>Fetching community template manifest...</span>
            )}
            {communityStatus === 'loaded' && (
              <span>
                Community manifest loaded ({communityTemplates.length} templates from external repository).
              </span>
            )}
            {communityStatus === 'offline' && (
              <span>
                Offline: showing built-in VERTEX templates. Community manifest is unavailable.
              </span>
            )}
            {communityStatus === 'error' && (
              <span>
                Community manifest unreachable; showing built-in VERTEX templates.
              </span>
            )}
            {communityStatus === 'idle' && (
              <span>Built-in VERTEX templates ready.</span>
            )}
          </div>
          <div className="dashboard-templates-security-note">
            Community templates come from an external manifest repository and are untrusted .vproj bundles.
            VERTEX checks extension and size and only parses JSON + OPFS media (no code execution).
          </div>
        </div>

        {statusMessage && (
          <div className="dashboard-note" role="status">
            {statusMessage}
          </div>
        )}

        {pagedTemplates.length === 0 ? (
          <div className="dashboard-empty">
            No templates match the current search, category, or source filter.
          </div>
        ) : viewMode === 'grid' ? (
          <div className="dashboard-templates-grid">
            {pagedTemplates.map((tpl) => {
              const isBusy = activeTemplateId === tpl.id;
              const authorLabel = tpl.author?.trim() || 'VERTEX Community';
              return (
                <article key={tpl.id} className="dashboard-card dashboard-templates-card">
                  <div className="dashboard-templates-thumb">
                    {tpl.previewUrl ? (
                      <img
                        src={tpl.previewUrl}
                        alt={tpl.title}
                        className="dashboard-templates-thumb-img"
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : (
                      <div className="dashboard-templates-thumb-placeholder">
                        <span className="dashboard-templates-thumb-ratio">
                          {tpl.aspectRatio ?? '16:9'}
                        </span>
                      </div>
                    )}
                    <span
                      className={`dashboard-templates-source-badge ${tpl.source === 'builtin' ? 'is-builtin' : 'is-community'
                        }`}
                    >
                      {formatSourceLabel(tpl.source)}
                    </span>
                  </div>

                  <div className="dashboard-card-body dashboard-templates-card-body">
                    <div className="dashboard-templates-card-top">
                      <h4 className="dashboard-card-title" title={tpl.title}>
                        {tpl.title}
                      </h4>
                    </div>
                    <div className="dashboard-templates-card-meta">
                      <span>{tpl.category}</span>
                      {tpl.durationLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="dashboard-mono">{tpl.durationLabel}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{authorLabel}</span>
                    </div>
                    {tpl.description && (
                      <p className="dashboard-templates-desc">{tpl.description}</p>
                    )}
                    <div className="dashboard-card-actions">
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        disabled={isBusy}
                        onClick={() => void handleUseTemplate(tpl)}
                      >
                        {isBusy ? 'Loading...' : 'Use Template'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="dashboard-templates-list" role="list">
            {pagedTemplates.map((tpl) => {
              const isBusy = activeTemplateId === tpl.id;
              const authorLabel = tpl.author?.trim() || 'VERTEX Community';
              return (
                <article key={tpl.id} className="dashboard-templates-row" role="listitem">
                  <div className="dashboard-templates-row-thumb">
                    {tpl.previewUrl ? (
                      <img
                        src={tpl.previewUrl}
                        alt={tpl.title}
                        className="dashboard-templates-thumb-img"
                        loading="lazy"
                      />
                    ) : (
                      <span className="dashboard-templates-thumb-ratio">
                        {tpl.aspectRatio ?? '16:9'}
                      </span>
                    )}
                  </div>

                  <div className="dashboard-templates-row-main">
                    <div className="dashboard-templates-row-title-line">
                      <h4 className="dashboard-card-title">{tpl.title}</h4>
                      <span
                        className={`dashboard-templates-source-badge ${tpl.source === 'builtin' ? 'is-builtin' : 'is-community'
                          }`}
                      >
                        {formatSourceLabel(tpl.source)}
                      </span>
                    </div>
                    {tpl.description && (
                      <p className="dashboard-templates-desc">{tpl.description}</p>
                    )}
                    <div className="dashboard-templates-card-meta">
                      <span>{authorLabel}</span>
                    </div>
                  </div>

                  <div className="dashboard-templates-row-meta">
                    <span className="dashboard-media-badge">{tpl.category}</span>
                    {tpl.durationLabel && (
                      <span className="dashboard-templates-duration dashboard-mono">
                        {tpl.durationLabel}
                      </span>
                    )}
                  </div>

                  <div className="dashboard-templates-row-action">
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      disabled={isBusy}
                      onClick={() => void handleUseTemplate(tpl)}
                    >
                      {isBusy ? 'Loading...' : 'Use Template'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <TemplatesPagination
          page={safePage}
          totalPages={totalPages}
          totalItems={filteredTemplates.length}
          pageSize={PAGE_SIZE}
          onPageChange={(nextPage) => setPage(nextPage)}
        />
      </section>
      <BlockingOverlay open={activeTemplateId !== null} label="Importing template..." />
    </div>
  );
};
import React, { useMemo, useRef, useState } from 'react';
import type { TemplateItem } from '../types';
import { BUILTIN_TEMPLATES, ONLINE_TEMPLATE_PLACEHOLDERS } from '../mockDashboardData';

export interface TemplatesTabProps {
  templates?: TemplateItem[];
  onImportTemplateFile?: (file: File) => Promise<void>;
  onUseTemplate?: (template: TemplateItem) => void;
}

export const TemplatesTab: React.FC<TemplatesTabProps> = ({
  templates = [...BUILTIN_TEMPLATES, ...ONLINE_TEMPLATE_PLACEHOLDERS],
  onImportTemplateFile,
  onUseTemplate,
}) => {
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'builtin' | 'online'>('all');
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((tpl) => {
      if (sourceFilter !== 'all' && tpl.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        tpl.title.toLowerCase().includes(q) ||
        tpl.category.toLowerCase().includes(q) ||
        (tpl.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [templates, query, sourceFilter]);

  const handleTemplateFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onImportTemplateFile) return;
    setBusy(true);
    try {
      await onImportTemplateFile(file);
    } catch {
      // Caller may surface errors
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  return (
    <div className="dashboard-tab">
      <div className="dashboard-tab-header">
        <h2>Templates</h2>
        <span className="dashboard-card-meta">
          Built-in templates + online .vproj browser placeholder
        </span>
      </div>

      <div className="dashboard-toolbar-row">
        <div className="dashboard-filter-pills">
          {(['all', 'builtin', 'online'] as const).map((src) => (
            <button
              key={src}
              type="button"
              className={`dashboard-filter-pill ${sourceFilter === src ? 'active' : ''}`}
              onClick={() => setSourceFilter(src)}
            >
              {src === 'all' ? 'All' : src === 'builtin' ? 'Built-in' : 'Online .vproj'}
            </button>
          ))}
        </div>
        <input
          type="text"
          placeholder="Search templates..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search templates"
        />
        {onImportTemplateFile && (
          <>
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              {busy ? 'Importing...' : 'Import Template (.vproj)'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".vproj,application/zip"
              hidden
              onChange={handleTemplateFile}
            />
          </>
        )}
      </div>

      <div className="dashboard-note">
        Online .vproj template browsing is a placeholder for Phase 4. Built-in templates are local
        starter cards; the online section demonstrates where remote .vproj bundles will be listed.
      </div>

      {filtered.length === 0 ? (
        <div className="dashboard-empty">No templates match the current filter.</div>
      ) : (
        <div className="dashboard-card-grid">
          {filtered.map((tpl) => (
            <article key={tpl.id} className="dashboard-card">
              <div className="dashboard-card-thumb">
                {tpl.source === 'online' ? 'ONLINE .VPROJ' : 'BUILT-IN'} · {tpl.aspectRatio ?? '16:9'}
              </div>
              <div className="dashboard-card-body">
                <h4 className="dashboard-card-title" title={tpl.title}>
                  {tpl.title}
                </h4>
                <div className="dashboard-card-meta">
                  {tpl.category}
                  {tpl.durationLabel ? ` · ${tpl.durationLabel}` : ''}
                  {tpl.author ? ` · ${tpl.author}` : ''}
                </div>
                {tpl.description && (
                  <div className="dashboard-card-meta">{tpl.description}</div>
                )}
                <div className="dashboard-card-actions">
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={() => onUseTemplate?.(tpl)}
                    title="Template instantiation hook (skeleton placeholder)"
                  >
                    Use Template
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
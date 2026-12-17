import React, { useEffect, useMemo, useState } from 'react';
import type {
  FeedbackEntry,
  NotificationItem,
} from './types';
import {
  DEFAULT_NOTIFICATIONS,
  FEEDBACK_STORAGE_KEY,
  FEEDBACK_WEBHOOK_URL,
  HELP_SECTIONS,
} from './mockDashboardData';

export interface DashboardTopbarProps {
  notifications?: NotificationItem[];
}

type OpenPanel = 'notifications' | 'help' | 'feedback' | null;

const BellIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);

const HelpIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="10" />
    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);

const FeedbackIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

const CloseIcon: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

function loadFeedbackLog(): FeedbackEntry[] {
  try {
    const raw = localStorage.getItem(FEEDBACK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as FeedbackEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFeedbackLog(entries: FeedbackEntry[]): void {
  try {
    localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(entries.slice(0, 50)));
  } catch {
    // Ignore storage failures (private mode etc.)
  }
}

export const DashboardTopbar: React.FC<DashboardTopbarProps> = ({
  notifications = DEFAULT_NOTIFICATIONS,
}) => {
  const [openPanel, setOpenPanel] = useState<OpenPanel>(null);
  const [items, setItems] = useState<NotificationItem[]>(notifications);
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackEmail, setFeedbackEmail] = useState('');
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const [feedbackLog, setFeedbackLog] = useState<FeedbackEntry[]>(() => loadFeedbackLog());
  const [feedbackStatus, setFeedbackStatus] = useState<string | null>(null);

  useEffect(() => {
    setItems(notifications);
  }, [notifications]);

  useEffect(() => {
    if (!openPanel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPanel(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openPanel]);

  const unreadCount = useMemo(() => items.filter((n) => !n.read).length, [items]);

  const togglePanel = (panel: Exclude<OpenPanel, null>) => {
    setOpenPanel((prev) => (prev === panel ? null : panel));
  };

  const markAllRead = () => {
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleSendFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = feedbackMessage.trim();
    if (!trimmed || sendingFeedback) return;

    setSendingFeedback(true);
    setFeedbackStatus(null);

    const entry: FeedbackEntry = {
      id: crypto.randomUUID(),
      message: trimmed,
      email: feedbackEmail.trim() || undefined,
      createdAt: Date.now(),
      delivered: false,
    };

    if (FEEDBACK_WEBHOOK_URL) {
      try {
        const res = await fetch(FEEDBACK_WEBHOOK_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'VERTEX Dashboard',
            message: entry.message,
            email: entry.email,
            createdAt: entry.createdAt,
          }),
        });
        if (!res.ok) throw new Error(`Webhook responded ${res.status}`);
        entry.delivered = true;
      } catch (err) {
        entry.deliveryError = err instanceof Error ? err.message : 'Webhook delivery failed';
      }
    }

    const nextLog = [entry, ...feedbackLog];
    setFeedbackLog(nextLog);
    saveFeedbackLog(nextLog);

    setFeedbackMessage('');
    setFeedbackEmail('');
    setSendingFeedback(false);
    setFeedbackStatus(
      entry.delivered
        ? 'Feedback sent to webhook and logged locally.'
        : 'Feedback saved to local log (webhook not configured or delivery failed).'
    );
  };

  return (
    <>
      <header className="dashboard-topbar">
        <div className="dashboard-brand" aria-label="VERTEX">
          VERTEX
        </div>

        <div className="dashboard-topbar-right">
          <button
            type="button"
            className={`dashboard-topbar-btn ${openPanel === 'notifications' ? 'active' : ''}`}
            title="Notifications"
            aria-label="Notifications"
            onClick={() => togglePanel('notifications')}
          >
            <BellIcon />
            {unreadCount > 0 && (
              <span className="dashboard-badge-dot">{unreadCount}</span>
            )}
          </button>

          <button
            type="button"
            className={`dashboard-topbar-btn ${openPanel === 'help' ? 'active' : ''}`}
            title="Help and shortcuts"
            aria-label="Help"
            onClick={() => togglePanel('help')}
          >
            <HelpIcon />
          </button>

          <button
            type="button"
            className={`dashboard-topbar-btn ${openPanel === 'feedback' ? 'active' : ''}`}
            title="Send feedback"
            aria-label="Feedback"
            onClick={() => togglePanel('feedback')}
          >
            <FeedbackIcon />
          </button>
        </div>
      </header>

      {openPanel && openPanel !== 'feedback' && (
        <div
          className="dashboard-popover-backdrop"
          onMouseDown={() => setOpenPanel(null)}
        >
          {openPanel === 'notifications' && (
            <aside
              className="dashboard-popover"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="dashboard-popover-header">
                <strong>Notifications</strong>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    onClick={markAllRead}
                    disabled={unreadCount === 0}
                  >
                    Mark all read
                  </button>
                  <button
                    type="button"
                    className="dashboard-popover-close"
                    aria-label="Close notifications"
                    onClick={() => setOpenPanel(null)}
                  >
                    <CloseIcon />
                  </button>
                </div>
              </div>

              {items.length === 0 ? (
                <div className="dashboard-empty">No notifications.</div>
              ) : (
                items.map((n) => (
                  <div
                    key={n.id}
                    className={`dashboard-notification-item ${n.read ? '' : 'unread'}`}
                  >
                    <div className="dashboard-notification-title">{n.title}</div>
                    <div className="dashboard-notification-msg">{n.message}</div>
                    <div className="dashboard-notification-time">
                      {new Date(n.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </aside>
          )}

          {openPanel === 'help' && (
            <aside
              className="dashboard-popover"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="dashboard-popover-header">
                <strong>Help &amp; Keybinds</strong>
                <button
                  type="button"
                  className="dashboard-popover-close"
                  aria-label="Close help"
                  onClick={() => setOpenPanel(null)}
                >
                  <CloseIcon />
                </button>
              </div>

              {HELP_SECTIONS.map((section) => (
                <div key={section.title} className="dashboard-help-section">
                  <div className="dashboard-help-section-title">{section.title}</div>
                  {section.items.map((item) => (
                    <div key={`${section.title}-${item.keys}`} className="dashboard-help-row">
                      <span className="dashboard-help-keys">{item.keys}</span>
                      <span className="dashboard-help-action">{item.action}</span>
                    </div>
                  ))}
                </div>
              ))}
            </aside>
          )}
        </div>
      )}

      {openPanel === 'feedback' && (
        <div
          className="dashboard-modal-backdrop"
          onMouseDown={() => setOpenPanel(null)}
        >
          <form
            className="dashboard-modal"
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={handleSendFeedback}
          >
            <div className="dashboard-popover-header">
              <strong>Send Feedback</strong>
              <button
                type="button"
                className="dashboard-popover-close"
                aria-label="Close feedback"
                onClick={() => setOpenPanel(null)}
              >
                <CloseIcon />
              </button>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Message
              <textarea
                value={feedbackMessage}
                onChange={(e) => setFeedbackMessage(e.target.value)}
                placeholder="Tell us what worked, what did not, or what feature you want next..."
                required
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Email (optional)
              <input
                type="text"
                value={feedbackEmail}
                onChange={(e) => setFeedbackEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </label>

            <p className="dashboard-note">
              Static-site webhook note: any client-side webhook URL is exposed in the browser bundle.
              Do not embed secrets in VITE_* env vars; use a server-side proxy in production.
              Current webhook URL: {FEEDBACK_WEBHOOK_URL ? 'configured via VITE_FEEDBACK_WEBHOOK_URL' : 'not configured (local log only)'}.
            </p>

            {feedbackStatus && (
              <div className="dashboard-card-meta">{feedbackStatus}</div>
            )}

            <div className="dashboard-card-actions">
              <button
                type="submit"
                className="btn-primary btn-sm"
                disabled={sendingFeedback || !feedbackMessage.trim()}
              >
                {sendingFeedback ? 'Sending...' : 'Submit Feedback'}
              </button>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setOpenPanel(null)}
              >
                Close
              </button>
            </div>

            <div>
              <div className="dashboard-help-section-title" style={{ marginBottom: 6 }}>
                Local feedback log
              </div>
              <div className="dashboard-feedback-log">
                {feedbackLog.length === 0 ? (
                  <div className="dashboard-card-meta">No feedback submitted yet.</div>
                ) : (
                  feedbackLog.slice(0, 10).map((entry) => (
                    <div key={entry.id} className="dashboard-feedback-entry">
                      <div>{entry.message}</div>
                      <div className="dashboard-card-meta">
                        {new Date(entry.createdAt).toLocaleString()} ·{' '}
                        {entry.delivered ? 'webhook delivered' : entry.deliveryError ? `webhook error: ${entry.deliveryError}` : 'local only'}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
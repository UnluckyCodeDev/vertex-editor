import React, { useEffect, useState } from 'react';
import type { NotificationItem } from './types';
import { HELP_SECTIONS } from './mockDashboardData';
import { VertexLogo } from './branding/VertexLogo';
import { useNotifications } from '../notifications/useNotifications';
import {
  countFeedbackWords,
  getRemainingFeedbackSubmissions,
  loadFeedbackLog,
  MAX_FEEDBACK_SUBMISSIONS,
  MAX_FEEDBACK_WORDS,
  submitFeedback,
} from '../feedback/feedbackClient';

export interface DashboardTopbarProps {
  notifications?: NotificationItem[];
}

type OpenPanel = 'notifications' | 'help' | 'feedback' | null;

const BellIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);

const HelpIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);

const FeedbackIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

const CloseIcon: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

export const DashboardTopbar: React.FC<DashboardTopbarProps> = ({
  notifications: initialOverride,
}) => {
  const [openPanel, setOpenPanel] = useState<OpenPanel>(null);
  const {
    notifications: storeNotifications,
    unreadCount,
    sendNotification,
    markRead,
    markAllRead,
    clear,
  } = useNotifications();

  const [overrideActive, setOverrideActive] = useState(
    Boolean(initialOverride && initialOverride.length > 0)
  );
  const [overrideItems, setOverrideItems] = useState<NotificationItem[]>(
    initialOverride ?? []
  );

  useEffect(() => {
    if (initialOverride && initialOverride.length > 0) {
      setOverrideItems(initialOverride);
      setOverrideActive(true);
    }
  }, [initialOverride]);

  const displayedNotifications = overrideActive ? overrideItems : storeNotifications;
  const displayedUnreadCount = overrideActive
    ? overrideItems.filter((n) => !n.read).length
    : unreadCount;

  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackEmail, setFeedbackEmail] = useState('');
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const [feedbackLog, setFeedbackLog] = useState(() => loadFeedbackLog());
  const [remainingFeedback, setRemainingFeedback] = useState(() =>
    getRemainingFeedbackSubmissions()
  );
  const [feedbackStatus, setFeedbackStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!openPanel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPanel(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openPanel]);

  const togglePanel = (panel: Exclude<OpenPanel, null>) => {
    setOpenPanel((prev) => (prev === panel ? null : panel));
  };

  const handleNotificationClick = (item: NotificationItem) => {
    if (overrideActive) {
      setOverrideItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, read: true } : n))
      );
    }
    markRead(item.id);
  };

  const handleMarkAllRead = () => {
    if (overrideActive) {
      setOverrideItems((prev) => prev.map((n) => ({ ...n, read: true })));
    }
    markAllRead();
  };

  const handleClearNotifications = () => {
    if (overrideActive) {
      setOverrideItems([]);
      setOverrideActive(false);
    }
    clear();
  };

  const wordCount = countFeedbackWords(feedbackMessage);
  const overWordLimit = wordCount > MAX_FEEDBACK_WORDS;
  const limitReached = remainingFeedback <= 0;

  const handleSendFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = feedbackMessage.trim();
    if (!trimmed || sendingFeedback || limitReached || overWordLimit) return;

    setSendingFeedback(true);
    setFeedbackStatus(null);

    try {
      const result = await submitFeedback({
        message: trimmed,
        email: feedbackEmail,
      });
      setFeedbackLog(loadFeedbackLog());
      setRemainingFeedback(result.remaining);
      setFeedbackMessage('');
      setFeedbackEmail('');
      setFeedbackStatus('Feedback saved to local log.');
    } catch (err) {
      setRemainingFeedback(getRemainingFeedbackSubmissions());
      setFeedbackStatus(
        err instanceof Error ? err.message : 'Unable to save feedback.'
      );
    } finally {
      setSendingFeedback(false);
    }
  };

  const isDevMode = Boolean(
    typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
  );

  return (
    <>
      <header className="dashboard-topbar">
        <div className="dashboard-brand" aria-label="VERTEX">
          <VertexLogo size={32} withWordmark />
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
            {displayedUnreadCount > 0 && (
              <span className="dashboard-badge-dot">{displayedUnreadCount}</span>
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
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  {isDevMode && (
                    <button
                      type="button"
                      className="btn-ghost btn-xs"
                      onClick={() =>
                        sendNotification({
                          title: 'Exported video was completed',
                          message: 'Sample export completed notification dispatched via store.',
                          kind: 'export',
                          source: 'dev-test',
                        })
                      }
                    >
                      Test export
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    onClick={handleMarkAllRead}
                    disabled={displayedUnreadCount === 0}
                  >
                    Mark all read
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    onClick={handleClearNotifications}
                    disabled={displayedNotifications.length === 0}
                  >
                    Clear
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

              {displayedNotifications.length === 0 ? (
                <div className="dashboard-empty">No notifications.</div>
              ) : (
                displayedNotifications.map((n) => (
                  <div
                    key={n.id}
                    role="button"
                    tabIndex={0}
                    className={`dashboard-notification-item ${n.read ? '' : 'unread'}`}
                    onClick={() => handleNotificationClick(n)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleNotificationClick(n);
                      }
                    }}
                  >
                    <div className="dashboard-notification-title">{n.title}</div>
                    <div className="dashboard-notification-msg">{n.message}</div>
                    <div className="dashboard-notification-time">
                      {new Date(n.createdAt).toLocaleString()}
                      {n.source ? ` · ${n.source}` : ''}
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

            <div className="dashboard-card-meta">
              Submissions remaining: {remainingFeedback} of {MAX_FEEDBACK_SUBMISSIONS}
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Message
              <textarea
                className="dashboard-feedback-textarea"
                value={feedbackMessage}
                onChange={(e) => setFeedbackMessage(e.target.value)}
                placeholder="Tell us what worked, what did not, or what feature you want next (up to 400 words)..."
                disabled={limitReached || sendingFeedback}
                required
              />
            </label>

            <div
              className="dashboard-card-meta"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                color: overWordLimit ? 'var(--danger, #f87171)' : undefined,
              }}
            >
              <span>
                {wordCount} / {MAX_FEEDBACK_WORDS} words
              </span>
              {overWordLimit && <span>Max 400 words</span>}
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Email (optional)
              <input
                type="text"
                value={feedbackEmail}
                onChange={(e) => setFeedbackEmail(e.target.value)}
                placeholder="you@example.com"
                disabled={limitReached || sendingFeedback}
              />
            </label>

            {feedbackStatus && (
              <div className="dashboard-card-meta">{feedbackStatus}</div>
            )}

            <div className="dashboard-card-actions">
              <button
                type="submit"
                className="btn-primary btn-sm"
                disabled={
                  sendingFeedback ||
                  limitReached ||
                  overWordLimit ||
                  !feedbackMessage.trim()
                }
              >
                {limitReached
                  ? 'Limit Reached (3/3)'
                  : overWordLimit
                    ? 'Over 400 Words'
                    : sendingFeedback
                      ? 'Saving...'
                      : 'Submit Feedback'}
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
                        {new Date(entry.createdAt).toLocaleString()} · saved locally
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
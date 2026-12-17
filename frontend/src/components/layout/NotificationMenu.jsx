import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ChevronRight,
  Clock,
  Share2,
  Sparkles,
  Trash2,
  Video,
  Zap,
} from 'lucide-react';
import './TopbarUtility.css';

const STORAGE_KEY = 'shortscraft_notifications_v2';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'renders', label: 'Renders' },
  { id: 'social', label: 'Social' },
  { id: 'system', label: 'System' },
];

function loadStoredNotifications() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.filter((n) => n && typeof n === 'object' && n.id) : [];
  } catch {
    return [];
  }
}

function formatTimeAgo(timestamp) {
  if (!Number.isFinite(Number(timestamp))) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - Number(timestamp)) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDays = Math.floor(diffHour / 24);
  return `${diffDays}d ago`;
}

export default function NotificationMenu({
  onNavigateTab,
  items = null,
  loading = false,
  error = null,
  onRetry,
  isOpen: controlledOpen,
  onOpenChange,
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setIsOpen = useCallback((value) => {
    const next = typeof value === 'function' ? value(isOpen) : value;
    if (onOpenChange) onOpenChange(next);
    else setInternalOpen(next);
  }, [isOpen, onOpenChange]);

  const [internalNotifications, setInternalNotifications] = useState(loadStoredNotifications);
  const notifications = Array.isArray(items) ? items : internalNotifications;
  const setNotifications = useCallback((value) => {
    if (Array.isArray(items)) return;
    setInternalNotifications((prev) => (typeof value === 'function' ? value(prev) : value));
  }, [items]);

  const [activeFilter, setActiveFilter] = useState('all');
  const menuRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (Array.isArray(items)) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(internalNotifications));
    } catch {
      // ignore storage failures
    }
  }, [internalNotifications, items]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      setIsOpen(false);
      if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
        triggerRef.current.focus();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, setIsOpen]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const filteredNotifications = useMemo(() => {
    if (activeFilter === 'all') return notifications;
    return notifications.filter((n) => n.category === activeFilter);
  }, [notifications, activeFilter]);

  const handleMarkAllAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleItemClick = (item) => {
    setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
    if (item.action?.tab && onNavigateTab) {
      onNavigateTab(item.action.tab);
      setIsOpen(false);
    }
  };

  const handleClearAll = () => {
    setNotifications([]);
  };

  const getCategoryIcon = (category) => {
    switch (category) {
      case 'renders':
        return <Video size={14} style={{ color: 'var(--topbar-accent)' }} aria-hidden="true" />;
      case 'social':
        return <Share2 size={14} style={{ color: '#6d28d9' }} aria-hidden="true" />;
      case 'system':
        return <Zap size={14} style={{ color: 'var(--topbar-ok-fg)' }} aria-hidden="true" />;
      default:
        return <Sparkles size={14} style={{ color: 'var(--topbar-warn-fg)' }} aria-hidden="true" />;
    }
  };

  const activeFilterLabel = FILTERS.find((f) => f.id === activeFilter)?.label || 'All';
  const hasNotifications = notifications.length > 0;

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        ref={triggerRef}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`topbar-trigger topbar-icon-trigger${isOpen ? ' is-open' : ''}`}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-controls="notification-panel"
        aria-label={unreadCount > 0 ? `Notifications: ${unreadCount} unread` : 'Notifications'}
        title="Notifications"
      >
        <Bell size={16} strokeWidth={1.85} aria-hidden="true" />
        {unreadCount > 0 && <span className="topbar-bell-dot" aria-hidden="true" />}
      </button>

      {isOpen && (
        <div
          id="notification-panel"
          role="dialog"
          aria-label="Notifications"
          className="topbar-popover"
        >
          <div className="topbar-popover-head">
            <div className="flex items-center gap-2">
              <h4 className="topbar-popover-title">Notifications</h4>
              {unreadCount > 0 && (
                <span className="topbar-unread-badge" aria-live="polite" aria-atomic="true">
                  {unreadCount} new
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button type="button" onClick={handleMarkAllAsRead} className="topbar-link">
                <CheckCheck size={13} aria-hidden="true" />
                Mark all read
              </button>
            )}
          </div>

          <div className="topbar-tabs" role="tablist" aria-label="Notification filters">
            {FILTERS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`notification-tab-${tab.id}`}
                aria-selected={activeFilter === tab.id}
                aria-controls="notification-list"
                onClick={() => setActiveFilter(tab.id)}
                className="topbar-tab"
              >
                {tab.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="topbar-error" role="alert">
              <span>Could not load notifications.</span>
              {onRetry && (
                <button type="button" className="topbar-error-btn" onClick={onRetry}>
                  Retry
                </button>
              )}
            </div>
          )}

          {loading ? (
            <div aria-busy="true" aria-live="polite">
              <p className="topbar-empty-text" style={{ padding: '10px 16px 0', margin: 0 }}>
                Loading notifications...
              </p>
              <ul className="topbar-list">
                {[0, 1, 2].map((i) => (
                  <li key={i} className="px-4 py-3 flex items-start gap-3">
                    <div className="topbar-item-icon" aria-hidden="true" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-2.5 w-2/3 rounded bg-slate-100" />
                      <div className="h-2 w-full rounded bg-slate-100" />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : filteredNotifications.length === 0 ? (
            <div className="topbar-empty">
              <div className="topbar-empty-icon" aria-hidden="true">
                <Bell size={16} />
              </div>
              <p className="topbar-empty-title">
                {hasNotifications ? `No ${activeFilterLabel.toLowerCase()} notifications` : 'No notifications yet'}
              </p>
              <p className="topbar-empty-text">
                {hasNotifications
                  ? 'Try another filter to see the rest of your activity.'
                  : 'Completed renders and pipeline alerts will appear here.'}
              </p>
              {hasNotifications && activeFilter !== 'all' && (
                <button
                  type="button"
                  className="topbar-link"
                  style={{ marginTop: 8 }}
                  onClick={() => setActiveFilter('all')}
                >
                  Reset filter
                </button>
              )}
            </div>
          ) : (
            <ul id="notification-list" className="topbar-list" role="tabpanel" aria-labelledby={`notification-tab-${activeFilter}`}>
              {filteredNotifications.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleItemClick(item)}
                    className={`topbar-item${!item.read ? ' is-unread' : ''}`}
                  >
                    <span className="topbar-item-icon">{getCategoryIcon(item.category)}</span>
                    <span className="topbar-item-body">
                      <span className="topbar-item-top">
                        <span className="topbar-item-title" title={item.title}>{item.title}</span>
                        <span className="topbar-item-time">
                          <Clock size={10} aria-hidden="true" />
                          {formatTimeAgo(item.timestamp)}
                        </span>
                      </span>
                      <span className="topbar-item-message">{item.message}</span>
                      {item.action && (
                        <span className="topbar-item-action">
                          <span>{item.action.label || 'Open'}</span>
                          <ChevronRight size={12} aria-hidden="true" />
                        </span>
                      )}
                    </span>
                    {!item.read && <span className="topbar-item-unread-dot" aria-hidden="true" />}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {hasNotifications && (
            <div className="topbar-footer">
              <span>Showing {filteredNotifications.length} events</span>
              <button type="button" onClick={handleClearAll} className="topbar-footer-btn">
                <Trash2 size={12} aria-hidden="true" />
                Clear all
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

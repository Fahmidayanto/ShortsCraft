import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  Video,
  Share2,
  Sparkles,
  Bot,
  Zap,
  ExternalLink,
  Trash2,
  ChevronRight,
  Clock
} from 'lucide-react';

const INITIAL_NOTIFICATIONS = [
  {
    id: 'notif-1',
    category: 'renders',
    type: 'success',
    title: 'Clip Generation Ready',
    message: 'Short #1 "Cara Fokus 3 Jam: Mulai 20 Menit" has finished rendering with 9:16 kinetic subtitles.',
    timestamp: Date.now() - 1000 * 60 * 4, // 4 mins ago
    read: false,
    action: { label: 'View in Studio', tab: 'studio' },
  },
  {
    id: 'notif-2',
    category: 'social',
    type: 'info',
    title: 'Multi-Tier LLM Copywriting',
    message: 'Generated viral titles & descriptions using Groq (openai/gpt-oss-120b) with Qwen fallback.',
    timestamp: Date.now() - 1000 * 60 * 18, // 18 mins ago
    read: false,
    action: { label: 'Check Captions', tab: 'studio' },
  },
  {
    id: 'notif-3',
    category: 'renders',
    type: 'success',
    title: 'Hypit Blueprint Active',
    message: 'Problem & Solution UGC blueprint successfully mapped to 29s payoff window.',
    timestamp: Date.now() - 1000 * 60 * 45, // 45 mins ago
    read: false,
    action: { label: 'View Blueprint', tab: 'studio' },
  },
  {
    id: 'notif-4',
    category: 'system',
    type: 'info',
    title: 'Engine Status Online',
    message: 'Groq Whisper API and NVENC/x264 rendering pipeline are operating at full speed.',
    timestamp: Date.now() - 1000 * 60 * 120, // 2 hours ago
    read: true,
  },
];

function formatTimeAgo(timestamp) {
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDays = Math.floor(diffHour / 24);
  return `${diffDays}d ago`;
}

export default function NotificationMenu({ onNavigateTab }) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState('all');
  const [notifications, setNotifications] = useState(() => {
    try {
      const stored = localStorage.getItem('shortscraft_notifications_v1');
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {
      // ignore
    }
    return INITIAL_NOTIFICATIONS;
  });

  const menuRef = useRef(null);

  // Sync to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('shortscraft_notifications_v1', JSON.stringify(notifications));
    } catch {
      // ignore
    }
  }, [notifications]);

  // Outside click listener
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const unreadCount = useMemo(() => {
    return notifications.filter((n) => !n.read).length;
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    if (activeFilter === 'all') return notifications;
    return notifications.filter((n) => n.category === activeFilter);
  }, [notifications, activeFilter]);

  const handleMarkAllAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleItemClick = (item) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === item.id ? { ...n, read: true } : n))
    );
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
        return <Video size={14} className="text-[#0284c7]" />;
      case 'social':
        return <Share2 size={14} className="text-[#8b5cf6]" />;
      case 'system':
        return <Zap size={14} className="text-[#10b981]" />;
      default:
        return <Sparkles size={14} className="text-[#d97706]" />;
    }
  };

  return (
    <div className="relative" ref={menuRef}>
      {/* Bell Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-8 h-8 rounded-lg bg-white border border-[#0f172a]/[0.08] hover:border-[#0284c7]/40 flex items-center justify-center text-[#0f172a] relative transition-colors cursor-pointer"
        aria-label="Notifications"
        title="Notifications"
      >
        <Bell size={15} />
        {unreadCount > 0 && (
          <span className="w-2 h-2 rounded-full bg-[#d97706] absolute top-1 right-1 ring-2 ring-white animate-pulse" />
        )}
      </button>

      {/* Popover Dropdown */}
      {isOpen && (
        <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-white rounded-xl shadow-xl border border-[#0f172a]/[0.08] z-50 overflow-hidden animate-fade">
          {/* Header */}
          <div className="px-4 py-3 border-b border-[#0f172a]/[0.06] flex items-center justify-between bg-slate-50/70">
            <div className="flex items-center gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#0f172a]">
                Notifications
              </h4>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-[#d97706]/10 text-[#d97706]">
                  {unreadCount} new
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllAsRead}
                className="text-[11px] text-[#0284c7] hover:text-[#0369a1] font-medium flex items-center gap-1 cursor-pointer transition-colors"
              >
                <CheckCheck size={13} />
                Mark all read
              </button>
            )}
          </div>

          {/* Filter Tabs */}
          <div className="px-3 pt-2 pb-1.5 flex items-center gap-1 border-b border-[#0f172a]/[0.04] bg-white">
            {[
              { id: 'all', label: 'All' },
              { id: 'renders', label: 'Renders' },
              { id: 'social', label: 'Social' },
              { id: 'system', label: 'System' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-all cursor-pointer ${
                  activeFilter === tab.id
                    ? 'bg-[#0f172a] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Notifications List */}
          <div className="max-h-[320px] overflow-y-auto divide-y divide-[#0f172a]/[0.04]">
            {filteredNotifications.length === 0 ? (
              <div className="py-8 text-center px-4">
                <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2">
                  <Check size={16} />
                </div>
                <p className="text-xs font-semibold text-slate-700">All caught up!</p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  No active notifications in this category.
                </p>
              </div>
            ) : (
              filteredNotifications.map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleItemClick(item)}
                  className={`px-4 py-3 hover:bg-slate-50/80 transition-colors cursor-pointer flex items-start gap-3 relative ${
                    !item.read ? 'bg-sky-50/30' : ''
                  }`}
                >
                  {/* Category icon avatar */}
                  <div className="w-7 h-7 rounded-lg bg-slate-100 border border-[#0f172a]/[0.06] flex items-center justify-center shrink-0 mt-0.5">
                    {getCategoryIcon(item.category)}
                  </div>

                  {/* Body */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <p
                        className={`text-xs leading-snug truncate ${
                          !item.read ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
                        }`}
                      >
                        {item.title}
                      </p>
                      <span className="text-[10px] text-slate-400 shrink-0 flex items-center gap-0.5">
                        <Clock size={10} />
                        {formatTimeAgo(item.timestamp)}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-500 leading-relaxed line-clamp-2 mt-0.5">
                      {item.message}
                    </p>

                    {item.action && (
                      <div className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-[#0284c7] hover:underline">
                        <span>{item.action.label}</span>
                        <ChevronRight size={12} />
                      </div>
                    )}
                  </div>

                  {/* Unread indicator */}
                  {!item.read && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0284c7] shrink-0 mt-1.5" />
                  )}
                </div>
              ))
            )}
          </div>

          {/* Footer */}
          {notifications.length > 0 && (
            <div className="px-4 py-2 border-t border-[#0f172a]/[0.06] bg-slate-50/60 flex items-center justify-between text-[11px]">
              <span className="text-slate-400 font-medium">Pipeline active</span>
              <button
                type="button"
                onClick={handleClearAll}
                className="text-slate-400 hover:text-rose-600 flex items-center gap-1 font-medium transition-colors cursor-pointer"
              >
                <Trash2 size={12} />
                Clear all
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}


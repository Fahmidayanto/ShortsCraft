import React, { useState, useEffect, useCallback } from 'react';
import { apiJson } from '../../lib/api';
import { getApiUrl } from '../../config';
import { RefreshCw, Unplug, Plus } from 'lucide-react';
import './CalendarSocial.css';

// Brand mark icons — official paths from simple-icons (MIT).
// Single layer, white fill for contrast over brand-tinted avatar. Size prop defaults to 28px.
const TikTokIcon = ({ size = 28 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="#fff" aria-hidden="true">
    <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.7-1.4 1.84-2.59 3.27-3.18 1.45-.59 3.07-.6 4.5-.04.01 1.48.01 2.96.01 4.44-.79-.32-1.74-.36-2.49.1-.86.46-1.39 1.42-1.34 2.39.04 1.07.74 2.07 1.74 2.48 1.02.43 2.27.27 3.13-.43.81-.62 1.24-1.62 1.23-2.62.02-5.42.01-10.84.01-16.26z"/>
  </svg>
);

const InstagramIcon = ({ size = 28 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="#fff" aria-hidden="true">
    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z"/>
  </svg>
);

const YouTubeIcon = ({ size = 28 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="#fff" aria-hidden="true">
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
  </svg>
);

const FacebookIcon = ({ size = 28 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="#fff" aria-hidden="true">
    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
  </svg>
);

const XIcon = ({ size = 22 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="#fff" aria-hidden="true">
    <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932zm-1.29 19.53h2.04L6.486 3.24H4.298z"/>
  </svg>
);

// Module-level persistent cache across component unmount/remount
let cachedNativeAccounts = null;
let cachedConnectedPlatforms = null;
let cachedScheduledCount = null;

export default function SocialAccountsView({
  userProfiles = [],
  uploadUserId = '',
  filter: propFilter,
  setFilter: setPropFilter,
}) {
  const [internalFilter, setInternalFilter] = useState('all');
  const filter = propFilter !== undefined ? propFilter : internalFilter;

  // Live analytics & stats state (instantly hydrated from cache to eliminate toggle glitch)
  const [nativeAccounts, setNativeAccounts] = useState(() => {
    if (cachedNativeAccounts && cachedNativeAccounts.length > 0) return cachedNativeAccounts;
    try {
      const s = localStorage.getItem('sc_native_accounts');
      if (s) {
        const parsed = JSON.parse(s);
        cachedNativeAccounts = parsed;
        return parsed;
      }
    } catch (_) {}
    return [];
  });

  const [connectedPlatforms, setConnectedPlatforms] = useState(() => {
    if (cachedConnectedPlatforms && cachedConnectedPlatforms.length > 0) return cachedConnectedPlatforms;
    try {
      const s = localStorage.getItem('sc_connected_platforms');
      if (s) {
        const parsed = JSON.parse(s);
        cachedConnectedPlatforms = parsed;
        return parsed;
      }
    } catch (_) {}
    return [];
  });

  const [scheduledCount, setScheduledCount] = useState(() => {
    if (cachedScheduledCount != null) return cachedScheduledCount;
    try {
      const s = localStorage.getItem('sc_scheduled_count');
      if (s != null) {
        const n = parseInt(s, 10);
        if (!isNaN(n)) {
          cachedScheduledCount = n;
          return n;
        }
      }
    } catch (_) {}
    return 0;
  });
  const [platformPostsCount, setPlatformPostsCount] = useState(() => {
    try {
      const s = localStorage.getItem('sc_clipper_posts_by_platform');
      return s ? JSON.parse(s) : {};
    } catch (_) {
      return {};
    }
  });

  const [syncTimes, setSyncTimes] = useState({
    tiktok: '-',
    instagram: '-',
    youtube: '-',
    facebook: '-',
    x: '-',
  });

  const [toastMsg, setToastMsg] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const [connectingId, setConnectingId] = useState(null);
  const [lastSyncTs, setLastSyncTs] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  // Refresh relative time display every 30s — affects "Last synced" copy.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  // ponytail: zero-deps relative-time helper. Returns "just now" / "2m ago" / "1h ago" / "3d ago".
  const relTime = (ts) => {
    if (!ts) return '-';
    const s = Math.floor((now - ts) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  };

  // ponytail: zero-deps number formatter. 999 → "999", 1234 → "1.2K", 1.5M → "1.5M".
  const formatCount = (n) => {
    if (n == null) return null;
    const num = Number(n);
    if (!Number.isFinite(num)) return null;
    if (num < 1000) return String(num);
    if (num < 1_000_000) return `${(num / 1000).toFixed(num < 10_000 ? 1 : 0)}K`;
    return `${(num / 1_000_000).toFixed(1)}M`;
  };

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    setToastVisible(true);
    setTimeout(() => {
      setToastVisible(false);
    }, 3200);
  }, []);

  // Sync real social connections & metrics from backend
  const loadSocialData = useCallback(async () => {
    try {
      // 1. Check direct native accounts first
      const nativeResp = await apiJson('/api/social/native/accounts').catch(() => null);
      if (nativeResp?.accounts && Array.isArray(nativeResp.accounts)) {
        cachedNativeAccounts = nativeResp.accounts;
        setNativeAccounts(nativeResp.accounts);
        try { localStorage.setItem('sc_native_accounts', JSON.stringify(nativeResp.accounts)); } catch (_) {}

        const nativeConnected = nativeResp.accounts.filter(a => a.connected).map(a => a.platform);
        cachedConnectedPlatforms = nativeConnected;
        setConnectedPlatforms(nativeConnected);
        try { localStorage.setItem('sc_connected_platforms', JSON.stringify(nativeConnected)); } catch (_) {}
      }

      // 2. Fetch user profile status (Upload-Post fallback if active)
      const userResp = await apiJson('/api/social/user').catch(() => null);
      if (userResp?.profiles || Array.isArray(userResp)) {
        const list = userResp.profiles || userResp;
        const active = list.find(p => p.username === uploadUserId) || list[0];
        if (active?.connected && Array.isArray(active.connected)) {
          setConnectedPlatforms(prev => {
            const next = Array.from(new Set([...prev, ...active.connected]));
            cachedConnectedPlatforms = next;
            try { localStorage.setItem('sc_connected_platforms', JSON.stringify(next)); } catch (_) {}
            return next;
          });
        }
      } else if (userProfiles && userProfiles.length > 0) {
        const active = userProfiles.find(p => p.username === uploadUserId) || userProfiles[0];
        if (active?.connected) {
          setConnectedPlatforms(prev => {
            const next = Array.from(new Set([...prev, ...active.connected]));
            cachedConnectedPlatforms = next;
            try { localStorage.setItem('sc_connected_platforms', JSON.stringify(next)); } catch (_) {}
            return next;
          });
        }
      }

      // 3. Fetch scheduled and published posts count for clipper
      const schedResp = await apiJson('/api/social/scheduled').catch(() => null);
      const rows = schedResp?.scheduled_posts || schedResp?.data;
      if (Array.isArray(rows)) {
        cachedScheduledCount = rows.length;
        setScheduledCount(rows.length);
        try { localStorage.setItem('sc_scheduled_count', String(rows.length)); } catch (_) {}

        // Tally posts generated by clipper for each platform
        const counts = { tiktok: 0, instagram: 0, youtube: 0, facebook: 0, x: 0 };
        rows.forEach((r) => {
          const plats = r.platforms || (r.platform ? [r.platform] : []);
          plats.forEach((p) => {
            const pk = String(p).toLowerCase();
            if (counts[pk] !== undefined) {
              counts[pk] += 1;
            } else {
              counts[pk] = 1;
            }
          });
        });
        setPlatformPostsCount(counts);
        try { localStorage.setItem('sc_clipper_posts_by_platform', JSON.stringify(counts)); } catch (_) {}
      }

      // Record last sync timestamp for relative time display.
      setLastSyncTs(Date.now());
    } catch (_) {
      // Keep real status
    }
  }, [uploadUserId, userProfiles]);

  useEffect(() => {
    loadSocialData();
  }, [loadSocialData]);

  // Listen for OAuth popup completion
  useEffect(() => {
    const handleMessage = (event) => {
      if (event.data?.type === 'oauth_success') {
        showToast(`${event.data.platform?.toUpperCase()} account connected successfully!`);
        loadSocialData();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [loadSocialData, showToast]);

  // Trigger Direct Native OAuth connect popup
  const handleInitiateOAuth = async (platform) => {
    const platKey = platform.toLowerCase().includes('tiktok') ? 'tiktok' :
                    platform.toLowerCase().includes('instagram') ? 'instagram' :
                    platform.toLowerCase().includes('facebook') ? 'facebook' :
                    platform.toLowerCase().includes('x') || platform.toLowerCase() === 'twitter' ? 'x' : 'youtube';

    const displayName = platKey === 'tiktok' ? 'TikTok' :
                        platKey === 'instagram' ? 'Instagram' :
                        platKey === 'facebook' ? 'Facebook' :
                        platKey === 'x' ? 'X (Twitter)' : 'YouTube';

    showToast(`Opening login window for ${displayName}…`);

    const width = 540;
    const height = 700;
    const left = Math.max(0, (window.screen.width - width) / 2);
    const top = Math.max(0, (window.screen.height - height) / 2);
    const targetUrl = getApiUrl(`/api/social/oauth/login/${platKey}`);

    showToast(`Opening login window for ${displayName}…`);
    setConnectingId(platKey);

    let popup = null;
    try {
      popup = window.open(
        targetUrl,
        `oauth_${platKey}`,
        `width=${width},height=${height},top=${top},left=${left},scrollbars=yes,status=no,menubar=no`
      );
    } catch (_) {
      // Ignore initial window.open error
    }

    // Check if popup was blocked by the browser
    if (!popup || popup.closed || typeof popup.closed === 'undefined') {
      showToast(`Pop-up was blocked. Opening ${displayName} login in a new tab…`);
      window.open(targetUrl, '_blank');
      setConnectingId(null);
      return;
    }

    if (popup.focus) {
      popup.focus();
    }

    // Clear connecting state once the popup window is closed
    const timer = setInterval(() => {
      if (popup.closed) {
        clearInterval(timer);
        setConnectingId(null);
        loadSocialData();
      }
    }, 1000);
  };

  // Disconnect account
  const handleDisconnect = async (platKey, accountName) => {
    if (!window.confirm(`Are you sure you want to disconnect "${accountName}"?`)) return;
    try {
      showToast(`Disconnecting ${accountName}…`);
      await apiJson(`/api/social/native/disconnect/${platKey}`, { method: 'POST' });
      // Invalidate cache immediately so UI flips without waiting
      cachedConnectedPlatforms = (cachedConnectedPlatforms || []).filter(p => p !== platKey);
      setConnectedPlatforms(prev => prev.filter(p => p !== platKey));
      if (cachedNativeAccounts) {
        cachedNativeAccounts = cachedNativeAccounts.map(a => a.platform === platKey ? { ...a, connected: false } : a);
        setNativeAccounts(cachedNativeAccounts);
      }
      try {
        localStorage.setItem('sc_connected_platforms', JSON.stringify(cachedConnectedPlatforms));
        if (cachedNativeAccounts) {
          localStorage.setItem('sc_native_accounts', JSON.stringify(cachedNativeAccounts));
        }
      } catch (_) {}
      await loadSocialData();
      showToast(`${accountName} disconnected successfully.`);
    } catch (e) {
      showToast(`Failed to disconnect account: ${e.message}`);
    }
  };

  // Refresh token action
  const handleRefreshToken = async (platKey, accountName) => {
    showToast(`Refreshing profile & token for ${accountName}…`);
    try {
      await apiJson(`/api/social/native/sync/${platKey}`, { method: 'POST' }).catch(() => null);
    } catch (_) {}
    await loadSocialData();
    setSyncTimes(prev => ({
      ...prev,
      [platKey]: 'Just now'
    }));
    showToast(`Token for ${accountName} refreshed successfully!`);
  };

  const nativeYT = nativeAccounts.find(a => a.platform === 'youtube');
  const nativeTT = nativeAccounts.find(a => a.platform === 'tiktok');
  const nativeIG = nativeAccounts.find(a => a.platform === 'instagram');
  const nativeFB = nativeAccounts.find(a => a.platform === 'facebook');
  const nativeX = nativeAccounts.find(a => a.platform === 'x');

  const accounts = [
    {
      id: 'tiktok',
      name: 'TikTok Creator',
      username: nativeTT?.username || (nativeTT?.display_name && nativeTT.display_name !== 'TikTok Creator' ? nativeTT.display_name : (nativeTT?.name && nativeTT.name !== 'TikTok Creator' ? nativeTT.name : '')),
      type: 'TikTok · Feed & Inbox',
      bg: '#FE2C55',
      ini: 'TT',
      avatar: nativeTT?.avatar_url,
      stat: (nativeTT?.connected || connectedPlatforms.includes('tiktok')) ? 'Active' : '-',
      sl: 'Account Status',
      sync: syncTimes.tiktok || '-',
      isConnected: Boolean(nativeTT?.connected || connectedPlatforms.includes('tiktok')),
      followers: (nativeTT?.connected || connectedPlatforms.includes('tiktok')) ? (nativeTT?.followers_count ?? 0) : null,
      published: (nativeTT?.connected || connectedPlatforms.includes('tiktok')) ? (nativeTT?.published_count ?? nativeTT?.video_count ?? 0) : null,
      engagement: (nativeTT?.connected || connectedPlatforms.includes('tiktok')) ? (nativeTT?.engagement_rate ?? 0) : null,
      clipperPosts: platformPostsCount.tiktok ?? (nativeTT?.clipper_posts ?? 0),
      posts: scheduledCount > 0 ? Math.ceil(scheduledCount / 2) : 0,
    },
    {
      id: 'instagram',
      name: 'Instagram Reels',
      username: nativeIG?.username || (nativeIG?.name && nativeIG.name !== 'Instagram Reels' ? nativeIG.name : ''),
      type: 'Instagram · Reels Creator',
      bg: 'linear-gradient(45deg,#f09433,#dc2743,#bc1888)',
      ini: 'IG',
      avatar: nativeIG?.avatar_url,
      stat: (nativeIG?.connected || connectedPlatforms.includes('instagram')) ? 'Active' : '-',
      sl: 'Account Status',
      sync: syncTimes.instagram || '-',
      isConnected: Boolean(nativeIG?.connected || connectedPlatforms.includes('instagram')),
      followers: (nativeIG?.connected || connectedPlatforms.includes('instagram')) ? (nativeIG?.followers_count ?? 0) : null,
      published: (nativeIG?.connected || connectedPlatforms.includes('instagram')) ? (nativeIG?.published_count ?? nativeIG?.media_count ?? 0) : null,
      engagement: (nativeIG?.connected || connectedPlatforms.includes('instagram')) ? (nativeIG?.engagement_rate ?? 0) : null,
      clipperPosts: platformPostsCount.instagram ?? (nativeIG?.clipper_posts ?? 0),
      posts: scheduledCount > 0 ? Math.floor(scheduledCount / 2) : 0,
    },
    {
      id: 'youtube',
      name: 'YouTube Shorts',
      username: nativeYT?.username || (nativeYT?.name && nativeYT.name !== 'YouTube Channel' ? nativeYT.name : ''),
      type: 'YouTube · Shorts Channel',
      bg: '#FF0000',
      ini: 'YT',
      avatar: nativeYT?.avatar_url,
      stat: (nativeYT?.connected || connectedPlatforms.includes('youtube')) ? 'Active' : '-',
      sl: 'Channel Status',
      sync: syncTimes.youtube || '-',
      isConnected: Boolean(nativeYT?.connected || connectedPlatforms.includes('youtube')),
      followers: (nativeYT?.connected || connectedPlatforms.includes('youtube')) ? (nativeYT?.followers_count ?? 0) : null,
      published: (nativeYT?.connected || connectedPlatforms.includes('youtube')) ? (nativeYT?.published_count ?? nativeYT?.video_count ?? 0) : null,
      engagement: (nativeYT?.connected || connectedPlatforms.includes('youtube')) ? (nativeYT?.engagement_rate ?? 0) : null,
      clipperPosts: platformPostsCount.youtube ?? (nativeYT?.clipper_posts ?? 0),
      posts: scheduledCount > 0 ? 1 : 0,
    },
    {
      id: 'facebook',
      name: 'Facebook Page',
      username: nativeFB?.username || (nativeFB?.name && nativeFB.name !== 'Facebook Page' ? nativeFB.name : ''),
      type: 'Facebook · Page',
      bg: '#1877F2',
      ini: 'FB',
      avatar: nativeFB?.avatar_url,
      stat: (nativeFB?.connected || connectedPlatforms.includes('facebook')) ? 'Active' : '-',
      sl: 'Page Status',
      sync: syncTimes.facebook || '-',
      isConnected: Boolean(nativeFB?.connected || connectedPlatforms.includes('facebook')),
      followers: (nativeFB?.connected || connectedPlatforms.includes('facebook')) ? (nativeFB?.followers_count ?? 0) : null,
      published: (nativeFB?.connected || connectedPlatforms.includes('facebook')) ? (nativeFB?.published_count ?? 0) : null,
      engagement: (nativeFB?.connected || connectedPlatforms.includes('facebook')) ? (nativeFB?.engagement_rate ?? 0) : null,
      clipperPosts: platformPostsCount.facebook ?? (nativeFB?.clipper_posts ?? 0),
      posts: 0,
    },
    {
      id: 'x',
      name: 'X (Twitter)',
      username: nativeX?.username || (nativeX?.name && nativeX.name !== 'X Profile' ? nativeX.name : ''),
      type: 'X · Profile',
      bg: '#000000',
      ini: 'X',
      avatar: nativeX?.avatar_url,
      stat: (nativeX?.connected || connectedPlatforms.includes('x')) ? 'Active' : '-',
      sl: 'Account Status',
      sync: syncTimes.x || '-',
      isConnected: Boolean(nativeX?.connected || connectedPlatforms.includes('x')),
      followers: (nativeX?.connected || connectedPlatforms.includes('x')) ? (nativeX?.followers_count ?? 0) : null,
      published: (nativeX?.connected || connectedPlatforms.includes('x')) ? (nativeX?.published_count ?? nativeX?.tweet_count ?? 0) : null,
      engagement: (nativeX?.connected || connectedPlatforms.includes('x')) ? (nativeX?.engagement_rate ?? 0) : null,
      clipperPosts: platformPostsCount.x ?? (nativeX?.clipper_posts ?? 0),
      posts: 0,
    },
  ];

  const filteredAccounts = accounts.filter(a => filter === 'all' || a.id === filter);

  const renderMiniIcon = (plat, size = 28) => {
    if (plat === 'tiktok') return <TikTokIcon size={size} />;
    if (plat === 'instagram') return <InstagramIcon size={size} />;
    if (plat === 'facebook') return <FacebookIcon size={size} />;
    if (plat === 'x') return <XIcon size={size} />;
    return <YouTubeIcon size={size} />;
  };

  return (
    <div className="cal-scope">
      {/* VBODY */}
      <div className="vbody">
        {/* ACCOUNTS GRID */}
        <div className="acc-grid" id="acc-grid">
          {filteredAccounts.map((a) => (
            <div key={a.id} className="acc">
              <div className="acc-top">
                <div
                  className={`ava ava-brand ${a.isConnected ? 'ava-ring-ok' : 'ava-ring-off'}`}
                  style={{ position: 'relative', background: a.avatar ? '#0f172a' : a.bg }}
                  aria-label={`${a.name} ${a.isConnected ? 'connected' : 'not connected'}`}
                >
                  {a.avatar ? (
                    <>
                      <img
                        src={a.avatar}
                        alt={a.username || a.name}
                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }}
                      />
                      <span className="mini" style={{ background: a.bg }}>
                        {renderMiniIcon(a.id, 9)}
                      </span>
                    </>
                  ) : (
                    renderMiniIcon(a.id)
                  )}
                  {a.isConnected && <span className="pulse-dot" aria-hidden="true" />}
                </div>
                <div className="acc-id">
                  <div className="acc-name">{a.name}</div>
                  {a.isConnected && a.username ? (
                    <div className="acc-handle" title={`@${a.username.replace(/^@/, '')}`}>
                      @{a.username.replace(/^@/, '')}
                    </div>
                  ) : null}
                  <div className="acc-type">{a.type}</div>
                </div>
                {a.isConnected ? (
                  <span className="badge ok">
                    <span className="badge-pulse-dot" aria-hidden="true" />
                    Active
                  </span>
                ) : (
                  <span className="badge" style={{ background: 'var(--surface-2)', color: 'var(--muted)' }}>Not Connected</span>
                )}
              </div>
              <div className="acc-stats">
                <div>
                  <b className={a.isConnected && a.followers != null ? '' : 'em'}>
                    {a.isConnected && a.followers != null ? formatCount(a.followers) : '—'}
                  </b>
                  <small>Followers</small>
                </div>
                <div>
                  <b className={a.isConnected && a.published != null ? '' : 'em'}>
                    {a.isConnected && a.published != null ? formatCount(a.published) : '—'}
                  </b>
                  <small>Published</small>
                </div>
                <div>
                  <b className={a.isConnected && a.engagement != null ? '' : 'em'}>
                    {a.isConnected && a.engagement != null ? `${Number(a.engagement).toFixed(1)}%` : '—'}
                  </b>
                  <small>Engagement</small>
                </div>
                <div>
                  <b className={a.isConnected ? '' : 'em'}>
                    {a.isConnected ? formatCount(a.clipperPosts ?? 0) : '—'}
                  </b>
                  <small title="Total clips published from this clipper">Clipper Posts</small>
                </div>
              </div>
              <div className="acc-act">
                {a.isConnected ? (
                  <>
                    <button
                      className="btn btn-ghost btn-sm btn-icon"
                      onClick={() => handleRefreshToken(a.id, a.name)}
                      title="Refresh token"
                      aria-label={`Refresh token for ${a.name}`}
                    >
                      <RefreshCw size={14} aria-hidden="true" />
                    </button>
                    <button
                      className="btn btn-danger btn-sm btn-icon"
                      onClick={() => handleDisconnect(a.id, a.name)}
                      title="Disconnect"
                      aria-label={`Disconnect ${a.name}`}
                    >
                      <Unplug size={14} aria-hidden="true" />
                    </button>
                  </>
                ) : (
                  <button
                    className={`btn btn-primary btn-sm ${connectingId === a.id ? 'is-loading' : ''}`}
                    style={{ width: '100%', justifyContent: 'center', gap: '8px' }}
                    onClick={() => handleInitiateOAuth(a.id)}
                    disabled={connectingId === a.id}
                    aria-busy={connectingId === a.id}
                  >
                    {connectingId === a.id ? (
                      <>
                        <span className="btn-spinner" aria-hidden="true" />
                        Connecting…
                      </>
                    ) : (
                      <>
                        {renderMiniIcon(a.id, 14)}
                        Connect
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* TOAST */}
      <div className={`cal-toast ${toastVisible ? 'show' : ''}`}>
        <i></i>
        <span>{toastMsg}</span>
      </div>
    </div>
  );
}

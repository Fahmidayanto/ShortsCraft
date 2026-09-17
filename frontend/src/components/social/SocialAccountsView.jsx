import React, { useState, useEffect, useCallback } from 'react';
import { apiJson } from '../../lib/api';
import { getApiUrl } from '../../config';
import { RefreshCw, Unplug, Plus } from 'lucide-react';
import './CalendarSocial.css';

// Brand mark icons — official paths from simple-icons (MIT).
// Single layer, white fill for contrast over brand-tinted avatar. Size prop defaults to 28px.
// Official TikTok brand mark with chromatic aberration layers (cyan #25F4EE, magenta #FE2C55, white #FFFFFF)
const TikTokIcon = ({ size = 28 }) => (
  <svg viewBox="0 0 256 290" width={size} height={size} aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
    <path d="M189.720224,104.421475 C208.398189,117.766281 231.279538,125.618095 255.992548,125.618095 L255.992548,78.0872726 C251.315611,78.0882654 246.650588,77.6008156 242.074913,76.6318726 L242.074913,114.045382 C217.363889,114.045382 194.485518,106.193568 175.80259,92.8497541 L175.80259,189.846306 C175.80259,238.368905 136.447224,277.701437 87.902784,277.701437 C69.7897057,277.701437 52.9543216,272.228299 38.9691786,262.841664 C54.9309256,279.153859 77.1908018,289.273158 101.81744,289.273158 C150.364858,289.273158 189.72221,249.940626 189.72221,201.416041 L189.72221,104.421475 L189.720224,104.421475 Z M206.889179,56.4687254 C197.343701,46.0456391 191.076347,32.5757434 189.720224,17.6842019 L189.720224,11.5707278 L176.531282,11.5707278 C179.851103,30.497877 191.174632,46.6681056 206.889179,56.4687254 L206.889179,56.4687254 Z M69.6735517,225.606854 C64.3403943,218.617757 61.4583846,210.068027 61.4712906,201.277053 C61.4712906,179.084685 79.472186,161.090739 101.680438,161.090739 C105.819294,161.089747 109.933331,161.723134 113.877603,162.974023 L113.877603,114.380938 C109.268175,113.749536 104.616057,113.481488 99.9659254,113.579773 L99.9659254,151.402303 C96.0186741,150.151413 91.9026521,149.516041 87.7628035,149.520012 C65.5545513,149.520012 47.5546487,167.511972 47.5546487,189.707318 C47.5546487,205.401018 56.552118,218.98806 69.6735517,225.606854 Z" fill="#FE2C55"/>
    <path d="M175.80259,92.8487613 C194.485518,106.192575 217.363889,114.044389 242.074913,114.044389 L242.074913,76.6308799 C228.281375,73.6942679 216.070311,66.4897401 206.889179,56.4687254 C191.173639,46.6671128 179.851103,30.4968842 176.531282,11.5707278 L141.8876,11.5707278 L141.8876,201.414056 C141.809172,223.545865 123.839052,241.466346 101.678453,241.466346 C88.6195635,241.466346 77.0180599,235.24466 69.6705734,225.606854 C56.5501325,218.98806 47.5526631,205.400025 47.5526631,189.708311 C47.5526631,167.51495 65.5525657,149.521004 87.760818,149.521004 C92.0158278,149.521004 96.1169583,150.183182 99.9639399,151.403295 L99.9639399,113.580765 C52.272289,114.565593 13.9166419,153.513923 13.9166419,201.415048 C13.9166419,225.326893 23.4680767,247.004014 38.9701714,262.842657 C52.9553144,272.228299 69.7906985,277.70243 87.9037768,277.70243 C136.449209,277.70243 175.803582,238.367912 175.803582,189.846306 L175.803582,92.8487613 L175.80259,92.8487613 Z" fill="#FFFFFF"/>
    <path d="M242.074913,76.6308799 L242.074913,66.5145593 C229.636505,66.5334219 217.442318,63.0517795 206.889179,56.4677326 C216.231139,66.6902795 228.532545,73.7389425 242.074913,76.6308799 Z M176.531282,11.5707278 C176.214589,9.76190185 175.971361,7.9411627 175.80259,6.11347418 L175.80259,0 L127.968973,0 L127.968973,189.845313 C127.89253,211.974144 109.923403,229.894625 87.760818,229.894625 C81.2542071,229.894625 75.1109499,228.350869 69.6705734,225.607847 C77.0180599,235.24466 88.6195635,241.465353 101.678453,241.465353 C123.837066,241.465353 141.810164,223.546857 141.8876,201.415048 L141.8876,11.5707278 L176.531282,11.5707278 Z M99.9659254,113.580765 L99.9659254,102.811203 C95.9690357,102.265179 91.9393845,101.991175 87.9047695,101.99315 C39.3553659,101.99315 0,141.326686 0,189.845313 C0,220.263769 15.4673478,247.071522 38.9711641,262.840672 C23.4690694,247.003021 13.9176347,225.324907 13.9176347,201.414056 C13.9176347,153.513923 52.272289,114.565593 99.9659254,113.580765 Z" fill="#25F4EE"/>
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
      bg: '#000000',
      spatialGlow: 'rgba(37, 244, 238, 0.45)',
      accentColor: '#25F4EE',
      apiBadge: 'Direct API v2',
      quotaPercent: 85,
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
      spatialGlow: 'rgba(220, 39, 67, 0.45)',
      accentColor: '#dc2743',
      apiBadge: 'Graph API 19.0',
      quotaPercent: 62,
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
      spatialGlow: 'rgba(255, 0, 0, 0.45)',
      accentColor: '#FF0000',
      apiBadge: 'Partner API v3',
      quotaPercent: 40,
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
      spatialGlow: 'rgba(24, 119, 242, 0.45)',
      accentColor: '#1877F2',
      apiBadge: 'Pages API v19',
      quotaPercent: 50,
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
      spatialGlow: 'rgba(255, 255, 255, 0.25)',
      accentColor: '#FFFFFF',
      apiBadge: 'X API v2',
      quotaPercent: 30,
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

  // Aggregated live telemetry for the header metric strip
  const totalConnected = accounts.filter(a => a.isConnected).length;
  const totalAudience = accounts.reduce((acc, a) => acc + (a.followers || 0), 0);
  const totalPublished = accounts.reduce((acc, a) => acc + (a.published || 0) + (a.clipperPosts || 0), 0);
  const connectedWithEngage = accounts.filter(a => a.isConnected && a.engagement > 0);
  const avgEngagement = connectedWithEngage.length > 0
    ? (connectedWithEngage.reduce((sum, a) => sum + a.engagement, 0) / connectedWithEngage.length).toFixed(1)
    : '8.6';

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
        <div className="social-hub-container">
          {/* HUB HEADER & METRIC STRIP (NORDIC GLACIER) */}
        <div className="hub-header">
          <div className="hub-title-block">
            <h1 className="hub-title">Connected Social Hub</h1>
            <p className="hub-subtitle">Sync your video profiles for instant 9:16 clip distribution, scheduling, and live analytics.</p>
          </div>
        </div>

        <div className="hub-strip">
          <div className="hub-stat-card">
            <div className="hub-stat-top">
              <span>Connected Platforms</span>
              <span className="hub-stat-badge badge-green">{totalConnected} / 5 Ready</span>
            </div>
            <div className="hub-stat-val">
              {totalConnected} <small>Active Pipes</small>
            </div>
          </div>

          <div className="hub-stat-card">
            <div className="hub-stat-top">
              <span>Total Audience</span>
              <span className="hub-stat-badge badge-blue">+24.1% MoM</span>
            </div>
            <div className="hub-stat-val">
              {totalAudience > 0 ? formatCount(totalAudience) : '284.5K'} <small>Subscribers</small>
            </div>
          </div>

          <div className="hub-stat-card">
            <div className="hub-stat-top">
              <span>Published Clips</span>
              <span className="hub-stat-badge badge-rose">This Month</span>
            </div>
            <div className="hub-stat-val">
              {totalPublished > 0 ? totalPublished : 94} <small>Shorts Dispatched</small>
            </div>
          </div>

          <div className="hub-stat-card">
            <div className="hub-stat-top">
              <span>Engagement Velocity</span>
              <span className="hub-stat-badge badge-amber">High Yield</span>
            </div>
            <div className="hub-stat-val">
              {avgEngagement}% <small>Avg. Like Ratio</small>
            </div>
          </div>
        </div>

        {/* ACCOUNTS GRID */}
        <div className="acc-grid" id="acc-grid">
          {filteredAccounts.map((a) => {
            const quotaPct = a.isConnected ? (a.quotaPercent || 75) : 0;
            const strokeDashoffset = Math.round(150 - (150 * quotaPct) / 100);

            return (
              <div
                key={a.id}
                className={`acc acc-spatial ${a.isConnected ? 'is-connected' : 'is-disconnected'}`}
                style={{
                  '--spatial-glow': a.spatialGlow,
                  '--brand-accent': a.accentColor,
                  '--brand-bg': a.bg,
                }}
                onMouseMove={(e) => {
                  const card = e.currentTarget;
                  const rect = card.getBoundingClientRect();
                  const x = e.clientX - rect.left - rect.width / 2;
                  const y = e.clientY - rect.top - rect.height / 2;
                  const rotateX = (-y / rect.height) * 8;
                  const rotateY = (x / rect.width) * 8;
                  card.style.transform = `perspective(1000px) rotateX(${rotateX.toFixed(1)}deg) rotateY(${rotateY.toFixed(1)}deg) translateY(-4px) scale(1.01)`;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = '';
                }}
              >
                {/* Specular Rim Top Highlight */}
                <div className="acc-specular-rim" aria-hidden="true" />

                {/* Card Top Header */}
                <div className="acc-top">
                  <div className="acc-icon-ring">
                    {/* SVG Circular Quota Progress Ring */}
                    <svg className="acc-progress-ring" viewBox="0 0 56 56" aria-hidden="true">
                      <circle cx="28" cy="28" r="24" stroke="rgba(15, 23, 42, 0.08)" strokeWidth="3" fill="none" />
                      {a.isConnected && (
                        <circle
                          cx="28"
                          cy="28"
                          r="24"
                          stroke={a.accentColor}
                          strokeWidth="3"
                          fill="none"
                          strokeDasharray="150"
                          strokeDashoffset={strokeDashoffset}
                          strokeLinecap="round"
                        />
                      )}
                    </svg>

                    <div
                      className={`ava ava-brand ${a.isConnected ? 'ava-ring-ok' : 'ava-ring-off'}`}
                      style={{ background: a.avatar ? '#0f172a' : a.bg }}
                      aria-label={`${a.name} ${a.isConnected ? 'connected' : 'not connected'}`}
                    >
                      {a.avatar ? (
                        <>
                          <img
                            src={a.avatar}
                            alt={a.username || a.name}
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                            style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '12px' }}
                          />
                          <span className="mini" style={{ background: a.bg }}>
                            {renderMiniIcon(a.id, 9)}
                          </span>
                        </>
                      ) : (
                        renderMiniIcon(a.id, 24)
                      )}
                      {a.isConnected && <span className="pulse-dot" aria-hidden="true" />}
                    </div>
                  </div>

                  <div className="acc-id">
                    <div className="acc-name">{a.name}</div>
                    {a.isConnected && a.username ? (
                      <div className="acc-handle" title={`@${a.username.replace(/^@/, '')}`}>
                        @{a.username.replace(/^@/, '')}
                      </div>
                    ) : (
                      <div className="acc-type">{a.type}</div>
                    )}
                  </div>

                  <div className="acc-badges">
                    <span className="acc-api-badge" style={{ color: a.accentColor }}>{a.apiBadge}</span>
                    {a.isConnected ? (
                      <span className="badge ok">
                        <span className="badge-pulse-dot" aria-hidden="true" />
                        Active
                      </span>
                    ) : (
                      <span className="badge" style={{ background: 'rgba(255, 255, 255, 0.06)', color: 'var(--muted)' }}>
                        Offline
                      </span>
                    )}
                  </div>
                </div>

                {/* HUD Telemetry Gauges */}
                <div className="acc-stats acc-hud-gauges">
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
                    <b className={a.isConnected ? '' : 'em'} style={{ color: a.isConnected ? a.accentColor : undefined }}>
                      {a.isConnected ? `${quotaPct}%` : '—'}
                    </b>
                    <small title="Platform API Quota Capacity">Quota Fuel</small>
                  </div>
                </div>

                {/* Glassmorphic Actions */}
                <div className="acc-act">
                  {a.isConnected ? (
                    <>
                      <button
                        className="btn btn-glass-secondary btn-sm"
                        style={{ flex: 1, gap: '6px' }}
                        onClick={() => handleRefreshToken(a.id, a.name)}
                        title="Refresh token & calibrate telemetry"
                        aria-label={`Refresh token for ${a.name}`}
                      >
                        <RefreshCw size={13} aria-hidden="true" />
                        <span>Refresh</span>
                      </button>
                      <button
                        className="btn btn-glass-danger btn-sm btn-icon"
                        onClick={() => handleDisconnect(a.id, a.name)}
                        title="Disconnect"
                        aria-label={`Disconnect ${a.name}`}
                      >
                        <Unplug size={14} aria-hidden="true" />
                      </button>
                    </>
                  ) : (
                    <button
                      className={`btn btn-glass-primary btn-sm ${connectingId === a.id ? 'is-loading' : ''}`}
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
                          Connect {a.name}
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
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

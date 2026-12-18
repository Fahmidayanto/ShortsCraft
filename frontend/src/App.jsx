import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Upload, Sparkles, Youtube, Instagram, Share2, ChevronDown, Check, Activity, LayoutDashboard, Settings, Plus, History, X, Terminal, Shield, LayoutGrid, Image, Globe, Calendar, AlertTriangle, KeyRound, Bot, Users, Smartphone, ExternalLink, Copy, CheckCircle2, Mail, Loader2, Download, Menu, Lock, Scissors, Bell, CreditCard, ChevronRight, Folder, Zap, PanelLeft, PanelLeftClose, Square, RefreshCw, Home, BarChart3, Layers } from 'lucide-react';
import {
  ActiveJobsMenu,
  KeyInput,
  MediaInput,
  ClipGeneratorStudio,
  StudioClip,
  NordicDashboard,
  McpConnectCard,
  ResultCard,
  ProcessingAnimation,
  ThumbnailStudio,
  SaaShortsTab,
  ExplainerStudioTab,
  UGCGallery,
  ScheduleWeekModal,
  ClipEditor,
  ReframeEditor,
  UsageMeter,
  TopUpModal,
  StarBanner,
  PlanChoiceModal,
  ClipTutorial,
  TrialUpgradeModal,
  LoginModal,
  TrialGate,
  AdvancedBanner,
  HistoryTab,
  CalendarView,
  SocialAccountsView,
  AnalyticsView,
  ProfileMenu,
  NotificationMenu,
} from './components';
import KineticGrid from './components/ui/KineticGrid';
import Modal from './components/ui/Modal';
import CustomSelect from './components/ui/CustomSelect';
import PageTransition from './components/ui/PageTransition';
import { useAuth } from './contexts/AuthContext';
import { apiFetch, apiJson, getToken, QuotaError } from './lib/api';
import { rerunJobPhase } from './services/jobsService';
import { track } from './lib/analytics';
import { getApiUrl } from './config';
import { loadUserPreferences, saveUserPreferences, loadUserKeys, saveUserKey, loadUserJobs } from './lib/userStore';

// Enhanced "Encryption" using XOR + Base64 with a Salt
// This is better than plain Base64 but still client-side.
const SECRET_KEY = import.meta.env.VITE_ENCRYPTION_KEY || "ShortsCraft-Static-Salt-Change-Me";
const ENCRYPTION_PREFIX = "ENC:";

const encrypt = (text) => {
  if (!text) return '';
  try {
    const xor = text.split('').map((c, i) =>
      String.fromCharCode(c.charCodeAt(0) ^ SECRET_KEY.charCodeAt(i % SECRET_KEY.length))
    ).join('');
    return ENCRYPTION_PREFIX + btoa(xor);
  } catch (e) {
    console.error("Encryption failed", e);
    return text;
  }
};

const decrypt = (text) => {
  if (!text) return '';
  if (text.startsWith(ENCRYPTION_PREFIX)) {
    try {
      const raw = text.slice(ENCRYPTION_PREFIX.length);
      // Check if it's plain base64 or our custom XOR (simple try)
      const xor = atob(raw);
      const result = xor.split('').map((c, i) =>
        String.fromCharCode(c.charCodeAt(0) ^ SECRET_KEY.charCodeAt(i % SECRET_KEY.length))
      ).join('');
      return result;
    } catch (e) {
      // Fallback if decryption fails (might be old plain text)
      return '';
    }
  }
  // Backward compatibility: If no prefix, assume old plain text (or return empty if you want to force re-login)
  // For migration: Return text as is, so it populates the field, and next save will encrypt it.
  return text;
};

// Simple TikTok icon sine Lucide might not have it or it varies
const TikTokIcon = ({ size = 16, className = "" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M19.589 6.686a4.793 4.793 0 0 1-3.77-4.245V2h-3.445v13.672a2.896 2.896 0 0 1-5.201 1.743l-.002-.001.002.001a2.895 2.895 0 0 1 3.183-4.51v-3.5a6.329 6.329 0 0 0-5.394 10.692 6.33 6.33 0 0 0 10.857-4.424V8.687a8.182 8.182 0 0 0 4.773 1.526V6.79a4.831 4.831 0 0 1-1.003-.104z" />
  </svg>
);

// Cloud accounts get an auto-generated opaque id (os_<hash>) as username —
// meaningless to the user, so the selector shows connected networks instead.
const isAutoProfileId = (username) => /^os_[0-9a-f]/i.test(username || "");

const formatRetention = (seconds) => {
  if (seconds >= 86400) return `${Math.round(seconds / 86400)} day${seconds >= 172800 ? 's' : ''}`;
  if (seconds >= 3600) return `${Math.round(seconds / 3600)} hour${seconds >= 7200 ? 's' : ''}`;
  return `${Math.max(1, Math.round(seconds / 60))} min`;
};

const ProfileNetworkIcons = ({ profile, size = 12 }) => (
  <span className="flex items-center gap-1.5">
    <span className={profile?.connected?.includes('tiktok') ? 'text-ink' : 'text-muted opacity-40'}>
      <TikTokIcon size={size} />
    </span>
    <span className={profile?.connected?.includes('instagram') ? 'text-ink' : 'text-muted opacity-40'}>
      <Instagram size={size} />
    </span>
    <span className={profile?.connected?.includes('youtube') ? 'text-ink' : 'text-muted opacity-40'}>
      <Youtube size={size} />
    </span>
  </span>
);

const UserProfileSelector = ({ profiles, selectedUserId, onSelect, onConnect }) => {
  const [isOpen, setIsOpen] = useState(false);

  if (!profiles || profiles.length === 0) return null;

  const selectedProfile = profiles.find(p => p.username === selectedUserId) || profiles[0];
  const autoId = isAutoProfileId(selectedProfile?.username);

  return (
    <div className="relative z-50">
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-label="social profile"
        /* Phone: avatar + chevron only. A 180px pill next to the menu button,
           the section title and the minutes meter overflowed a 360px header. */
        className="flex items-center justify-between gap-1 bg-paper2 border border-rule2 rounded-input px-2 sm:px-3 py-2 text-sm text-ink2 hover:bg-paper3 transition-colors sm:min-w-[180px]"
      >
        <span className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-full bg-paper3 border border-rule flex items-center justify-center font-mono text-micro text-brass shrink-0">
            {autoId ? "S" : (selectedProfile?.username?.substring(0, 1).toUpperCase() || "U")}
          </div>
          {autoId ? (
            <span className="hidden sm:flex"><ProfileNetworkIcons profile={selectedProfile} size={13} /></span>
          ) : (
            <span className="hidden sm:block font-medium text-ink truncate max-w-[100px]">{selectedProfile?.username || "Select User"}</span>
          )}
        </span>
        <ChevronDown size={14} className={`text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div className="absolute top-full mt-2 right-0 w-64 card overflow-hidden">
          <div className="max-h-60 overflow-y-auto custom-scrollbar">
            {profiles.map((profile) => (
              <button
                key={profile.username}
                onClick={() => {
                  onSelect(profile.username);
                  setIsOpen(false);
                }}
                className="w-full flex items-center justify-between px-4 py-3 hover:bg-paper3 transition-colors text-left group border-b border-rule last:border-0"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-paper3 flex items-center justify-center font-mono text-micro text-ink border border-rule shrink-0">
                    {isAutoProfileId(profile.username) ? "S" : profile.username.substring(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-ink2 group-hover:text-ink transition-colors truncate">
                      {isAutoProfileId(profile.username)
                        ? `Social profile ${profiles.indexOf(profile) + 1}`
                        : profile.username}
                    </div>
                    <div className="flex gap-2 mt-0.5">
                      {/* Status indicators */}
                      <div className={`flex items-center gap-1 ${profile.connected.includes('tiktok') ? 'text-ink2' : 'text-muted opacity-40'}`}>
                        <TikTokIcon size={10} />
                      </div>
                      <div className={`flex items-center gap-1 ${profile.connected.includes('instagram') ? 'text-ink2' : 'text-muted opacity-40'}`}>
                        <Instagram size={10} />
                      </div>
                      <div className={`flex items-center gap-1 ${profile.connected.includes('youtube') ? 'text-ink2' : 'text-muted opacity-40'}`}>
                        <Youtube size={10} />
                      </div>
                    </div>
                  </div>
                </div>
                {selectedUserId === profile.username && <Check size={14} className="text-brass shrink-0" />}
              </button>
            ))}
          </div>
          {/* For managed users this dropdown otherwise does nothing (one profile,
              nothing to switch) — its real job is being the door to connecting
              the greyed-out networks it displays. */}
          {onConnect && (
            <button
              onClick={() => { setIsOpen(false); onConnect(); }}
              className="w-full flex items-center gap-2 px-4 py-3 text-sm text-brass hover:bg-paper3 transition-colors text-left border-t border-rule"
            >
              <Share2 size={14} /> Connect / manage accounts
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const SESSION_KEY = 'shortscraft_session';
// Matches the self-host JOB_RETENTION_SECONDS default. A restore whose job was
// already purged server-side fails gracefully and clears the saved session.
const SESSION_MAX_AGE = 86400000; // 24 hours

// Mock polling function
const pollJob = (jobId) => apiJson(`/api/status/${jobId}`);

function App() {
  // Cloud auth/billing session (inert when billing is disabled).
  const { billingEnabled, authEnabled, isManaged, isSignedIn, me, user, plan, refreshMe, jobRetentionSeconds, localLlm, serverLlmConfigured } = useAuth();
  const [showLogin, setShowLogin] = useState(false);
  const [showTopUp, setShowTopUp] = useState(false);
  const [showPlanChoice, setShowPlanChoice] = useState(false);
  const [tutorialPhase, setTutorialPhase] = useState(null); // null | intro | coach | celebrate
  const [showTrialUpgrade, setShowTrialUpgrade] = useState(false);
  const [topUpInfo, setTopUpInfo] = useState({});
  // Durable R2 URLs (per clip index) for the current job — used as a fallback when
  // the ephemeral local /videos/ files have been cleaned up (e.g. after a reload).
  const [durableClips, setDurableClips] = useState({});
  const [activeJobsState, setActiveJobsState] = useState({ jobs: [], running: 0, queued: 0 });
  const [topbarMenu, setTopbarMenu] = useState(null);
  const uploadAbortRef = useRef(null);
  const activeUploadIdRef = useRef(null);

  const userName = user?.name || (user?.email ? user.email.split('@')[0] : (localStorage.getItem('os_user_name') || 'Creator'));
  const workspaceName = localStorage.getItem('os_workspace_name') || (user?.email ? `${userName}'s Studio` : 'Personal Studio');
  const workspaceInitials = workspaceName.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'PS';

  const [apiKey, setApiKey] = useState(localStorage.getItem('gemini_key') || '');
  const [llmProvider, setLlmProvider] = useState(() => localStorage.getItem('llm_provider') || 'gemini');
  const [llmBaseUrl, setLlmBaseUrl] = useState(() => localStorage.getItem('llm_base_url') || '');
  const [llmModel, setLlmModel] = useState(() => localStorage.getItem('llm_model') || '');
  const [llmApiKey, setLlmApiKey] = useState(() => localStorage.getItem('llm_api_key') || '');
  // Social API State - Load encrypted or plain
  const [uploadPostKey, setUploadPostKey] = useState(() => {
    const stored = localStorage.getItem('uploadPostKey_v3');
    if (stored) return decrypt(stored);
    return '';
  });
  // ElevenLabs API State - Load encrypted
  const [elevenLabsKey, setElevenLabsKey] = useState(() => {
    const stored = localStorage.getItem('elevenLabsKey_v1');
    if (stored) return decrypt(stored);
    return '';
  });

  // fal.ai API State - Load encrypted
  const [falKey, setFalKey] = useState(() => {
    const stored = localStorage.getItem('falKey_v1');
    if (stored) return decrypt(stored);
    return '';
  });

  const [uploadUserId, setUploadUserId] = useState(() => localStorage.getItem('uploadUserId') || '');
  const [userProfiles, setUserProfiles] = useState([]); // List of {username, connected: []}
  // Post-generation social nudge: shown at the results peak until the user
  // either connects a network or dismisses it. Only 2.7% of cloud users who
  // reach the social flow ever connect an account — this is the moment (clips
  // just appeared) with the best odds of moving that number.
  const [socialNudgeDismissed, setSocialNudgeDismissed] = useState(() => {
    try { return localStorage.getItem('os_social_nudge_dismissed') === '1'; } catch (_) { return false; }
  });
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [jobId, setJobId] = useState(null);
  const [status, setStatus] = useState('idle'); // idle, processing, complete, error
  const [results, setResults] = useState(null);
  const [availablePhases, setAvailablePhases] = useState(null);
  const [clipProgress, setClipProgress] = useState(null);
  const [jobSettings, setJobSettings] = useState(null);
  const [lastProcessRequest, setLastProcessRequest] = useState(null);

  const [historyVideos, setHistoryVideos] = useState([]);
  const [historyCount, setHistoryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiJson('/api/history')
      .then((d) => {
        if (cancelled) return;
        const vids = d.videos || [];
        setHistoryVideos(vids);
        const uniqueJobs = new Set(vids.map(v => v.job_id || v.id));
        setHistoryCount(uniqueJobs.size || vids.length);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [jobId, status]);

  // Hydrate User Preferences, BYOK Keys, and Session State from Neon DB
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadUserPreferences(), loadUserKeys()])
      .then(([prefs, keys]) => {
        if (cancelled) return;
        if (prefs) {
          if (prefs.sidebar_collapsed !== undefined) setSidebarCollapsed(prefs.sidebar_collapsed);
          if (prefs.hook_prefs?.social_nudge_dismissed !== undefined) {
            setSocialNudgeDismissed(prefs.hook_prefs.social_nudge_dismissed);
          }
          if (prefs.editor_settings?.jobId && prefs.editor_settings?.status && prefs.editor_settings.status !== 'idle') {
            const es = prefs.editor_settings;
            setJobId(es.jobId);
            setResults(es.results || null);
            if (es.processingMedia) setProcessingMedia(es.processingMedia);
            else if (!es.noSource) setProcessingMedia({ type: 'server', payload: `/api/source/${es.jobId}` });
            if (es.noSource) setNoSource(true);
            if (es.projectState) setProjectState(es.projectState);
            if (es.activeTab) setActiveTab(es.activeTab);
            setStatus(es.status === 'processing' ? 'processing' : es.status);
          }
        }
        if (keys && Array.isArray(keys)) {
          keys.forEach((k) => {
            if (k.provider === 'gemini') {
              if (k.masked_key && !apiKey) setApiKey(k.masked_key);
            } else if (k.provider === 'elevenlabs') {
              if (k.masked_key) setElevenLabsKey(k.masked_key);
            } else if (k.provider === 'fal') {
              if (k.masked_key) setFalKey(k.masked_key);
            } else if (k.provider === 'uploadpost') {
              if (k.masked_key) setUploadPostKey(k.masked_key);
              if (k.extra_config?.upload_user_id) setUploadUserId(k.extra_config.upload_user_id);
            } else {
              setLlmProvider(k.provider);
              if (k.base_url) setLlmBaseUrl(k.base_url);
              if (k.model_name) setLlmModel(k.model_name);
              if (k.masked_key) setLlmApiKey(k.masked_key);
            }
          });
        }
      })
      .catch((e) => console.warn('[App] Could not load state from DB:', e));
    return () => { cancelled = true; };
  }, [user]);

  // Best clips first. The backend hands them back in transcript order, which
  // buries the strongest one wherever it happens to fall in the video — and
  // the first card is the one people actually watch and publish.
  //
  // The ORIGINAL array position travels with each clip and is what gets passed
  // down as `index`: it is the clip's identity everywhere else (clip_index on
  // /api/subtitle, /api/edit and publishing, the clip-N.mp4 download name, the
  // saved per-clip project state). Sorting the array itself would silently
  // repoint all of that at the wrong clip.
  const rankedClips = useMemo(() => {
    const clips = results?.clips;
    if (!Array.isArray(clips)) return [];
    return clips
      .map((clip, index) => ({ clip, index }))
      .sort((a, b) => {
        const sa = Number.isFinite(a.clip?.predicted_score) ? a.clip.predicted_score : -1;
        const sb = Number.isFinite(b.clip?.predicted_score) ? b.clip.predicted_score : -1;
        // Ties (and clips with no score at all) keep transcript order.
        return sb - sa || a.index - b.index;
      });
  }, [results]);
  // Bulk subtitles: apply one style to every clip of the job (triggered from
  // within a clip's subtitle modal via "apply to all").
  const [bulkSub, setBulkSub] = useState({ running: false, current: 0, total: 0, errors: 0 });
  const [downloadingAll, setDownloadingAll] = useState(false);
  // Pre-flight quality gate: { info: {max_height, min_height, cookies_invalid}, data }
  const [qualityGate, setQualityGate] = useState(null);
  const [logs, setLogs] = useState([]);
  // Collapsed on phones: the log tail is the least useful thing on a 360px
  // screen and it was pushing the actual clips a full scroll down.
  const [processingMedia, setProcessingMedia] = useState(null);
  const [activeTab, setActiveTab] = useState('dashboard'); // dashboard, settings
  // Sub-view inside 'clip' tab: 'studio' (results/editor) or 'generator' (upload/create form)
  const [clipSubView, setClipSubView] = useState('studio');
  const [showOverwriteWarning, setShowOverwriteWarning] = useState(false);
  const [pendingProcessData, setPendingProcessData] = useState(null);
  // Mobile only: the full nav lives in a drawer behind the header's menu button.
  const [navOpen, setNavOpen] = useState(false);

  // Calendar Topbar Contextual States (Unified Header)
  const [calFilter, setCalFilter] = useState('all');
  const [calTimezone, setCalTimezone] = useState('Asia/Jakarta');
  const [calOpenWizardTrigger, setCalOpenWizardTrigger] = useState(0);

  // Social Accounts Topbar Contextual States (Unified Header - Option 1)
  const [socFilter, setSocFilter] = useState('all');
  const [socOpenConnectTrigger, setSocOpenConnectTrigger] = useState(0);
  const [socOpenConfigTrigger, setSocOpenConfigTrigger] = useState(0);

  // Collapsible sidebar state (persisted in localStorage)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('os_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setSidebarCollapsed(prev => {
      const next = !prev;
      saveUserPreferences({ sidebar_collapsed: next });
      return next;
    });
  };

  // Keyboard shortcut Ctrl+B or Cmd+B to toggle sidebar
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
  // Reopened-project state (paid mode): per-clip {index, server_file, active_layers}
  // restored from the backend so ResultCards resume editing where they left off.
  const [projectState, setProjectState] = useState(null);
  // True when the current job was reopened from the library: its source video
  // was never persisted, so the session must not fall back to /api/source.
  const [noSource, setNoSource] = useState(false);

  const [showScheduleWeek, setShowScheduleWeek] = useState(false);
  // Clip editor overlay: index of the clip being edited, or null.
  const [editingClip, setEditingClip] = useState(null);
  const [reframingClip, setReframingClip] = useState(null);

  // Silent-success "saved" states for the settings key inputs (design.md: no alert popups)
  const [elevenLabsSaved, setElevenLabsSaved] = useState(false);
  const [falSaved, setFalSaved] = useState(false);

  // Sync state for original video playback

  // --- Project persistence (paid mode) ---
  // Debounced sync of each clip's browser-only edit state (Remotion layers +
  // current server file) to the backend, so a reopened project resumes intact.
  const clipStateSync = useRef({ jobId: null, pending: {}, files: {}, timer: null });
  // Read by in-flight async chases to notice that the user moved on to another job.
  const jobIdRef = useRef(jobId);
  useEffect(() => { jobIdRef.current = jobId; }, [jobId]);

  const flushClipState = () => {
    const s = clipStateSync.current;
    if (s.timer) { clearTimeout(s.timer); s.timer = null; }
    const entries = Object.entries(s.pending);
    if (!s.jobId || entries.length === 0) return;
    const clips = entries.map(([i, v]) => ({
      index: Number(i),
      active_layers: v.activeLayers,
      server_file: v.serverVideoFile,
    }));
    s.pending = {};
    apiFetch(`/api/projects/${s.jobId}/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clips }),
    }).catch(() => {});
  };

  // One /api/history read, reduced to this job's clips.
  const fetchDurableMap = async () => {
    const d = await apiJson('/api/history');
    const map = {};
    for (const v of (d.videos || [])) {
      if (v.job_id === jobId && v.clip_index != null) map[v.clip_index] = { url: v.view_url, filename: v.filename };
    }
    return map;
  };

  // A server-side edit rewrites the clip's file while the R2 re-archive behind it
  // is still in flight (_archive_clip_edit_bg is fire-and-forget), so the durable
  // map goes stale and the card falls back to streaming from the API. Re-read the
  // map on a backoff until the archived name matches the clip's new file, then it
  // can play from R2 again. Gives up quietly: staying on /videos is correct, just
  // slower, and is exactly what happens for self-hosted users all the time.
  const chaseDurableFile = async (index, expectedFile) => {
    const forJob = jobId;
    for (const delay of [2500, 6000, 15000, 30000]) {
      await new Promise((r) => setTimeout(r, delay));
      if (jobIdRef.current !== forJob) return;
      let map;
      try { map = await fetchDurableMap(); } catch { return; }
      // A new job started mid-chase: this map describes the old one, so dropping
      // it here keeps it from overwriting the new job's URLs.
      if (jobIdRef.current !== forJob) return;
      setDurableClips(map);
      if (map[index]?.filename === expectedFile) return;
    }
  };

  const handleClipStateChange = (index, state) => {
    if (!isManaged || !jobId) return;
    const s = clipStateSync.current;
    if (s.jobId !== jobId) { s.pending = {}; s.files = {}; s.jobId = jobId; }
    s.pending[index] = state;
    // Cards report on mount too, so only an actual change of server file means an
    // edit just landed. The first report per clip is the mount, never a chase.
    const files = s.files || (s.files = {});
    const file = state?.serverVideoFile;
    if (file && files[index] !== file) {
      const isMount = files[index] === undefined;
      files[index] = file;
      if (!isMount) chaseDurableFile(index, file);
    }
    if (s.timer) clearTimeout(s.timer);
    s.timer = setTimeout(flushClipState, 2000);
  };

  // A recut replaced the clip's server file with a fresh render (burned layers
  // reset), so update the results, the reopened-project state and the synced
  // per-clip edit state, and let the ResultCard remount from the new file.
  const handleClipRerendered = (index, data) => {
    const newFile = (data.new_video_url || '').split('/').pop();
    setResults((prev) => {
      if (!prev?.clips?.[index]) return prev;
      const clips = prev.clips.slice();
      clips[index] = {
        ...clips[index],
        video_url: data.new_video_url,
        start: data.start,
        end: data.end,
        recipe: data.recipe,
      };
      return { ...prev, clips };
    });
    setProjectState((prev) => {
      if (!prev?.clips) return prev;
      return {
        ...prev,
        clips: prev.clips.map((c) => (c.index === index
          ? { ...c, server_file: newFile, active_layers: null }
          : c)),
      };
    });
    // The old durable R2 object is deleted when the recut is archived, so the
    // stale URL would 404 as a fallback; drop it until the next refresh.
    setDurableClips((prev) => {
      if (!(index in prev)) return prev;
      const next = { ...prev };
      delete next[index];
      return next;
    });
    handleClipStateChange(index, { activeLayers: null, serverVideoFile: newFile });
  };

  const handleClipUpdated = (index, newVideoUrl) => {
    const newFile = (newVideoUrl || '').split('/').pop();
    setResults((prev) => {
      if (!prev?.clips?.[index]) return prev;
      const clips = prev.clips.slice();
      clips[index] = {
        ...clips[index],
        video_url: newVideoUrl,
      };
      return { ...prev, clips };
    });
    setProjectState((prev) => {
      if (!prev?.clips) return prev;
      return {
        ...prev,
        clips: prev.clips.map((c) => (c.index === index
          ? { ...c, server_file: newFile }
          : c)),
      };
    });
    handleClipStateChange(index, { activeLayers: null, serverVideoFile: newFile });
  };

  // Reopen an archived project from the History tab: the backend re-downloads
  // its files from R2 into the server's working dir and returns the full state.
  const restoreProject = async (projectJobId) => {
    const data = await apiJson(`/api/projects/${projectJobId}/restore`, { method: 'POST' });
    flushClipState();
    setProjectState(data.project_state || null);
    setNoSource(data.has_source === false);
    setJobId(data.job_id);
    setResults(data.result || null);
    setLogs(['Project restored from your library.']);
    const clips = data.result?.clips || [];
    const firstClip = clips[0] || null;
    const firstThumb = firstClip?.thumbnail_url || firstClip?.thumbnail || null;
    setProcessingMedia({
      type: 'server',
      sourceName: data.title || firstClip?.video_title_for_youtube_short || firstClip?.title || 'Restored project',
      thumbnail: firstThumb,
      payload: data.has_source ? `/api/source/${data.job_id}` : (firstClip?.video_url || null),
    });
    setQualityGate(null);
    setStatus('complete');
    setActiveTab('clip');
    setClipSubView('studio');
  };

  // Apply one subtitle style to every clip of the job, sequentially.
  const handleBulkSubtitles = async (options) => {
    const clips = results?.clips || [];
    const total = clips.length;
    if (!total) return;
    setBulkSub({ running: true, current: 0, total, errors: 0 });
    let errors = 0;
    for (let i = 0; i < total; i++) {
      setBulkSub({ running: true, current: i + 1, total, errors });
      try {
        const res = await apiFetch('/api/subtitle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            job_id: jobId,
            clip_index: i,
            position: options.position,
            font_size: options.fontSize,
            font_name: options.fontName,
            font_color: options.fontColor,
            border_color: options.borderColor,
            border_width: options.borderWidth,
            bg_color: options.bgColor,
            bg_opacity: options.bgOpacity,
            style: options.style || 'classic',
            highlight_color: options.highlightColor || '#FFD700',
            effect: options.effect || 'none',
            base_opacity: options.baseOpacity ?? 1.0,
            uppercase: options.uppercase || false,
            // Chain from the clip's current server file (its video_url basename).
            input_filename: (clips[i].video_url || '').split('/').pop(),
          }),
        });
        if (!res.ok) errors++;
      } catch {
        errors++;
      }
    }
    setBulkSub({ running: false, current: total, total, errors });
    refreshMe();
    // Refresh results so each ResultCard picks up its new subtitled video_url.
    try {
      const data = await pollJob(jobId);
      if (data.result) setResults(data.result);
    } catch { /* keep current results */ }
  };

  const handleDownloadAll = async () => {
    if (!jobId) return;
    const clips = Array.isArray(results?.clips) ? results.clips : [];
    if (!clips.length) return;

    const needsAuth = Boolean(authEnabled && getToken());
    setDownloadingAll(true);
    try {
      for (let i = 0; i < clips.length; i++) {
        const clip = clips[i];
        const rawTitle = clip?.video_title_for_youtube_short || clip?.title || `clip_${i + 1}`;
        const safeSlug = String(rawTitle).replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 55);
        const filename = safeSlug ? `clip_${String(i + 1).padStart(2, '0')}_${safeSlug}.mp4` : `clip_${String(i + 1).padStart(2, '0')}.mp4`;
        const downloadPath = `/api/jobs/${encodeURIComponent(jobId)}/clips/${i}/download`;

        if (!needsAuth) {
          // Direct native MP4 attachment download (Content-Disposition: attachment) — zero RAM buffering, no ZIP
          const a = document.createElement('a');
          a.href = getApiUrl(downloadPath);
          a.download = filename;
          a.rel = 'noopener noreferrer';
          document.body.appendChild(a);
          a.click();
          a.remove();
        } else {
          const res = await apiFetch(downloadPath);
          if (!res.ok) throw new Error(await res.text());
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }

        if (i < clips.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
    } catch (e) {
      alert(`Download failed: ${e.message}`);
    } finally {
      setDownloadingAll(false);
    }
  };

  // Session Recovery: Restore on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SESSION_KEY);
      if (!saved) return;
      const session = JSON.parse(saved);
      if (Date.now() - session.timestamp > SESSION_MAX_AGE) {
        localStorage.removeItem(SESSION_KEY);
        return;
      }
      if (session.jobId && session.status && session.status !== 'idle') {
        setJobId(session.jobId);
        setResults(session.results || null);
        // Restore the source preview. Older sessions (or uploads) saved no
        // media, so fall back to the backend-served source for this job —
        // except for reopened projects, whose source was never persisted.
        if (session.processingMedia) setProcessingMedia(session.processingMedia);
        else if (!session.noSource) setProcessingMedia({ type: 'server', payload: `/api/source/${session.jobId}` });
        if (session.noSource) setNoSource(true);
        if (session.projectState) setProjectState(session.projectState);
        if (session.activeTab) setActiveTab(session.activeTab);
        // If was processing, resume polling; if complete/error, just show results
        setStatus(session.status === 'processing' ? 'processing' : session.status);
      }
    } catch (e) {
      localStorage.removeItem(SESSION_KEY);
    }
  }, []);

  // Session Recovery: Save state changes to Neon DB
  useEffect(() => {
    if (status === 'idle') {
      saveUserPreferences({ editor_settings: {} });
      return;
    }
    let persistMedia = null;
    if (processingMedia?.type === 'url') persistMedia = processingMedia;
    else if (processingMedia && jobId) {
      persistMedia = {
        ...processingMedia,
        type: 'server',
        payload: `/api/source/${jobId}`,
        sourceName: processingMedia.payload?.name || processingMedia.sourceName,
      };
    }
    const sessionData = {
      jobId,
      status,
      results,
      processingMedia: persistMedia,
      activeTab,
      noSource,
      projectState,
      timestamp: Date.now(),
    };
    saveUserPreferences({ editor_settings: sessionData });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, status, results, activeTab, noSource, projectState]);

  useEffect(() => {
    if (apiKey && !apiKey.includes('••')) {
      saveUserKey('gemini', apiKey);
    }
  }, [apiKey]);

  useEffect(() => {
    if (uploadPostKey && !uploadPostKey.includes('••')) {
      saveUserKey('uploadpost', uploadPostKey, '', '', { upload_user_id: uploadUserId });
    }
  }, [uploadPostKey, uploadUserId]);

  useEffect(() => {
    if (elevenLabsKey && !elevenLabsKey.includes('••')) {
      saveUserKey('elevenlabs', elevenLabsKey);
    }
  }, [elevenLabsKey]);

  useEffect(() => {
    if (falKey && !falKey.includes('••')) {
      saveUserKey('fal', falKey);
    }
  }, [falKey]);

  useEffect(() => {
    if ((uploadPostKey || isManaged) && userProfiles.length === 0) {
      fetchUserProfiles({ silent: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadPostKey, isManaged]);

  // For managed users, fetch the durable R2 URLs of the current job's clips. The
  // preview player prefers them (free egress, edge-served, and not competing with
  // the renders for the API process), and falls back to /videos when the local
  // file is newer than the archived one or the signed link fails.
  // Kept fresh by chaseDurableFile after each edit and by the completion chase
  // below; until either lands, the card just streams from /videos.
  useEffect(() => {
    if (!isManaged || !jobId || !(results?.clips?.length)) { setDurableClips({}); return; }
    let cancelled = false;
    fetchDurableMap()
      .then((map) => { if (!cancelled) setDurableClips(map); })
      .catch(() => {});
    return () => { cancelled = true; };
    // Keyed on the clip COUNT, not on results: the status poll hands back a new
    // results object every couple of seconds while the job runs, and this used to
    // re-read the history on every one of them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManaged, jobId, results?.clips?.length]);

  // A job is marked complete BEFORE _archive_managed_job has finished uploading
  // (app.py:878), so the read above can land while R2 still has nothing for it and
  // every card would stream from the API for the rest of the session. Chase until
  // all clips have a durable copy.
  useEffect(() => {
    const count = results?.clips?.length || 0;
    if (!isManaged || !jobId || status !== 'complete' || !count) return;
    let cancelled = false;
    (async () => {
      for (const delay of [0, 3000, 8000, 20000, 40000]) {
        if (delay) await new Promise((r) => setTimeout(r, delay));
        if (cancelled) return;
        let map;
        try { map = await fetchDurableMap(); } catch { return; }
        if (cancelled) return;
        setDurableClips(map);
        if (Object.keys(map).length >= count) return;
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManaged, jobId, status, results?.clips?.length]);

  const refreshActiveJobs = async () => {
    try {
      const data = await apiJson('/api/jobs/active');
      if (data && Array.isArray(data.jobs)) {
        setActiveJobsState({
          jobs: data.jobs,
          running: Number(data.running || 0),
          queued: Number(data.queued || 0),
        });
      }
    } catch {
      // Silent: keep last known active jobs snapshot on transient network blips
    }
  };

  useEffect(() => {
    let active = true;
    const poll = () => {
      if (!active || document.hidden) return;
      refreshActiveJobs();
    };
    poll();
    const timer = setInterval(poll, 5000);
    const onVisible = () => {
      if (!document.hidden) poll();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, status]);

  useEffect(() => {
    if (status !== 'processing' || !jobId) return;
    let cancelled = false;
    let polling = false;
    const checkStatus = async () => {
      if (polling) return;
      polling = true;
      try {
        const data = await pollJob(jobId);
        if (cancelled) return;
        if (data.result) setResults(data.result);
        if (data.available_phases) setAvailablePhases(data.available_phases);
        if (data.clip_progress) setClipProgress(data.clip_progress);
        if (data.job_settings) setJobSettings(data.job_settings);
        if (Array.isArray(data.logs)) setLogs(data.logs);
        if (data.status === 'completed') {
          setStatus('complete');
          refreshMe().catch(() => {});
        } else if (data.status === 'failed' || data.status === 'cancelled') {
          setStatus('error');
          if (data.error) setLogs(previous => [...previous, data.error]);
          refreshMe().catch(() => {});
        }
      } catch (error) {
        if (cancelled) return;
        if ([401, 403, 404].includes(error.status)) setStatus('error');
        const message = `Status tidak dapat diperbarui: ${error.message}`;
        setLogs(previous => previous.at(-1) === message ? previous : [...previous, message]);
      } finally {
        polling = false;
      }
    };
    checkStatus();
    const interval = setInterval(checkStatus, 2000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [status, jobId, refreshMe]);

  useEffect(() => {
    if (!jobId || (status !== 'complete' && status !== 'error')) return;
    let cancelled = false;
    pollJob(jobId)
      .then((data) => {
        if (!cancelled && data?.available_phases) {
          setAvailablePhases(data.available_phases);
        if (data.clip_progress) setClipProgress(data.clip_progress);
        if (data.job_settings) setJobSettings(data.job_settings);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [jobId, status]);


  // silent: background auto-fetch — never alert(), just log. Managed users need
  // no local key (the server resolves its own); BYOK sends the header.
  const fetchUserProfiles = async ({ silent = false } = {}) => {
    if (!uploadPostKey && !isManaged) return;
    try {
      const res = await apiFetch('/api/social/user', {
        headers: uploadPostKey ? { 'X-Upload-Post-Key': uploadPostKey } : {}
      });
      if (!res.ok) throw new Error("Failed to fetch");
      const data = await res.json();
      if (data.profiles && data.profiles.length > 0) {
        setUserProfiles(data.profiles);
        // Auto select first if none selected
        if (!uploadUserId) {
          setUploadUserId(data.profiles[0].username);
        }
      } else if (!silent) {
        alert("No profiles found for this API Key.");
      }
    } catch (e) {
      if (!silent) alert("Error fetching User Profiles. Please check key.");
      console.error(e);
    }
  };

  // Hosted is paid-only (no BYOK core). Self-host uses BYOK keys.
  // `keysMissing` now means "self-host BYOK keys missing" — it never fires on hosted.
  // A self-hosted server running the moment picker on Gemini, local LLM, or custom endpoint
  const effectiveProvider = llmProvider || localStorage.getItem('llm_provider') || 'gemini';
  const effectiveBaseUrl = (llmBaseUrl || localStorage.getItem('llm_base_url') || '').trim();
  const effectiveGeminiKey = (apiKey || localStorage.getItem('gemini_key') || '').trim();
  const llmOk = (effectiveProvider === 'gemini' && !!effectiveGeminiKey) ||
                (effectiveProvider !== 'gemini' && !!effectiveBaseUrl) ||
                !!localLlm ||
                !!serverLlmConfigured;
  const geminiOk = llmOk;
  const keysMissing = !billingEnabled && !geminiOk;
  const needsPlan = billingEnabled && !isManaged;   // hosted, signed-out or no active plan/trial

  // Fresh sign-up: Clip Generator tutorial (AuthContext set os_show_clip_tutorial
  // after the auth redirect). QA: #app?tutorial=1. Resume coach if they refreshed
  // mid-job. Runs once on mount so a later isSignedIn flip cannot reset intro→coach.
  useEffect(() => {
    let showTutorial = false;
    let resumeCoach = false;
    try {
      const q = new URLSearchParams((window.location.hash.split('?')[1] || ''));
      const qa = q.get('tutorial');
      if (qa === '1') showTutorial = true;
      if (qa === 'coach') resumeCoach = true;
      if (qa === 'celebrate') { setTutorialPhase('celebrate'); return; }
      if (localStorage.getItem('os_show_clip_tutorial') === '1') showTutorial = true;
      if (localStorage.getItem('os_clip_tutorial') === 'coach') resumeCoach = true;
    } catch (_) { /* ignore */ }
    if (showTutorial) {
      setTutorialPhase('intro');
      setActiveTab('dashboard');
    } else if (resumeCoach) {
      setTutorialPhase('coach');
      setActiveTab('dashboard');
    }
  }, []);

  // Legacy: an older build may still have set os_show_plan_choice. Don't open it
  // on top of the tutorial.
  useEffect(() => {
    if (tutorialPhase) return;
    if (!(billingEnabled && isSignedIn)) return;
    let showPlans = false;
    try { showPlans = localStorage.getItem('os_show_plan_choice') === '1'; } catch (_) { /* ignore */ }
    if (showPlans) {
      setShowPlanChoice(true);
      try { localStorage.removeItem('os_show_plan_choice'); } catch (_) { /* ignore */ }
    }
  }, [billingEnabled, isSignedIn, tutorialPhase]);

  const tutorialLock = tutorialPhase === 'intro' || tutorialPhase === 'coach' || tutorialPhase === 'celebrate';

  useEffect(() => {
    if (tutorialLock && activeTab !== 'dashboard') setActiveTab('dashboard');
  }, [tutorialLock, activeTab]);

  useEffect(() => {
    if (tutorialPhase === 'coach' && status === 'complete' && (results?.clips?.length > 0)) {
      setTutorialPhase('celebrate');
      track('ClipTutorialCompleted', { props: { clips: results.clips.length } });
    }
  }, [tutorialPhase, status, results]);

  const finishTutorial = () => {
    try { localStorage.setItem('os_clip_tutorial', 'done'); } catch (_) { /* ignore */ }
    try { localStorage.removeItem('os_show_clip_tutorial'); } catch (_) { /* ignore */ }
    setTutorialPhase(null);
  };
  const startTutorial = () => {
    try { localStorage.setItem('os_clip_tutorial', 'coach'); } catch (_) { /* ignore */ }
    try { localStorage.removeItem('os_show_clip_tutorial'); } catch (_) { /* ignore */ }
    track('ClipTutorialStarted');
    setTutorialPhase('coach');
    setActiveTab('dashboard');
  };
  const skipTutorial = () => {
    track('ClipTutorialSkipped', { props: { phase: tutorialPhase } });
    finishTutorial();
  };
  // Included in the plan (fully managed, no keys): Clip Generator + YouTube Studio.
  // Advanced (bring your own fal.ai + ElevenLabs keys): AI Shorts + AI Agent.
  const INCLUDED_TOOL_TABS = ['dashboard', 'thumbnails'];
  const ADVANCED_TOOL_TABS = ['saasshorts', 'ai-agent'];
  const TOOL_NAMES = { dashboard: 'the Clip Generator', thumbnails: 'the YouTube Studio' };
  const gateThisTab = needsPlan && INCLUDED_TOOL_TABS.includes(activeTab);      // included tool, no plan yet
  const advancedThisTab = billingEnabled && ADVANCED_TOOL_TABS.includes(activeTab); // BYOK-notice tools

  // Social nudge visibility: managed users with clips on screen and no network
  // connected yet. userProfiles being empty (not yet fetched / none created)
  // also counts as "not connected" — that is the 97% case.
  const connectedSocials = ((userProfiles.find((p) => p.username === uploadUserId) || userProfiles[0])?.connected) || [];
  const showSocialNudge = isManaged && !socialNudgeDismissed && connectedSocials.length === 0 && !tutorialLock;

  // One Seen event per job, only when the banner actually rendered.
  const socialNudgeSeenRef = useRef(null);
  useEffect(() => {
    if (status === 'complete' && (results?.clips?.length > 0) && showSocialNudge && socialNudgeSeenRef.current !== jobId) {
      socialNudgeSeenRef.current = jobId;
      track('SocialNudgeSeen', { props: { clips: results.clips.length } });
    }
  }, [status, results, showSocialNudge, jobId]);

  // Managed users connect their socials via Upload-Post's branded hosted page.
  const handleConnectSocials = async () => {
    try {
      const { access_url } = await apiJson('/api/social/connect', { method: 'POST' });
      // Same tab so the connect page's redirectUrl brings the user back into the app.
      if (access_url) window.location.href = access_url;
    } catch (e) {
      alert('Could not open the connection page. Please try again.');
    }
  };

  // Open the Upload-Post white-label page (which includes the scheduling calendar)
  // in a new tab, for consulting/managing scheduled posts from the dashboard.
  const handleOpenCalendar = async () => {
    try {
      const { access_url } = await apiJson('/api/social/connect', { method: 'POST' });
      if (access_url) window.open(access_url, '_blank', 'noopener');
    } catch (e) {
      alert('Could not open the calendar. Please try again.');
    }
  };

  const handleProcessRequest = (data, forceLowQuality = false) => {
    // Jika masih ada sesi klip aktif, cegah penimpaan tanpa konfirmasi user
    if (status === 'complete' && results?.clips?.length > 0) {
      setPendingProcessData({ data, forceLowQuality });
      setShowOverwriteWarning(true);
      return;
    }
    setClipSubView('studio');
    handleProcess(data, forceLowQuality);
  };

  const handleConfirmOverwrite = () => {
    const pending = pendingProcessData;
    setShowOverwriteWarning(false);
    setPendingProcessData(null);
    handleReset();
    if (pending?.data) {
      setClipSubView('studio');
      handleProcess(pending.data, pending.forceLowQuality);
    }
  };

  const handleProcess = async (data, forceLowQuality = false) => {
    setLastProcessRequest({ data, forceLowQuality });
    setClipSubView('studio');
    // Hosted: must be signed in AND on an active plan/trial. Self-host: BYOK keys.
    if (billingEnabled) {
      if (!isSignedIn) { setShowLogin(true); return; }
      if (!isManaged) { window.location.hash = '#/pricing'; return; }
    } else if (keysMissing) {
      setShowKeyModal(true);
      return;
    }
    setJobId(null);
    setStatus('processing');
    setLogs(["Starting process..."]);
    setResults(null);
    setAvailablePhases(null);
    setClipProgress(null);
    setJobSettings(null);
    // Studio handovers have no local media object; the preview switches to the
    // backend-served source once the job id is known.
    setProcessingMedia(data.type === 'thumbnail_session' ? null : data);
    setQualityGate(null);
    setProjectState(null);
    setNoSource(false);

    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
    }
    const controller = new AbortController();
    const { signal } = controller;
    uploadAbortRef.current = controller;
    activeUploadIdRef.current = null;

    try {
      let body;
      const curProvider = llmProvider || localStorage.getItem('llm_provider') || 'gemini';
      const curBaseUrl = (llmBaseUrl || localStorage.getItem('llm_base_url') || '').trim();
      const curModel = (llmModel || localStorage.getItem('llm_model') || '').trim();
      const curApiKey = (llmApiKey || localStorage.getItem('llm_api_key') || '').trim();
      const curGeminiKey = (apiKey || localStorage.getItem('gemini_key') || '').trim();

      // BYOK sends Gemini or custom LLM headers; managed users rely on bearer token
      const cleanHeader = (s) => (s ? String(s).replace(/[^\x00-\xFF]/g, '').trim() : '');
      const headers = {};
      const safeGeminiKey = cleanHeader(curGeminiKey);
      if (safeGeminiKey) headers['X-Gemini-Key'] = safeGeminiKey;
      if (curProvider && curProvider !== 'gemini') {
        headers['X-LLM-Provider'] = cleanHeader(curProvider);
        if (curBaseUrl) headers['X-LLM-Base-Url'] = cleanHeader(curBaseUrl);
        if (curModel) headers['X-LLM-Model'] = cleanHeader(curModel);
        if (curApiKey) headers['X-LLM-Api-Key'] = cleanHeader(curApiKey);
      }

      // Resolve clip count & duration targets from either direct props or Studio payload
      let resolvedTargetClips = data.targetClips || null;
      if (resolvedTargetClips == null && data.clipCount) {
        if (data.clipCount === 'single') resolvedTargetClips = 1;
        else if (data.clipCount === 'all') resolvedTargetClips = 8;
        else if (data.clipCount === 'custom' && data.customClipCount) {
          resolvedTargetClips = Math.min(15, Math.max(1, parseInt(data.customClipCount, 10) || 4));
        }
      }

      let resolvedMinSec = data.clipMinSeconds || null;
      let resolvedMaxSec = data.clipMaxSeconds || null;
      if (resolvedMinSec == null && data.clipLength && typeof data.clipLength === 'string') {
        const parts = data.clipLength.split('-').map(Number);
        if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
          resolvedMinSec = parts[0];
          resolvedMaxSec = parts[1];
        }
      }

      // Advanced generation controls: only sent when the user set them, so the
      // default request stays byte-identical to the pre-feature one.
      const advanced = {
        target_clips: resolvedTargetClips,
        clip_min_seconds: resolvedMinSec,
        clip_max_seconds: resolvedMaxSec,
        // Sent explicitly both ways: absent means off for raw API callers,
        // but the dashboard always states the user's choice.
        auto_hook: data.autoHook ? '1' : '0',
        auto_hook_style: data.autoHook ? (data.autoHookStyle || 'classic') : null,
        motion_graphics: data.motionGraphics ? '1' : '0',
        // Resolve layout choice: 'dynamic' -> 'punch_in', 'speaker' -> 'side_punch' (if side punch active) or 'none' (single face lock)
        layouts: (() => {
          if (!data.layout || data.layout === 'auto') return null;
          if (data.layout === 'dynamic') return 'punch_in';
          if (data.layout === 'speaker') {
            return (data.side_punch || data.sidePunch) ? 'side_punch' : 'none';
          }
          return data.layout;
        })(),
        side_punch: (data.side_punch || data.sidePunch) ? '1' : '0',
        caption_preset: data.captionPreset || null,
        curation_focus: data.clipTone || null,
        topic_focus: data.topicFocus || null,
        language: data.clipLang && data.clipLang !== 'bilingual' ? data.clipLang : null,
        hypit_blueprint: data.hypitBlueprint ? (typeof data.hypitBlueprint === 'string' ? data.hypitBlueprint : JSON.stringify(data.hypitBlueprint)) : null,
      };

      const customLlmPayload = curProvider && curProvider !== 'gemini' ? {
        llm_provider: curProvider,
        llm_base_url: curBaseUrl || null,
        llm_model: curModel || null,
        llm_api_key: curApiKey || null,
      } : {};

      if (data.type === 'url') {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify({
          url: data.payload,
          acknowledged: !!data.acknowledged,
          output_format: data.outputFormat || 'auto',
          force_low_quality: forceLowQuality,
          ...customLlmPayload,
          ...Object.fromEntries(Object.entries(advanced).filter(([, v]) => v != null)),
        });
      } else if (data.type === 'thumbnail_session') {
        // Handover from Thumbnail Studio (issue #68): the video and transcript
        // already live server-side, keyed by the Studio session.
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify({
          thumbnail_session_id: data.payload,
          acknowledged: !!data.acknowledged,
          output_format: data.outputFormat || 'auto',
          ...customLlmPayload,
          ...Object.fromEntries(Object.entries(advanced).filter(([, v]) => v != null)),
        });
      } else {
        let fileBlob = data.payload;
        if (typeof fileBlob === 'string' && fileBlob.includes('/api/source/')) {
          setLogs(l => [...l, 'Fetching previous source video from server to retry...']);
          const sourceResp = await fetch(getApiUrl(fileBlob), { signal });
          if (!sourceResp.ok) {
            throw new Error('Previous source video is no longer available on the server. Please upload your video file again.');
          }
          fileBlob = await sourceResp.blob();
        }

        if (!(fileBlob instanceof Blob)) {
          throw new Error('Source video file is missing or invalid. Please select your video file again.');
        }

        const safeName = data.sourceName || data.payload?.name || 'source_video.mp4';
        const CHUNK_SIZE = 80 * 1024 * 1024;
        const totalBytes = fileBlob.size;
        const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);

        const updateUploadLog = (line) => {
          setLogs((prev) => {
            if (prev.length > 0 && prev[prev.length - 1].startsWith('Uploading video...')) {
              return [...prev.slice(0, -1), line];
            }
            return [...prev, line];
          });
        };

        let uploadedId = null;
        let useLegacyUpload = false;

        try {
          updateUploadLog(`Uploading video... 0% (0.0 / ${totalMb} MB)`);
          const initRes = await apiFetch('/api/uploads', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: safeName }),
            signal,
          });
          if (initRes.status === 404 || initRes.status === 405) {
            useLegacyUpload = true;
          } else if (!initRes.ok) {
            const errTxt = await initRes.text();
            throw new Error(errTxt || `Failed to initialize upload (${initRes.status})`);
          } else {
            const { upload_id: slotId } = await initRes.json();
            activeUploadIdRef.current = slotId;
            let offset = 0;

            while (offset < totalBytes) {
              if (signal.aborted) {
                throw new DOMException('Upload cancelled', 'AbortError');
              }
              const end = Math.min(offset + CHUNK_SIZE, totalBytes);
              const chunk = fileBlob.slice(offset, end);
              const isFinal = end >= totalBytes;
              const chunkUrl = `/api/uploads/${encodeURIComponent(slotId)}/chunk?offset=${offset}&final=${isFinal ? 'true' : 'false'}`;

              let sent = false;
              let lastErr = null;
              for (let attempt = 1; attempt <= 3; attempt++) {
                if (signal.aborted) {
                  throw new DOMException('Upload cancelled', 'AbortError');
                }
                try {
                  const chunkRes = await apiFetch(chunkUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/octet-stream' },
                    body: chunk,
                    signal,
                  });
                  if (chunkRes.status === 404 || chunkRes.status === 405) {
                    useLegacyUpload = true;
                    break;
                  }
                  if (chunkRes.ok) {
                    sent = true;
                    break;
                  }
                  const errTxt = await chunkRes.text();
                  const retryable = [502, 503, 504, 524, 429].includes(chunkRes.status);
                  lastErr = new Error(errTxt || `Chunk upload failed (${chunkRes.status})`);
                  if (!retryable || attempt === 3) throw lastErr;
                } catch (e) {
                  if (e?.name === 'AbortError' || signal.aborted) throw e;
                  lastErr = e;
                  if (attempt === 3) throw lastErr;
                }
                await new Promise((resolve, reject) => {
                  const timer = setTimeout(() => {
                    signal.removeEventListener('abort', onAbort);
                    resolve();
                  }, attempt * 1500);
                  const onAbort = () => {
                    clearTimeout(timer);
                    reject(new DOMException('Upload cancelled', 'AbortError'));
                  };
                  if (signal.aborted) onAbort();
                  else signal.addEventListener('abort', onAbort, { once: true });
                });
              }

              if (useLegacyUpload) break;
              if (!sent && lastErr) throw lastErr;

              offset = end;
              const pct = Math.min(100, Math.round((offset / Math.max(totalBytes, 1)) * 100));
              const doneMb = (offset / (1024 * 1024)).toFixed(1);
              updateUploadLog(`Uploading video... ${pct}% (${doneMb} / ${totalMb} MB)`);
            }

            if (!useLegacyUpload) {
              uploadedId = slotId;
              setLogs((l) => [...l, `Upload complete (${totalMb} MB). Starting processing job...`]);
            }
          }
        } catch (chunkErr) {
          if (chunkErr?.name === 'AbortError' || signal.aborted) throw chunkErr;
          if (!useLegacyUpload) throw chunkErr;
        }

        if (uploadedId) {
          headers['Content-Type'] = 'application/json';
          body = JSON.stringify({
            upload_id: uploadedId,
            acknowledged: !!data.acknowledged,
            output_format: data.outputFormat || 'auto',
            force_low_quality: forceLowQuality,
            ...customLlmPayload,
            ...Object.fromEntries(Object.entries(advanced).filter(([, v]) => v != null)),
          });
        } else {
          const formData = new FormData();
          formData.append('file', fileBlob, safeName);
          formData.append('acknowledged', data.acknowledged ? 'true' : 'false');
          formData.append('output_format', data.outputFormat || 'auto');
          if (curProvider && curProvider !== 'gemini') {
            formData.append('llm_provider', curProvider);
            if (curBaseUrl) formData.append('llm_base_url', curBaseUrl);
            if (curModel) formData.append('llm_model', curModel);
            if (curApiKey) formData.append('llm_api_key', curApiKey);
          }
          for (const [k, v] of Object.entries(advanced)) {
            if (v != null) formData.append(k, v);
          }
          body = formData;
        }
      }

      const res = await apiFetch('/api/process', { method: 'POST', headers, body, signal });

      if (!res.ok) {
        const errorText = await res.text();
        try {
          const errObj = JSON.parse(errorText);
          if (errObj?.detail) {
            if (Array.isArray(errObj.detail)) {
              throw new Error(errObj.detail.map(d => d.msg || JSON.stringify(d)).join(', '));
            }
            if (typeof errObj.detail === 'string') {
              throw new Error(errObj.detail);
            }
            if (errObj.detail.message) {
              throw new Error(errObj.detail.message);
            }
          }
        } catch (parseErr) {
          if (parseErr.message && !parseErr.message.includes('JSON')) throw parseErr;
        }
        throw new Error(errorText);
      }
      const resData = await res.json();

      // Quality gate: the source is below the min resolution — ask before burning
      // 20 min on it. On confirm we resend with force_low_quality.
      if (resData.needs_confirmation) {
        setStatus('idle');
        setQualityGate({ info: resData.quality_check, data });
        return;
      }

      setJobId(resData.job_id);
      if (data.type === 'thumbnail_session') {
        setProcessingMedia({ type: 'server', payload: `/api/source/${resData.job_id}` });
      }
      // Minutes are reserved at job start, not at complete.
      refreshMe();

    } catch (e) {
      if (e?.name === 'AbortError' || signal.aborted) {
        return;
      }
      if (e instanceof QuotaError) {
        setStatus('idle');
        refreshMe();
        // Trial users hit the trial minute cap → prompt them to activate the plan
        // now (unlocks full minutes). Active users → offer a top-up.
        if (me?.status === 'trialing') {
          setShowTrialUpgrade(true);
        } else {
          setTopUpInfo({ required: e.minutesRequired, remaining: e.minutesRemaining });
          setShowTopUp(true);
        }
        return;
      }
      setStatus('error');
      setLogs(l => [...l, `Error starting job: ${e.message}`]);
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null;
        activeUploadIdRef.current = null;
      }
    }
  };

  const handleRerunPhase = async (fromPhase, overrides = {}) => {
    if (!jobId) return;
    const curProvider = llmProvider || localStorage.getItem('llm_provider') || 'gemini';
    const curBaseUrl = (llmBaseUrl || localStorage.getItem('llm_base_url') || '').trim();
    const curModel = (llmModel || localStorage.getItem('llm_model') || '').trim();
    const curApiKey = (llmApiKey || localStorage.getItem('llm_api_key') || '').trim();
    const curGeminiKey = (apiKey || localStorage.getItem('gemini_key') || '').trim();

    const cleanHeader = (s) => (s ? String(s).replace(/[^\x00-\xFF]/g, '').trim() : '');
    const headers = {};
    const safeGeminiKey = cleanHeader(curGeminiKey);
    if (safeGeminiKey) headers['X-Gemini-Key'] = safeGeminiKey;
    if (curProvider && curProvider !== 'gemini') {
      headers['X-LLM-Provider'] = cleanHeader(curProvider);
      if (curBaseUrl) headers['X-LLM-Base-Url'] = cleanHeader(curBaseUrl);
      if (curModel) headers['X-LLM-Model'] = cleanHeader(curModel);
      if (curApiKey) headers['X-LLM-Api-Key'] = cleanHeader(curApiKey);
    }

    const payload = {
      from_phase: fromPhase,
      ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined)),
    };

    const resData = await rerunJobPhase(jobId, payload, { headers });

    setProcessingMedia((prev) => {
      if (!prev) return prev;
      const next = { ...prev };
      if (overrides.language !== undefined) next.clipLang = overrides.language || 'auto';
      if (overrides.target_clips !== undefined) next.targetClips = overrides.target_clips;
      if (overrides.clip_min_seconds && overrides.clip_max_seconds) {
        next.clipLength = `${overrides.clip_min_seconds}-${overrides.clip_max_seconds}`;
        next.clipMinSeconds = overrides.clip_min_seconds;
        next.clipMaxSeconds = overrides.clip_max_seconds;
      }
      if (overrides.curation_focus !== undefined) next.clipTone = overrides.curation_focus;
      if (overrides.layouts !== undefined) next.layout = overrides.layouts;
      if (overrides.side_punch !== undefined) next.sidePunch = overrides.side_punch === '1' || overrides.side_punch === true;
      if (overrides.caption_preset !== undefined) next.captionPreset = overrides.caption_preset;
      if (overrides.auto_hook !== undefined) next.autoHook = overrides.auto_hook === '1' || overrides.auto_hook === true;
      if (overrides.auto_hook_style !== undefined) next.autoHookStyle = overrides.auto_hook_style;
      if (overrides.motion_graphics !== undefined) next.motionGraphics = overrides.motion_graphics === '1' || overrides.motion_graphics === true;
      return next;
    });

    if (resData?.available_phases) setAvailablePhases(resData.available_phases);
    if (resData?.clip_progress) setClipProgress(resData.clip_progress);
    if (resData?.job_settings) setJobSettings(resData.job_settings);
    setResults(null);
    setLogs([`Re-running pipeline from ${fromPhase}...`]);
    setStatus('processing');
    refreshActiveJobs();
    return resData;
  };

  const handleRetryProcess = () => {
    if (lastProcessRequest?.data) {
      handleProcess(lastProcessRequest.data, lastProcessRequest.forceLowQuality);
    } else if (processingMedia) {
      handleProcess(processingMedia);
    }
  };

  const handleOpenActiveJob = (targetJob) => {
    if (!targetJob?.job_id) return;
    setJobId(targetJob.job_id);
    setStatus('processing');
    setResults(null);
    setLogs(targetJob.last_log ? [targetJob.last_log] : ['Reconnecting to active job...']);
    setProcessingMedia({
      type: 'server',
      payload: `/api/source/${targetJob.job_id}`,
      sourceName: targetJob.title || `Video job ${targetJob.job_id.slice(0, 8)}`,
    });
    setNoSource(false);
    setActiveTab('clip');
    setClipSubView('studio');
  };

  const handleCancelActiveJob = async (targetJobId) => {
    if (!targetJobId) return;
    if (targetJobId === jobId) {
      await handleCancelJob();
      refreshActiveJobs();
      return;
    }
    const data = await apiJson(`/api/job/${targetJobId}/cancel`, { method: 'POST' });
    if (data.status !== 'cancelled') {
      throw new Error('Could not stop the job.');
    }
    refreshActiveJobs();
    refreshMe().catch(() => {});
  };

  const handleCancelJob = async () => {
    if (!jobId) {
      if (uploadAbortRef.current) {
        uploadAbortRef.current.abort();
        uploadAbortRef.current = null;
      }
      const pendingSlot = activeUploadIdRef.current;
      activeUploadIdRef.current = null;
      if (pendingSlot) {
        apiFetch(`/api/uploads/${encodeURIComponent(pendingSlot)}`, { method: 'DELETE' }).catch(() => {});
      }
      setStatus('error');
      setLogs(previous => [...previous, 'Upload cancelled.']);
      return;
    }
    const data = await apiJson(`/api/job/${jobId}/cancel`, { method: 'POST' });
    if (data.status !== 'cancelled') throw new Error('Could not stop the job. Reload status before trying again.');
    setStatus('error');
    setLogs(previous => [...previous, 'Process stopped. Completed clips remain available.']);
    refreshMe().catch(() => {});
  };

  const handleReset = () => {
    // Flush any pending edit-state sync before dropping the project: the clips
    // themselves are already archived to R2 as they were edited.
    flushClipState();
    setStatus('idle');
    setJobId(null);
    setResults(null);
    setAvailablePhases(null);
    setClipProgress(null);
    setJobSettings(null);
    setLogs([]);
    setProcessingMedia(null);
    setProjectState(null);
    setNoSource(false);
    localStorage.removeItem(SESSION_KEY);
    setClipSubView('generator');
  };

  // --- UI Components ---

  // Nav definitions organized into 3 clear groups: Create, Post, and Analysis
  const navGroups = [
    {
      id: 'create',
      label: 'Create',
      items: [
        { id: 'dashboard', ord: '01', icon: Home, label: 'Home', short: 'home', primary: true },
        { id: 'clip', ord: '02', icon: Scissors, label: 'Clip Generator', short: 'clips', primary: true },
        { id: 'saasshorts', ord: '03', icon: Sparkles, label: 'AI Shorts', short: 'ai shorts', byok: true, primary: true },
        { id: 'ai-agent', ord: '04', icon: Bot, label: 'AI Agent', short: 'agent', byok: true },
        { id: 'history', ord: '05', icon: Folder, label: 'My projects', short: 'projects', count: historyCount > 0 ? historyCount : undefined, primary: true },
        { id: 'ugc-gallery', ord: '06', icon: Image, label: 'Asset library', short: 'assets' },
        { id: 'explainer', ord: '11', icon: Layers, label: 'Explainer Studio', short: 'explainer', primary: true },
      ],
    },
    {
      id: 'post',
      label: 'Post',
      items: [
        { id: 'calendar', ord: '07', icon: Calendar, label: 'Calendar', short: 'calendar' },
        { id: 'social-accounts', ord: '08', icon: Share2, label: 'Social accounts', short: 'socials' },
      ],
    },
    {
      id: 'analysis',
      label: 'Analysis',
      items: [
        { id: 'analytics', ord: '09', icon: BarChart3, label: 'Analytics', short: 'analytics' },
        { id: 'thumbnails', ord: '10', icon: Youtube, label: 'YouTube Studio', short: 'studio' },
      ],
    },
  ];

  const mainNavItems = navGroups.flatMap((g) => g.items);

  const bottomNavItems = [
    { id: 'billing', icon: CreditCard, label: 'Plans & Billing', action: () => setShowPlanChoice(true) },
    { id: 'settings', icon: Settings, label: 'Settings', action: () => goToTab('settings') },
  ];

  const navItems = [...mainNavItems, ...bottomNavItems];
  const activeNav = navItems.find((n) => n.id === activeTab);

  // Escape closes the mobile drawer. The shell itself is overflow-hidden, so
  // there is no body scroll to lock behind it.
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') setNavOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [navOpen]);

  const goToTab = (id) => {
    if (tutorialLock && id !== 'dashboard') return;
    setActiveTab(id);
    setNavOpen(false);
  };
  const tabLocked = (id) => tutorialLock && id !== 'dashboard';

  // Desktop rail: Nordic Glacier frosted glass collapsible sidebar
  const Sidebar = () => (
    <aside className={`hidden md:flex relative group ${sidebarCollapsed ? 'w-[72px]' : 'w-64'} bg-white/85 backdrop-blur-xl border-r border-[#0f172a]/[0.08] flex-col h-full shrink-0 transition-all duration-300 z-30 select-none`}>
      {/* Floating Hover Toggle on border (auto-shows on hover) */}
      <button
        type="button"
        onClick={toggleSidebar}
        title={sidebarCollapsed ? "Expand sidebar (Ctrl+B)" : "Collapse sidebar (Ctrl+B)"}
        className="absolute top-6 -right-3.5 w-7 h-7 rounded-full bg-white border border-[#e2e8f0] shadow-[0_2px_10px_rgba(0,0,0,0.12)] flex items-center justify-center text-[#0284c7] hover:bg-[#f0f9ff] hover:scale-110 opacity-0 group-hover:opacity-100 transition-all duration-200 z-50 cursor-pointer"
      >
        <div className="w-4 h-4 rounded-[4px] border-[1.5px] border-[#0284c7] flex overflow-hidden">
          <div className={`h-full bg-[#0284c7] transition-all duration-200 ${sidebarCollapsed ? 'w-1.5' : 'w-2.5'}`} />
          <div className="flex-1 h-full bg-transparent" />
        </div>
      </button>

      {/* Brand Header */}
      <div className={`pt-5 pb-3 flex items-center ${sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-5'}`}>
        <a href="#landing" className="flex items-center gap-2.5 overflow-hidden" title="shortscraft">
          <img
            src="/apple-touch-icon.png"
            alt="ShortsCraft Logo"
            className="w-8 h-8 rounded-xl object-contain shrink-0 shadow-[0_2px_8px_rgba(2,132,199,0.25)]"
          />
          {!sidebarCollapsed && (
            <span className="font-bold text-[22px] text-[#020617] tracking-tight flex items-center whitespace-nowrap">
              shortscraft<span className="text-[#0284c7] ml-0.5">.</span>
            </span>
          )}
        </a>
      </div>

      {/* Personal Workspace Badge */}
      <div className={`mx-3 my-2 flex items-center bg-[#0284c7]/[0.04] border border-[#0284c7]/15 rounded-2xl ${sidebarCollapsed ? 'p-2 justify-center' : 'gap-3 p-3'}`}>
        <div className="w-9 h-9 rounded-xl bg-[#e0f2fe] text-[#0284c7] font-mono font-bold text-xs flex items-center justify-center shrink-0" title={sidebarCollapsed ? workspaceName : undefined}>
          {workspaceInitials}
        </div>
        {!sidebarCollapsed && (
          <div className="min-w-0">
            <b className="block text-xs font-bold text-[#020617] truncate">{workspaceName}</b>
            <small className="text-[11px] text-[#64748b] block truncate">{user?.email ? 'Personal workspace' : 'Local workspace'}</small>
          </div>
        )}
      </div>

      {/* Grouped Navigation */}
      <div className="flex-1 overflow-y-auto custom-scrollbar px-3 space-y-3 py-1">
        {navGroups.map((group, groupIdx) => (
          <div key={group.id} className="space-y-1">
            {!sidebarCollapsed ? (
              <div className="px-3.5 pt-2 pb-0.5 flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#64748b] tracking-wide">
                  {group.label}
                </span>
              </div>
            ) : groupIdx > 0 ? (
              <div className="my-2 border-t border-[#0f172a]/[0.08] mx-2" />
            ) : null}

            <div className="space-y-0.5">
              {group.items.map((item) => {
                const NavIcon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    data-tutorial={item.id === 'dashboard' ? 'nav-clips' : undefined}
                    onClick={() => goToTab(item.id)}
                    title={sidebarCollapsed ? `${group.label}: ${item.label}` : (tabLocked(item.id) ? 'Finish your first clips to unlock' : item.label)}
                    disabled={tabLocked(item.id)}
                    className={`relative w-full flex items-center ${sidebarCollapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3.5 py-2.5'} rounded-xl text-[13px] font-medium transition-all ${
                      isActive
                        ? 'bg-[#0284c7]/10 text-[#0284c7] border border-[#0284c7]/30 font-semibold shadow-[0_2px_8px_rgba(2,132,199,0.06)]'
                        : 'text-[#475569] hover:bg-[#0284c7]/[0.06] hover:text-[#020617] border border-transparent'
                    } ${tabLocked(item.id) ? 'opacity-40 cursor-not-allowed hover:bg-transparent hover:text-muted' : ''}`}
                  >
                    <NavIcon size={18} className={`shrink-0 ${isActive ? 'text-[#0284c7]' : 'text-[#475569]'}`} />
                    {!sidebarCollapsed && (
                      <>
                        <span className="flex-1 text-left truncate">{item.label}</span>
                        {tabLocked(item.id) ? (
                          <Lock size={12} className="shrink-0 text-[#94a3b8]" />
                        ) : item.count !== undefined ? (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-[#e2e8f0] bg-white/60 text-[#64748b]">
                            {item.count}
                          </span>
                        ) : null}
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Bottom Section: Plans & Billing, Settings, and Help Box */}
      <div className="mt-auto pt-2 flex flex-col">
        <nav className="px-3 space-y-1">
          {bottomNavItems.map((item) => {
            const NavIcon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={item.action}
                title={item.label}
                className={`relative w-full flex items-center ${sidebarCollapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3.5 py-2.5'} rounded-xl text-[13px] font-medium transition-all ${
                  isActive
                    ? 'bg-[#0284c7]/10 text-[#0284c7] border border-[#0284c7]/30 font-semibold shadow-[0_2px_8px_rgba(2,132,199,0.06)]'
                    : 'text-[#475569] hover:bg-[#0284c7]/[0.06] hover:text-[#020617] border border-transparent'
                }`}
              >
                <NavIcon size={18} className={`shrink-0 ${isActive ? 'text-[#0284c7]' : 'text-[#475569]'}`} />
                {!sidebarCollapsed && <span className="flex-1 text-left truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Help Box (only visible when expanded) */}
        {!sidebarCollapsed && (
          <div className="bg-[#0284c7]/[0.03] border border-[#0284c7]/15 rounded-2xl p-4 mx-3.5 mt-3 mb-4">
            <b className="block text-xs font-bold text-[#020617]">Need any help?</b>
            <p className="text-[11px] text-[#64748b] my-1.5 leading-relaxed">
              Move cursor or click anywhere to trigger kinetic grid ripples.
            </p>
            <button
              type="button"
              onClick={() => window.open('https://github.com/Fahmidayanto/ShortsCraft', '_blank')}
              className="w-full mt-2 py-2 px-3 bg-white border border-[#0284c7]/25 hover:bg-[#0284c7]/10 rounded-lg text-xs font-semibold text-[#0284c7] transition-colors shadow-sm"
            >
              View guide ↗
            </button>
          </div>
        )}
      </div>
    </aside>
  );

  // Mobile drawer: the complete nav, reachable from the header's menu button.
  const MobileNavDrawer = () => (
    <div
      className="md:hidden fixed inset-0 z-[90] flex"
      role="dialog"
      aria-modal="true"
      aria-label="Navigation"
    >
      <div
        className="absolute inset-0 bg-black/60 animate-fade"
        onClick={() => setNavOpen(false)}
        aria-hidden="true"
      />
      <div className="relative w-[17rem] max-w-[82vw] h-full bg-paper2 border-r border-rule flex flex-col animate-slide-in-left">
        <div className="flex items-center justify-between px-5 h-14 border-b border-rule shrink-0">
          <a href="#landing" className="flex items-center gap-2.5" onClick={() => setNavOpen(false)}>
            <img
              src="/apple-touch-icon.png"
              alt="ShortsCraft Logo"
              className="w-8 h-8 rounded-xl object-contain shrink-0"
            />
            <span className="font-bold text-lg text-ink tracking-tight">shortscraft<span className="text-[#0284c7]">.</span></span>
          </a>
          <button
            onClick={() => setNavOpen(false)}
            aria-label="close navigation"
            className="p-2 -mr-2 text-muted hover:text-ink transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto custom-scrollbar px-3 py-3 space-y-4">
          {navGroups.map((group) => (
            <div key={group.id} className="space-y-1">
              <div className="px-3 pt-1 pb-0.5">
                <span className="text-[12px] font-semibold text-[#64748b] tracking-wide">
                  {group.label}
                </span>
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const NavIcon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => goToTab(item.id)}
                      disabled={tabLocked(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      title={tabLocked(item.id) ? 'Finish your first clips to unlock' : undefined}
                      className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors ${isActive ? 'bg-[#0284c7]/10 text-[#0284c7] font-semibold' : 'text-[#475569] active:bg-[#0284c7]/10'} ${tabLocked(item.id) ? 'opacity-40 cursor-not-allowed' : ''}`}
                    >
                      <NavIcon size={18} className={`shrink-0 ${isActive ? 'text-[#0284c7]' : ''}`} />
                      <span className="text-sm flex-1 text-left truncate">{item.label}</span>
                      {tabLocked(item.id) ? (
                        <Lock size={12} className="shrink-0" />
                      ) : item.count !== undefined ? (
                        <span className="font-mono text-xs px-1.5 py-0.5 rounded border border-[#e2e8f0] text-[#64748b]">
                          {item.count}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          <div className="pt-3 mt-3 border-t border-rule space-y-1">
            {bottomNavItems.map((item) => {
              const NavIcon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    item.action();
                    setNavOpen(false);
                  }}
                  className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors ${isActive ? 'bg-[#0284c7]/10 text-[#0284c7] font-semibold' : 'text-[#475569] active:bg-[#0284c7]/10'}`}
                >
                  <NavIcon size={18} className={`shrink-0 ${isActive ? 'text-[#0284c7]' : ''}`} />
                  <span className="text-sm flex-1 text-left truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="px-3 py-3 border-t border-rule space-y-0.5 safe-bottom shrink-0">
          <NavFooterLinks />
        </div>
      </div>
    </div>
  );

  // Bottom tab bar: the four everyday destinations plus "more" for the rest.
  // It is a flex sibling of the scrolling pane rather than `fixed`, so nothing
  // ever hides behind it and no pane needs compensating padding.
  const MobileTabBar = () => {
    const tabs = navItems.filter((n) => n.primary);
    const moreActive = !tabs.some((t) => t.id === activeTab);
    return (
      <nav className="md:hidden shrink-0 border-t border-rule bg-paper2/95 backdrop-blur-sm safe-bottom">
        <div className="flex items-stretch">
          {tabs.map((item) => {
            const NavIcon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                data-tutorial={item.id === 'dashboard' ? 'nav-clips' : undefined}
                onClick={() => goToTab(item.id)}
                disabled={tabLocked(item.id)}
                aria-current={isActive ? 'page' : undefined}
                title={tabLocked(item.id) ? 'Finish your first clips to unlock' : undefined}
                className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-1 py-2 min-h-[56px] transition-colors ${isActive ? 'text-ink' : 'text-muted active:text-ink2'} ${tabLocked(item.id) ? 'opacity-40 cursor-not-allowed' : ''}`}
              >
                <NavIcon size={19} className={isActive ? 'text-brass' : ''} />
                <span className="text-[10.5px] lowercase leading-none truncate max-w-full px-0.5">{item.short}</span>
              </button>
            );
          })}
          <button
            onClick={() => setNavOpen(true)}
            aria-label="more sections"
            aria-expanded={navOpen}
            className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-1 py-2 min-h-[56px] transition-colors ${moreActive ? 'text-ink' : 'text-muted active:text-ink2'}`}
          >
            <Menu size={19} className={moreActive ? 'text-brass' : ''} />
            <span className="text-[10.5px] lowercase leading-none">more</span>
          </button>
        </div>
      </nav>
    );
  };

  return (
    /* h-dvh where supported: on mobile Safari/Chrome `100vh` is the tallest the
       viewport ever gets, so a h-screen shell hides its own bottom bar behind
       the browser chrome until the user scrolls. */
    <div className="flex h-screen supports-[height:100dvh]:h-[100dvh] bg-[#F8FAFC] text-[#0f172a] overflow-hidden relative">
      <KineticGrid />
      <Sidebar />
      {navOpen && <MobileNavDrawer />}

      <main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden relative">
        {/* Top Header - Nordic Glacier Frosted Glass Topbar */}
        <header className="h-[68px] border-b border-[#0f172a]/[0.08] bg-white/85 backdrop-blur-xl flex items-center justify-between gap-3 px-4 sm:px-8 shrink-0 z-20">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {/* Mobile drawer toggle */}
            <button
              onClick={() => setNavOpen(true)}
              aria-label="open navigation"
              className="md:hidden -ml-1 p-2 rounded-lg text-[#64748b] hover:text-[#0f172a] hover:bg-slate-100 transition-colors shrink-0"
            >
              <Menu size={20} />
            </button>

            <div className="flex items-center gap-2 text-xs text-[#64748b]">
              <span className="hidden sm:inline font-medium">Workspace</span>
              <ChevronRight size={13} className="text-[#94a3b8] hidden sm:inline" />
              {activeTab === 'clip' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setClipSubView('generator')}
                    className={`transition-colors ${
                      (clipSubView === 'generator' || status === 'idle')
                        ? 'text-[#020617] font-semibold'
                        : 'text-[#64748b] hover:text-[#0284c7] font-medium'
                    }`}
                  >
                    Clip Generator
                  </button>
                  {['processing', 'complete', 'error'].includes(status) && (
                    <>
                      <ChevronRight size={13} className="text-[#94a3b8]" />
                      <button
                        type="button"
                        onClick={() => setClipSubView('studio')}
                        className={`transition-colors ${
                          clipSubView === 'studio'
                            ? 'text-[#020617] font-semibold'
                            : 'text-[#64748b] hover:text-[#0284c7] font-medium'
                        }`}
                      >
                        Studio Clip
                      </button>
                    </>
                  )}
                </>
              ) : activeTab === 'calendar' ? (
                <b className="text-[#020617] font-semibold text-sm">Calendar</b>
              ) : activeTab === 'social-accounts' ? (
                <b className="text-[#020617] font-semibold text-sm">Social Accounts</b>
              ) : (
                <b className="text-[#020617] font-semibold">
                  {activeTab === 'dashboard' ? 'Dashboard' : activeNav?.label || activeTab}
                </b>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Calendar Contextual Controls (Unified Topbar) */}
            {activeTab === 'calendar' && (
              <div className="hidden md:flex items-center gap-2 mr-1 sm:mr-2">
                <CustomSelect
                  value={calTimezone}
                  onChange={(e) => setCalTimezone(e.target.value)}
                  size="sm"
                  title="Timezone"
                  aria-label="Timezone"
                >
                  <option value="Asia/Jakarta">GMT+07:00 · Jakarta</option>
                  <option value="Asia/Singapore">GMT+08:00 · Singapore</option>
                  <option value="UTC">UTC</option>
                  <option value="America/New_York">GMT-04:00 · New York</option>
                </CustomSelect>
                <CustomSelect
                  value={calFilter}
                  onChange={(e) => setCalFilter(e.target.value)}
                  size="sm"
                  title="Filter Platform"
                  aria-label="Filter Platform"
                >
                  <option value="all">All Platforms</option>
                  <option value="tiktok">TikTok</option>
                  <option value="instagram">Instagram</option>
                  <option value="youtube">YouTube</option>
                </CustomSelect>
                <button
                  type="button"
                  onClick={() => setCalOpenWizardTrigger(p => p + 1)}
                  className="bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold py-1.5 px-3 rounded-lg flex items-center gap-1.5 shadow-sm shadow-[#0284c7]/20 transition-all cursor-pointer active:scale-95"
                >
                  <Plus size={14} />
                  <span>Schedule Post</span>
                </button>
              </div>
            )}

            {/* Social Accounts Contextual Controls (Unified Topbar - Option 1) */}
            {activeTab === 'social-accounts' && (
              <div className="hidden md:flex items-center gap-2 mr-1 sm:mr-2">
                <CustomSelect
                  value={socFilter}
                  onChange={(e) => setSocFilter(e.target.value)}
                  size="sm"
                  title="Filter Platform"
                  aria-label="Filter Platform"
                >
                  <option value="all">All Platforms</option>
                  <option value="tiktok">TikTok</option>
                  <option value="instagram">Instagram</option>
                  <option value="youtube">YouTube</option>
                  <option value="facebook">Facebook</option>
                  <option value="x">X (Twitter)</option>
                </CustomSelect>
              </div>
            )}
            {/* Topbar utility cluster: one popover open at a time */}
            <div className="flex items-center gap-2" role="group" aria-label="Studio utilities">
              <ActiveJobsMenu
                jobs={activeJobsState.jobs}
                runningCount={activeJobsState.running}
                queuedCount={activeJobsState.queued}
                currentJobId={activeTab === 'clip' && clipSubView === 'studio' ? jobId : null}
                onOpenJob={handleOpenActiveJob}
                onCancelJob={handleCancelActiveJob}
                isOpen={topbarMenu === 'jobs'}
                onOpenChange={(open) => setTopbarMenu(open ? 'jobs' : null)}
              />

              <NotificationMenu
                onNavigateTab={(tab) => setActiveTab(tab)}
                isOpen={topbarMenu === 'notifications'}
                onOpenChange={(open) => setTopbarMenu(open ? 'notifications' : null)}
              />

              <span className="topbar-divider hidden sm:block" aria-hidden="true" />

              <ProfileMenu
                onNavigateTab={(tab) => goToTab(tab)}
                onSignIn={() => setShowLogin(true)}
                authEnabled={authEnabled}
                isOpen={topbarMenu === 'account'}
                onOpenChange={(open) => setTopbarMenu(open ? 'account' : null)}
              />
            </div>

            {userProfiles.length > 0 && (
              <UserProfileSelector
                profiles={userProfiles}
                selectedUserId={uploadUserId}
                onSelect={setUploadUserId}
                onConnect={isManaged ? handleConnectSocials : undefined}
              />
            )}

            {billingEnabled && isManaged && (
              <UsageMeter onClick={() => {
                if (plan === 'free') { setTopUpInfo({ context: 'upsell' }); setShowTopUp(true); }
                else { window.location.hash = '#/account'; }
              }} />
            )}
            {billingEnabled && isSignedIn && !isManaged && (
              <button onClick={() => setShowPlanChoice(true)}
                className="btn-primary px-3 py-1.5 text-xs">
                Choose a plan
              </button>
            )}
            {authEnabled && !isSignedIn && (
              <button onClick={() => setShowLogin(true)}
                className="btn-ghost px-3 py-1.5 text-xs">
                Sign in
              </button>
            )}

            {keysMissing && (
              <button
                onClick={() => (billingEnabled && !isSignedIn ? setShowLogin(true) : goToTab('settings'))}
                className="badge-warn hover:brightness-125 transition-all hidden sm:inline-flex"
                title="Configure AI & LLM engine in settings"
              >
                <AlertTriangle size={12} />
                <span className="hidden md:inline">AI Engine Setup Required</span>
                <span className="md:hidden">setup</span>
              </button>
            )}
          </div>
        </header>

        {/* Persistent Missing Keys Banner — visible on every screen */}
        {keysMissing && activeTab !== 'settings' && (
          <div className="mx-3 sm:mx-6 mt-3 px-3.5 sm:px-4 py-3 bg-paper2 border border-rule rounded-card flex flex-wrap items-center justify-between gap-2.5 sm:gap-4 shrink-0 animate-fade">
            <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 text-sm text-ink2 min-w-0 flex-1">
              <KeyRound size={16} className="shrink-0 text-warn mt-0.5 sm:mt-0" />
              <div className="min-w-0">
                <span className="font-medium text-ink">AI &amp; LLM Engine belum dikonfigurasi.</span>{' '}
                <span className="text-muted">
                  Buka Settings untuk memilih provider AI (Gemini, Ollama, OpenAI, Groq, OpenRouter, atau Custom).
                </span>
              </div>
            </div>
            <button
              onClick={() => goToTab('settings')}
              className="btn-quiet px-3 py-1.5 text-xs shrink-0 w-full sm:w-auto"
            >
              Go to Settings
            </button>
          </div>
        )}

        {/* Included tools (Clip Generator, YouTube Studio): non-blocking trial prompt. */}
        {gateThisTab && <TrialGate toolName={TOOL_NAMES[activeTab] || 'this'} />}

        {/* Advanced tools (AI Shorts, AI Agent): BYOK fal.ai + ElevenLabs notice. */}
        {advancedThisTab && <AdvancedBanner needsPlan={needsPlan} onKeys={() => goToTab('settings')} />}

        {/* Main Workspace */}
        <PageTransition activeKey={activeTab} className="flex-1 overflow-hidden relative">

          {/* View: Settings */}
          {activeTab === 'settings' && (
            <div className="h-full overflow-y-auto custom-scrollbar p-4 sm:p-8 max-w-2xl mx-auto animate-fade">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-8">
                <div>
                  <p className="text-[10px] font-mono font-bold uppercase tracking-[1.5px] text-[#64748b] mb-1">07 · SETTINGS</p>
                  <h1 className="font-bold text-2xl text-[#020617] tracking-tight">Settings</h1>
                </div>
                <div className="flex items-center gap-2 text-xs text-[#64748b] mt-1 bg-white border border-[#0f172a]/[0.08] px-3 py-1.5 rounded-xl shadow-xs">
                  <Shield size={14} className="text-[#0284c7] shrink-0" /> Privacy: keys only live in your browser (sent to backend just to process)
                </div>
              </div>
              {/* Self-hosted installs have no account page, so the agent
                  how-to lives here; cloud users get it (with OAuth) in Account. */}
              {!billingEnabled && <div className="mb-6"><McpConnectCard cloud={false} /></div>}
              {isManaged ? (
                <div className="card bg-white p-6 mb-6 rounded-2xl border border-[#0f172a]/[0.08] shadow-[0_4px_20px_rgba(15,23,42,0.03)]">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#0284c7]/10 text-[#0284c7] flex items-center justify-center shrink-0">
                        <Shield size={16} />
                      </div>
                      <h2 className="text-base font-bold text-[#020617]">Included in your plan</h2>
                    </div>
                    <span className="badge-ok">Managed</span>
                  </div>
                  <p className="text-xs text-[#64748b] mb-5 leading-relaxed">
                    Your plan includes the <strong>Clip Generator</strong> and <strong>YouTube Studio</strong>,
                    fully managed — no API keys required. AI Shorts &amp; dubbing use your own fal.ai / ElevenLabs
                    keys (below). Connect your social accounts to publish directly.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={handleConnectSocials} className="btn-primary py-2 px-4 text-sm">
                      <Share2 size={16} /> Connect social accounts
                    </button>
                    <button onClick={handleOpenCalendar} className="btn-quiet py-2 px-4 text-sm">
                      <Calendar size={16} /> Content calendar
                    </button>
                  </div>
                </div>
              ) : billingEnabled ? (
                <div className="card bg-white p-6 mb-6 rounded-2xl border border-[#0f172a]/[0.08] shadow-[0_4px_20px_rgba(15,23,42,0.03)]">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#0284c7]/10 text-[#0284c7] flex items-center justify-center shrink-0">
                        <Sparkles size={16} />
                      </div>
                      <h2 className="text-base font-bold text-[#020617]">Choose your plan</h2>
                    </div>
                    <span className="badge-ok">Free plan available</span>
                  </div>
                  <p className="text-xs text-[#64748b] mb-5 leading-relaxed">
                    Generate shorts with zero setup — no API keys needed. Start free with 20 min/month, or go paid from $12/mo. Cancel anytime.
                  </p>
                  <button onClick={() => setShowPlanChoice(true)} className="btn-primary py-2 px-4 text-sm">
                    <Sparkles size={16} /> Choose a plan
                  </button>
                </div>
              ) : (
                <>
              <KeyInput
                onKeySet={setApiKey}
                savedKey={apiKey}
                llmProvider={llmProvider}
                onProviderChange={setLlmProvider}
                llmBaseUrl={llmBaseUrl}
                onBaseUrlChange={setLlmBaseUrl}
                llmModel={llmModel}
                onModelChange={setLlmModel}
                llmApiKey={llmApiKey}
                onLlmApiKeyChange={setLlmApiKey}
              />

              <div className="card bg-white p-5 sm:p-6 mb-6 rounded-2xl border border-[#0f172a]/[0.08] shadow-[0_4px_20px_rgba(15,23,42,0.03)]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#0284c7]/10 text-[#0284c7] flex items-center justify-center shrink-0">
                      <Share2 size={16} />
                    </div>
                    <h2 className="text-base font-bold text-[#020617]">Social Integration</h2>
                  </div>
                  <span className="badge-warn">Required</span>
                </div>
                <p className="text-xs text-[#64748b] mb-6 leading-relaxed">
                  Required to publish your clips to TikTok, Instagram Reels, and YouTube Shorts via <strong>Upload-Post</strong>.
                  Includes a <strong>free tier</strong> (no credit card required).
                </p>
                <div className="space-y-4">
                  <label className="block text-sm text-[#475569] font-medium">Upload-Post API Key</label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      value={uploadPostKey}
                      onChange={(e) => setUploadPostKey(e.target.value)}
                      className="input-field font-mono bg-white border border-[#0f172a]/15 text-[#020617] rounded-xl focus:border-[#0284c7]"
                      placeholder="ey..."
                    />
                    <button onClick={fetchUserProfiles} className="btn-quiet py-2 px-4 text-sm font-semibold rounded-xl">
                      Connect
                    </button>
                  </div>
                  <div className="text-xs text-[#64748b] leading-relaxed">
                    Connect your Upload-Post account to enable one-click publishing.
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <a href="https://app.upload-post.com/login" target="_blank" rel="noopener noreferrer" className="p-2.5 border border-[#0f172a]/10 bg-slate-50/60 hover:bg-[#0284c7]/[0.06] rounded-xl transition-colors flex flex-col gap-1">
                        <span className="text-[#020617] font-semibold text-xs">1. Login</span>
                        <span className="text-[11px] text-[#64748b]">Register account</span>
                      </a>
                      <a href="https://app.upload-post.com/manage-users" target="_blank" rel="noopener noreferrer" className="p-2.5 border border-[#0f172a]/10 bg-slate-50/60 hover:bg-[#0284c7]/[0.06] rounded-xl transition-colors flex flex-col gap-1">
                        <span className="text-[#020617] font-semibold text-xs">2. Profiles</span>
                        <span className="text-[11px] text-[#64748b]">Create & Connect</span>
                      </a>
                      <a href="https://app.upload-post.com/api-keys" target="_blank" rel="noopener noreferrer" className="p-2.5 border border-[#0f172a]/10 bg-slate-50/60 hover:bg-[#0284c7]/[0.06] rounded-xl transition-colors flex flex-col gap-1">
                        <span className="text-[#020617] font-semibold text-xs">3. API Key</span>
                        <span className="text-[11px] text-[#64748b]">Generate key</span>
                      </a>
                    </div>
                    <br />
                    <span className="text-[#64748b]">
                      Keys are only stored in your browser. They are sent to the backend only to process your request, never stored server-side.
                    </span>
                  </div>
                </div>
              </div>

                </>
              )}

              <div className="card bg-white p-5 sm:p-6 mb-6 rounded-2xl border border-[#0f172a]/[0.08] shadow-[0_4px_20px_rgba(15,23,42,0.03)]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#0284c7]/10 text-[#0284c7] flex items-center justify-center shrink-0">
                      <Globe size={16} />
                    </div>
                    <h2 className="text-base font-bold text-[#020617]">Video Translation</h2>
                  </div>
                  <span className="readout">BYOK</span>
                </div>
                <p className="text-xs text-[#64748b] mb-6 leading-relaxed">
                  For <strong>AI Shorts &amp; dubbing</strong> — bring your own key. Translate your clips to different
                  languages using <strong>ElevenLabs</strong> AI dubbing (billed by ElevenLabs). Not covered by your plan.
                </p>
                <div className="space-y-4">
                  <label className="block text-sm text-[#475569] font-medium">ElevenLabs API Key</label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      value={elevenLabsKey}
                      onChange={(e) => setElevenLabsKey(e.target.value)}
                      className="input-field font-mono bg-white border border-[#0f172a]/15 text-[#020617] rounded-xl focus:border-[#0284c7]"
                      placeholder="sk_..."
                    />
                    <button
                      onClick={async () => {
                        if (elevenLabsKey && !elevenLabsKey.includes('••')) {
                          await saveUserKey('elevenlabs', elevenLabsKey);
                          setElevenLabsSaved(true);
                          setTimeout(() => setElevenLabsSaved(false), 2000);
                        }
                      }}
                      className={elevenLabsSaved ? 'badge-ok px-4' : 'btn-quiet py-2 px-4 text-sm font-semibold rounded-xl'}
                    >
                      {elevenLabsSaved ? <><Check size={12} /> saved</> : 'Save'}
                    </button>
                  </div>
                  <div className="text-xs text-[#64748b] leading-relaxed">
                    Get your API key from ElevenLabs to enable video translation.
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <a href="https://elevenlabs.io/sign-up" target="_blank" rel="noopener noreferrer" className="p-2.5 border border-[#0f172a]/10 bg-slate-50/60 hover:bg-[#0284c7]/[0.06] rounded-xl transition-colors flex flex-col gap-1">
                        <span className="text-[#020617] font-semibold text-xs">1. Sign Up</span>
                        <span className="text-[11px] text-[#64748b]">Create account</span>
                      </a>
                      <a href="https://elevenlabs.io/app/settings/api-keys" target="_blank" rel="noopener noreferrer" className="p-2.5 border border-[#0f172a]/10 bg-slate-50/60 hover:bg-[#0284c7]/[0.06] rounded-xl transition-colors flex flex-col gap-1">
                        <span className="text-[#020617] font-semibold text-xs">2. API Key</span>
                        <span className="text-[11px] text-[#64748b]">Generate key</span>
                      </a>
                    </div>
                    <br />
                    <span className="text-[#64748b]">
                      Keys are securely encrypted with Fernet AES and stored in your Neon PostgreSQL account.
                    </span>
                  </div>
                </div>
              </div>

              <div className="card bg-white p-5 sm:p-6 mb-6 rounded-2xl border border-[#0f172a]/[0.08] shadow-[0_4px_20px_rgba(15,23,42,0.03)]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#0284c7]/10 text-[#0284c7] flex items-center justify-center shrink-0">
                      <Sparkles size={16} />
                    </div>
                    <h2 className="text-base font-bold text-[#020617]">AI Shorts (UGC Videos)</h2>
                  </div>
                  <span className="readout">BYOK</span>
                </div>
                <p className="text-xs text-[#64748b] mb-6 leading-relaxed">
                  Generate UGC-style videos with AI actors for any product or business using <strong>fal.ai</strong>.
                  <strong> Not covered by your plan</strong> — bring your own fal.ai + ElevenLabs keys (billed by those
                  providers, ~$0.65-2 per video). Your plan still covers the AI script &amp; orchestration.
                </p>
                <div className="space-y-4">
                  <label className="block text-sm text-[#475569] font-medium">fal.ai API Key</label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      value={falKey}
                      onChange={(e) => setFalKey(e.target.value)}
                      className="input-field font-mono bg-white border border-[#0f172a]/15 text-[#020617] rounded-xl focus:border-[#0284c7]"
                      placeholder="fal_..."
                    />
                    <button
                      onClick={async () => {
                        if (falKey && !falKey.includes('••')) {
                          await saveUserKey('fal', falKey);
                          setFalSaved(true);
                          setTimeout(() => setFalSaved(false), 2000);
                        }
                      }}
                      className={falSaved ? 'badge-ok px-4' : 'btn-quiet py-2 px-4 text-sm font-semibold rounded-xl'}
                    >
                      {falSaved ? <><Check size={12} /> saved</> : 'Save'}
                    </button>
                  </div>
                  <div className="text-xs text-[#64748b] leading-relaxed">
                    Get your API key from fal.ai to enable AI actor video generation.
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <a href="https://fal.ai/dashboard/keys" target="_blank" rel="noopener noreferrer" className="p-2.5 border border-[#0f172a]/10 bg-slate-50/60 hover:bg-[#0284c7]/[0.06] rounded-xl transition-colors flex flex-col gap-1">
                        <span className="text-[#020617] font-semibold text-xs">1. Sign Up</span>
                        <span className="text-[11px] text-[#64748b]">Create fal.ai account</span>
                      </a>
                      <a href="https://fal.ai/dashboard/keys" target="_blank" rel="noopener noreferrer" className="p-2.5 border border-[#0f172a]/10 bg-slate-50/60 hover:bg-[#0284c7]/[0.06] rounded-xl transition-colors flex flex-col gap-1">
                        <span className="text-[#020617] font-semibold text-xs">2. API Key</span>
                        <span className="text-[11px] text-[#64748b]">Generate key</span>
                      </a>
                    </div>
                    <br />
                    <span className="text-[#64748b]">
                      Keys are only stored in your browser. Sent to backend only to process requests.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* View: SaaS Shorts */}
          {activeTab === 'saasshorts' && (
            <SaaShortsTab geminiApiKey={apiKey} elevenLabsKey={elevenLabsKey} falKey={falKey} uploadPostKey={uploadPostKey} uploadUserId={uploadUserId} managed={isManaged} />
          )}

          {/* View: Explainer Studio */}
          {activeTab === 'explainer' && (
            <ExplainerStudioTab />
          )}

          {/* View: AI Agent */}
          {activeTab === 'ai-agent' && (
            <div className="h-full overflow-y-auto custom-scrollbar p-4 sm:p-6 md:p-10 animate-fade">
              <div className="max-w-4xl mx-auto space-y-8">

                {/* Header */}
                <div className="space-y-3">
                  <p className="eyebrow flex items-center gap-2">
                    <Bot size={12} /> 03 · AI AGENT · AUTONOMOUS SKILL
                  </p>
                  <h1 className="font-display lowercase text-3xl md:text-4xl text-ink">
                    Your Personal Clipping Team
                  </h1>
                  <p className="text-muted text-base md:text-lg leading-relaxed max-w-2xl">
                    Drop your videos in a folder and a team of AI clippers picks the viral moments, edits them, and queues them for your approval — like having a 24/7 short-form editing crew on autopilot.
                  </p>
                </div>

                {/* Mobile-format warning */}
                <div className="px-4 py-3 rounded-card border border-rule bg-paper2 flex items-start gap-3">
                  <Smartphone size={18} className="text-warn shrink-0 mt-0.5" />
                  <div className="text-sm text-ink2">
                    <p className="font-medium text-ink mb-1">Upload videos already in vertical (9:16) mobile format.</p>
                    <p className="text-muted leading-relaxed">
                      The agent does not reframe horizontal footage. Make sure every source video is shot or pre-cropped to mobile/portrait format before dropping it into the input folder.
                    </p>
                  </div>
                </div>

                {/* Workflow */}
                <div className="grid md:grid-cols-3 gap-4">
                  <div className="card p-5 space-y-2">
                    <div className="w-10 h-10 rounded-input bg-paper3 flex items-center justify-center">
                      <Upload size={18} className="text-brass" />
                    </div>
                    <h3 className="font-medium text-ink lowercase">1. Drop your videos</h3>
                    <p className="text-xs text-muted leading-relaxed">
                      Put your long-form vertical footage in the watched folder. The skill picks one video per run.
                    </p>
                  </div>

                  <div className="card p-5 space-y-2">
                    <div className="w-10 h-10 rounded-input bg-paper3 flex items-center justify-center">
                      <Users size={18} className="text-brass" />
                    </div>
                    <h3 className="font-medium text-ink lowercase">2. AI clippers work</h3>
                    <p className="text-xs text-muted leading-relaxed">
                      Whisper transcribes, Gemini 3 Flash spots viral beats, FFmpeg cuts each clip and adds a hook overlay.
                    </p>
                  </div>

                  <div className="card p-5 space-y-2">
                    <div className="w-10 h-10 rounded-input bg-paper3 flex items-center justify-center">
                      <CheckCircle2 size={18} className="text-brass" />
                    </div>
                    <h3 className="font-medium text-ink lowercase">3. You validate, it ships</h3>
                    <p className="text-xs text-muted leading-relaxed">
                      Approve the candidates you like and the skill auto-publishes them to TikTok, Reels and YouTube Shorts via Upload-Post.
                    </p>
                  </div>
                </div>

                {/* Repo CTA */}
                <div className="card p-6 md:p-8 space-y-5">
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div>
                      <h2 className="font-display lowercase text-xl text-ink mb-1">skill-autoshorts</h2>
                      <p className="text-sm text-muted">
                        The Claude Code skill that powers this workflow. Install it once and trigger it whenever you want a fresh batch of clips.
                      </p>
                    </div>
                    <a
                      href="https://github.com/mutonby/skill-autoshorts"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary py-2 px-4 text-sm shrink-0"
                    >
                      View on GitHub <ExternalLink size={14} />
                    </a>
                  </div>

                  <div className="bg-paper border border-rule rounded-card p-4 font-mono text-xs text-ink2 flex items-center justify-between gap-3">
                    <span className="truncate">git clone https://github.com/mutonby/skill-autoshorts</span>
                    <button
                      onClick={() => navigator.clipboard.writeText('git clone https://github.com/mutonby/skill-autoshorts')}
                      className="text-muted hover:text-ink transition-colors shrink-0"
                      title="Copy"
                    >
                      <Copy size={14} />
                    </button>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-sm">
                    <div className="flex items-start gap-2 text-ink2">
                      <Check size={16} className="text-brass shrink-0 mt-0.5" />
                      <span>Daily batch — picks one long video per run</span>
                    </div>
                    <div className="flex items-start gap-2 text-ink2">
                      <Check size={16} className="text-brass shrink-0 mt-0.5" />
                      <span>Whisper transcription with word-level timing</span>
                    </div>
                    <div className="flex items-start gap-2 text-ink2">
                      <Check size={16} className="text-brass shrink-0 mt-0.5" />
                      <span>Gemini 3 Flash multimodal moment detection</span>
                    </div>
                    <div className="flex items-start gap-2 text-ink2">
                      <Check size={16} className="text-brass shrink-0 mt-0.5" />
                      <span>Auto-publish to TikTok, Reels & YouTube Shorts</span>
                    </div>
                  </div>
                </div>

              </div>
            </div>
          )}

          {/* View: UGC Gallery */}
          {activeTab === 'ugc-gallery' && (
            <div className="h-full overflow-y-auto custom-scrollbar animate-fade">
              <div className="max-w-6xl mx-auto p-4 sm:p-6 md:p-8">
                <UGCGallery />
              </div>
            </div>
          )}

          {/* View: History */}
          {activeTab === 'history' && (
            <div className="h-full overflow-y-auto custom-scrollbar animate-fade">
              <HistoryTab
                initialVideos={historyVideos}
                onReopenProject={restoreProject}
                uploadPostKey={uploadPostKey}
                uploadUserId={uploadUserId}
                isManaged={isManaged}
                connectedPlatforms={connectedSocials}
                onConnectSocials={isManaged ? handleConnectSocials : () => setActiveTab('settings')}
                onOpenCalendar={() => setActiveTab('calendar')}
                onCreateProject={() => {
                  setActiveTab('clip');
                  setClipSubView('generator');
                }}
              />
            </div>
          )}

          {/* View: Calendar */}
          {activeTab === 'calendar' && (
            <div className="h-full overflow-y-auto custom-scrollbar animate-fade flex flex-col">
              <CalendarView
                jobId={jobId}
                results={results}
                historyVideos={historyVideos}
                uploadPostKey={uploadPostKey}
                uploadUserId={uploadUserId}
                isManaged={isManaged}
                connectedPlatforms={connectedSocials}
                onConnectSocials={isManaged ? handleConnectSocials : () => setActiveTab('settings')}
                filter={calFilter}
                setFilter={setCalFilter}
                timezone={calTimezone}
                setTimezone={setCalTimezone}
                openWizardTrigger={calOpenWizardTrigger}
              />
            </div>
          )}

          {/* View: Social Accounts */}
          {activeTab === 'social-accounts' && (
            <div className="h-full overflow-y-auto custom-scrollbar animate-fade">
              <SocialAccountsView
                userProfiles={userProfiles}
                uploadUserId={uploadUserId}
                isManaged={isManaged}
                onConnectSocials={isManaged ? handleConnectSocials : () => setActiveTab('settings')}
                filter={socFilter}
                setFilter={setSocFilter}
                openConnectTrigger={socOpenConnectTrigger}
                openConfigTrigger={socOpenConfigTrigger}
              />
            </div>
          )}

          {/* View: Analytics */}
          {activeTab === 'analytics' && (
            <div className="h-full overflow-y-auto custom-scrollbar animate-fade">
              <AnalyticsView
                onOpenYouTubeStudio={() => setActiveTab('thumbnails')}
                onOpenProjects={() => setActiveTab('history')}
              />
            </div>
          )}

          {activeTab === 'thumbnails' && (
            <ThumbnailStudio
              geminiApiKey={apiKey}
              uploadPostKey={uploadPostKey}
              uploadUserId={uploadUserId}
              managed={isManaged}
              onCreateClips={(sessionId) => {
                setActiveTab('dashboard');
                // The Studio source is the user's own upload, published to their
                // own channel; the handover carries that same attestation.
                handleProcess({ type: 'thumbnail_session', payload: sessionId, acknowledged: true });
              }}
            />
          )}

          {/* View: Gallery */}
          {/* {activeTab === 'gallery' && (
            <Gallery />
          )} */}

          {/* View: Nordic Glacier Dashboard */}
          {activeTab === 'dashboard' && (
            <div className="h-full overflow-y-auto custom-scrollbar animate-fade">
              <NordicDashboard
                userName={userName}
                workspaceName={workspaceName}
                billingEnabled={billingEnabled}
                isManaged={isManaged}
                plan={plan}
                me={me}
                apiKey={apiKey}
                llmOk={llmOk}
                llmProvider={effectiveProvider}
                llmModel={llmModel || localStorage.getItem('llm_model') || ''}
                jobId={jobId}
                status={status}
                results={results}
                logs={logs}
                historyVideos={historyVideos}
                onOpenClip={() => setActiveTab('clip')}
                onReopenProject={restoreProject}
                onSelectWorkflow={(wf) => {
                  if (wf === 'clip') setActiveTab('clip');
                  else if (wf === 'ugc') setActiveTab('saasshorts');
                  else if (wf === 'thumbnails') setActiveTab('thumbnails');
                  else if (wf === 'agent') setActiveTab('ai-agent');
                  else if (wf === 'gallery') setActiveTab('ugc-gallery');
                  else if (wf === 'settings') setActiveTab('settings');
                  else if (wf === 'billing') setShowPlanChoice(true);
                  else if (wf === 'projects') setActiveTab('history');
                }}
              />
            </div>
          )}

          {/* View: Clip Generator Studio (Dedicated Page) */}
          {activeTab === 'clip' && (status === 'idle' || clipSubView === 'generator') && (
            <div className="h-full overflow-y-auto custom-scrollbar animate-fade">
              {status === 'complete' && results?.clips?.length > 0 && (
                <div className="max-w-[1240px] mx-auto px-4 sm:px-9 pt-6">
                  <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs shadow-sm">
                    <div className="flex items-center gap-2">
                      <Scissors size={15} className="text-sky-600 shrink-0" />
                      <span>
                        Active Studio Clip session available (<b>{results.clips.length} clips</b>).
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setClipSubView('studio')}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-medium text-xs transition-colors shrink-0 flex items-center gap-1"
                    >
                      Open Studio Clip →
                    </button>
                  </div>
                </div>
              )}
              <ClipGeneratorStudio
                onProcess={handleProcessRequest}
                isProcessing={status === 'processing'}
                onBack={() => setActiveTab('dashboard')}
                billingEnabled={billingEnabled}
                isManaged={isManaged}
                plan={plan}
                me={me}
              />
            </div>
          )}

          {/* Studio Pro uses the live job and existing editing/publishing contracts. */}
          {activeTab === 'clip' && ['processing', 'complete', 'error'].includes(status) && clipSubView !== 'generator' && (
            <StudioClip
              key={jobId || 'starting'}
              jobId={jobId}
              status={status}
              media={processingMedia}
              noSource={noSource}
              rankedClips={rankedClips}
              logs={logs}
              workspaceName={workspaceName}
              billingEnabled={billingEnabled}
              plan={plan}
              minutes={me?.minutes}
              onCancel={handleCancelJob}
              onReset={() => setClipSubView('generator')}
              onRetry={handleRetryProcess}
              availablePhases={availablePhases}
              clipProgress={clipProgress}
              jobSettings={jobSettings}
              onRerunPhase={handleRerunPhase}
              onDownloadAll={handleDownloadAll}
              downloadingAll={downloadingAll}
              onSchedule={() => setShowScheduleWeek(true)}
              onEditClip={setEditingClip}
              onReframeClip={setReframingClip}
              renderClip={({ clip, index: i }, studioToolRequest) => (
                <ResultCard
                          key={`${jobId}-${i}-${clip.video_url || ''}`}
                          studioToolRequest={studioToolRequest}
                          clip={clip}
                          index={i}
                          jobId={jobId}
                          onEditClip={(index) => setEditingClip(index)}
                          onReframeClip={(index) => setReframingClip(index)}
                          initialState={projectState?.clips?.find((c) => c.index === i) || null}
                          onStateChange={handleClipStateChange}
                          durable={durableClips[i]}
                          uploadPostKey={uploadPostKey}
                          uploadUserId={uploadUserId}
                          geminiApiKey={apiKey}
                          elevenLabsKey={elevenLabsKey}
                          isManaged={isManaged}
                          connectedPlatforms={(userProfiles.find((p) => p.username === uploadUserId) || userProfiles[0])?.connected ?? null}
                          onConnectSocials={isManaged ? handleConnectSocials : null}
                          onBulkSubtitle={handleBulkSubtitles}
                          clipCount={results.clips.length}
                          bulkProgress={bulkSub}
                          onClipUpdated={handleClipUpdated}
                        />
              )}
              notice={status === 'complete' && results?.clips?.length > 0 && (
                  <div className="mb-2 space-y-2">
                    {/* Peak-moment upsell: they just SAW their clips — sell while
                        they're proud of the result, before asking for stars. */}
                    {plan === 'free' && (
                      <button
                        onClick={() => { setTopUpInfo({ context: 'upsell' }); setShowTopUp(true); }}
                        className="w-full text-left px-3 py-2.5 rounded-input bg-paper3 border border-brass/40 hover:border-brass text-sm transition-colors"
                      >
                        <span className="text-ink">Like these clips?</span>{' '}
                        <span className="text-muted">They carry a watermark and delete in 7 days.</span>{' '}
                        <span className="text-brass font-medium">Keep them forever →</span>
                      </button>
                    )}
                    {/* Distribution nudge at the same peak: clips on screen,
                        publishing them is one connect away. Hidden once any
                        network is linked or the user dismisses it. */}
                    {showSocialNudge && (
                      <div className="w-full flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 px-3 py-2.5 rounded-input bg-paper3 border border-rule text-sm">
                        <div className="flex items-start gap-3 flex-1 min-w-0">
                          <div className="min-w-0 leading-relaxed">
                            <span className="text-ink">Publish these clips straight from here.</span>{' '}
                            <span className="text-muted">Connect your YouTube, TikTok or Instagram once — after that every clip is one click from posted.</span>
                          </div>
                          {/* On a phone the dismiss X rides the copy, so the CTA
                              below can run the full width of the card. */}
                          <button
                            onClick={() => {
                              track('SocialNudgeDismissed');
                              setSocialNudgeDismissed(true);
                              try { localStorage.setItem('os_social_nudge_dismissed', '1'); } catch (_) { /* ignore */ }
                            }}
                            aria-label="dismiss"
                            className="sm:hidden shrink-0 -m-1 p-1 text-muted hover:text-ink"
                          >
                            <X size={16} />
                          </button>
                        </div>
                        <button
                          onClick={() => { track('SocialNudgeConnect'); handleConnectSocials(); }}
                          className="btn-quiet shrink-0 text-xs py-1.5 px-3 lowercase w-full sm:w-auto"
                        >
                          connect socials →
                        </button>
                        <button
                          onClick={() => {
                            track('SocialNudgeDismissed');
                            setSocialNudgeDismissed(true);
                            try { localStorage.setItem('os_social_nudge_dismissed', '1'); } catch (_) { /* ignore */ }
                          }}
                          aria-label="dismiss"
                          className="hidden sm:block shrink-0 p-1 text-muted hover:text-ink"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    )}
                    {/* Self-host only: cloud archives clips to the video library,
                        here they really are gone once the retention sweep runs. */}
                    {!billingEnabled && jobRetentionSeconds > 0 && (
                      <div className="px-3 py-2.5 rounded-input bg-paper3 border border-paper3 text-sm">
                        <span className="text-ink">Clips are kept for {formatRetention(jobRetentionSeconds)}, then deleted.</span>{' '}
                        <span className="text-muted">Download what you want to keep, or raise JOB_RETENTION_SECONDS in your env.</span>
                      </div>
                    )}
                  </div>
                )}
            />
          )}

        </PageTransition>

        {/* Phone navigation. A flex sibling of the scrolling pane, not a fixed
            overlay, so content is never trapped behind it. */}
        <MobileTabBar />

      </main>

      {/* Missing API Key Modal */}
      <Modal
        isOpen={showKeyModal}
        onClose={() => setShowKeyModal(false)}
        eyebrow="SETUP"
        title="AI & LLM Configuration Required"
        footer={
          <div className="flex gap-3">
            <button
              onClick={() => setShowKeyModal(false)}
              className="btn-ghost flex-1 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              onClick={() => { setShowKeyModal(false); goToTab('settings'); }}
              className="btn-primary flex-1 px-4 py-2 text-sm"
            >
              Go to Settings
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[#64748b]">
            ShortsCraft membutuhkan engine AI (Google Gemini atau Custom OpenAI-compatible LLM) untuk menganalisis transkrip dan memotong momen viral video.
          </p>

          {/* AI Engine block */}
          <div className={`rounded-xl p-4 space-y-2 border ${!geminiOk ? 'border-[#e11d48]/30 bg-[#fff1f2]/30' : 'border-[#059669]/30 bg-[#ecfdf5]/30'}`}>
            <p className="text-xs font-semibold text-[#020617] flex items-center gap-2">
              {geminiOk ? <Check size={14} className="text-[#059669]" /> : <AlertTriangle size={14} className="text-[#e11d48]" />}
              AI &amp; LLM Engine ({llmProvider ? llmProvider.toUpperCase() : 'LLM'}) {geminiOk && <span className="text-[#059669]">— Ready</span>}
            </p>
            {!geminiOk ? (
              <p className="text-xs text-[#64748b] leading-relaxed">
                Belum ada provider yang dikonfigurasi. Buka <strong>Settings</strong> untuk memilih Google Gemini, Ollama lokal, OpenAI, Groq, OpenRouter, atau Custom endpoint.
              </p>
            ) : (
              <p className="text-xs text-[#059669]">
                Engine AI siap digunakan untuk memotong video.
              </p>
            )}
          </div>

          {/* Upload-Post block */}
          <div className={`rounded-xl p-4 space-y-2 border ${!uploadPostKey ? 'border-[#0f172a]/10 bg-slate-50/50' : 'border-[#059669]/30 bg-[#ecfdf5]/30'}`}>
            <p className="text-xs font-semibold text-[#020617] flex items-center gap-2">
              {uploadPostKey ? <Check size={14} className="text-[#059669]" /> : <AlertTriangle size={14} className="text-[#64748b]" />}
              Upload-Post API Key <span className="text-[11px] text-[#64748b] font-normal">(Opsional — untuk publish otomatis ke medsos)</span>
            </p>
            <p className="text-xs text-[#64748b] leading-relaxed">
              Hanya dibutuhkan jika ingin menjadwalkan atau mem-publish video otomatis ke TikTok, Instagram Reels, dan YouTube Shorts. Anda tetap bisa memotong dan men-download klip tanpa key ini.
            </p>
          </div>
        </div>
      </Modal>

      <ScheduleWeekModal
        isOpen={showScheduleWeek}
        onClose={() => setShowScheduleWeek(false)}
        clips={results?.clips || []}
        jobId={jobId}
        uploadPostKey={uploadPostKey}
        uploadUserId={uploadUserId}
        isManaged={isManaged}
        connectedPlatforms={connectedSocials}
        onConnectSocials={isManaged ? handleConnectSocials : () => setActiveTab('settings')}
        onOpenCalendar={() => setActiveTab('calendar')}
      />

      {/* Overwrite Active Clips Confirmation Warning Modal */}
      {showOverwriteWarning && (
        <Modal
          isOpen={true}
          onClose={() => {
            setShowOverwriteWarning(false);
            setPendingProcessData(null);
          }}
          size="md"
          eyebrow="PERINGATAN · SESI KLIP AKTIF"
          title="Buat Klip Baru & Ganti Klip Sekarang?"
        >
          <div className="space-y-4 text-[#0f172a]">
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
              <AlertTriangle className="text-amber-600 shrink-0 mt-0.5" size={20} />
              <div className="text-xs leading-relaxed">
                <p className="font-semibold text-sm text-amber-950 mb-1">Klip saat ini akan digantikan</p>
                Studio Clip saat ini memiliki <b>{results?.clips?.length || 0} klip aktif</b> dari video sebelumnya. Memulai pembuatan klip baru akan menghapus klip yang ada dari sesi aktif ini.
              </div>
            </div>
            <p className="text-xs text-[#64748b] leading-relaxed">
              Pastikan Anda sudah mengunduh atau mengekspor klip penting sebelum melanjutkan. Klip yang belum diekspor tidak dapat dikembalikan setelah sesi baru dimulai.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#0f172a]/[0.08]">
              <button
                type="button"
                onClick={() => {
                  setShowOverwriteWarning(false);
                  setPendingProcessData(null);
                  setClipSubView('studio');
                }}
                className="px-4 py-2 rounded-lg text-xs font-medium text-[#475569] hover:bg-slate-100 border border-[#e2e8f0] transition-colors"
              >
                Batal & Buka Studio Clip
              </button>
              <button
                type="button"
                onClick={handleConfirmOverwrite}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition-colors"
              >
                Ya, Buat Baru & Hapus Klip Lama
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Pre-flight quality gate */}
      {qualityGate && (
        <Modal isOpen={true} onClose={() => setQualityGate(null)} size="md" eyebrow="HEADS UP" title="low source quality">
          <div className="space-y-4">
            <p className="text-sm text-ink2">
              YouTube only offers <span className="text-brass font-semibold">{qualityGate.info.max_height}p</span> for this video
              (below the {qualityGate.info.min_height}p we recommend). Processing anyway will produce lower-quality clips.
            </p>
            {qualityGate.info.cookies_invalid && (
              <p className="text-xs text-muted">
                Your YouTube cookies look expired — refreshing them (export again from an incognito window) often unlocks HD.
              </p>
            )}
            <div className="flex gap-2 justify-end pt-2">
              <button onClick={() => setQualityGate(null)} className="btn-ghost">cancel</button>
              <button
                onClick={() => { const d = qualityGate.data; setQualityGate(null); handleProcess(d, true); }}
                className="btn-primary"
              >
                process anyway
              </button>
            </div>
          </div>
        </Modal>
      )}


      {editingClip !== null && results?.clips?.[editingClip] && (
        <ClipEditor
          jobId={jobId}
          clipIndex={editingClip}
          clipTitle={results.clips[editingClip].video_title_for_youtube_short || ''}
          onClose={() => setEditingClip(null)}
          onRerendered={handleClipRerendered}
        />
      )}
      {reframingClip !== null && results?.clips?.[reframingClip] && (
        <ReframeEditor
          jobId={jobId}
          clipIndex={reframingClip}
          clipTitle={results.clips[reframingClip].video_title_for_youtube_short || ''}
          onClose={() => setReframingClip(null)}
          onReframed={handleClipRerendered}
        />
      )}
      {showLogin && <LoginModal onClose={() => setShowLogin(false)} />}
      {tutorialPhase && (
        <ClipTutorial
          phase={tutorialPhase}
          jobStatus={status}
          onStart={startTutorial}
          onSkip={skipTutorial}
          onDismissCelebrate={finishTutorial}
        />
      )}
      {showPlanChoice && <PlanChoiceModal onClose={() => setShowPlanChoice(false)} />}
      {showTopUp && (
        <TopUpModal
          onClose={() => setShowTopUp(false)}
          required={topUpInfo.required}
          remaining={topUpInfo.remaining}
          context={topUpInfo.context || 'wall'}
        />
      )}
      {showTrialUpgrade && (
        <TrialUpgradeModal
          plan={plan}
          onActivated={refreshMe}
          onClose={() => setShowTrialUpgrade(false)}
        />
      )}
    </div>
  );
}

export default App;

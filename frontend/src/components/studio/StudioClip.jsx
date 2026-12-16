import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Scissors, Download, Calendar, Film, Loader2, RefreshCw, RotateCcw, Lock, Square, Play, Pause, ChevronLeft, ChevronRight, Scan, Check } from 'lucide-react';
import { apiJson } from '../../lib/api';
import { activeTrackingFaces, stableTrackingSample, updateTrackingLock } from '../../lib/tracking';
import { getApiUrl } from '../../config';

import './StudioClip.css';

const getYouTubeVideoId = (inputUrl) => {

  if (!inputUrl || typeof inputUrl !== 'string') return null;

  const regExp = /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/|live\/))([\w-]{11})/i;

  const match = inputUrl.trim().match(regExp);

  return match ? match[1] : null;

};

const timecode = (seconds) => Number.isFinite(seconds) && seconds >= 0

  ? `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}` : '—';

const segmentsOf = (clip) => (clip.recipe?.segments?.length ? clip.recipe.segments : [clip])

  .filter(s => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);

const clipTitle = (clip, index) => clip.video_title_for_youtube_short || clip.title || `Clip ${index + 1}`;

const isProgressSpam = (text) => {
  if (!text || typeof text !== 'string') return true;
  return /\d+%\s*\||it\/s|s\/it|[▏▎▍▌▋▊▉█]/.test(text)
    || /analyzing scenes/i.test(text)
    || /torch\.from_numpy|userwarning|ascontiguousarray|tensor\s*=|non-writable tensor/i.test(text);
};

const cleanStageMessage = (rawLogs = [], stageIndex = 0, status = 'idle') => {
  const reversed = [...rawLogs].reverse();
  if (status === 'error') {
    const errorLog = reversed.find(l => /error|failed|exception/i.test(l) && !isProgressSpam(l));
    return errorLog || 'Process could not complete. Check logs or start a new video.';
  }

  const lastRaw = String(reversed[0] || '').trim();
  if (/analyzing scenes/i.test(lastRaw)) {
    return 'Analyzing scenes & video transitions...';
  }

  const cleanLog = reversed.find(l => {
    const s = String(l || '').trim();
    return s && !isProgressSpam(s);
  });

  if (cleanLog) {
    const sanitized = cleanLog.replace(/(?:\/?[\w.-]+\/)+[\w.-]+/g, '').replace(/:\s*$/, '').trim();
    if (sanitized) return sanitized;
  }

  const stageFallbacks = [
    'Preparing media and audio extraction...',
    'Transcribing spoken audio...',
    'Analyzing visuals & detecting key moments...',
    'Cutting highlight clips in worker branches...',
    'Generating kinetic Remotion subtitles...',
    'Finalizing and ready for export...',
  ];
  return stageFallbacks[stageIndex] || 'Processing video...';
};

function StudioClipThumbnail({ clip, index }) {

  const [thumbUrl, setThumbUrl] = useState(clip.thumbnail_url || clip.thumbnail || null);

  const rawVideoUrl = clip.video_url ? getApiUrl(clip.video_url) : null;

  useEffect(() => {

    if (thumbUrl || !rawVideoUrl) return;

    let cancelled = false;

    const video = document.createElement('video');

    video.crossOrigin = 'anonymous';

    video.preload = 'metadata';

    video.muted = true;

    video.playsInline = true;

    video.src = rawVideoUrl;

    const handleSeeked = () => {

      if (cancelled) return;

      try {

        const canvas = document.createElement('canvas');

        canvas.width = video.videoWidth || 360;

        canvas.height = video.videoHeight || 640;

        const ctx = canvas.getContext('2d');

        if (ctx) {

          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

          const dataUrl = canvas.toDataURL('image/jpeg', 0.85);

          if (!cancelled) setThumbUrl(dataUrl);

        }

      } catch (_) {

        // Fallback anggap aman jika terkena CORS canvas

      } finally {

        video.src = '';

      }

    };

    const handleLoaded = () => {

      if (cancelled) return;

      video.currentTime = Math.min(1.0, (video.duration || 1) / 2);

    };

    video.addEventListener('loadedmetadata', handleLoaded, { once: true });

    video.addEventListener('seeked', handleSeeked, { once: true });

    video.addEventListener('error', () => { video.src = ''; }, { once: true });

    return () => {

      cancelled = true;

      video.removeEventListener('loadedmetadata', handleLoaded);

      video.removeEventListener('seeked', handleSeeked);

      video.src = '';

    };

  }, [rawVideoUrl, thumbUrl]);

  return (

    <div className="studio-clip-thumb-box">

      {thumbUrl ? (

        <img src={thumbUrl} alt={clipTitle(clip, index)} className="studio-clip-thumb-img" />

      ) : rawVideoUrl ? (

        <video

          src={`${rawVideoUrl}#t=0.5`}

          preload="metadata"

          muted

          playsInline

          className="studio-clip-thumb-img"
        />
      ) : (
        <span className="studio-clip-number-fallback">{String(index + 1).padStart(2, '0')}</span>
      )}
      <span className="studio-clip-badge">{String(index + 1).padStart(2, '0')}</span>
    </div>
  );
}

export function getWingLayout(totalInWing) {
  const itemWidth = 20;
  if (!totalInWing || totalInWing <= 0) {
    return { itemWidth, gap: 0, groupWidth: 0, offsets: [] };
  }
  if (totalInWing === 1) {
    return { itemWidth, gap: 0, groupWidth: itemWidth, offsets: [0] };
  }
  let gap = 14;
  if (totalInWing === 3) gap = 10;
  else if (totalInWing === 4) gap = 8;
  else if (totalInWing >= 5) gap = 6;

  const groupWidth = totalInWing * itemWidth + (totalInWing - 1) * gap;
  const offsets = Array.from({ length: totalInWing }, (_, i) => {
    return (i - (totalInWing - 1) / 2) * (itemWidth + gap);
  });

  return { itemWidth, gap, groupWidth, offsets };
}

function StageBranchSvg({ clipCount, clipStates }) {
  const topCount = Math.ceil(clipCount / 2);
  const bottomCount = clipCount - topCount;

  const topLayout = getWingLayout(topCount);
  const bottomLayout = getWingLayout(bottomCount);

  const maxGroupWidth = Math.max(topLayout.groupWidth, bottomLayout.groupWidth, 70);
  const svgWidth = Math.max(140, Math.ceil(maxGroupWidth + 24));
  const xCenter = svgWidth / 2;

  const paths = [];

  for (let i = 0; i < clipCount; i++) {
    const isTop = i < topCount;
    const subIndex = isTop ? i : (i - topCount);
    const layout = isTop ? topLayout : bottomLayout;
    const offset = layout.offsets[subIndex] || 0;

    const satX = xCenter + offset;
    const satY = isTop ? 35 : 93;
    const mainY = isTop ? 46 : 82;

    let pathD = '';
    if (Math.abs(satX - xCenter) < 0.5) {
      pathD = `M ${xCenter},${mainY} L ${satX},${satY}`;
    } else {
      const ctrl1Y = isTop ? 41 : 87;
      const ctrl2Y = isTop ? 40 : 88;
      pathD = `M ${xCenter},${mainY} C ${xCenter},${ctrl1Y} ${satX},${ctrl2Y} ${satX},${satY}`;
    }

    const state = clipStates?.[i] || 0;
    const stroke = state === 2 ? '#10b981' : (state === 1 ? '#38bdf8' : '#27364a');
    const filter = state === 2
      ? 'drop-shadow(0 0 3px rgba(16,185,129,0.6))'
      : (state === 1 ? 'drop-shadow(0 0 4px rgba(56,189,248,0.8))' : 'none');

    paths.push(
      <path
        key={i}
        d={pathD}
        fill="none"
        stroke={stroke}
        strokeWidth="2.2"
        strokeLinecap="round"
        style={{
          filter,
          transition: 'stroke 0.3s ease, filter 0.3s ease'
        }}
      />
    );
  }

  return (
    <svg
      className="stage-branch-svg"
      viewBox={`0 0 ${svgWidth} 128`}
      width={svgWidth}
      height="128"
      style={{ width: `${svgWidth}px` }}
    >
      {paths}
    </svg>
  );
}

const RERUN_PHASE_CONFIG = {
  transcribe: {
    phaseKey: 'transcribe',
    title: 'Transcribing',
    skipBadge: 'Skips upload & download',
  },
  analyze: {
    phaseKey: 'analysis',
    title: 'AI Analysis',
    skipBadge: 'Skips transcription',
  },
  worker: {
    phaseKey: 'clips',
    title: 'Worker Clips',
    skipBadge: 'Reuses AI curation',
  },
  subs: {
    phaseKey: 'remotion',
    title: 'Remotion Subs',
    skipBadge: 'Keeps cut clips',
  },
};

const LANGUAGE_OPTIONS = [
  { value: 'auto', label: 'Auto detect' },
  { value: 'en', label: 'English (en)' },
  { value: 'id', label: 'Indonesian (id)' },
  { value: 'es', label: 'Spanish (es)' },
  { value: 'fr', label: 'French (fr)' },
  { value: 'de', label: 'German (de)' },
  { value: 'ja', label: 'Japanese (ja)' },
  { value: 'ko', label: 'Korean (ko)' },
];

const DURATION_OPTIONS = [
  { value: '30-60s', label: '30-60s', min: 30, max: 60 },
  { value: '60-90s', label: '60-90s', min: 60, max: 90 },
  { value: '90-120s', label: '90-120s', min: 90, max: 120 },
];

const FOCUS_OPTIONS = [
  { value: 'hook', label: 'Hook' },
  { value: 'story', label: 'Story' },
  { value: 'educational', label: 'Educational' },
  { value: 'debate', label: 'Debate' },
];

const LAYOUT_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'speaker', label: 'Speaker' },
  { value: 'split', label: 'Split' },
  { value: 'screencast', label: 'Screencast' },
];

const CAPTION_PRESET_OPTIONS = [
  { value: 'multi_style', label: 'Multi-Style' },
  { value: 'cinematic_split', label: 'Cinematic Split' },
  { value: 'beveled_cutout', label: 'Beveled Cutout' },
  { value: 'slime_drip', label: 'Slime Drip' },
  { value: 'neon_scribble', label: 'Neon Scribble' },
  { value: 'classic', label: 'Classic' },
  { value: 'none', label: 'None' },
];

const HOOK_STYLE_OPTIONS = [
  { value: 'classic', label: 'Classic' },
  { value: 'headline', label: 'Headline' },
  { value: 'badge', label: 'Badge' },
  { value: 'minimal', label: 'Minimal' },
];

const TARGET_CLIP_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const normalizeDuration = (raw) => {
  if (!raw) return '30-60s';
  const s = String(raw).replace(/\s+/g, '').toLowerCase();
  if (s.startsWith('60-90')) return '60-90s';
  if (s.startsWith('90-120')) return '90-120s';
  return '30-60s';
};

const normalizeLayout = (raw) => {
  if (!raw) return 'auto';
  if (raw === 'side_punch' || raw === 'none') return 'speaker';
  if (['auto', 'speaker', 'split', 'screencast'].includes(raw)) return raw;
  return 'auto';
};

export default function StudioClip({
  jobId,
  status,
  media,
  noSource,
  rankedClips,
  logs,
  trackingTimeline = [],
  workspaceName,
  plan,
  minutes,
  billingEnabled,
  availablePhases = null,
  clipProgress = null,
  jobSettings = null,
  onRerunPhase,
  onCancel,
  onReset,
  onRetry,
  onDownloadAll,
  downloadingAll,
  onSchedule,
  renderClip,
  notice
}) {
  const [selectedIndex, setSelectedIndex] = useState(null);
  const [resultsCollapsed, setResultsCollapsed] = useState(false);
  const firstClipObj = rankedClips[0]?.clip || rankedClips[0];
  const [view, setView] = useState(() => (noSource && rankedClips.length ? 'clip' : (rankedClips.length ? 'clip' : 'source')));
  const [sourceUrl, setSourceUrl] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState(() => {
    if (media?.thumbnail) return media.thumbnail;
    const ytId = getYouTubeVideoId(media?.payload) || getYouTubeVideoId(media?.url) || getYouTubeVideoId(media?.sourceName);
    if (ytId) return `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
    const thumb = firstClipObj?.thumbnail_url || firstClipObj?.thumbnail;
    return thumb ? getApiUrl(thumb) : '';
  });

  const [sourceError, setSourceError] = useState('');

  const [retrySource, setRetrySource] = useState(0);

  const [metadata, setMetadata] = useState(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [frameTracking, setFrameTracking] = useState(null);
  const [lastDetectedTracking, setLastDetectedTracking] = useState(null);
  const [displayTracking, setDisplayTracking] = useState(null);
  const [frozenTracking, setFrozenTracking] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const [actionError, setActionError] = useState('');
  const [activePhaseId, setActivePhaseId] = useState(null);
  const [bubblePos, setBubblePos] = useState(null);
  const [rerunningPhase, setRerunningPhase] = useState(null);
  const [rerunError, setRerunError] = useState('');

  const sourceRef = useRef(null);
  const trackingLockRef = useRef({ tracking: null, misses: 0 });
  const rootRef = useRef(null);
  const closeTimerRef = useRef(null);
  const triggerRefs = useRef({});
  const bubbleRef = useRef(null);

  const selected = rankedClips.find(c => c.index === selectedIndex) || rankedClips[0];
  const busy = status === 'processing' || status === 'queued';
  const firstClipTitle = firstClipObj?.video_title_for_youtube_short || firstClipObj?.title;
  const sourceName = media?.payload?.name || media?.sourceName || (media?.type === 'url' ? media.payload : '') || firstClipTitle || 'Source media';

  const settings = [
    ['Output ratio', media?.outputFormat], ['Layout', media?.layout],
    ['Subtitle', media?.captionPreset], ['Language', media?.clipLang], ['Target duration', media?.clipLength],
  ].filter(([, value]) => value);

  const progressVisible = status !== 'idle';

  const targetClipCount = useMemo(() => {
    const detectedFromLogs = logs.reduce((max, log) => {
      const s = String(log);
      let best = max;
      const mTotal = s.match(/(?:found|reusing)\s+(\d+)\s+(?:existing\s+)?clips?|(\d+)\/(\d+)\s+clip/i);
      if (mTotal) {
        best = Math.max(best, Number(mTotal[1] || mTotal[3] || mTotal[2] || 0));
      }
      const mClip = s.match(/_clip_(\d+)\.mp4|clip\s+(\d+)/i);
      if (mClip) {
        best = Math.max(best, Number(mClip[1] || mClip[2] || 0));
      }
      return best;
    }, 0);
    const positive = (n) => Number.isFinite(n) && n > 0;
    const progressTotal = Number(clipProgress?.total || 0);
    const rankedCount = rankedClips.length;
    const settingsTarget = Number(jobSettings?.target_clips || 0);
    const mediaTarget = Number(
      media?.targetClips ||
      media?.clipCount ||
      media?.payload?.targetClips ||
      media?.payload?.clipCount ||
      0
    );

    let resolved;
    if (positive(progressTotal) || rankedCount > 0) {
      resolved = Math.max(
        positive(progressTotal) ? progressTotal : 0,
        rankedCount,
        positive(detectedFromLogs) ? detectedFromLogs : 0
      );
    } else if (positive(settingsTarget)) {
      resolved = settingsTarget;
    } else if (positive(mediaTarget)) {
      resolved = mediaTarget;
    } else if (positive(detectedFromLogs)) {
      resolved = detectedFromLogs;
    } else {
      resolved = status === 'idle' ? 3 : 1;
    }
    return Math.max(1, Math.min(12, resolved));
  }, [media, rankedClips, logs, clipProgress, jobSettings?.target_clips, status]);

  const [dirtyOverrides, setDirtyOverrides] = useState({});

  const [phaseOverrides, setPhaseOverrides] = useState(() => ({
    language: jobSettings?.language || ((media?.clipLang && media.clipLang !== 'bilingual') ? media.clipLang : 'auto'),
    targetClips: Math.max(1, Math.min(12, Number(jobSettings?.target_clips || media?.targetClips || 6) || 6)),
    duration: normalizeDuration(media?.clipLength),
    focus: FOCUS_OPTIONS.some((o) => o.value === (jobSettings?.curation_focus || media?.clipTone))
      ? (jobSettings?.curation_focus || media?.clipTone)
      : 'hook',
    layout: normalizeLayout(media?.layout),
    sidePunch: jobSettings?.side_punch !== undefined
      ? Boolean(jobSettings.side_punch)
      : Boolean(media?.sidePunch || media?.side_punch || media?.layout === 'side_punch'),
    captionPreset: CAPTION_PRESET_OPTIONS.some((o) => o.value === (jobSettings?.caption_preset || media?.captionPreset))
      ? (jobSettings?.caption_preset || media?.captionPreset)
      : 'multi_style',
    autoHook: jobSettings?.auto_hook !== undefined
      ? Boolean(jobSettings.auto_hook)
      : Boolean(media?.autoHook),
    hookStyle: HOOK_STYLE_OPTIONS.some((o) => o.value === (jobSettings?.auto_hook_style || media?.autoHookStyle))
      ? (jobSettings?.auto_hook_style || media?.autoHookStyle)
      : 'classic',
    motionGraphics: jobSettings?.motion_graphics !== undefined
      ? Boolean(jobSettings.motion_graphics)
      : (media?.motionGraphics !== undefined ? Boolean(media.motionGraphics) : true),
    clipsScope: 'remaining',
    remotionScope: 'remaining',
  }));

  useEffect(() => {
    setDirtyOverrides({});
  }, [jobId]);

  useEffect(() => {
    setPhaseOverrides((prev) => {
      const resolvedLang = jobSettings?.language || ((media?.clipLang && media.clipLang !== 'bilingual') ? media.clipLang : 'auto');
      const resolvedClips = Math.max(1, Math.min(12, Number(jobSettings?.target_clips || media?.targetClips || targetClipCount || 6) || 6));
      const resolvedFocus = FOCUS_OPTIONS.some((o) => o.value === (jobSettings?.curation_focus || media?.clipTone))
        ? (jobSettings?.curation_focus || media?.clipTone)
        : 'hook';
      const resolvedSidePunch = jobSettings?.side_punch !== undefined
        ? Boolean(jobSettings.side_punch)
        : Boolean(media?.sidePunch || media?.side_punch || media?.layout === 'side_punch');
      const resolvedPreset = CAPTION_PRESET_OPTIONS.some((o) => o.value === (jobSettings?.caption_preset || media?.captionPreset))
        ? (jobSettings?.caption_preset || media?.captionPreset)
        : 'multi_style';
      const resolvedAutoHook = jobSettings?.auto_hook !== undefined
        ? Boolean(jobSettings.auto_hook)
        : Boolean(media?.autoHook);
      const resolvedHookStyle = HOOK_STYLE_OPTIONS.some((o) => o.value === (jobSettings?.auto_hook_style || media?.autoHookStyle))
        ? (jobSettings?.auto_hook_style || media?.autoHookStyle)
        : 'classic';
      const resolvedMotionGraphics = jobSettings?.motion_graphics !== undefined
        ? Boolean(jobSettings.motion_graphics)
        : (media?.motionGraphics !== undefined ? Boolean(media.motionGraphics) : true);

      return {
        language: dirtyOverrides.language ? prev.language : resolvedLang,
        targetClips: dirtyOverrides.targetClips ? prev.targetClips : resolvedClips,
        duration: dirtyOverrides.duration ? prev.duration : normalizeDuration(media?.clipLength),
        focus: dirtyOverrides.focus ? prev.focus : resolvedFocus,
        layout: dirtyOverrides.layout ? prev.layout : normalizeLayout(media?.layout),
        sidePunch: dirtyOverrides.sidePunch ? prev.sidePunch : resolvedSidePunch,
        captionPreset: dirtyOverrides.captionPreset ? prev.captionPreset : resolvedPreset,
        autoHook: dirtyOverrides.autoHook ? prev.autoHook : resolvedAutoHook,
        hookStyle: dirtyOverrides.hookStyle ? prev.hookStyle : resolvedHookStyle,
        motionGraphics: dirtyOverrides.motionGraphics ? prev.motionGraphics : resolvedMotionGraphics,
        clipsScope: prev.clipsScope || 'remaining',
        remotionScope: prev.remotionScope || 'remaining',
      };
    });
  }, [
    jobId,
    jobSettings,
    dirtyOverrides,
    media?.clipLang,
    media?.targetClips,
    media?.clipLength,
    media?.clipTone,
    media?.layout,
    media?.sidePunch,
    media?.side_punch,
    media?.captionPreset,
    media?.autoHook,
    media?.autoHookStyle,
    media?.motionGraphics,
    targetClipCount,
  ]);

  const cancelCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    cancelCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      setActivePhaseId(null);
      setRerunError('');
    }, 160);
  }, [cancelCloseTimer]);

  const computeBubblePosition = useCallback((stageId) => {
    const el = triggerRefs.current[stageId];
    if (!el || typeof window === 'undefined') return null;
    const rect = el.getBoundingClientRect();
    const bubbleWidth = busy ? 204 : 296;
    const estHeight = busy ? 58 : 260;
    const margin = 12;
    const rawCenterX = rect.left + rect.width / 2;
    const clampedCenterX = Math.max(
      margin + bubbleWidth / 2,
      Math.min(window.innerWidth - margin - bubbleWidth / 2, rawCenterX)
    );
    const caretOffset = Math.max(
      -bubbleWidth / 2 + 18,
      Math.min(bubbleWidth / 2 - 18, rawCenterX - clampedCenterX)
    );
    const fitsAbove = rect.top >= estHeight + 18;
    const placement = fitsAbove ? 'top' : 'bottom';
    return {
      placement,
      left: clampedCenterX,
      ...(placement === 'top'
        ? { bottom: Math.max(12, window.innerHeight - rect.top + 12) }
        : { top: Math.min(window.innerHeight - margin - 80, rect.bottom + 12) }),
      caretOffset,
      width: bubbleWidth,
    };
  }, [busy]);

  const openPhaseBubble = useCallback((stageId) => {
    if (!RERUN_PHASE_CONFIG[stageId] || !jobId) return;
    cancelCloseTimer();
    setRerunError('');
    const pos = computeBubblePosition(stageId);
    if (pos) setBubblePos(pos);
    setActivePhaseId(stageId);
  }, [cancelCloseTimer, computeBubblePosition, jobId]);

  useEffect(() => {
    return () => cancelCloseTimer();
  }, [cancelCloseTimer]);

  useEffect(() => {
    if (!activePhaseId) return;
    const updatePosition = () => {
      const pos = computeBubblePosition(activePhaseId);
      if (pos) setBubblePos(pos);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        cancelCloseTimer();
        const trigger = triggerRefs.current[activePhaseId];
        setActivePhaseId(null);
        setRerunError('');
        if (trigger && typeof trigger.focus === 'function') {
          trigger.focus();
        }
      }
    };
    const onPointerDown = (e) => {
      const trigger = triggerRefs.current[activePhaseId];
      if (bubbleRef.current?.contains(e.target) || trigger?.contains(e.target)) return;
      cancelCloseTimer();
      setActivePhaseId(null);
      setRerunError('');
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [activePhaseId, cancelCloseTimer, computeBubblePosition]);

  const updateOverride = (key, value) => {
    setPhaseOverrides((prev) => ({ ...prev, [key]: value }));
    setDirtyOverrides((prev) => ({ ...prev, [key]: true }));
  };

  const handleSubmitRerun = async (stageId) => {
    const config = RERUN_PHASE_CONFIG[stageId];
    if (!config || !onRerunPhase || busy) return;
    setRerunningPhase(config.phaseKey);
    setRerunError('');
    setActionError('');
    try {
      const overrides = {};
      if (config.phaseKey === 'transcribe') {
        if (dirtyOverrides.language) {
          overrides.language = phaseOverrides.language === 'auto' ? 'auto' : phaseOverrides.language;
        }
      } else if (config.phaseKey === 'analysis') {
        if (dirtyOverrides.targetClips) overrides.target_clips = Number(phaseOverrides.targetClips);
        if (dirtyOverrides.duration) {
          const dur = DURATION_OPTIONS.find((d) => d.value === phaseOverrides.duration) || DURATION_OPTIONS[0];
          overrides.clip_min_seconds = dur.min;
          overrides.clip_max_seconds = dur.max;
        }
        if (dirtyOverrides.focus) overrides.curation_focus = phaseOverrides.focus;
      } else if (config.phaseKey === 'clips') {
        if (dirtyOverrides.layout || dirtyOverrides.sidePunch) {
          let resolvedLayout = phaseOverrides.layout;
          if (resolvedLayout === 'speaker') {
            resolvedLayout = phaseOverrides.sidePunch ? 'side_punch' : 'none';
          }
          overrides.layouts = resolvedLayout;
          overrides.side_punch = phaseOverrides.sidePunch;
        }
        const scope = phaseOverrides.clipsScope || 'all';
        if (scope === 'remaining') overrides.skip_existing = true;
        else if (scope.startsWith('from:')) overrides.start_clip = Number(scope.slice(5));
      } else if (config.phaseKey === 'remotion') {
        if (dirtyOverrides.captionPreset) overrides.caption_preset = phaseOverrides.captionPreset;
        if (dirtyOverrides.autoHook) overrides.auto_hook = phaseOverrides.autoHook;
        if (dirtyOverrides.hookStyle || (dirtyOverrides.autoHook && phaseOverrides.autoHook)) {
          overrides.auto_hook_style = phaseOverrides.autoHook ? phaseOverrides.hookStyle : 'classic';
        }
        if (dirtyOverrides.motionGraphics) overrides.motion_graphics = phaseOverrides.motionGraphics;
        const scope = phaseOverrides.remotionScope || 'all';
        if (scope === 'remaining') overrides.skip_existing = true;
        else if (scope.startsWith('from:')) overrides.start_clip = Number(scope.slice(5));
      }
      await onRerunPhase(config.phaseKey, overrides);
      setDirtyOverrides({});
      setActivePhaseId(null);
    } catch (error) {
      const msg = error?.message || 'Failed to start phase re-run.';
      setRerunError(msg);
      setActionError(msg);
    } finally {
      setRerunningPhase(null);
    }
  };

  const stageData = useMemo(() => {
    const stageDefs = [
      { id: 'setup', label: '1. Preparing', idle: '0%' },
      { id: 'transcribe', label: '2. Transcribing', idle: '0%' },
      { id: 'analyze', label: '3. AI Analysis', idle: '0%' },
      { id: 'worker', label: '4. Worker Clips', idle: `0 of ${targetClipCount} Done` },
      { id: 'subs', label: '5. Remotion Subs', idle: `0 of ${targetClipCount} Done` },
      { id: 'done', label: '6. Completed', idle: 'Ready' },
    ];

    const allLogs = logs.join(' ').toLowerCase();

    const transcriptionPercent = logs.reduce((latest, log) => {
      const match = String(log).match(/transcrib[^%]*?(\d{1,3})%/i);
      return match ? Math.min(100, Number(match[1])) : latest;
    }, 0);

    const workerActiveSet = new Set(
      logs.flatMap(log => [
        ...String(log).matchAll(/(?:processing clip\s+(\d+)|cutting(?:\s+(?:&|and)\s+reframing)?\s+clip\s+(\d+)|render_clip.*?_clip_(\d+))/gi)
      ]).map(m => m[1] || m[2] || m[3]).filter(Boolean)
    );

    const workerReadySet = new Set(
      logs.flatMap(log => [
        ...String(log).matchAll(/(?:clip\s+(\d+)\s+(?:ready|cut|rendered|saved)|rendered clip\s+(\d+)|clip saved to.*?[\\/].*?_clip_(\d+)\.mp4)/gi)
      ]).map(m => m[1] || m[2] || m[3]).filter(Boolean)
    );
    const hasPhase1Completed = /\[phase 1\/2\].*(?:skipped|completed)|all clip cutting & reframing completed/i.test(allLogs);
    const workerReadyCount = hasPhase1Completed
      ? targetClipCount
      : Math.min(targetClipCount, Math.max(rankedClips.length, workerReadySet.size));

    const subsActiveSet = new Set(
      logs.flatMap(log => [
        ...String(log).matchAll(/(?:rendering clip\s+(\d+)\s+with remotion|remotion.*?clip\s+(\d+)|subtitles?\s+for\s+clip\s+(\d+)|generating subtitles for clip\s+(\d+))/gi)
      ]).map(m => m[1] || m[2] || m[3] || m[4]).filter(Boolean)
    );

    const subsReadySet = new Set(
      logs.flatMap(log => [
        ...String(log).matchAll(/(?:captions?\s+rendered.*?_clip_(\d+)\.mp4|subtitled_.*?_clip_(\d+)\.mp4|subtitles?\s+for\s+clip\s+(\d+)\s+(?:ready|done|saved)|subtitle\s+(\d+)\s+ready)/gi)
      ]).map(m => m[1] || m[2] || m[3] || m[4]).filter(Boolean)
    );
    const subsReadyCount = Math.min(targetClipCount, Math.max(status === 'complete' ? targetClipCount : 0, subsReadySet.size));

    // Transcription & Analysis lifecycle flags
    const hasTranscribeStarted = /transcrib|whisper|parakeet|extracting audio/i.test(allLogs);
    const hasTranscribeCompleted = transcriptionPercent >= 100 || /transcription (?:complete|done|finished)|reusing (?:precomputed|the) transcript/i.test(allLogs);
    const hasAnalysisStarted = /scoring window|auto-summary pass|analyzing.*?(?:viral|highlight|scenes)|candidate clips|finding viral|found \d+ clips|shortlisted|mencari momen/i.test(allLogs) || (hasTranscribeCompleted && /viral|clip selection/i.test(allLogs));

    let currentStage = 0;
    let progress = 0.08;
    let title = 'Preparing video';

    if (status === 'complete') {
      currentStage = 5;
      progress = 1.0;
      title = 'Process completed';
    } else if (
      subsReadyCount >= targetClipCount ||
      hasPhase1Completed ||
      (workerReadyCount >= targetClipCount && (subsReadyCount > 0 || /remotion|subtitle|subtitles|burning captions/.test(allLogs)))
    ) {
      currentStage = 4;
      progress = Math.min(0.96, 0.75 + (subsReadyCount / targetClipCount) * 0.2);
      title = 'Generating subtitles';
    } else if (workerReadyCount > 0 || workerActiveSet.size > 0 || /processing clip|creating clip|render_clip|membuat klip|cutting|reframe v2|analyzing scenes|neon_scribble|acquired remotion/.test(allLogs)) {
      currentStage = 3;
      progress = Math.min(0.74, 0.50 + (workerReadyCount / targetClipCount) * 0.24);
      title = 'Cutting highlight clips';
    } else if (hasAnalysisStarted || (hasTranscribeCompleted && !hasTranscribeStarted)) {
      currentStage = 2;
      progress = 0.45;
      title = 'Analyzing highlights';
    } else if (hasTranscribeStarted) {
      currentStage = 1;
      progress = transcriptionPercent > 0 ? 0.15 + (transcriptionPercent / 100 * 0.25) : 0.2;
      title = 'Transcribing audio';
    }

    const message = cleanStageMessage(logs, currentStage, status);

    const workerStates = Array.from({ length: targetClipCount }, (_, i) => {
      const clipNum = String(i + 1);
      if (currentStage > 3 || status === 'complete') return 2;
      if (currentStage < 3) return 0;
      const isReady = workerReadySet.has(clipNum) || (workerReadySet.size === 0 && i < workerReadyCount);
      if (isReady) return 2;
      if (workerActiveSet.has(clipNum)) return 1;
      if (workerActiveSet.size === 0 && i === workerReadyCount) return 1;
      return 0;
    });

    const subsStates = Array.from({ length: targetClipCount }, (_, i) => {
      const clipNum = String(i + 1);
      if (status === 'complete' || currentStage > 4) return 2;
      const isReady = subsReadySet.has(clipNum) || (subsReadySet.size === 0 && subsReadyCount > 0 && i < subsReadyCount);
      if (isReady) return 2;
      if (subsActiveSet.has(clipNum)) return 1;
      if (currentStage === 4 && i === subsReadyCount) return 1;
      if (currentStage === 3 && subsReadyCount > 0 && i === subsReadyCount) return 1;
      return 0;
    });

    const topCount = Math.ceil(targetClipCount / 2);
    const topSatellites = Array.from({ length: topCount }, (_, i) => ({ index: i, num: i + 1 }));
    const bottomSatellites = Array.from({ length: targetClipCount - topCount }, (_, i) => ({ index: topCount + i, num: topCount + i + 1 }));

    const stages = stageDefs.map((s, idx) => {
      let state = 'pending';
      let meta = s.idle;

      if (idx < currentStage || status === 'complete') {
        state = 'done-green';
        meta = (idx === 3 || idx === 4) ? `${targetClipCount} of ${targetClipCount} Done` : (idx === 5 ? 'Ready' : '100%');
      } else if (idx === currentStage) {
        state = status === 'error' ? 'error' : 'current';
        if (idx === 3) {
          meta = `${workerReadyCount} of ${targetClipCount} Done`;
        } else if (idx === 4) {
          meta = `${subsReadyCount} of ${targetClipCount} Done`;
        } else if (idx === 5) {
          meta = 'Ready';
        } else {
          meta = `${Math.round(progress * 100)}%`;
        }
      } else {
        if (idx === 3) {
          meta = `${workerReadyCount} of ${targetClipCount} Done`;
        } else if (idx === 4) {
          meta = `${subsReadyCount} of ${targetClipCount} Done`;
        }
      }

      return {
        ...s,
        state,
        meta,
        index: idx + 1,
      };
    });

    return {
      stageIndex: currentStage,
      progress,
      title: status === 'error' ? 'Process stopped' : title,
      message,
      stages,
      targetClipCount,
      workerStates,
      subsStates,
      topSatellites,
      bottomSatellites,
    };
  }, [status, logs, rankedClips.length, targetClipCount]);

  const trackingPlaneStyle = useMemo(() => {

    if (!metadata?.width || !metadata?.height) return { inset: 0 };

    const sourceAspect = metadata.width / metadata.height;

    const playerAspect = 16 / 9;

    if (sourceAspect > playerAspect) {

      const height = playerAspect / sourceAspect * 100;

      return { left: '0%', top: `${(100 - height) / 2}%`, width: '100%', height: `${height}%` };
    }
    const width = sourceAspect / playerAspect * 100;
    return { left: `${(100 - width) / 2}%`, top: '0%', width: `${width}%`, height: '100%' };
  }, [metadata]);
  useEffect(() => {
    if (!busy || !playing || !jobId) return;
    let disposed = false;
    let timerId;
    let controller;

    const requestFrame = async () => {
      const sourceTime = sourceRef.current?.currentTime;
      if (!Number.isFinite(sourceTime)) return;
      controller = new AbortController();
      try {
        const data = await apiJson(
          `/api/status/${encodeURIComponent(jobId)}/tracking/frame?time=${sourceTime.toFixed(3)}`,
          { signal: controller.signal },
        );
        if (disposed) return;
        const tracking = data.tracking || null;
        setFrameTracking(tracking);
        if (tracking) {
          const nextLock = updateTrackingLock(trackingLockRef.current, tracking);
          trackingLockRef.current = nextLock;
          setDisplayTracking(nextLock.tracking);
        }
        if (tracking?.faces?.length) setLastDetectedTracking(tracking);
      } catch (error) {
        // Keep the last real detection while the busy detector catches up.
        if (error.name === 'AbortError' || disposed) return;
      } finally {
        if (!disposed) timerId = window.setTimeout(requestFrame, 100);
      }
    };

    requestFrame();
    return () => {
      disposed = true;
      window.clearTimeout(timerId);
      controller?.abort();
    };
  }, [busy, playing, jobId]);

  useEffect(() => {
    setFrameTracking(null);
    setLastDetectedTracking(null);
    setDisplayTracking(null);
    setFrozenTracking(null);
    trackingLockRef.current = { tracking: null, misses: 0 };
  }, [jobId]);

  const liveTracking = useMemo(() => {
    const matched = stableTrackingSample(
      frameTracking ? [frameTracking, ...trackingTimeline] : trackingTimeline,
      lastDetectedTracking,
      currentTime,
    );
    return matched?.faces?.length ? matched : (displayTracking || matched);
  }, [displayTracking, frameTracking, lastDetectedTracking, trackingTimeline, currentTime]);
  const visibleTracking = playing ? liveTracking : frozenTracking;
  const updatePlaybackTime = (video) => {
    setCurrentTime(video.currentTime);
    if (video.paused) {
      setFrozenTracking(liveTracking);
    }
  };

  const isSourceReadyInLogs = useMemo(() => {
    if (!logs || !logs.length) return false;
    const all = logs.join(' ').toLowerCase();
    return (
      all.includes('download succeeded') ||
      all.includes('video downloaded') ||
      all.includes('saved source video metadata') ||
      all.includes('transcrib') ||
      all.includes('whisper') ||
      all.includes('detecting faces') ||
      all.includes('mencari momen') ||
      all.includes('shortlisted') ||
      all.includes('pass 2') ||
      /\bclip\s+\d+\b/i.test(all) ||
      /_clip_\d+\.mp4/i.test(all)
    );
  }, [logs]);

  useEffect(() => {
    if (isSourceReadyInLogs && !sourceUrl && jobId && busy) {
      setRetrySource(v => v + 1);
    }
  }, [isSourceReadyInLogs, sourceUrl, jobId, busy]);

  useEffect(() => {
    let timer = null;

    if (media?.type === 'file' && media.payload instanceof Blob) {
      setSourceError('');
      const url = URL.createObjectURL(media.payload);
      setSourceUrl(url);
      return () => URL.revokeObjectURL(url);
    }

    if (!jobId) return;

    const controller = new AbortController();

    apiJson(`/api/source-url/${encodeURIComponent(jobId)}`, { signal: controller.signal })
      .then(data => {
        if (!data?.url || data?.ready === false) {
          if (busy) {
            if (!controller.signal.aborted) {
              setSourceUrl('');
              setSourceError('');
              timer = setTimeout(() => {
                if (!controller.signal.aborted) setRetrySource(v => v + 1);
              }, 2500);
            }
            return;
          }
          throw new Error('Source video is not yet available.');
        }
        if (!controller.signal.aborted) {
          setSourceUrl(getApiUrl(data.url));
          setSourceError('');
        }
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          if (busy) {
            setSourceUrl('');
            setSourceError('');
            timer = setTimeout(() => {
              if (!controller.signal.aborted) setRetrySource(v => v + 1);
            }, 2500);
          } else {
            setSourceError(error.message || 'Source video could not be loaded.');
          }
        }
      });

    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [jobId, media, retrySource, status, busy]);

  useEffect(() => {

    if (media?.thumbnail) {

      setThumbnailUrl(media.thumbnail);

      return;

    }

    const ytId = getYouTubeVideoId(media?.payload) || getYouTubeVideoId(media?.url) || getYouTubeVideoId(media?.sourceName);

    if (ytId) {

      setThumbnailUrl(`https://img.youtube.com/vi/${ytId}/hqdefault.jpg`);

      return;

    }

    const firstClip = rankedClips[0]?.clip || rankedClips[0];

    const clipThumb = firstClip?.thumbnail_url || firstClip?.thumbnail;

    if (clipThumb) {

      setThumbnailUrl(getApiUrl(clipThumb));

      return;

    }

    const candidateVideo = sourceUrl || (firstClip?.video_url ? getApiUrl(firstClip.video_url) : null);

    if (!thumbnailUrl && candidateVideo) {

      let cancelled = false;

      const video = document.createElement('video');

      video.crossOrigin = 'anonymous';

      video.preload = 'metadata';

      video.src = candidateVideo;

      video.muted = true;

      video.playsInline = true;

      const handleSeeked = () => {

        if (cancelled) return;

        try {

          const canvas = document.createElement('canvas');

          canvas.width = video.videoWidth || 640;

          canvas.height = video.videoHeight || 360;

          const ctx = canvas.getContext('2d');

          if (ctx) {

            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

            const dataUrl = canvas.toDataURL('image/jpeg', 0.85);

            if (!cancelled) setThumbnailUrl(dataUrl);

          }

        } catch (_) {

          /* Fallback gracefully if CORS restricted */

        }

      };

      const handleLoadedMetadata = () => {

        if (cancelled) return;

        video.currentTime = Math.min(2.0, (video.duration || 2) / 2);

      };

      video.addEventListener('loadedmetadata', handleLoadedMetadata);

      video.addEventListener('seeked', handleSeeked);

      return () => {

        cancelled = true;

        video.removeEventListener('loadedmetadata', handleLoadedMetadata);

        video.removeEventListener('seeked', handleSeeked);

        video.src = '';

      };

    }

  }, [media, sourceUrl, thumbnailUrl, rankedClips]);



  const pausePlayers = () => rootRef.current?.querySelectorAll('video').forEach(video => video.pause());

  const selectClip = (index) => { pausePlayers(); setSelectedIndex(index); setView('clip'); };

  const switchView = (next) => { pausePlayers(); setView(next); };

  const seek = (seconds) => {

    const video = sourceRef.current;

    if (!video || !Number.isFinite(video.duration)) return;

    video.currentTime = Math.max(0, Math.min(video.duration, seconds));

    setCurrentTime(video.currentTime);

  };

  const cancel = async () => {

    setCancelling(true);

    setActionError('');

    try { await onCancel(); }

    catch (error) { setActionError(error.message || 'Cancellation failed. Please try again.'); }

    finally { setCancelling(false); }

  };

  return (

    <section className="studio-pro" ref={rootRef} aria-label="Studio Clip Pro">

      <div className={`studio-layout ${resultsCollapsed ? 'has-collapsed-results' : ''}`}>

        <aside className="studio-source">

          <div className="studio-section-title"><h2>Source media</h2><Film size={16} /></div>

          <div

            className={`studio-source-cover ${thumbnailUrl ? 'has-thumbnail' : ''}`}

            onClick={() => switchView('source')}

            title="Click to review source video"

            role="button"

            tabIndex={0}

            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') switchView('source'); }}

          >

            {thumbnailUrl ? (

              <>

                <img

                  src={thumbnailUrl}

                  alt={sourceName}

                  className="studio-source-thumbnail"

                  onError={() => setThumbnailUrl('')}

                />

                <div className="studio-source-overlay">

                  <Play size={18} className="studio-source-play-icon" />

                  <span className="studio-source-badge">

                    <Film size={10} />

                    {media?.type === 'file' ? 'UPLOAD' : media?.type === 'url' ? 'YOUTUBE' : 'MEDIA'}

                  </span>

                </div>

              </>

            ) : (

              <div className="studio-source-symbol">

                <Film size={32} />

                <span>{media?.type === 'file' ? 'VIDEO UPLOAD' : media?.type === 'url' ? 'VIDEO URL' : 'PROJECT MEDIA'}</span>

              </div>

            )}

          </div>

          <h3 className="studio-source-name">{sourceName}</h3>

          {metadata && <p className="studio-muted studio-mono">{timecode(metadata.duration)} · {metadata.width} × {metadata.height}</p>}

          {noSource && <p className="studio-muted">Source video is not stored with this project. Available clips are ready for review.</p>}

          <div className="studio-divider" />

          <h2>Clip settings</h2>

          {settings.length ? <dl className="studio-settings">{settings.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>

            : <p className="studio-muted">Select a clip to review framing, subtitles, and cuts in the editor.</p>}

          <div className="studio-divider" />

          <h2>Workspace access</h2>

          <p className="studio-muted">{billingEnabled ? (plan || 'Cloud workspace') : 'Self-hosted'}</p>

          {billingEnabled && Number.isFinite(minutes?.remaining) && <p className="studio-mono">{minutes.remaining.toLocaleString()} minutes remaining</p>}

          {jobId && <p className="studio-job studio-mono" title={jobId}>Job: {jobId}</p>}

          <details className="studio-logs"><summary>Process logs ({logs.length})</summary><div>{logs.length ? logs.map((log, i) => <p key={i}>{log}</p>) : <p>No logs recorded for this session.</p>}</div></details>

        </aside>

        <div className="studio-main">

          {/* Command Pro progress — tampil saat proses bekerja, lalu bertahan 5 detik setelah selesai. */}
          {progressVisible && (
            <article className={`studio-progress-pro ${status === 'error' ? 'is-error' : ''}`} role="status" aria-live="polite" style={{ '--progress': stageData.progress }}>
              <div className="concept-shell">
                {status === 'error' && (
                  <div className="flex items-center justify-between gap-3 mb-4 p-3 rounded-lg bg-red-950/40 border border-red-500/30">
                    <span className="text-xs text-red-200 font-semibold">{stageData.message || 'Process encountered an error.'}</span>
                    <div className="flex items-center gap-2">
                      {onRetry && (
                        <button
                          type="button"
                          onClick={onRetry}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                        >
                          <RefreshCw size={12} />
                          <span>Retry</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onReset}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-all cursor-pointer"
                      >
                        <span>Change Settings</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="tracker">
                  <div className="rail" />
                  <div className="rail-fill" />

                  <ol className="stages">
                    {stageData.stages.map((stage, idx) => {
                      const isBranchStage = idx === 3 || idx === 4;
                      const clipStates = idx === 3 ? stageData.workerStates : stageData.subsStates;
                      const topLayout = isBranchStage ? getWingLayout(stageData.topSatellites.length) : null;
                      const bottomLayout = isBranchStage ? getWingLayout(stageData.bottomSatellites.length) : null;
                      const isDone = stage.state === 'done-green' || stage.state === 'done';
                      const isCurrent = stage.state === 'current';
                      const percentText = Math.round(stageData.progress * 100);
                      const rerunConfig = RERUN_PHASE_CONFIG[stage.id] || null;
                      const isInteractivePhase = Boolean(rerunConfig && jobId);
                      const isBubbleOpen = activePhaseId === stage.id;
                      const canRerunStage = isInteractivePhase && !busy && (!availablePhases || availablePhases[rerunConfig.phaseKey] !== false);

                      return (
                        <li key={stage.id} id={`post-${idx + 1}`} className={`stage ${stage.state}${isBubbleOpen ? ' is-bubble-open' : ''}`} data-stage={idx}>
                          <div className="stage-node-container">
                            {isBranchStage && (
                              <StageBranchSvg
                                clipCount={stageData.targetClipCount}
                                clipStates={clipStates}
                              />
                            )}

                            {isBranchStage && (
                              <div className="branch-wing-top">
                                <div
                                  className="branch-satellite-group"
                                  style={{
                                    gap: `${topLayout.gap}px`,
                                    width: `${topLayout.groupWidth}px`
                                  }}
                                >
                                  {stageData.topSatellites.map((sat) => {
                                    const satState = clipStates[sat.index];
                                    const satClass = satState === 2 ? 'done-green' : (satState === 1 ? 'current' : 'pending');
                                    return (
                                      <div key={sat.num} className={`satellite-item ${satClass}`}>
                                        <span className="satellite-name">C{sat.num}</span>
                                        <span className="satellite-dot">
                                          {satState === 2 && <Check className="w-2.5 h-2.5 stroke-[2.8]" />}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {isInteractivePhase ? (
                              <button
                                type="button"
                                ref={(el) => { triggerRefs.current[stage.id] = el; }}
                                className={`dot phase-dot-interactive${canRerunStage ? ' is-rerun-ready' : ''}${isBubbleOpen ? ' is-open' : ''}`}
                                aria-label={busy ? `${stage.label} status` : `Re-run options for ${stage.label}`}
                                aria-haspopup="dialog"
                                aria-expanded={isBubbleOpen}
                                onMouseEnter={() => openPhaseBubble(stage.id)}
                                onMouseLeave={scheduleClose}
                                onFocus={() => openPhaseBubble(stage.id)}
                                onClick={() => openPhaseBubble(stage.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    openPhaseBubble(stage.id);
                                    requestAnimationFrame(() => {
                                      const firstFocusable = bubbleRef.current?.querySelector('select, button:not(:disabled), input');
                                      firstFocusable?.focus();
                                    });
                                  }
                                }}
                              >
                                {isDone ? (
                                  <Check className="dot-check" aria-hidden="true" />
                                ) : (
                                  <span className="dot-text">
                                    {isCurrent ? `${percentText}%` : stage.index}
                                  </span>
                                )}
                              </button>
                            ) : (
                              <span className="dot">
                                {isDone ? (
                                  <Check className="dot-check" aria-hidden="true" />
                                ) : (
                                  <span className="dot-text">
                                    {isCurrent ? `${percentText}%` : stage.index}
                                  </span>
                                )}
                              </span>
                            )}

                            {isBranchStage && stageData.bottomSatellites.length > 0 && (
                              <div className="branch-wing-bottom">
                                <div
                                  className="branch-satellite-group"
                                  style={{
                                    gap: `${bottomLayout.gap}px`,
                                    width: `${bottomLayout.groupWidth}px`
                                  }}
                                >
                                  {stageData.bottomSatellites.map((sat) => {
                                    const satState = clipStates[sat.index];
                                    const satClass = satState === 2 ? 'done-green' : (satState === 1 ? 'current' : 'pending');
                                    return (
                                      <div key={sat.num} className={`satellite-item ${satClass}`}>
                                        <span className="satellite-dot">
                                          {satState === 2 && <Check className="w-2.5 h-2.5 stroke-[2.8]" />}
                                        </span>
                                        <span className="satellite-name">C{sat.num}</span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>

                          <span className="stage-label">{stage.label}</span>
                          <span className="stage-meta">{stage.meta}</span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>
            </article>
          )}

          {actionError && <p className="studio-error" role="alert">{actionError}</p>}

          <div className="flex items-center justify-between gap-3 mb-3.5 flex-wrap">
            <div className="studio-tabs !mb-0" aria-label="Preview view">
              <button aria-pressed={view === 'source'} onClick={() => switchView('source')}>
                {noSource && !sourceUrl ? 'Source (Archived)' : 'Source'}
              </button>
              <button aria-pressed={view === 'clip'} onClick={() => switchView('clip')} disabled={!selected}>
                Preview clip{selected ? ` ${selected.index + 1}` : ''}
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-auto flex-wrap">
              {status === 'error' && onRetry && (
                <button
                  type="button"
                  className="studio-button !bg-[#0284c7] hover:!bg-[#0369a1] text-white font-bold"
                  onClick={onRetry}
                >
                  <RefreshCw size={14} />
                  <span>Retry</span>
                </button>
              )}
              {!busy && (
                <button className="studio-button" onClick={onReset}>
                  <RefreshCw size={14} />
                  <span>{status === 'error' ? 'Change settings' : 'New video'}</span>
                </button>
              )}
              {rankedClips.length > 1 && !busy && (
                <button className="studio-button" onClick={onSchedule}>
                  <Calendar size={14} />Schedule
                </button>
              )}
              {busy && (
                <button className="studio-button" onClick={cancel} disabled={cancelling}>
                  <Square size={14} />{cancelling ? 'Stopping…' : 'Stop'}
                </button>
              )}
              <button className="studio-button studio-primary" onClick={onDownloadAll} disabled={!jobId || !rankedClips.length || busy || downloadingAll}>
                {downloadingAll ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{downloadingAll ? 'Downloading…' : 'Export all'}
              </button>
            </div>
          </div>

          <div hidden={view !== 'source'}>

            <div className="studio-source-player">

              {sourceUrl && !sourceError ? <video ref={sourceRef} src={sourceUrl} controls playsInline preload="metadata" aria-label="Source video"

                onLoadedMetadata={e => {
                  const video = e.currentTarget;
                  setMetadata({ duration: Number.isFinite(video.duration) ? video.duration : null, width: video.videoWidth, height: video.videoHeight });
                  if (busy) {
                    video.muted = true;
                    video.play().catch(() => {});
                  }
                }}

                onTimeUpdate={e => setCurrentTime(e.currentTarget.currentTime)}
                onSeeked={e => updatePlaybackTime(e.currentTarget)}
                onPlay={() => setPlaying(true)}
                onPause={e => { updatePlaybackTime(e.currentTarget); setPlaying(false); }}
                onError={() => {
                  if (busy) {
                    setSourceUrl('');
                    setSourceError('');
                    setTimeout(() => setRetrySource(v => v + 1), 2500);
                  } else {
                    setSourceError('Source video is not available or expired. Please reload.');
                  }
                }}
              /> : <div className="studio-empty"><Film size={32} />
                <h3>{noSource ? 'Source video not stored' : 'Source video preview'}</h3>
                <p>{sourceError || (noSource ? 'Raw source files are pruned after clip generation to save storage. All generated clips are fully preserved and available.' : (busy ? 'Source will be available once download is complete.' : 'No source video available for playback.'))}</p>
                {noSource && rankedClips.length > 0 && (
                  <button className="studio-button studio-primary" type="button" onClick={() => switchView('clip')}>
                    <Play size={14} /> Review generated clips ({rankedClips.length})
                  </button>
                )}
                {!noSource && jobId && <button className="studio-button" onClick={() => setRetrySource(v => v + 1)}><RefreshCw size={14} />Reload source</button>}
              </div>}
              {busy && (
                <div className={`studio-scan-overlay ${!visibleTracking ? 'is-waiting' : ''}`}>
                  {playing && <div className="studio-scanline" />}
                  {playing && <div className="studio-scanline-glow" />}
                  <div className="studio-scan-grid" />
                  <div className="studio-tracking-plane" style={trackingPlaneStyle}>
                    {visibleTracking?.crop && (
                      <div
                        className="studio-reframe-box"
                        style={{
                          left: `${(visibleTracking.crop.x ?? 0) * 100}%`,
                          top: `${(visibleTracking.crop.y ?? 0) * 100}%`,
                          width: `${(visibleTracking.crop.width ?? 0.31667) * 100}%`,
                          height: `${(visibleTracking.crop.height ?? 1) * 100}%`,
                        }}
                      >
                        <div className="studio-reframe-corner tl" />
                        <div className="studio-reframe-corner tr" />
                        <div className="studio-reframe-corner bl" />
                        <div className="studio-reframe-corner br" />
                      </div>
                    )}
                    {activeTrackingFaces(visibleTracking).map((face) => (
                      <div
                        key={face.id ?? face.track_id}
                        className={`studio-face-box ${face.active ? 'is-active' : ''}`}
                        style={{
                          left: `${face.x * 100}%`,
                          top: `${face.y * 100}%`,
                          width: `${face.width * 100}%`,
                          height: `${face.height * 100}%`,
                        }}
                      >
                        <span>ID {face.id ?? face.track_id}</span>
                      </div>
                    ))}
                  </div>
                  <div className="studio-scan-badge">
                    <Scan size={12} />
                    <span>{visibleTracking ? `LIVE TRACKING · ${visibleTracking.strategy || 'AI'}` : 'AI SCANNING'}</span>
                  </div>
                </div>
              )}
            </div>
            <div className="studio-playback">
              <button aria-label="Rewind 5 seconds" disabled={!metadata || !!sourceError} onClick={() => seek(currentTime - 5)}><ChevronLeft size={18} /></button>
              <button aria-label={playing ? 'Pause source' : 'Play source'} disabled={!metadata || !!sourceError} onClick={() => { const video = sourceRef.current; if (!video) return; if (video.paused) video.play().catch(() => setActionError('Playback failed. Use the video controls to try again.')); else video.pause(); }}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
              <button aria-label="Forward 5 seconds" disabled={!metadata || !!sourceError} onClick={() => seek(currentTime + 5)}><ChevronRight size={18} /></button>
              <span className="studio-mono">{timecode(currentTime)} / {timecode(metadata?.duration)}</span>
            </div>
          </div>
          {/* Keep cards mounted when switching clips so browser edit layers and dialogs survive. */}
          <div className="studio-clip-preview" hidden={view !== 'clip'}>
            {rankedClips.map(entry => <div key={entry.index} hidden={selected?.index !== entry.index}>{renderClip(entry, null)}</div>)}
          </div>

          {notice && <div className="studio-notice">{notice}</div>}
        </div>
        <aside className={`studio-results group ${resultsCollapsed ? 'is-collapsed' : ''}`}>
          {/* Floating Hover Toggle on border (matching main sidebar) */}
          <button
            type="button"
            onClick={() => setResultsCollapsed(prev => !prev)}
            title={resultsCollapsed ? "Expand clips" : "Collapse clips"}
            className="studio-floating-toggle"
            aria-label={resultsCollapsed ? "Expand clips" : "Collapse clips"}
          >
            <div className="studio-panel-icon">
              <div className="studio-panel-icon-left" />
              <div className="studio-panel-icon-right" />
            </div>
          </button>

          <div className={`studio-section-title ${resultsCollapsed ? 'is-collapsed' : ''}`}>
            {!resultsCollapsed && <h2>Selected clips</h2>}
            <span className="studio-count" title={resultsCollapsed ? `${rankedClips.length} selected clips` : undefined}>
              {rankedClips.length}
            </span>
          </div>

          {!resultsCollapsed && <p className="studio-muted">Sorted by virality score</p>}

          <div className="studio-clip-list">
            {rankedClips.map(({ clip, index }) => (
              <button
                className={`studio-clip-item ${resultsCollapsed ? 'is-collapsed' : ''}`}
                key={index}
                aria-pressed={selected?.index === index}
                onClick={() => selectClip(index)}
                title={resultsCollapsed ? `${clipTitle(clip, index)} (${timecode(segmentsOf(clip).reduce((sum, s) => sum + s.end - s.start, 0))})` : undefined}
              >
                <StudioClipThumbnail clip={clip} index={index} />
                {!resultsCollapsed && (
                  <span>
                    <strong>{clipTitle(clip, index)}</strong>
                    <small>
                      {timecode(segmentsOf(clip).reduce((sum, s) => sum + s.end - s.start, 0))}
                      {Number.isFinite(clip.predicted_score) && <em> · Score {clip.predicted_score}/100</em>}
                    </small>
                    <span className="studio-clip-link">Review clip <ChevronRight size={12} /></span>
                  </span>
                )}
              </button>
            ))}
          </div>

          {!rankedClips.length && (
            <div className={`studio-empty ${resultsCollapsed ? 'is-collapsed' : ''}`}>
              <Scissors size={20} />
              {!resultsCollapsed && <p>{busy ? 'Clips appear one by one as rendering finishes.' : 'No clips generated yet. Start a new video to create clips.'}</p>}
            </div>
          )}
        </aside>
      </div>

      {activePhaseId && bubblePos && RERUN_PHASE_CONFIG[activePhaseId] && typeof document !== 'undefined' && createPortal((() => {
        const config = RERUN_PHASE_CONFIG[activePhaseId];
        const activeStage = stageData.stages.find((s) => s.id === activePhaseId);
        const stageDone = activeStage?.state === 'done-green' || activeStage?.state === 'done';
        const stageCurrent = activeStage?.state === 'current';
        const busyPillLabel = stageCurrent ? 'Running' : (status === 'queued' ? 'Queued' : (stageDone ? 'Completed' : 'Waiting'));
        const busyPillTone = stageCurrent ? 'is-running' : (status === 'queued' ? 'is-queued' : (stageDone ? 'is-done' : 'is-waiting'));
        const phaseAvailable = !availablePhases || availablePhases[config.phaseKey] !== false;
        const isSubmitting = rerunningPhase === config.phaseKey;

        return (
          <div
            ref={bubbleRef}
            role="dialog"
            aria-label={busy ? `${config.title} status` : `Re-run from ${config.title}`}
            className={`phase-rerun-bubble${busy ? ' is-readonly' : ''}${bubblePos.placement === 'bottom' ? ' is-bottom' : ''}`}
            style={{
              left: `${bubblePos.left}px`,
              ...(bubblePos.placement === 'bottom'
                ? { top: `${bubblePos.top}px` }
                : { bottom: `${bubblePos.bottom}px` }),
              width: `${bubblePos.width}px`,
              '--caret-offset': `${bubblePos.caretOffset}px`,
            }}
            onMouseEnter={cancelCloseTimer}
            onMouseLeave={scheduleClose}
          >
            {busy ? (
              <div className="phase-rerun-readonly-row">
                <span className="phase-rerun-title">{config.title}</span>
                <span className={`phase-status-pill ${busyPillTone}`}>
                  <span className="phase-status-dot" aria-hidden="true" />
                  {busyPillLabel}
                </span>
              </div>
            ) : (
              <>
                <div className="phase-rerun-header">
                  <span className="phase-rerun-title">{config.title}</span>
                  <span className="phase-rerun-skip-badge">{config.skipBadge}</span>
                </div>

                <div className="phase-rerun-controls">
                  {config.phaseKey === 'transcribe' && (
                    <div className="phase-field">
                      <label htmlFor="phase-override-lang">Language</label>
                      <select
                        id="phase-override-lang"
                        value={phaseOverrides.language}
                        onChange={(e) => updateOverride('language', e.target.value)}
                      >
                        {LANGUAGE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {config.phaseKey === 'analysis' && (
                    <>
                      <div className="phase-field-row">
                        <div className="phase-field">
                          <label htmlFor="phase-override-clips">Target Clips</label>
                          <select
                            id="phase-override-clips"
                            value={phaseOverrides.targetClips}
                            onChange={(e) => updateOverride('targetClips', Number(e.target.value))}
                          >
                            {TARGET_CLIP_OPTIONS.map((count) => (
                              <option key={count} value={count}>{count} clips</option>
                            ))}
                          </select>
                        </div>
                        <div className="phase-field">
                          <label htmlFor="phase-override-duration">Duration</label>
                          <select
                            id="phase-override-duration"
                            value={phaseOverrides.duration}
                            onChange={(e) => updateOverride('duration', e.target.value)}
                          >
                            {DURATION_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="phase-field">
                        <label htmlFor="phase-override-focus">Focus</label>
                        <select
                          id="phase-override-focus"
                          value={phaseOverrides.focus}
                          onChange={(e) => updateOverride('focus', e.target.value)}
                        >
                          {FOCUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}

                  {config.phaseKey === 'clips' && (() => {
                    const cutDone = clipProgress?.cut_done || [];
                    const hasPartialCut = cutDone.length > 0 && cutDone.length < targetClipCount;
                    const remainingNums = Array.from({ length: targetClipCount }, (_, idx) => idx + 1)
                      .filter((n) => !cutDone.includes(n));
                    const remainingLabel = remainingNums.length
                      ? `Remaining only (C${remainingNums[0]}${remainingNums.length > 1 ? `–C${remainingNums[remainingNums.length - 1]}` : ''})`
                      : 'Remaining only (skip completed)';
                    return (
                      <>
                        <div className="phase-field">
                          <label htmlFor="phase-override-clips-scope">Clips Scope</label>
                          <select
                            id="phase-override-clips-scope"
                            value={phaseOverrides.clipsScope}
                            onChange={(e) => updateOverride('clipsScope', e.target.value)}
                          >
                            <option value="remaining">
                              {hasPartialCut ? remainingLabel : 'Remaining only (skip completed)'}
                            </option>
                            <option value="all">
                              {targetClipCount === 1 ? 'All clips (Rebuild C1)' : `All clips (Rebuild C1–C${targetClipCount})`}
                            </option>
                            {Array.from({ length: Math.max(0, targetClipCount - 1) }, (_, idx) => idx + 2).map((n) => (
                              <option key={n} value={`from:${n}`}>Start from C{n} (keep C1–C{n - 1})</option>
                            ))}
                          </select>
                        </div>
                        <div className="phase-field-row phase-field-row-toggle phase-field-row-align">
                          <div className="phase-field">
                            <label htmlFor="phase-override-layout">Layout</label>
                            <select
                              id="phase-override-layout"
                              value={phaseOverrides.layout}
                              onChange={(e) => updateOverride('layout', e.target.value)}
                            >
                              {LAYOUT_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                              ))}
                            </select>
                          </div>
                          <div className="phase-toggle-field">
                            <span className="phase-toggle-label">Side-Punch</span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={phaseOverrides.sidePunch}
                              aria-label="Toggle Side-Punch"
                              className={`phase-switch${phaseOverrides.sidePunch ? ' is-on' : ''}`}
                              onClick={() => updateOverride('sidePunch', !phaseOverrides.sidePunch)}
                            >
                              <span className="phase-switch-thumb" />
                            </button>
                          </div>
                        </div>
                      </>
                    );
                  })()}

                  {config.phaseKey === 'remotion' && (() => {
                    const remDone = clipProgress?.remotion_done || [];
                    const hasPartialRem = remDone.length > 0 && remDone.length < targetClipCount;
                    const remainingNums = Array.from({ length: targetClipCount }, (_, idx) => idx + 1)
                      .filter((n) => !remDone.includes(n));
                    const remainingLabel = remainingNums.length
                      ? `Remaining only (C${remainingNums[0]}${remainingNums.length > 1 ? `–C${remainingNums[remainingNums.length - 1]}` : ''})`
                      : 'Remaining only (skip completed)';
                    return (
                      <>
                        <div className="phase-field">
                          <label htmlFor="phase-override-remotion-scope">Clips Scope</label>
                          <select
                            id="phase-override-remotion-scope"
                            value={phaseOverrides.remotionScope}
                            onChange={(e) => updateOverride('remotionScope', e.target.value)}
                          >
                            <option value="remaining">
                              {hasPartialRem ? remainingLabel : 'Remaining only (skip completed)'}
                            </option>
                            <option value="all">
                              {targetClipCount === 1 ? 'All clips (Re-render C1)' : `All clips (Re-render C1–C${targetClipCount})`}
                            </option>
                            {Array.from({ length: Math.max(0, targetClipCount - 1) }, (_, idx) => idx + 2).map((n) => (
                              <option key={n} value={`from:${n}`}>Start from C{n} (keep C1–C{n - 1})</option>
                            ))}
                          </select>
                        </div>
                        <div className="phase-field">
                          <label htmlFor="phase-override-preset">Caption Preset</label>
                          <select
                            id="phase-override-preset"
                            value={phaseOverrides.captionPreset}
                            onChange={(e) => updateOverride('captionPreset', e.target.value)}
                          >
                            {CAPTION_PRESET_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        </div>
                        <div className="phase-field-row phase-field-row-toggle phase-field-row-align">
                          <div className="phase-toggle-field">
                            <span className="phase-toggle-label">Auto-Hook</span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={phaseOverrides.autoHook}
                              aria-label="Toggle Auto-Hook"
                              className={`phase-switch${phaseOverrides.autoHook ? ' is-on' : ''}`}
                              onClick={() => updateOverride('autoHook', !phaseOverrides.autoHook)}
                            >
                              <span className="phase-switch-thumb" />
                            </button>
                          </div>
                          <div className="phase-field">
                            <label htmlFor="phase-override-hook-style">Hook Style</label>
                            <select
                              id="phase-override-hook-style"
                              value={phaseOverrides.hookStyle}
                              disabled={!phaseOverrides.autoHook}
                              onChange={(e) => updateOverride('hookStyle', e.target.value)}
                            >
                              {HOOK_STYLE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                              ))}
                            </select>
                          </div>
                          <div className="phase-toggle-field">
                            <span className="phase-toggle-label">Motion Graphics</span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={phaseOverrides.motionGraphics}
                              aria-label="Toggle Motion Graphics"
                              className={`phase-switch${phaseOverrides.motionGraphics ? ' is-on' : ''}`}
                              onClick={() => updateOverride('motionGraphics', !phaseOverrides.motionGraphics)}
                            >
                              <span className="phase-switch-thumb" />
                            </button>
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>

                {rerunError && (
                  <p className="phase-rerun-error" role="alert">{rerunError}</p>
                )}

                <button
                  type="button"
                  className="phase-rerun-cta"
                  disabled={!phaseAvailable || isSubmitting || !onRerunPhase}
                  onClick={() => handleSubmitRerun(activePhaseId)}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                      <span>Starting re-run...</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw size={13} aria-hidden="true" />
                      <span>Re-run from {config.title}</span>
                    </>
                  )}
                </button>

                {!phaseAvailable && (
                  <p className="phase-rerun-helper">
                    <Lock size={11} aria-hidden="true" />
                    <span>Requires previous phase output</span>
                  </p>
                )}
              </>
            )}
            <span className="phase-rerun-caret" aria-hidden="true" />
          </div>
        );
      })(), document.body)}
    </section>
  );
}

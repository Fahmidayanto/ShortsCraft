import React, { useState, useEffect, useMemo } from 'react';

const getYouTubeVideoId = (inputUrl) => {
  if (!inputUrl || typeof inputUrl !== 'string') return null;
  const regExp = /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/|live\/))([\w-]{11})/i;
  const match = inputUrl.trim().match(regExp);
  return match ? match[1] : null;
};

const AUTOSAVE_KEY = 'shortscraft_clip_draft_prefs';
const AUTOSAVE_TOGGLE_KEY = 'shortscraft_clip_autosave_enabled';

const loadSavedDraft = () => {
  try {
    const isEnabled = localStorage.getItem(AUTOSAVE_TOGGLE_KEY);
    if (isEnabled === 'false') return null;
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
};

import {
  Upload,
  Link2,
  Play,
  User,
  Users,
  Zap,
  Flame,
  Type,
  Waves,
  Check,
  ArrowRight,
  ArrowLeft,
  Loader2,
  AlertCircle,
  RotateCcw,
  Sparkles
} from 'lucide-react';
import CustomSelect from '../ui/CustomSelect';
import HypitCloneModal from './HypitCloneModal';
import {
  normalizeBaseLayout,
  resolveEffectiveLayout,
  isSidePunchSupported,
} from '../../lib/clip-generator-settings';

const OUTPUT_FORMAT_OPTIONS = [
  {
    value: '9:16',
    label: '9:16 — Shorts · Reels · TikTok',
    icon: (
      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0" aria-hidden="true">
        <span
          className="inline-block border-[1.5px] border-current rounded-[2px] bg-[#0284c7]/10"
          style={{ width: '10px', height: '18px' }}
        />
      </span>
    )
  },
  {
    value: '1:1',
    label: '1:1 — Feed posts',
    icon: (
      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0" aria-hidden="true">
        <span
          className="inline-block border-[1.5px] border-current rounded-[2px] bg-[#0284c7]/10"
          style={{ width: '14px', height: '14px' }}
        />
      </span>
    )
  },
  {
    value: '16:9',
    label: '16:9 — Keep landscape · YouTube',
    icon: (
      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0" aria-hidden="true">
        <span
          className="inline-block border-[1.5px] border-current rounded-[2px] bg-[#0284c7]/10"
          style={{ width: '18px', height: '10px' }}
        />
      </span>
    )
  }
];

const AUTO_HOOK_OPTIONS = [
  {
    value: 'none',
    label: 'Off — No Hook Headline',
    icon: (
      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0 text-slate-400" aria-hidden="true">
        <span className="w-4 h-4 rounded-[2px] bg-slate-100 border border-slate-300 text-slate-400 font-bold text-[9px] flex items-center justify-center">
          ✕
        </span>
      </span>
    )
  },
  {
    value: 'classic',
    label: 'Classic — Bold White',
    icon: (
      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0" aria-hidden="true">
        <span className="w-4 h-4 rounded-[2px] bg-slate-900 border border-slate-700 text-white font-black text-[9px] flex items-center justify-center shadow-xs">
          H
        </span>
      </span>
    )
  },
  {
    value: 'dark',
    label: 'Dark — Charcoal Tag',
    icon: (
      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0" aria-hidden="true">
        <span className="w-4 h-4 rounded-[2px] bg-black text-white font-black text-[9px] flex items-center justify-center">
          H
        </span>
      </span>
    )
  },
  {
    value: 'yellow',
    label: 'Yellow — Viral Highlight',
    icon: (
      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0" aria-hidden="true">
        <span className="w-4 h-4 rounded-[2px] bg-[#FACC15] text-black font-black text-[9px] flex items-center justify-center shadow-xs">
          H
        </span>
      </span>
    )
  },
  {
    value: 'red',
    label: 'Red — Alert Attention',
    icon: (
      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0" aria-hidden="true">
        <span className="w-4 h-4 rounded-[2px] bg-[#EF4444] text-white font-black text-[9px] flex items-center justify-center shadow-xs">
          H
        </span>
      </span>
    )
  },
  {
    value: 'outline',
    label: 'Outline — Minimal Stroke',
    icon: (
      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0" aria-hidden="true">
        <span className="w-4 h-4 rounded-[2px] border-[1.5px] border-slate-800 text-slate-800 font-black text-[9px] flex items-center justify-center">
          H
        </span>
      </span>
    )
  },
  {
    value: 'outline_yellow',
    label: 'Outline+ — Accent Stroke',
    icon: (
      <span className="inline-flex items-center justify-center w-5 h-5 shrink-0" aria-hidden="true">
        <span className="w-4 h-4 rounded-[2px] bg-slate-950 border-[1.5px] border-[#FACC15] text-[#FACC15] font-black text-[9px] flex items-center justify-center">
          H
        </span>
      </span>
    )
  }
];

export default function ClipGeneratorStudio({
  onProcess,
  isProcessing,
  onBack,
  billingEnabled,
  isManaged,
  plan,
  me
}) {
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(() => {
    try {
      return localStorage.getItem(AUTOSAVE_TOGGLE_KEY) !== 'false';
    } catch (_) {
      return true;
    }
  });

  const savedDraft = useMemo(() => loadSavedDraft(), []);

  const [sourceTab, setSourceTab] = useState(() => savedDraft?.sourceTab || 'url');
  const [url, setUrl] = useState(() => savedDraft?.url || '');
  const [file, setFile] = useState(null);
  const [outputFormat, setOutputFormat] = useState(() => savedDraft?.outputFormat || '9:16');
  const initialCaptionPreset = savedDraft?.captionPreset || 'multi_style';
  const [layout, setLayout] = useState(() => normalizeBaseLayout(savedDraft?.layout || 'speaker'));
  const [isSidePunchOn, setIsSidePunchOn] = useState(() => savedDraft?.isSidePunchOn ?? true);
  const [captionPreset, setCaptionPreset] = useState(initialCaptionPreset);
  const [autoHook, setAutoHook] = useState(() => savedDraft?.autoHook ?? false);
  const [autoHookStyle, setAutoHookStyle] = useState(() => savedDraft?.autoHookStyle || 'classic');
  const [motionGraphics, setMotionGraphics] = useState(() => savedDraft?.motionGraphics ?? true);
  const [clipCount, setClipCount] = useState(() => savedDraft?.clipCount || 'auto');
  const [customClipCount, setCustomClipCount] = useState(() => savedDraft?.customClipCount || 4);
  const [clipLang, setClipLang] = useState(() => savedDraft?.clipLang || 'en');
  const [clipLength, setClipLength] = useState(() => savedDraft?.clipLength || '30-60');
  const [clipTone, setClipTone] = useState(() => savedDraft?.clipTone || 'hook');
  const [topicFocus, setTopicFocus] = useState(() => savedDraft?.topicFocus || '');
  const [termsAccepted, setTermsAccepted] = useState(true);
  const [toast, setToast] = useState(null);
  const [inputError, setInputError] = useState(null);
  const [videoMeta, setVideoMeta] = useState(null); // { title, author, thumbnail, videoId }
  const [fileThumbnail, setFileThumbnail] = useState(null);
  const [fileDuration, setFileDuration] = useState(null);
  const [thumbnailLoading, setThumbnailLoading] = useState(false);
  const [isHypitOpen, setIsHypitOpen] = useState(false);
  const [activeHypitBlueprint, setActiveHypitBlueprint] = useState(() => savedDraft?.activeHypitBlueprint || null);

  // Live karaoke preview ticker for subtitle presets (synchronized with dynamic caption rhythm)
  const [previewTick, setPreviewTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setPreviewTick((prev) => (prev + 1) % 60);
    }, 460);
    return () => clearInterval(timer);
  }, []);

  // Auto-save draft changes to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(AUTOSAVE_TOGGLE_KEY, String(autoSaveEnabled));
      if (!autoSaveEnabled) {
        localStorage.removeItem(AUTOSAVE_KEY);
        return;
      }
      const draft = {
        sourceTab,
        url,
        outputFormat,
        layout,
        isSidePunchOn,
        captionPreset,
        autoHook,
        autoHookStyle,
        motionGraphics,
        clipCount,
        customClipCount,
        clipLang,
        clipLength,
        clipTone,
        topicFocus,
        activeHypitBlueprint,
        updatedAt: Date.now()
      };
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(draft));
    } catch (_) { /* localStorage may be unavailable */ }
  }, [
    autoSaveEnabled,
    sourceTab,
    url,
    outputFormat,
    layout,
    isSidePunchOn,
    captionPreset,
    autoHook,
    autoHookStyle,
    motionGraphics,
    clipCount,
    customClipCount,
    clipLang,
    clipLength,
    clipTone,
    topicFocus,
    activeHypitBlueprint
  ]);

  const handleResetDraft = () => {
    setUrl('');
    setFile(null);
    setActiveHypitBlueprint(null);
    setSourceTab('url');
    setOutputFormat('9:16');
    setLayout('speaker');
    setIsSidePunchOn(true);
    setCaptionPreset('multi_style');
    setAutoHook(false);
    setAutoHookStyle('classic');
    setMotionGraphics(true);
    setClipCount('auto');
    setCustomClipCount(4);
    setClipLang('en');
    setClipLength('30-60');
    setClipTone('hook');
    setTopicFocus('');
    try {
      localStorage.removeItem(AUTOSAVE_KEY);
    } catch (_) { /* localStorage may be unavailable */ }
    showToast('Preferences and URL reset to default.');
  };

  const handleCaptionPresetChange = (preset) => {
    setCaptionPreset(preset);
  };

  useEffect(() => {
    const videoId = getYouTubeVideoId(url);
    if (!videoId) {
      setVideoMeta(null);
      return;
    }

    // Set immediate thumbnail fallback so UI updates instantly
    setVideoMeta({
      videoId,
      thumbnail: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
      title: '',
      author: ''
    });

    let cancelled = false;
    // Fetch video title and author using YouTube oEmbed (CORS allowed, no API key needed)
    fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url.trim())}&format=json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setVideoMeta((prev) => ({
            ...prev,
            title: data.title || '',
            author: data.author_name || '',
            thumbnail: data.thumbnail_url || prev?.thumbnail
          }));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [url]);

  useEffect(() => {
    if (!file) {
      setFileThumbnail(null);
      setFileDuration(null);
      setThumbnailLoading(false);
      return;
    }

    let cancelled = false;
    setThumbnailLoading(true);
    const objUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.src = objUrl;
    video.muted = true;
    video.playsInline = true;

    const handleLoadedMetadata = () => {
      if (cancelled) return;
      if (Number.isFinite(video.duration)) {
        setFileDuration(video.duration);
      }
      // Seek ke detik 3.0 (atau pertengahan jika video pendek) agar animasi intro selesai dan objek tampil utuh
      video.currentTime = Math.min(3.0, (video.duration || 3) / 2);
    };

    const handleSeeked = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 360;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          setFileThumbnail(canvas.toDataURL('image/jpeg', 0.85));
        }
      } catch (err) {
        console.warn('Gagal ekstrak thumbnail video:', err);
      } finally {
        setThumbnailLoading(false);
        URL.revokeObjectURL(objUrl);
      }
    };

    const handleError = () => {
      if (!cancelled) setThumbnailLoading(false);
      URL.revokeObjectURL(objUrl);
    };

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('seeked', handleSeeked);
    video.addEventListener('error', handleError);

    return () => {
      cancelled = true;
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('seeked', handleSeeked);
      video.removeEventListener('error', handleError);
      URL.revokeObjectURL(objUrl);
    };
  }, [file]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3800);
  };

  const handlePasteUrl = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          setUrl(text.trim());
          setInputError(null);
          showToast('Clipboard content pasted');
          return;
        }
      }
      showToast('Clipboard is empty');
    } catch (err) {
      showToast('Clipboard access denied. Please paste manually.');
    }
  };

  const handleFileDrop = (e) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const dropped = e.dataTransfer.files[0];
      setFile(dropped);
      setInputError(null);
      showToast(`Selected file: ${dropped.name}`);
    }
  };

  const handleFileSelect = (e) => {
    if (e.target.files && e.target.files[0]) {
      const selected = e.target.files[0];
      setFile(selected);
      setInputError(null);
      showToast(`Selected file: ${selected.name}`);
    }
  };

  const handleSubmit = (e) => {
    if (e) e.preventDefault();
    if (!termsAccepted) {
      showToast('Please confirm content ownership terms to proceed.');
      return;
    }
    if (sourceTab === 'url' && !url.trim()) {
      setInputError('Masukkan URL video YouTube yang valid untuk diekstrak.');
      showToast('Masukkan URL video terlebih dahulu.');
      return;
    }
    if (sourceTab === 'file' && !file) {
      setInputError('Pilih file video terlebih dahulu.');
      showToast('Upload file video terlebih dahulu.');
      return;
    }
    setInputError(null);

    let resolvedTargetClips = null;
    if (clipCount === 'single') resolvedTargetClips = 1;
    else if (clipCount === 'all') resolvedTargetClips = 8;
    else if (clipCount === 'custom') resolvedTargetClips = Math.min(15, Math.max(1, parseInt(customClipCount, 10) || 4));

    let minSec = null;
    let maxSec = null;
    if (clipLength && typeof clipLength === 'string' && clipLength.includes('-')) {
      const parts = clipLength.split('-').map(Number);
      if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        minSec = parts[0];
        maxSec = parts[1];
      }
    }

    const baseLayout = normalizeBaseLayout(layout);
    const payloadData = {
      type: sourceTab,
      payload: sourceTab === 'url' ? url : file,
      thumbnail: sourceTab === 'url' ? (videoMeta?.thumbnail || null) : (fileThumbnail || null),
      outputFormat,
      layout: baseLayout,
      base_layout: baseLayout,
      side_punch: isSidePunchOn,
      sidePunch: isSidePunchOn,
      effective_layout: resolveEffectiveLayout(baseLayout, isSidePunchOn),
      captionPreset,
      autoHook,
      autoHookStyle,
      motionGraphics,
      clipCount,
      customClipCount: parseInt(customClipCount, 10) || 4,
      targetClips: resolvedTargetClips,
      clipMinSeconds: minSec,
      clipMaxSeconds: maxSec,
      clipLang,
      clipLength,
      clipTone,
      topicFocus: topicFocus.trim() || null,
      hypitBlueprint: activeHypitBlueprint || null,
      acknowledged: true
    };

    showToast('Submitting video for processing...');
    if (onProcess) {
      onProcess(payloadData);
    }
  };

  return (
    <div className="relative z-10 max-w-[1240px] mx-auto px-4 sm:px-9 py-6 sm:py-8 text-[#0f172a]">
      {/* Studio Header */}
      <div className="flex items-center justify-between gap-4 mb-6 flex-wrap">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-[#0f172a]/[0.08] hover:border-[#0284c7]/40 rounded-lg text-[#0f172a] transition-colors"
            >
              <ArrowLeft size={14} /> Back to Dashboard
            </button>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold bg-[#0284c7]/10 text-[#0284c7] border border-[#0284c7]/25">
              <span className="w-1.5 h-1.5 rounded-full bg-[#0284c7] animate-pulse" />
              {isProcessing ? 'Extraction in progress' : 'Clip Extraction Studio'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-[#020617] m-0">
            Clip Generator (9:16)
          </h1>
          <p className="text-xs sm:text-sm text-[#64748b] mt-1 m-0">
            Configure source media, choose reframing layouts, or clone viral structures using Hypit SVML.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIsHypitOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white rounded-lg transition-all shadow-sm shadow-sky-600/25"
          >
            <Sparkles size={14} />
            <span>AI Clone (Hypit)</span>
          </button>
          <button
            type="button"
            onClick={() => showToast('Guide: Choose source video, reframing layout, and caption style before extraction.')}
            className="px-3.5 py-2 text-xs font-semibold bg-white border border-[#0f172a]/[0.08] hover:border-[#0284c7]/40 rounded-lg text-[#0f172a] transition-colors"
          >
            Generator Guide ↗
          </button>
        </div>
      </div>

      {/* Main Studio 2-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.75fr_1fr] gap-6 items-start">
        
        {/* Left Column: 3 Open Cards */}
        <div className="space-y-5">
          
          {/* CARD 1: Source Video & Output Format */}
          <div className="relative z-[30] bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] hover:border-[#0284c7]/30 rounded-2xl p-5 sm:p-6 shadow-sm transition-colors">
            <div className="inline-flex items-center gap-2 text-[11px] font-mono font-bold tracking-wider uppercase text-[#0369a1] mb-4">
              <span className="w-5 h-5 rounded-full bg-[#0284c7] text-white inline-grid place-items-center text-[10px] font-extrabold">
                1
              </span>
              <span>Long-Form Video Source &amp; Output Format</span>
            </div>

            {/* Active Hypit SVML Blueprint Banner */}
            {activeHypitBlueprint && (
              <div className="flex items-center justify-between p-3.5 mb-5 bg-gradient-to-r from-sky-500/10 via-indigo-500/10 to-purple-500/10 border border-sky-500/30 rounded-xl animate-fade">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 text-white flex items-center justify-center shadow-sm shadow-sky-500/20 shrink-0">
                    <Sparkles size={16} />
                  </span>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-[#020617]">
                        Blueprint: {activeHypitBlueprint.meta?.title || 'Viral Video Blueprint'}
                      </span>
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 border border-sky-200">
                        HYPIT ACTIVE
                      </span>
                    </div>
                    <p className="text-[11px] text-[#64748b] m-0">
                      Guided by SVML: {activeHypitBlueprint.script?.length || 0} dialogue lines, {activeHypitBlueprint.media?.length || 0} anchored media
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveHypitBlueprint(null);
                    showToast('Hypit blueprint cleared.');
                  }}
                  className="px-2.5 py-1 text-xs text-slate-500 hover:text-slate-800 hover:bg-white rounded-md border border-transparent hover:border-slate-200 transition-colors shrink-0"
                >
                  Clear
                </button>
              </div>
            )}

            {/* Tabs: video url / upload file */}
            <div className="flex items-center gap-7 border-b border-[#0f172a]/[0.08] mb-5 px-1">
              <button
                type="button"
                onClick={() => setSourceTab('url')}
                className={`inline-flex items-center gap-2 py-2 px-1 text-sm font-semibold transition-colors relative ${
                  sourceTab === 'url' ? 'text-[#0284c7]' : 'text-[#64748b] hover:text-[#0f172a]'
                }`}
              >
                <Link2 size={16} />
                <span>video url</span>
                {sourceTab === 'url' && (
                  <span className="absolute bottom-[-1px] left-0 right-0 h-0.5 bg-[#0284c7] rounded-t shadow-[0_2px_8px_rgba(2,132,199,0.35)]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setSourceTab('file')}
                className={`inline-flex items-center gap-2 py-2 px-1 text-sm font-semibold transition-colors relative ${
                  sourceTab === 'file' ? 'text-[#0284c7]' : 'text-[#64748b] hover:text-[#0f172a]'
                }`}
              >
                <Upload size={16} />
                <span>upload file</span>
                {sourceTab === 'file' && (
                  <span className="absolute bottom-[-1px] left-0 right-0 h-0.5 bg-[#0284c7] rounded-t shadow-[0_2px_8px_rgba(2,132,199,0.35)]" />
                )}
              </button>
            </div>

            {/* Tab 1: Video URL */}
            {sourceTab === 'url' && (
              <div>
                <label
                  htmlFor="videoUrlInput"
                  className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#64748b] mb-2"
                >
                  SOURCE VIDEO URL
                </label>
                <div className="flex gap-2 mb-3">
                  <input
                    id="videoUrlInput"
                    type="url"
                    value={url}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      if (inputError) setInputError(null);
                    }}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className={`flex-1 bg-white border rounded-lg px-3.5 py-2.5 text-xs font-mono text-[#0f172a] outline-none transition-all ${
                      inputError
                        ? 'border-rose-500 focus:border-rose-500 ring-2 ring-rose-500/20'
                        : 'border-[#0f172a]/[0.08] focus:border-[#0284c7] focus:ring-2 focus:ring-[#0284c7]/20'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={handlePasteUrl}
                    className="px-4 text-xs font-semibold bg-white border border-[#0f172a]/[0.08] hover:border-[#0284c7]/40 rounded-lg text-[#0f172a] transition-colors"
                  >
                    Paste
                  </button>
                </div>
                {inputError && sourceTab === 'url' && (
                  <p className="text-xs text-rose-500 font-medium mb-3 flex items-center gap-1.5 animate-fade">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>{inputError}</span>
                  </p>
                )}

                {/* Detected Video Preview Card */}
                {url && url.trim().length > 0 && (
                  <div className="flex items-center gap-3.5 bg-white border border-[#0284c7]/20 rounded-xl p-3 mb-5 shadow-[0_2px_8px_rgba(2,132,199,0.05)]">
                    {videoMeta?.thumbnail ? (
                      <div className="w-[88px] h-[50px] rounded-lg bg-slate-950 relative shrink-0 overflow-hidden border border-[#0f172a]/10 shadow-sm">
                        <img
                          src={videoMeta.thumbnail}
                          alt="YouTube cover"
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            if (videoMeta?.videoId && !e.target.src.includes('mqdefault')) {
                              e.target.src = `https://img.youtube.com/vi/${videoMeta.videoId}/mqdefault.jpg`;
                            }
                          }}
                        />
                        <span className="absolute bottom-1 right-1 bg-slate-900/85 backdrop-blur-sm text-white text-[9px] font-mono font-medium px-1 py-0.5 rounded leading-none">
                          YouTube
                        </span>
                      </div>
                    ) : (
                      <div className="w-[84px] h-[48px] rounded-md bg-gradient-to-br from-[#e0f2fe] to-[#bae6fd] grid place-items-center relative shrink-0 overflow-hidden text-[#0284c7]">
                        <Play size={18} fill="currentColor" stroke="none" />
                        <span className="absolute bottom-1 right-1 bg-slate-900/85 text-white text-[9px] font-mono font-semibold px-1 py-0.5 rounded">
                          Ready
                        </span>
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <b className="block text-xs font-semibold text-[#020617] truncate" title={videoMeta?.title || url}>
                        {videoMeta?.title || url}
                      </b>
                      <span className="block text-[11px] text-[#64748b] mt-0.5 truncate">
                        {videoMeta?.author ? `${videoMeta.author} · YouTube Video` : 'External video link · Ready for AI clipping'}
                      </span>
                    </div>
                    <span className="ml-auto inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 shrink-0">
                      Detected
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Upload File */}
            {sourceTab === 'file' && (
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleFileDrop}
                className={`border-2 border-dashed border-[#0284c7]/35 hover:border-[#0284c7] bg-[#0284c7]/[0.02] hover:bg-[#0284c7]/[0.06] rounded-xl text-center cursor-pointer transition-all mb-5 group ${
                  file ? 'p-5 sm:p-7' : 'p-8 sm:p-10'
                }`}
              >
                <input
                  type="file"
                  accept="video/mp4,video/quicktime"
                  onChange={handleFileSelect}
                  className="hidden"
                  id="dropzoneFileInput"
                />
                <label htmlFor="dropzoneFileInput" className="cursor-pointer block">
                  {file ? (
                    <div className="flex flex-col items-center animate-fade">
                      {/* Video Cover / Thumbnail */}
                      <div className="relative w-48 sm:w-64 aspect-video rounded-xl overflow-hidden border border-[#0f172a]/10 bg-slate-950 shadow-md mb-3 group/thumb">
                        {fileThumbnail ? (
                          <img
                            src={fileThumbnail}
                            alt="Sampul video"
                            className="w-full h-full object-contain transition-opacity duration-300 group-hover/thumb:opacity-90"
                          />
                        ) : thumbnailLoading ? (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-slate-400 bg-slate-900">
                            <Loader2 size={24} className="animate-spin text-[#0284c7]" />
                            <span className="text-[10px] font-mono text-slate-400">Ekstrak sampul...</span>
                          </div>
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-slate-900 text-slate-400">
                            <Play size={26} className="opacity-40" />
                          </div>
                        )}
                        {fileDuration !== null && (
                          <span className="absolute bottom-1.5 right-1.5 bg-slate-900/85 backdrop-blur-sm text-white text-[10px] font-mono font-medium px-1.5 py-0.5 rounded shadow-sm">
                            {Math.floor(fileDuration / 60)}:{String(Math.floor(fileDuration % 60)).padStart(2, '0')}
                          </span>
                        )}
                        <span className="absolute top-1.5 left-1.5 bg-[#0284c7]/90 text-white text-[9px] font-mono font-bold px-1.5 py-0.5 rounded shadow-sm uppercase tracking-wider">
                          Video File
                        </span>
                      </div>
                      <b className="block text-sm font-semibold text-[#020617] mb-1 max-w-sm sm:max-w-md truncate" title={file.name}>
                        {file.name}
                      </b>
                      <p className="text-[11px] font-mono tracking-wider text-[#64748b] uppercase m-0 flex items-center justify-center gap-2">
                        <span>{(file.size / (1024 * 1024)).toFixed(1)} MB</span>
                        <span>·</span>
                        <span className="text-[#0284c7] font-sans font-medium hover:underline lowercase">
                          klik untuk ganti file
                        </span>
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="w-11 h-11 rounded-xl bg-[#0284c7]/10 text-[#0284c7] inline-grid place-items-center mb-3">
                        <Upload size={22} />
                      </div>
                      <b className="block text-sm font-semibold text-[#020617] mb-1">
                        click to upload or drag and drop
                      </b>
                      <p className="text-[11px] font-mono tracking-wider text-[#64748b] uppercase m-0">
                        MP4, MOV UP TO 500MB
                      </p>
                    </>
                  )}
                </label>
              </div>
            )}

            {/* Output Format, Auto Hook Headline & Side Caption Punch-in Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-5 items-start">
              {/* Output Format */}
              <div>
                <div className="text-[10px] font-mono font-bold tracking-wider uppercase text-[#64748b] h-5 flex items-center mb-2">
                  OUTPUT FORMAT
                </div>
                <CustomSelect
                  value={outputFormat}
                  onChange={(e) => setOutputFormat(e.target.value)}
                  options={OUTPUT_FORMAT_OPTIONS}
                  triggerClassName="!h-[38px]"
                  fullWidth
                  aria-label="Output Format"
                />
              </div>

              {/* Auto Hook Headline */}
              <div>
                <div className="text-[10px] font-mono font-bold tracking-wider uppercase text-[#64748b] h-5 flex items-center mb-2">
                  AUTO HOOK HEADLINE
                </div>
                <CustomSelect
                  value={autoHook ? autoHookStyle : 'none'}
                  onChange={(e) => {
                    if (e.target.value === 'none') {
                      setAutoHook(false);
                    } else {
                      setAutoHook(true);
                      setAutoHookStyle(e.target.value);
                    }
                  }}
                  options={AUTO_HOOK_OPTIONS}
                  triggerClassName="!h-[38px]"
                  fullWidth
                  aria-label="Auto Hook Headline Style"
                />
              </div>

              {/* Side Caption Punch-in Slide Toggle */}
              <div>
                <div className="text-[10px] font-mono font-bold tracking-wider uppercase text-[#64748b] h-5 flex items-center justify-between mb-2">
                  <span>SIDE CAPTION PUNCH-IN</span>
                  <span
                    className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${
                      isSidePunchOn
                        ? 'bg-[#0284c7]/10 text-[#0284c7] border border-[#0284c7]/20'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    [{isSidePunchOn ? 'ON' : 'OFF'}]
                  </span>
                </div>
                <div className="h-[38px] px-3 bg-white border border-[#0f172a]/[0.12] hover:border-[#0284c7] rounded-lg flex items-center justify-between transition-colors shadow-sm">
                  <span className="text-xs font-semibold text-[#0f172a] truncate mr-2">
                    Side Caption Punch-in
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isSidePunchOn}
                    onClick={() => {
                      const next = !isSidePunchOn;
                      setIsSidePunchOn(next);
                      if (next && !isSidePunchSupported(captionPreset)) {
                        setCaptionPreset('kinetic');
                      }
                    }}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#0284c7]/30 ${
                      isSidePunchOn ? 'bg-[#0284c7]' : 'bg-slate-300'
                    }`}
                    aria-label="Toggle Side Caption Punch-in"
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                        isSidePunchOn ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Motion Graphics Toggle */}
              <div>
                <div className="text-[10px] font-mono font-bold tracking-wider uppercase text-[#64748b] h-5 flex items-center justify-between mb-2">
                  <span>MOTION GRAPHICS</span>
                  <span
                    className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${
                      motionGraphics
                        ? 'bg-[#0284c7]/10 text-[#0284c7] border border-[#0284c7]/20'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    [{motionGraphics ? 'ON' : 'OFF'}]
                  </span>
                </div>
                <div className="h-[38px] px-3 bg-white border border-[#0f172a]/[0.12] hover:border-[#0284c7] rounded-lg flex items-center justify-between transition-colors shadow-sm">
                  <span className="text-xs font-semibold text-[#0f172a] truncate mr-2">
                    Motion Graphics
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={motionGraphics}
                    onClick={() => setMotionGraphics((prev) => !prev)}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#0284c7]/30 ${
                      motionGraphics ? 'bg-[#0284c7]' : 'bg-slate-300'
                    }`}
                    aria-label="Toggle Motion Graphics"
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                        motionGraphics ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                <p className="text-[11px] text-[#64748b] mt-1.5 m-0">
                  AI-planned 9:16 motion cues cut into the clip at spoken data points.
                </p>
              </div>
            </div>

            {/* Target Clip Count & Audio / Caption Language Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 items-start">
              <div>
                <label className="block text-[10px] font-mono font-bold tracking-wider uppercase text-[#64748b] mb-2">
                  TARGET CLIP COUNT
                </label>
                <div className="flex gap-2">
                  <CustomSelect
                    value={clipCount}
                    onChange={(e) => setClipCount(e.target.value)}
                    fullWidth
                    aria-label="Target Clip Count"
                  >
                    <option value="auto">Automatic (3 – 5 Viral Clips)</option>
                    <option value="single">Single Best Highlight (1 Clip)</option>
                    <option value="all">Maximum Batch (6 – 10 Clips)</option>
                    <option value="custom">Custom Count (Manual Input)</option>
                  </CustomSelect>
                  {clipCount === 'custom' && (
                    <input
                      type="number"
                      min="1"
                      max="15"
                      value={customClipCount}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        if (!isNaN(val)) setCustomClipCount(Math.min(15, Math.max(1, val)));
                        else setCustomClipCount('');
                      }}
                      placeholder="1-15"
                      title="Set target clip count (1 - 15)"
                      className="w-20 shrink-0 bg-white border border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] rounded-lg px-2.5 py-2 text-xs font-mono font-bold text-center text-[#0f172a] outline-none shadow-sm"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono font-bold tracking-wider uppercase text-[#64748b] mb-2">
                  AUDIO / CAPTION LANGUAGE
                </label>
                <CustomSelect
                  value={clipLang}
                  onChange={(e) => setClipLang(e.target.value)}
                  fullWidth
                  aria-label="Audio / Caption Language"
                >
                  <option value="en">English (US/UK)</option>
                  <option value="id">Indonesian</option>
                  <option value="bilingual">Bilingual (EN + ID Subtitles)</option>
                </CustomSelect>
              </div>
            </div>

            {/* Clip Duration Target & AI Curation Focus Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 items-start">
              <div>
                <label className="block text-[10px] font-mono font-bold tracking-wider uppercase text-[#64748b] mb-2">
                  CLIP DURATION TARGET
                </label>
                <CustomSelect
                  value={clipLength}
                  onChange={(e) => setClipLength(e.target.value)}
                  fullWidth
                  aria-label="Clip Duration Target"
                >
                  <option value="30-60">30 – 60 Seconds (Recommended Reels/Shorts)</option>
                  <option value="15-30">15 – 30 Seconds (Fast &amp; Punchy)</option>
                  <option value="60-90">60 – 90 Seconds (Deep Context)</option>
                </CustomSelect>
              </div>

              <div>
                <label className="block text-[10px] font-mono font-bold tracking-wider uppercase text-[#64748b] mb-2">
                  AI CURATION FOCUS
                </label>
                <CustomSelect
                  value={clipTone}
                  onChange={(e) => setClipTone(e.target.value)}
                  fullWidth
                  aria-label="AI Curation Focus"
                >
                  <option value="hook">Strong Hooks &amp; Emotional Peaks</option>
                  <option value="story">Complete Narrative Arc (Storytelling)</option>
                  <option value="humor">Spontaneous Reactions &amp; Humor</option>
                </CustomSelect>
              </div>
            </div>

            {/* Topic Focus / Keyword Input (Optional) */}
            <div className="mt-4">
              <label className="block text-[10px] font-mono font-bold tracking-wider uppercase text-[#64748b] mb-2 flex items-center justify-between">
                <span>TOPIC FOCUS / KEYWORD (OPTIONAL)</span>
                <span className="text-[10px] text-[#0284c7] font-sans font-medium lowercase">ai context guide</span>
              </label>
              <input
                type="text"
                value={topicFocus}
                onChange={(e) => setTopicFocus(e.target.value)}
                placeholder="e.g. Doctor discussion about MSG risks, sodium myths, health facts"
                className="w-full bg-white border border-[#0f172a]/[0.12] focus:border-[#0284c7] focus:ring-1 focus:ring-[#0284c7] rounded-lg px-3 py-2 text-xs text-[#0f172a] placeholder-[#94a3b8] outline-none shadow-sm transition-all"
              />
              <p className="text-[10px] text-[#64748b] mt-1.5 mb-0">
                Helps Whisper and LLM focus on key discussions and filter opening small talk.
              </p>
            </div>
          </div>

          {/* CARD 2: AI Face Tracking & Layout (OPEN) */}
          <div className="bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] hover:border-[#0284c7]/30 rounded-2xl p-5 sm:p-6 shadow-sm transition-colors">
            <div className="inline-flex items-center gap-2 text-[11px] font-mono font-bold tracking-wider uppercase text-[#0369a1] mb-4">
              <span className="w-5 h-5 rounded-full bg-[#0284c7] text-white inline-grid place-items-center text-[10px] font-extrabold">
                2
              </span>
              <span>AI Face Tracking &amp; Layout (9:16)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {[
                {
                  id: 'speaker',
                  Icon: User,
                  title: 'Active Speaker Lock',
                  desc: 'MediaPipe tracks active speaker face with smooth camera panning.'
                },
                {
                  id: 'split',
                  Icon: Users,
                  title: 'Split-Screen 2 People',
                  desc: 'Smart stacked dual-speaker layout optimized for podcast dialogs.'
                }
              ].map((opt) => {
                const isSelected = layout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLayout(opt.id)}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      isSelected
                        ? 'border-[#0284c7] bg-[#0284c7]/[0.04] ring-1 ring-[#0284c7]'
                        : 'border-[#0f172a]/[0.08] bg-white hover:border-[#0284c7]/40'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center mb-2.5 transition-colors ${
                        isSelected
                          ? 'bg-[#0284c7] text-white'
                          : 'bg-[#0284c7]/10 text-[#0284c7]'
                      }`}
                    >
                      <opt.Icon size={17} />
                    </div>
                    <b className="block text-xs font-semibold text-[#020617] mb-1">
                      {opt.title}
                    </b>
                    <p className="text-[10px] leading-relaxed text-[#64748b] m-0">
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* CARD 3: Subtitle & Clip Extraction Settings (OPEN) */}
          <div className="bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] hover:border-[#0284c7]/30 rounded-2xl p-5 sm:p-6 shadow-sm transition-colors">
            <div className="inline-flex items-center gap-2 text-[11px] font-mono font-bold tracking-wider uppercase text-[#0369a1] mb-4">
              <span className="w-5 h-5 rounded-full bg-[#0284c7] text-white inline-grid place-items-center text-[10px] font-extrabold">
                3
              </span>
              <span>Caption Style &amp; Clip Settings</span>
            </div>

            <label className="block text-[11px] font-mono font-bold uppercase text-[#64748b] mb-2.5">
              Caption Animation Presets
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 mb-4">
              {[
                {
                  id: 'neon_scribble',
                  title: 'Neon Scribble',
                  category: 'Viral Kinetic'
                },
                {
                  id: 'multi_style',
                  title: 'Multi-Style Dynamic',
                  category: 'High Energy'
                },
                {
                  id: 'kinetic',
                  title: 'Dynamic Captions',
                  category: 'Creator Classic'
                },
                {
                  id: 'minimalist',
                  title: 'Kinetic Pop',
                  category: 'Nordic Kinetic'
                },
                {
                  id: 'impact',
                  title: 'Split Contrast',
                  category: 'Editorial Futuristic'
                },
                {
                  id: 'cinematic_split',
                  title: 'Cinematic Split',
                  category: 'Editorial Luxury'
                },
                {
                  id: 'beveled_cutout',
                  title: '3D Beveled Cutout',
                  category: '3D Extruded'
                },
                {
                  id: 'slime_drip',
                  title: 'Slime Drip',
                  category: 'Graffiti Comic'
                }
              ].map((opt) => {
                const isSelected = captionPreset === opt.id;
                const sidePunchLocked = false;
                const curWordIdx = previewTick % 5;
                const phraseIdx = Math.floor(previewTick / 5) % 3;
                const dynamicPalette = ['#F8FF62', '#FF89E5', '#7DE8FF'];
                const activeColor = dynamicPalette[phraseIdx];
                const dynamicVariant = ['scribble', 'badge', 'underline'][phraseIdx];

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={sidePunchLocked}
                    aria-label={opt.title}
                    title={opt.title}
                    onClick={() => handleCaptionPresetChange(opt.id)}
                    className={`p-2 rounded-xl border text-left transition-all flex flex-col relative ${
                      sidePunchLocked
                        ? 'border-[#0f172a]/[0.06] bg-white opacity-45 cursor-not-allowed'
                        : isSelected
                        ? 'border-[#0284c7] bg-[#0284c7]/[0.03] ring-2 ring-[#0284c7]/30 shadow-md shadow-[#0284c7]/5'
                        : 'border-[#0f172a]/[0.08] bg-white hover:border-[#0284c7]/40 shadow-sm'
                    }`}
                  >
                    {/* Live Animation Preview Viewport */}
                    <div className="relative w-full h-28 rounded-lg bg-slate-950 border border-slate-800/90 overflow-hidden flex items-center justify-center p-2.5 shadow-inner select-none pointer-events-none">
                      <div className="absolute inset-0 bg-gradient-to-b from-slate-900/50 via-transparent to-slate-950/90" />
                      {isSelected && (
                        <span className="absolute top-1.5 right-1.5 z-20 text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#0284c7] text-white shadow-sm border border-sky-400/30">
                          ACTIVE
                        </span>
                      )}

                      <div className="relative z-10 text-center px-1 flex flex-wrap items-center justify-center gap-1.5 w-full h-full">
                        {opt.id === 'multi_style' && (() => {
                          const cycle = Math.floor(previewTick / 4) % 4;
                          if (cycle === 0) {
                            return ['TURN', 'ON', 'THE', 'SOUND', 'PLEASE'].map((w, idx) => {
                              const isActive = idx === curWordIdx;
                              return isActive ? (
                                <span
                                  key={idx}
                                  className="ass-stroke-beast font-poppins font-black text-xs sm:text-[13px] text-[#82FF00] tracking-tight scale-110 inline-block"
                                >
                                  {w}
                                </span>
                              ) : (
                                <span
                                  key={idx}
                                  className="ass-stroke-beast font-poppins font-extrabold text-xs sm:text-[13px] text-white tracking-tight inline-block"
                                >
                                  {w}
                                </span>
                              );
                            });
                          }
                          if (cycle === 1) {
                            return ['THAT', 'CREATE', 'THESE', 'SUBTITLES', 'NOW'].map((w, idx) => {
                              const isActive = idx === curWordIdx;
                              return isActive ? (
                                <span
                                  key={idx}
                                  className="ass-stroke-extrude-3d font-poppins font-black text-xs sm:text-[13px] text-[#00E5FF] tracking-wider scale-110 inline-block relative"
                                >
                                  {w}
                                  <span className="absolute -top-2.5 -right-2 text-[10px] text-cyan-300 animate-pulse select-none">
                                    ✦
                                  </span>
                                </span>
                              ) : (
                                <span
                                  key={idx}
                                  className="ass-stroke-extrude-3d font-poppins font-extrabold text-xs sm:text-[13px] text-white tracking-wider inline-block"
                                >
                                  {w}
                                </span>
                              );
                            });
                          }
                          if (cycle === 2) {
                            return ['So', 'you', 'can', 'hear', 'me'].map((w, idx) => {
                              const isActive = idx === curWordIdx;
                              return isActive ? (
                                <span
                                  key={idx}
                                  className="ass-stroke-bubble font-cherry text-xs sm:text-[14px] text-[#FF2A85] tracking-normal scale-110 inline-block rotate-[-2deg]"
                                >
                                  {w}
                                </span>
                              ) : (
                                <span
                                  key={idx}
                                  className="ass-stroke-bubble font-cherry text-xs sm:text-[14px] text-white tracking-normal inline-block"
                                >
                                  {w}
                                </span>
                              );
                            });
                          }
                          return ['CYBER', 'GLITCH', 'PUNCH', 'TECH', 'STYLE'].map((w, idx) => {
                            const isActive = idx === curWordIdx;
                            return isActive ? (
                              <span
                                key={idx}
                                className="ass-stroke-cyber-glitch font-impact text-xs sm:text-[13px] text-[#00FFFF] tracking-wider scale-110 inline-block"
                              >
                                {w}
                              </span>
                            ) : (
                              <span
                                key={idx}
                                className="ass-stroke-black-2 font-impact text-xs sm:text-[13px] text-white/75 tracking-wider inline-block"
                              >
                                {w}
                              </span>
                            );
                          });
                        })()}

                        {opt.id === 'kinetic' && (
                          ['Start', 'With', '20', 'Minutes', 'Daily'].map((w, idx) => {
                            const isActive = idx === curWordIdx;
                            if (isActive) {
                              if (dynamicVariant === 'scribble') {
                                return (
                                  <span key={idx} className="relative inline-block px-1">
                                    <span
                                      className="ass-stroke-black-2 font-arial-bold text-xs sm:text-[13px] tracking-tight inline-block transform scale-110"
                                      style={{ color: activeColor }}
                                    >
                                      {w}
                                    </span>
                                    <span
                                      className="scribble-oval scribble-wobble"
                                      style={{ borderColor: activeColor }}
                                    />
                                  </span>
                                );
                              }
                              if (dynamicVariant === 'badge') {
                                return (
                                  <span
                                    key={idx}
                                    className="ass-stroke-black-2 font-arial-bold text-xs sm:text-[13px] text-black px-1.5 py-0.5 rounded shadow-sm transform scale-105 inline-block font-black"
                                    style={{ backgroundColor: activeColor }}
                                  >
                                    {w}
                                  </span>
                                );
                              }
                              return (
                                <span key={idx} className="inline-block relative">
                                  <span className="ass-stroke-black-2 font-arial-bold text-xs sm:text-[13px] text-white tracking-tight inline-block transform scale-105">
                                    {w}
                                  </span>
                                  <span
                                    className="absolute -bottom-0.5 left-0 right-0 h-0.5 rounded-full"
                                    style={{ backgroundColor: activeColor }}
                                  />
                                </span>
                              );
                            }
                            return (
                              <span
                                key={idx}
                                className="ass-stroke-black-2 font-arial-bold text-xs sm:text-[13px] text-white tracking-tight"
                              >
                                {w}
                              </span>
                            );
                          })
                        )}

                        {opt.id === 'minimalist' && (
                          ['START', 'WITH', '20', 'MINUTES', 'DAILY'].map((w, idx) => {
                            const isActive = idx === curWordIdx;
                            const isNumber = /\d/.test(w);
                            return (
                              <span
                                key={idx}
                                className={`inline-block font-bold uppercase text-[11px] sm:text-xs tracking-wide transition-transform ${
                                  isActive ? 'scale-110' : ''
                                }`}
                                style={{
                                  fontFamily: "'Space Grotesk', system-ui, sans-serif",
                                  color: isActive ? (isNumber ? '#FACC15' : '#38BDF8') : '#FFFFFF',
                                  opacity: isActive ? 1 : 0.55,
                                  transform: isActive ? 'translateY(-3px) scale(1.16)' : 'scale(0.94)',
                                  textShadow: '0 1px 4px rgba(0,0,0,0.75)',
                                }}
                              >
                                {w}
                              </span>
                            );
                          })
                        )}

                        {opt.id === 'impact' && (
                          ['Grow', 'your', 'audience', 'daily'].map((w, idx) => {
                            const isActive = idx === curWordIdx;
                            const isAccent = idx === 2;
                            return (
                              <span
                                key={idx}
                                className={`inline-block text-[12px] sm:text-[13px] ${
                                  isAccent ? 'italic' : 'font-bold'
                                } ${isActive ? '-translate-y-0.5' : ''}`}
                                style={{
                                  fontFamily: isAccent
                                    ? "'Instrument Serif', Georgia, serif"
                                    : "'Space Grotesk', system-ui, sans-serif",
                                  fontSize: isAccent ? 17 : 12,
                                  color: isAccent ? '#38BDF8' : '#FFFFFF',
                                  opacity: isActive ? 1 : 0.45,
                                  textShadow: '0 2px 5px rgba(0,0,0,0.65)',
                                  transform: isActive ? 'scale(1.06)' : 'none',
                                }}
                              >
                                {w}
                              </span>
                            );
                          })
                        )}

                        {opt.id === 'cinematic_split' && (() => {
                          const cinematicCycle = Math.floor(previewTick / 5) % 3;
                          const cinematicPhrases = [
                            [
                              { text: 'God',        script: true,  color: '#E8FF00' },
                              { text: 'definitely', script: true,  color: '#FF8C00' },
                              { text: 'has',        script: false, color: '#FFFFFF' },
                            ],
                            [
                              { text: 'the',         script: false, color: '#FFFFFF' },
                              { text: 'disciples',   script: true,  color: '#E8FF00' },
                              { text: 'were',        script: false, color: '#FFFFFF' },
                            ],
                            [
                              { text: 'inside',      script: true,  color: '#FF8C00' },
                              { text: 'jokes',       script: true,  color: '#FF8C00' },
                              { text: 'lol',         script: false, color: '#FFFFFF' },
                            ],
                          ];
                          const words = cinematicPhrases[cinematicCycle];
                          return (
                            <div className="flex flex-wrap items-baseline justify-center gap-x-1.5 gap-y-0.5 w-full">
                              {words.map((w, idx) => {
                                const isActive = idx === (curWordIdx % words.length);
                                if (w.script) {
                                  return (
                                    <span
                                      key={idx}
                                      className="relative inline-block"
                                      style={{
                                        fontFamily: "'Dancing Script', cursive",
                                        fontStyle: 'italic',
                                        fontWeight: 700,
                                        fontSize: isActive ? 15 : 13,
                                        color: w.color,
                                        filter: isActive
                                          ? `drop-shadow(0 0 6px ${w.color}) drop-shadow(0 0 14px ${w.color}80)`
                                          : `drop-shadow(0 0 3px ${w.color}80)`,
                                        transition: 'all 0.2s',
                                        textShadow: `1px 1px 3px #000`,
                                      }}
                                    >
                                      {w.text}
                                      {isActive && (
                                        <span
                                          className="absolute left-0 right-0"
                                          style={{
                                            bottom: -3,
                                            height: 2,
                                            borderRadius: 2,
                                            background: w.color,
                                            boxShadow: `0 0 6px ${w.color}`,
                                            animation: 'cinematicSquiggle 0.5s ease forwards',
                                          }}
                                        />
                                      )}
                                    </span>
                                  );
                                }
                                return (
                                  <span
                                    key={idx}
                                    style={{
                                      fontFamily: 'Inter, Arial, sans-serif',
                                      fontWeight: 900,
                                      fontSize: isActive ? 14 : 12,
                                      color: '#FFFFFF',
                                      textShadow: '1px 1px 3px #000',
                                      transition: 'all 0.2s',
                                    }}
                                  >
                                    {w.text}
                                  </span>
                                );
                              })}
                            </div>
                          );
                        })()}

                        {opt.id === 'beveled_cutout' && (() => {
                          const words = [
                            { text: 'like', rot: -2, col: '#ff9d00' },
                            { text: 'you can', rot: -5, col: '#ff9d00' },
                            { text: 'see', rot: 4, col: '#ffc400' },
                            { text: 'here', rot: 2, col: '#ffc400' },
                          ];
                          const activeWordIdx = curWordIdx % words.length;
                          return (
                            <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
                              <div className="relative w-full max-w-[145px] h-[86px]">
                                {words.map((w, idx) => {
                                  const isActive = idx === activeWordIdx;
                                  const positions = [
                                    { top: '2%', left: '16%' },
                                    { top: '28%', left: '2%' },
                                    { top: '34%', right: '8%' },
                                    { bottom: '2%', right: '14%' },
                                  ];
                                  const pos = positions[idx];
                                  return (
                                    <span
                                      key={idx}
                                      className="absolute whitespace-nowrap transition-all duration-200 select-none"
                                      style={{
                                        ...pos,
                                        fontFamily: "'Jolly Lodger', cursive",
                                        fontSize: isActive ? '20px' : '17px',
                                        color: w.col,
                                        transform: `rotate(${w.rot}deg) ${isActive ? 'scale(1.15)' : 'scale(1)'}`,
                                        textShadow: `
                                          -1.5px -1.5px 0 #1A0500,
                                          1.5px -1.5px 0 #1A0500,
                                          -1.5px 1.5px 0 #1A0500,
                                          1.5px 1.5px 0 #1A0500,
                                          0 3px 0 #3a0000,
                                          0 5px 2px rgba(0,0,0,0.85)
                                          ${isActive ? `, 0 0 10px ${w.col}99` : ''}
                                        `,
                                        filter: isActive ? 'brightness(1.2)' : 'brightness(1)',
                                        letterSpacing: '0.04em',
                                        lineHeight: 1,
                                        zIndex: isActive ? 10 : 2,
                                      }}
                                    >
                                      {w.text}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })()}

                        {opt.id === 'slime_drip' && (() => {
                          const allOuter = "M 74,40 C 72.0,37.2 65.7,38.2 64,40 C 62.3,41.8 63.3,48.0 64,51 C 64.7,54.0 68.0,55.8 68,58 C 68.0,60.2 65.7,63.7 64,64 C 62.3,64.3 59.0,63.7 58,60 C 57.0,56.3 58.7,45.2 58,42 C 57.3,38.8 56.0,40.3 54,41 C 52.0,41.7 47.2,42.7 46,46 C 44.8,49.3 46.0,57.3 47,61 C 48.0,64.7 51.2,65.5 52,68 C 52.8,70.5 51.3,73.2 52,76 C 52.7,78.8 55.5,82.5 56,85 C 56.5,87.5 54.0,89.2 55,91 C 56.0,92.8 60.5,96.0 62,96 C 63.5,96.0 64.0,94.3 64,91 C 64.0,87.7 61.8,79.0 62,76 C 62.2,73.0 63.7,73.2 65,73 C 66.3,72.8 69.0,73.2 70,75 C 71.0,76.8 69.7,81.0 71,84 C 72.3,87.0 76.5,92.3 78,93 C 79.5,93.7 80.0,89.7 80,88 C 80.0,86.3 78.0,86.8 78,83 C 78.0,79.2 80.3,69.3 80,65 C 79.7,60.7 77.0,61.2 76,57 C 75.0,52.8 76.0,42.8 74,40 Z M 89,37 C 84.8,38.0 82.8,41.3 82,43 C 81.2,44.7 84.0,44.2 84,47 C 84.0,49.8 81.7,57.2 82,60 C 82.3,62.8 85.0,60.2 86,64 C 87.0,67.8 87.0,78.8 88,83 C 89.0,87.2 89.3,87.5 92,89 C 94.7,90.5 101.5,92.2 104,92 C 106.5,91.8 105.8,88.7 107,88 C 108.2,87.3 110.2,89.5 111,88 C 111.8,86.5 112.5,80.7 112,79 C 111.5,77.3 110.0,77.3 108,78 C 106.0,78.7 102.2,82.8 100,83 C 97.8,83.2 95.0,80.8 95,79 C 95.0,77.2 98.5,73.2 100,72 C 101.5,70.8 103.0,72.5 104,72 C 105.0,71.5 106.2,70.7 106,69 C 105.8,67.3 104.3,62.7 103,62 C 101.7,61.3 99.5,64.8 98,65 C 96.5,65.2 95.0,64.8 94,63 C 93.0,61.2 91.7,56.0 92,54 C 92.3,52.0 93.0,50.7 96,51 C 99.0,51.3 108.3,56.5 110,56 C 111.7,55.5 106.5,51.2 106,48 C 105.5,44.8 109.8,38.8 107,37 C 104.2,35.2 93.2,36.0 89,37 Z M 128,34 C 125.2,34.0 117.0,36.2 115,37 C 113.0,37.8 116.5,38.3 116,39 C 115.5,39.7 112.2,39.3 112,41 C 111.8,42.7 114.7,45.2 115,49 C 115.3,52.8 113.7,61.0 114,64 C 114.3,67.0 116.8,65.3 117,67 C 117.2,68.7 114.2,71.5 115,74 C 115.8,76.5 120.5,79.2 122,82 C 123.5,84.8 123.3,89.3 124,91 C 124.7,92.7 125.2,92.2 126,92 C 126.8,91.8 128.8,91.3 129,90 C 129.2,88.7 126.8,85.2 127,84 C 127.2,82.8 129.7,84.2 130,83 C 130.3,81.8 128.7,78.5 129,77 C 129.3,75.5 131.0,74.5 132,74 C 133.0,73.5 133.8,72.8 135,74 C 136.2,75.2 137.5,79.2 139,81 C 140.5,82.8 142.8,85.3 144,85 C 145.2,84.7 146.2,81.3 146,79 C 145.8,76.7 143.5,73.5 143,71 C 142.5,68.5 144.3,67.5 143,64 C 141.7,60.5 136.8,54.5 135,50 C 133.2,45.5 133.2,39.7 132,37 C 130.8,34.3 130.8,34.0 128,34 Z M 125,50 C 125.7,50.0 126.7,51.5 127,52 C 127.3,52.5 126.8,52.7 127,53 C 127.2,53.3 127.8,53.7 128,54 C 128.2,54.3 127.7,54.3 128,55 C 128.3,55.7 129.7,57.2 130,58 C 130.3,58.8 129.7,59.3 130,60 C 130.3,60.7 131.7,61.0 132,62 C 132.3,63.0 132.5,64.8 132,66 C 131.5,67.2 129.8,68.8 129,69 C 128.2,69.2 127.5,67.3 127,67 C 126.5,66.7 126.7,67.5 126,67 C 125.3,66.5 123.5,64.7 123,64 C 122.5,63.3 122.7,63.7 123,63 C 123.3,62.3 124.7,60.8 125,60 C 125.3,59.2 125.3,58.8 125,58 C 124.7,57.2 123.3,56.0 123,55 C 122.7,54.0 122.7,52.8 123,52 C 123.3,51.2 124.3,50.0 125,50 Z M 147,32 C 143.3,33.3 143.2,37.2 143,40 C 142.8,42.8 145.7,46.2 146,49 C 146.3,51.8 144.5,55.0 145,57 C 145.5,59.0 148.2,59.2 149,61 C 149.8,62.8 149.2,66.0 150,68 C 150.8,70.0 153.5,71.7 154,73 C 154.5,74.3 152.7,74.7 153,76 C 153.3,77.3 155.5,79.3 156,81 C 156.5,82.7 155.3,85.2 156,86 C 156.7,86.8 159.5,87.0 160,86 C 160.5,85.0 158.5,82.3 159,80 C 159.5,77.7 161.7,72.8 163,72 C 164.3,71.2 166.2,73.8 167,75 C 167.8,76.2 167.3,78.3 168,79 C 168.7,79.7 170.0,78.5 171,79 C 172.0,79.5 172.8,81.7 174,82 C 175.2,82.3 177.3,81.7 178,81 C 178.7,80.3 178.8,79.0 178,78 C 177.2,77.0 174.5,77.2 173,75 C 171.5,72.8 168.8,67.5 169,65 C 169.2,62.5 173.3,61.5 174,60 C 174.7,58.5 172.8,57.0 173,56 C 173.2,55.0 175.0,55.5 175,54 C 175.0,52.5 173.2,48.8 173,47 C 172.8,45.2 174.5,44.5 174,43 C 173.5,41.5 170.7,39.3 170,38 C 169.3,36.7 170.8,36.0 170,35 C 169.2,34.0 168.8,32.5 165,32 C 161.2,31.5 150.7,30.7 147,32 Z M 161,44 C 161.7,44.3 163.5,46.0 164,47 C 164.5,48.0 163.8,49.3 164,50 C 164.2,50.7 164.8,50.3 165,51 C 165.2,51.7 165.5,53.0 165,54 C 164.5,55.0 162.5,56.3 162,57 C 161.5,57.7 161.8,57.7 162,58 C 162.2,58.3 162.8,58.2 163,59 C 163.2,59.8 163.3,62.0 163,63 C 162.7,64.0 161.7,65.0 161,65 C 160.3,65.0 159.3,64.2 159,63 C 158.7,61.8 159.2,59.0 159,58 C 158.8,57.0 158.2,57.3 158,57 C 157.8,56.7 158.3,56.5 158,56 C 157.7,55.5 156.3,54.7 156,54 C 155.7,53.3 156.2,52.5 156,52 C 155.8,51.5 155.2,51.7 155,51 C 154.8,50.3 154.5,49.0 155,48 C 155.5,47.0 157.2,45.5 158,45 C 158.8,44.5 159.5,45.2 160,45 C 160.5,44.8 160.3,43.7 161,44 Z M 151,93 C 146.7,90.5 133.0,93.7 129,97 C 125.0,100.3 128.3,113.0 127,113 C 125.7,113.0 124.3,98.8 121,97 C 117.7,95.2 109.8,99.0 107,102 C 104.2,105.0 105.8,115.5 104,115 C 102.2,114.5 99.8,100.8 96,99 C 92.2,97.2 81.8,94.7 81,104 C 80.2,113.3 88.5,152.3 91,155 C 93.5,157.7 93.5,121.8 96,120 C 98.5,118.2 104.0,143.0 106,144 C 108.0,145.0 106.7,129.7 108,126 C 109.3,122.3 112.3,117.8 114,122 C 115.7,126.2 116.3,146.2 118,151 C 119.7,155.8 122.3,157.3 124,151 C 125.7,144.7 126.2,114.5 128,113 C 129.8,111.5 130.8,136.3 135,142 C 139.2,147.7 149.0,148.2 153,147 C 157.0,145.8 160.2,136.3 159,135 C 157.8,133.7 148.8,139.7 146,139 C 143.2,138.3 141.0,132.7 142,131 C 143.0,129.3 150.3,130.5 152,129 C 153.7,127.5 154.2,124.0 152,122 C 149.8,120.0 140.5,119.2 139,117 C 137.5,114.8 140.3,109.8 143,109 C 145.7,108.2 153.7,114.7 155,112 C 156.3,109.3 155.3,95.5 151,93 Z";
                          const allCore = "M 72,43 C 71.0,40.5 67.2,40.0 67,43 C 66.8,46.0 71.5,57.0 71,61 C 70.5,65.0 66.7,67.0 64,67 C 61.3,67.0 56.3,64.7 55,61 C 53.7,57.3 57.0,47.3 56,45 C 55.0,42.7 50.0,44.5 49,47 C 48.0,49.5 49.0,56.7 50,60 C 51.0,63.3 53.3,61.7 55,67 C 56.7,72.3 59.3,90.7 60,92 C 60.7,93.3 58.2,78.7 59,75 C 59.8,71.3 62.7,70.2 65,70 C 67.3,69.8 71.7,72.3 73,74 C 74.3,75.7 72.3,77.8 73,80 C 73.7,82.2 76.7,86.3 77,87 C 77.3,87.7 75.0,87.5 75,84 C 75.0,80.5 77.3,70.3 77,66 C 76.7,61.7 73.8,61.8 73,58 C 72.2,54.2 73.0,45.5 72,43 Z M 89,40 C 86.7,40.5 85.3,43.0 85,44 C 84.7,45.0 86.8,43.3 87,46 C 87.2,48.7 85.5,56.5 86,60 C 86.5,63.5 89.2,63.3 90,67 C 90.8,70.7 90.3,78.8 91,82 C 91.7,85.2 92.2,84.8 94,86 C 95.8,87.2 99.7,89.2 102,89 C 104.3,88.8 106.8,86.3 108,85 C 109.2,83.7 110.5,80.8 109,81 C 107.5,81.2 101.8,86.2 99,86 C 96.2,85.8 93.2,81.7 92,80 C 90.8,78.3 91.0,77.7 92,76 C 93.0,74.3 96.3,71.2 98,70 C 99.7,68.8 101.3,69.7 102,69 C 102.7,68.3 102.7,66.2 102,66 C 101.3,65.8 99.3,67.8 98,68 C 96.7,68.2 95.2,67.7 94,67 C 92.8,66.3 91.8,66.3 91,64 C 90.2,61.7 88.3,55.7 89,53 C 89.7,50.3 92.5,48.5 95,48 C 97.5,47.5 102.5,51.5 104,50 C 105.5,48.5 104.8,40.5 104,39 C 103.2,37.5 101.5,40.8 99,41 C 96.5,41.2 91.3,39.5 89,40 Z M 119,40 C 117.2,41.0 116.5,42.0 116,43 C 115.5,44.0 115.7,45.2 116,46 C 116.3,46.8 117.8,45.2 118,48 C 118.2,50.8 116.7,60.0 117,63 C 117.3,66.0 119.7,64.7 120,66 C 120.3,67.3 119.0,69.3 119,71 C 119.0,72.7 119.0,74.2 120,76 C 121.0,77.8 123.8,81.3 125,82 C 126.2,82.7 126.8,81.0 127,80 C 127.2,79.0 125.5,77.3 126,76 C 126.5,74.7 128.5,72.8 130,72 C 131.5,71.2 133.2,70.3 135,71 C 136.8,71.7 139.8,74.5 141,76 C 142.2,77.5 141.7,79.7 142,80 C 142.3,80.3 143.3,79.3 143,78 C 142.7,76.7 140.7,74.5 140,72 C 139.3,69.5 140.3,66.5 139,63 C 137.7,59.5 133.7,55.2 132,51 C 130.3,46.8 129.8,40.3 129,38 C 128.2,35.7 128.7,36.7 127,37 C 125.3,37.3 120.8,39.0 119,40 Z M 125,47 C 126.7,47.0 128.7,49.3 130,51 C 131.3,52.7 132.5,55.7 133,57 C 133.5,58.3 132.7,58.3 133,59 C 133.3,59.7 134.7,59.7 135,61 C 135.3,62.3 135.7,65.3 135,67 C 134.3,68.7 132.0,70.2 131,71 C 130.0,71.8 130.0,72.3 129,72 C 128.0,71.7 125.8,69.5 125,69 C 124.2,68.5 124.8,69.7 124,69 C 123.2,68.3 120.7,66.2 120,65 C 119.3,63.8 119.7,63.0 120,62 C 120.3,61.0 122.0,60.0 122,59 C 122.0,58.0 120.3,57.3 120,56 C 119.7,54.7 119.2,52.5 120,51 C 120.8,49.5 123.3,47.0 125,47 Z M 150,34 C 148.7,34.2 147.7,35.8 147,37 C 146.3,38.2 145.7,39.2 146,41 C 146.3,42.8 148.7,45.5 149,48 C 149.3,50.5 147.5,54.0 148,56 C 148.5,58.0 151.2,58.2 152,60 C 152.8,61.8 152.2,65.0 153,67 C 153.8,69.0 156.3,70.2 157,72 C 157.7,73.8 156.8,77.8 157,78 C 157.2,78.2 157.0,74.5 158,73 C 159.0,71.5 161.2,69.0 163,69 C 164.8,69.0 168.5,74.0 169,73 C 169.5,72.0 165.7,65.3 166,63 C 166.3,60.7 170.3,59.8 171,59 C 171.7,58.2 170.0,58.8 170,58 C 170.0,57.2 171.0,56.7 171,54 C 171.0,51.3 170.7,44.5 170,42 C 169.3,39.5 167.5,40.0 167,39 C 166.5,38.0 167.3,36.7 167,36 C 166.7,35.3 167.0,35.0 165,35 C 163.0,35.0 157.5,36.2 155,36 C 152.5,35.8 151.3,33.8 150,34 Z M 161,41 C 161.5,41.0 162.0,41.2 163,42 C 164.0,42.8 166.3,44.8 167,46 C 167.7,47.2 166.8,48.3 167,49 C 167.2,49.7 167.8,49.0 168,50 C 168.2,51.0 168.3,53.8 168,55 C 167.7,56.2 166.3,55.5 166,57 C 165.7,58.5 166.8,62.2 166,64 C 165.2,65.8 162.7,68.0 161,68 C 159.3,68.0 156.8,65.5 156,64 C 155.2,62.5 156.5,60.5 156,59 C 155.5,57.5 153.5,56.0 153,55 C 152.5,54.0 153.2,53.5 153,53 C 152.8,52.5 152.2,53.0 152,52 C 151.8,51.0 151.3,48.5 152,47 C 152.7,45.5 154.7,43.8 156,43 C 157.3,42.2 159.2,42.3 160,42 C 160.8,41.7 160.5,41.0 161,41 Z M 139,142 C 139.0,142.3 139.3,142.8 140,143 C 140.7,143.2 142.3,142.8 143,143 C 143.7,143.2 143.5,143.8 144,144 C 144.5,144.2 145.5,143.8 146,144 C 146.5,144.2 146.3,144.8 147,145 C 147.7,145.2 148.7,145.8 150,145 C 151.3,144.2 154.2,141.0 155,140 C 155.8,139.0 155.3,138.8 155,139 C 154.7,139.2 153.5,140.7 153,141 C 152.5,141.3 152.7,140.7 152,141 C 151.3,141.3 149.7,142.8 149,143 C 148.3,143.2 148.5,142.2 148,142 C 147.5,141.8 146.5,142.2 146,142 C 145.5,141.8 145.3,141.2 145,141 C 144.7,140.8 144.8,141.7 144,141 C 143.2,140.3 140.7,137.8 140,137 C 139.3,136.2 140.0,135.3 140,136 C 140.0,136.7 140.2,140.0 140,141 C 139.8,142.0 139.0,141.7 139,142 Z M 121,101 C 119.0,98.5 112.7,100.2 111,102 C 109.3,103.8 112.2,109.3 111,112 C 109.8,114.7 106.8,118.7 104,118 C 101.2,117.3 95.7,110.7 94,108 C 92.3,105.3 95.7,102.5 94,102 C 92.3,101.5 85.2,102.5 84,105 C 82.8,107.5 86.8,113.5 87,117 C 87.2,120.5 84.2,121.7 85,126 C 85.8,130.3 91.0,143.8 92,143 C 93.0,142.2 90.0,125.2 91,121 C 92.0,116.8 96.0,117.7 98,118 C 100.0,118.3 101.7,120.3 103,123 C 104.3,125.7 105.7,133.7 106,134 C 106.3,134.3 104.0,127.8 105,125 C 106.0,122.2 109.7,117.0 112,117 C 114.3,117.0 118.2,122.3 119,125 C 119.8,127.7 116.7,129.0 117,133 C 117.3,137.0 120.5,150.7 121,149 C 121.5,147.3 119.7,128.3 120,123 C 120.3,117.7 122.8,120.7 123,117 C 123.2,113.3 123.0,103.5 121,101 Z M 149,95 C 147.7,94.3 145.0,97.3 142,98 C 139.0,98.7 132.3,97.7 131,99 C 129.7,100.3 133.5,104.2 134,106 C 134.5,107.8 134.3,108.8 134,110 C 133.7,111.2 131.7,111.3 132,113 C 132.3,114.7 135.3,118.2 136,120 C 136.7,121.8 135.7,123.0 136,124 C 136.3,125.0 137.5,124.5 138,126 C 138.5,127.5 138.8,132.3 139,133 C 139.2,133.7 138.0,131.3 139,130 C 140.0,128.7 143.3,125.7 145,125 C 146.7,124.3 148.3,126.3 149,126 C 149.7,125.7 150.0,123.2 149,123 C 148.0,122.8 144.3,124.8 143,125 C 141.7,125.2 142.2,125.2 141,124 C 139.8,122.8 136.8,120.0 136,118 C 135.2,116.0 135.2,113.8 136,112 C 136.8,110.2 138.8,108.2 141,107 C 143.2,105.8 147.5,105.8 149,105 C 150.5,104.2 150.0,103.7 150,102 C 150.0,100.3 150.3,95.7 149,95 Z";
                          const pulseScale = (previewTick % 2 === 0) ? 1.04 : 1.0;
                          return (
                            <div className="relative w-full h-full flex items-center justify-center overflow-visible">
                              <svg
                                viewBox="40 0 185 165"
                                className="w-full h-full max-w-[145px] max-h-[92px] overflow-visible transition-transform duration-300 select-none pointer-events-none"
                                style={{ transform: `scale(${pulseScale})` }}
                              >
                                <defs>
                                  <filter id="slime-thumb-glow" x="-20%" y="-20%" width="140%" height="140%">
                                    <feGaussianBlur in="SourceGraphic" stdDeviation="0.8" result="blur" />
                                    <feComposite in="SourceGraphic" in2="blur" operator="over" />
                                  </filter>
                                </defs>
                                {/* 1. 3D Hard Slate Shadow */}
                                <path
                                  d={allOuter}
                                  fillRule="evenodd"
                                  transform="translate(3.2, 4.4)"
                                  fill="#413C56"
                                  stroke="#413C56"
                                  strokeWidth="5.2"
                                  strokeLinejoin="round"
                                  strokeLinecap="round"
                                />
                                {/* 2. Crisp Black Outline */}
                                <path
                                  d={allOuter}
                                  fillRule="evenodd"
                                  fill="#000000"
                                  stroke="#000000"
                                  strokeWidth="4.0"
                                  strokeLinejoin="round"
                                  strokeLinecap="round"
                                />
                                {/* 3. Vibrant Orange Rim Body */}
                                <path
                                  d={allOuter}
                                  fillRule="evenodd"
                                  fill="#FB740C"
                                  stroke="#FB740C"
                                  strokeWidth="0.8"
                                  strokeLinejoin="round"
                                />
                                {/* 4. Electric Glowing Yellow Core */}
                                <path
                                  d={allCore}
                                  fillRule="evenodd"
                                  fill="#FFD304"
                                  stroke="#FFD304"
                                  strokeWidth="1.0"
                                  strokeLinejoin="round"
                                  filter="url(#slime-thumb-glow)"
                                />
                              </svg>
                            </div>
                          );
                        })()}

                        {opt.id === 'neon_scribble' && (() => {
                          const activeWordIdx = curWordIdx % 4;
                          const pulseScale = (previewTick % 2 === 0) ? 1.04 : 1.0;
                          return (
                            <div className="relative w-full h-full flex flex-col items-center justify-center gap-0.5 overflow-visible select-none">
                              {/* Line 1: So to */}
                              <div className="flex items-center gap-1.5 leading-none">
                                <span
                                  style={{
                                    fontFamily: "'Outfit', sans-serif",
                                    fontWeight: 800,
                                    fontSize: activeWordIdx === 0 ? '16px' : '14px',
                                    color: activeWordIdx === 0 ? '#00F5D4' : '#FFFFFF',
                                    textShadow: activeWordIdx === 0
                                      ? '0 0 8px #00F5D4, 0 2px 4px #000'
                                      : '0 2px 4px rgba(0,0,0,0.9)',
                                    transition: 'all 0.2s ease',
                                  }}
                                >
                                  So
                                </span>
                                <span
                                  style={{
                                    fontFamily: "'Outfit', sans-serif",
                                    fontWeight: 800,
                                    fontSize: activeWordIdx === 1 ? '16px' : '14px',
                                    color: activeWordIdx === 1 ? '#00F5D4' : '#FFFFFF',
                                    textShadow: activeWordIdx === 1
                                      ? '0 0 8px #00F5D4, 0 2px 4px #000'
                                      : '0 2px 4px rgba(0,0,0,0.9)',
                                    transition: 'all 0.2s ease',
                                  }}
                                >
                                  to
                                </span>
                              </div>

                              {/* Line 2: shift that */}
                              <div className="flex items-center justify-center gap-2 leading-none mt-1">
                                {/* Keyword: shift with Caveat font and cyan neon S-ribbon scribble */}
                                <div className="relative inline-flex items-center justify-center">
                                  {/* Cyan Neon S-Ribbon Scribble SVG */}
                                  <svg
                                    viewBox="0 0 85 36"
                                    className="absolute -inset-x-2.5 -inset-y-1.5 w-[calc(100%+20px)] h-[calc(100%+12px)] pointer-events-none overflow-visible"
                                    style={{
                                      filter: activeWordIdx === 2
                                        ? 'drop-shadow(0 0 6px #00F5D4) drop-shadow(0 0 14px rgba(0,245,212,0.9))'
                                        : 'drop-shadow(0 0 3px #00F5D4) drop-shadow(0 0 8px rgba(0,245,212,0.6))',
                                      transform: `scale(${pulseScale}) rotate(-2deg)`,
                                      transition: 'transform 0.25s ease',
                                    }}
                                  >
                                    <path
                                      d="M 5 26 C 14 33, 26 30, 34 20 C 42 10, 54 8, 65 15 C 74 21, 80 18, 82 11 C 74 20, 62 25, 52 19 C 42 13, 32 18, 24 26 C 16 32, 9 31, 5 26 Z"
                                      fill="#00F5D4"
                                      fillOpacity="0.9"
                                    />
                                    <path
                                      d="M 8 26 C 16 31, 27 28, 35 19 C 43 10, 53 9, 63 15 C 72 20, 77 17, 80 12"
                                      fill="none"
                                      stroke="#FFFFFF"
                                      strokeWidth="1.2"
                                      strokeLinecap="round"
                                    />
                                  </svg>
                                  <span
                                    style={{
                                      fontFamily: "'Caveat', cursive",
                                      fontWeight: 700,
                                      fontSize: activeWordIdx === 2 ? '24px' : '22px',
                                      color: '#00F5D4',
                                      transform: 'rotate(-4deg)',
                                      textShadow: '0 0 8px #00F5D4, 0 0 18px rgba(0,245,212,0.7), 0 2px 4px #000',
                                      letterSpacing: '0.02em',
                                      position: 'relative',
                                      zIndex: 10,
                                      transition: 'all 0.2s ease',
                                    }}
                                  >
                                    shift
                                  </span>
                                </div>

                                {/* Word: that */}
                                <span
                                  style={{
                                    fontFamily: "'Outfit', sans-serif",
                                    fontWeight: 800,
                                    fontSize: activeWordIdx === 3 ? '16px' : '14px',
                                    color: activeWordIdx === 3 ? '#00F5D4' : '#FFFFFF',
                                    textShadow: activeWordIdx === 3
                                      ? '0 0 8px #00F5D4, 0 2px 4px #000'
                                      : '0 2px 4px rgba(0,0,0,0.9)',
                                    transition: 'all 0.2s ease',
                                  }}
                                >
                                  that
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                      </div>
                    </div>

                    {/* Preset Title & Category Label */}
                    <div className="mt-2.5 px-1 flex items-center justify-between w-full">
                      <div className="truncate">
                        <span className={`text-xs font-bold block truncate transition-colors ${
                          isSelected ? 'text-[#0284c7]' : 'text-[#0f172a]'
                        }`}>
                          {opt.title}
                        </span>
                        <span className="text-[10px] text-[#475569] block truncate font-medium">
                          {opt.category}
                        </span>
                      </div>
                      {isSelected && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[#0284c7] flex-shrink-0 animate-pulse" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>


            {/* Terms Confirmation Checkbox */}
            <div className="bg-[#0f172a]/[0.02] border border-[#0f172a]/[0.08] rounded-xl p-3.5 mb-4">
              <label className="flex items-start gap-2.5 text-xs text-[#475569] leading-relaxed cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded border-[#0f172a]/[0.15] text-[#0284c7] focus:ring-[#0284c7] cursor-pointer"
                />
                <span>
                  I confirm I own this content or have the rights to process it. I am responsible for any content I submit. See our <a href="/terms" className="text-[#0284c7] underline underline-offset-2 hover:text-[#0369a1]">Terms &amp; Privacy</a>.
                </span>
              </label>
            </div>


          </div>
        </div>

        {/* Right Column: Sticky Quota Calculation Card */}
        <div className="lg:sticky lg:top-24">
          <div className="bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] rounded-2xl p-5 sm:p-6 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#0369a1]">
                {billingEnabled && me ? 'Quota Calculation' : 'Engine Execution'}
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-[#0284c7]/10 text-[#0284c7]">
                {billingEnabled && me ? (plan?.toUpperCase() || 'CLOUD') : 'LOCAL ENGINE'}
              </span>
            </div>

            <h3 className="text-base font-bold text-[#020617] m-0 mb-1">
              {billingEnabled && me ? 'Estimated Summary' : 'Processing Profile'}
            </h3>
            <p className="text-[11px] text-[#64748b] leading-relaxed m-0 mb-4">
              {billingEnabled && me
                ? 'Formula: ceil(duration / 60). Quota is held via atomic reserve.'
                : 'Direct local FFmpeg pipeline with MediaPipe / YOLO face tracking.'}
            </p>

            <table className="w-full text-xs border-collapse mb-4">
              <tbody>
                <tr className="border-b border-[#0f172a]/[0.08]">
                  <td className="py-2.5 text-[#64748b]">Source Input</td>
                  <td className="py-2.5 text-right font-mono font-semibold text-[#0f172a] truncate max-w-[140px]">
                    {sourceTab === 'file' ? (file ? file.name : 'No file selected') : (url ? 'URL Video Stream' : 'No URL provided')}
                  </td>
                </tr>
                <tr className="border-b border-[#0f172a]/[0.08]">
                  <td className="py-2.5 text-[#64748b]">Target Aspect Ratio</td>
                  <td className="py-2.5 text-right font-mono font-semibold text-[#0f172a]">{outputFormat}</td>
                </tr>
                <tr className="border-b border-[#0f172a]/[0.08]">
                  <td className="py-2.5 text-[#64748b]">Framing Strategy</td>
                  <td className="py-2.5 text-right font-mono font-semibold text-[#0f172a]">
                    {layout === 'split' ? 'Split-Screen' : 'Active Speaker'}
                    {isSidePunchOn ? ' + Side Punch' : ''}
                  </td>
                </tr>
                {billingEnabled && me ? (
                  <>
                    <tr className="border-b border-[#0f172a]/[0.08]">
                      <td className="py-2.5 text-[#64748b]">Current Balance</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-[#0f172a]">
                        {me.minutes?.remaining != null ? `${me.minutes.remaining} Mins` : 'Not available'}
                      </td>
                    </tr>
                    <tr>
                      <td className="pt-3 font-bold text-[#020617]">Metering Rule</td>
                      <td className="pt-3 text-right font-mono font-extrabold text-sm text-[#0369a1]">Atomic Reserve</td>
                    </tr>
                  </>
                ) : (
                  <>
                    <tr className="border-b border-[#0f172a]/[0.08]">
                      <td className="py-2.5 text-[#64748b]">Quota Limit</td>
                      <td className="py-2.5 text-right font-mono font-bold text-emerald-600">{billingEnabled ? 'Sign in to view quota' : 'Server configuration'}</td>
                    </tr>
                    <tr>
                      <td className="pt-3 font-bold text-[#020617]">Execution Host</td>
                      <td className="pt-3 text-right font-mono font-extrabold text-xs text-[#0369a1]">{billingEnabled ? 'Cloud' : 'Self-hosted'}</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>

            {/* Quota Alert */}
            <div className="bg-[#0284c7]/[0.06] border border-[#0284c7]/20 rounded-xl p-3.5 mb-5 text-[11px] text-[#0369a1] leading-relaxed">
              <div className="flex items-center gap-1.5 font-bold mb-1">
                <Check size={14} className="text-[#0284c7]" />
                <span>{billingEnabled ? (isManaged ? 'Active plan access' : 'Account access checked on start') : 'Using server configuration'}</span>
              </div>
              <p className="m-0 text-[#0369a1]/85">
                {billingEnabled && me
                  ? 'Required minutes are calculated from source video and verified at extraction start.'
                  : 'Model and renderer availability are verified at extraction start.'}
              </p>
            </div>

            {/* Auto-save Preferences Toggle & Reset */}
            <div className="bg-slate-50 border border-[#0f172a]/[0.08] rounded-xl p-3 mb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoSaveEnabled}
                  onClick={() => {
                    const next = !autoSaveEnabled;
                    setAutoSaveEnabled(next);
                    showToast(next ? 'Auto-save enabled: URL & preferences saved.' : 'Auto-save disabled.');
                  }}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    autoSaveEnabled ? 'bg-[#0284c7]' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                      autoSaveEnabled ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
                <div className="min-w-0">
                  <span className="block text-xs font-semibold text-[#0f172a] leading-tight">
                    Remember Preferences
                  </span>
                  <span className="block text-[10px] text-[#64748b] leading-tight">
                    {autoSaveEnabled ? 'Auto-save draft active' : 'Draft not saved'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleResetDraft}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748b] hover:text-rose-600 transition-colors shrink-0 cursor-pointer"
                title="Kembalikan semua pilihan ke pengaturan awal"
              >
                <RotateCcw size={11} />
                <span>Reset Default</span>
              </button>
            </div>

            {/* Action Buttons */}
            <button
              type="button"
              disabled={isProcessing}
              onClick={handleSubmit}
              className="w-full py-3.5 px-4 bg-[#0284c7] hover:bg-[#0369a1] active:scale-[0.98] disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-[0_6px_20px_rgba(2,132,199,0.25)] transition-all flex items-center justify-center gap-2 mb-2.5 cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>Extracting Clips...</span>
                </>
              ) : (
                <>
                  <span>Start Automatic Clip Extraction</span>
                  <ArrowRight size={15} />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                try {
                  const draft = {
                    sourceTab,
                    url,
                    outputFormat,
                    layout,
                    isSidePunchOn,
                    captionPreset,
                    autoHook,
                    autoHookStyle,
                    motionGraphics,
                    clipCount,
                    customClipCount,
                    clipLang,
                    clipLength,
                    clipTone,
                    topicFocus,
                    activeHypitBlueprint,
                    updatedAt: Date.now()
                  };
                  localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(draft));
                  showToast('Draft settings saved successfully!');
                } catch (_) {
                  showToast('Failed to save draft.');
                }
                setTimeout(() => onBack && onBack(), 700);
              }}
              className="w-full py-2.5 px-4 bg-white border border-[#0f172a]/[0.08] hover:border-[#0284c7]/40 text-[#64748b] hover:text-[#0f172a] font-semibold text-xs rounded-xl transition-colors cursor-pointer"
            >
              Save as Draft
            </button>
          </div>
        </div>
      </div>

      {/* Floating Notification Toast */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#0284c7] text-white text-xs font-semibold px-4 py-2.5 rounded-lg shadow-[0_8px_30px_rgba(2,132,199,0.35)] animate-fade">
          {toast}
        </div>
      )}

      {/* Hypit SVML AI Video Clone Modal */}
      <HypitCloneModal
        isOpen={isHypitOpen}
        onClose={() => setIsHypitOpen(false)}
        onApplyToStudio={(data) => {
          const parsedWithoutCaption = data.parsed ? { ...data.parsed, caption: undefined } : null;
          setActiveHypitBlueprint(parsedWithoutCaption);
          const bpTitle = data.parsed?.meta?.title || 'SVML Blueprint';
          if (bpTitle) {
            setTopicFocus(bpTitle);
          }
          // 1. Synchronize Target Duration
          const dur = Number(data.parsed?.meta?.duration) || 30;
          if (dur <= 30) {
            setClipLength('15-30');
          } else if (dur <= 60) {
            setClipLength('30-60');
          } else {
            setClipLength('60-90');
          }
          // 2. Set Curation Focus to Hook & ensure Auto Hook headline
          setClipTone('hook');
          setAutoHook(true);
          if (bpTitle.toLowerCase().includes('rank') || bpTitle.toLowerCase().includes('top')) {
            setAutoHookStyle('yellow');
          } else if (bpTitle.toLowerCase().includes('problem') || bpTitle.toLowerCase().includes('solution')) {
            setAutoHookStyle('classic');
          } else {
            setAutoHookStyle('outline_yellow');
          }
          showToast(`Hypit blueprint '${bpTitle}' applied! Structure & duration synchronized.`);
        }}
      />
    </div>
  );
}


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
  const isKineticOn = captionPreset === 'kinetic' || captionPreset === 'multi_style';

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
                      Guided by SVML: {activeHypitBlueprint.script?.length || 0} dialogue lines, {activeHypitBlueprint.media?.length || 0} anchored media, {activeHypitBlueprint.caption?.preset || 'dynamic'} captions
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
                      if (next && captionPreset !== 'kinetic' && captionPreset !== 'multi_style') {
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
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
              {[
                {
                  id: 'multi_style',
                  title: 'Multi-Style Dynamic'
                },
                {
                  id: 'kinetic',
                  title: 'Dynamic Captions'
                },
                {
                  id: 'minimalist',
                  title: 'Nordic Minimalist'
                },
                {
                  id: 'impact',
                  title: 'Glow Cyan Wave'
                },
                {
                  id: 'cinematic_split',
                  title: 'Cinematic Split'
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
                          ['Start', 'With', '20', 'Minutes', 'Daily'].map((w, idx) => {
                            const isActive = idx === curWordIdx;
                            if (isActive) {
                              return (
                                <span
                                  key={idx}
                                  className="ass-stroke-slate-2 text-white font-bold border-b border-[#38BDF8] pb-0.5 text-xs sm:text-[13px] tracking-wide inline-block"
                                >
                                  {w}
                                </span>
                              );
                            }
                            return (
                              <span
                                key={idx}
                                className="ass-stroke-slate-2 text-white/50 text-xs sm:text-[13px] tracking-wide inline-block"
                              >
                                {w}
                              </span>
                            );
                          })
                        )}

                        {opt.id === 'impact' && (
                          ['START', 'WITH', '20', 'MINUTES', 'DAILY'].map((w, idx) => {
                            const isActive = idx === curWordIdx;
                            if (isActive) {
                              return (
                                <span
                                  key={idx}
                                  className="ass-stroke-cyan-5 font-impact text-[#06B6D4] text-xs sm:text-[13px] tracking-wider scale-110 inline-block"
                                >
                                  {w}
                                </span>
                              );
                            }
                            return (
                              <span
                                key={idx}
                                className="ass-stroke-cyan-5 font-impact text-[#E0F2FE]/70 text-xs sm:text-[13px] tracking-wider inline-block"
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

                      </div>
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
                        {me.minutes?.remaining != null ? `${me.minutes.remaining} Mins` : 'Belum tersedia'}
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
                      <td className="py-2.5 text-right font-mono font-bold text-emerald-600">{billingEnabled ? 'Masuk untuk melihat kuota' : 'Sesuai konfigurasi server'}</td>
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
                <span>{billingEnabled ? (isManaged ? 'Akses paket aktif' : 'Akses akun diperiksa saat mulai') : 'Menggunakan konfigurasi server'}</span>
              </div>
              <p className="m-0 text-[#0369a1]/85">
                {billingEnabled && me
                  ? 'Kebutuhan menit dihitung dari video sumber dan diverifikasi saat ekstraksi dimulai.'
                  : 'Ketersediaan model dan renderer diperiksa saat ekstraksi dimulai.'}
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
          setActiveHypitBlueprint(data.parsed);
          const bpTitle = data.parsed?.meta?.title || 'SVML Blueprint';
          if (bpTitle) {
            setTopicFocus(bpTitle);
          }
          // 1. Synchronize Caption Preset from Blueprint
          const capPreset = (data.parsed?.caption?.preset || '').toLowerCase();
          if (capPreset.includes('glow') || capPreset.includes('impact') || capPreset.includes('cyan')) {
            handleCaptionPresetChange('impact');
          } else if (capPreset.includes('minimalist') || capPreset.includes('clean') || capPreset.includes('nordic')) {
            handleCaptionPresetChange('minimalist');
          } else {
            handleCaptionPresetChange('kinetic');
          }
          // 2. Synchronize Target Duration
          const dur = Number(data.parsed?.meta?.duration) || 30;
          if (dur <= 30) {
            setClipLength('15-30');
          } else if (dur <= 60) {
            setClipLength('30-60');
          } else {
            setClipLength('60-90');
          }
          // 3. Set Curation Focus to Hook & ensure Auto Hook headline
          setClipTone('hook');
          setAutoHook(true);
          if (bpTitle.toLowerCase().includes('rank') || bpTitle.toLowerCase().includes('top')) {
            setAutoHookStyle('yellow');
          } else if (bpTitle.toLowerCase().includes('problem') || bpTitle.toLowerCase().includes('solution')) {
            setAutoHookStyle('classic');
          } else {
            setAutoHookStyle('outline_yellow');
          }
          showToast(`Hypit blueprint '${bpTitle}' applied! Captions & duration synchronized.`);
        }}
      />
    </div>
  );
}


import React, { useEffect, useMemo, useRef, useState } from 'react';

import { Scissors, Download, Calendar, Film, Loader2, RefreshCw, Square, Play, Pause, ChevronLeft, ChevronRight, Scan, Check } from 'lucide-react';
import { apiJson } from '../lib/api';
import { activeTrackingFaces, stableTrackingSample, updateTrackingLock } from '../lib/tracking';
import { getApiUrl } from '../config';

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

const clipTitle = (clip, index) => clip.video_title_for_youtube_short || clip.title || `Klip ${index + 1}`;

const isProgressSpam = (text) => {
  if (!text || typeof text !== 'string') return true;
  return /\d+%\s*\||it\/s|s\/it|[▏▎▍▌▋▊▉█]/.test(text)
    || /analyzing scenes/i.test(text)
    || /torch\.from_numpy|userwarning|ascontiguousarray|tensor\s*=|non-writable tensor/i.test(text);
};

const cleanStageMessage = (rawLogs = [], stageIndex = 0, status = 'idle') => {
  const reversed = [...rawLogs].reverse();
  if (status === 'error') {
    const errorLog = reversed.find(l => /❌|error|failed|exception/i.test(l) && !isProgressSpam(l));
    return errorLog || 'Proses tidak selesai. Periksa log atau mulai video baru.';
  }

  const lastRaw = String(reversed[0] || '').trim();
  if (/analyzing scenes/i.test(lastRaw)) {
    return 'Menganalisis adegan & transisi video...';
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
    'Menyiapkan media dan ekstraksi audio...',
    'Mentranskripsikan audio percakapan...',
    'Menganalisis visual & mencari momen terbaik...',
    'Merender dan memotong klip video...',
  ];
  return stageFallbacks[stageIndex] || 'Memproses video...';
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
  const [view, setView] = useState(rankedClips.length ? 'clip' : 'source');
  const [sourceUrl, setSourceUrl] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState(() => {
    if (media?.thumbnail) return media.thumbnail;
    const ytId = getYouTubeVideoId(media?.payload) || getYouTubeVideoId(media?.url) || getYouTubeVideoId(media?.sourceName);
    if (ytId) return `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
    return '';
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

  const sourceRef = useRef(null);
  const trackingLockRef = useRef({ tracking: null, misses: 0 });

  const rootRef = useRef(null);

  const selected = rankedClips.find(c => c.index === selectedIndex) || rankedClips[0];
  const busy = status === 'processing';
  const sourceName = media?.payload?.name || media?.sourceName || (media?.type === 'url' ? media.payload : '') || 'Video sumber';

  const settings = [

    ['Rasio output', media?.outputFormat], ['Layout', media?.layout],

    ['Subtitle', media?.captionPreset], ['Bahasa', media?.clipLang], ['Durasi target', media?.clipLength],

  ].filter(([, value]) => value);

  const [progressVisible, setProgressVisible] = useState(() => status === 'processing');

  const prevStatusRef = useRef(status);

  useEffect(() => {
    let timer = null;
    if (status === 'processing') {
      setProgressVisible(true);
    } else if (status === 'error') {
      setProgressVisible(true);
    } else if (status === 'complete') {
      if (prevStatusRef.current === 'processing') {

        setProgressVisible(true);

        timer = setTimeout(() => {

          setProgressVisible(false);

        }, 5000);

      } else {

        setProgressVisible(false);

      }

    }

    prevStatusRef.current = status;

    return () => {

      if (timer) clearTimeout(timer);

    };

  }, [status]);

  const stageData = useMemo(() => {
    const stageDefs = [

      { id: 'setup', label: 'Menyiapkan', idle: '0%' },
      { id: 'transcribe', label: 'Transkripsi', idle: '0%' },
      { id: 'analyze', label: 'Mencari momen', idle: '0%' },
      { id: 'render', label: 'Membuat klip', idle: '0%' },
      { id: 'done', label: 'Selesai', idle: '0%' },
    ];

    if (status === 'complete') {
      return {
        stageIndex: 4,
        progress: 1.0,
        title: 'Proses selesai',
        message: `${rankedClips.length} klip siap ditinjau dan diedit`,
        stages: stageDefs.map((s) => ({
          ...s,
          state: 'done',
          meta: '100%',
        })),

      };

    }

    const allLogs = logs.join(' ').toLowerCase();

    const transcriptionPercent = logs.reduce((latest, log) => {

      const match = String(log).match(/transcrib[^%]*?(\d{1,3})%/i);

      return match ? Math.min(100, Number(match[1])) : latest;

    }, 0);

    const readyFromLogs = new Set(

      logs.flatMap(log => [...String(log).matchAll(/clip\s+(\d+)\s+ready/gi)].map(match => match[1])),

    ).size;

    const readyCount = Math.max(rankedClips.length, readyFromLogs);

    let currentStage = 0;

    let progress = 0.12;

    let title = 'Menyiapkan video';

    let activeMeta = 'Antrean aktif';

    if (readyCount > 0 || /processing clip|creating clip|render_clip|membuat klip|cutting/.test(allLogs)) {

      currentStage = 3;

      progress = Math.min(0.96, 0.78 + (readyCount * 0.05));

      title = 'Membuat klip';

      activeMeta = readyCount > 0 ? `${readyCount} siap` : 'Render aktif';

    } else if (transcriptionPercent >= 100 || ((allLogs.includes('found') && allLogs.includes('clips')) || allLogs.includes('gemini') || allLogs.includes('mencari momen') || allLogs.includes('shortlisted') || allLogs.includes('pass 2') || allLogs.includes('vision'))) {

      currentStage = 2;

      progress = 0.65;

      title = 'Mencari momen terbaik';

      activeMeta = 'Analisis aktif';

    } else if (allLogs.includes('transcrib') || allLogs.includes('whisper') || allLogs.includes('audio') || allLogs.includes('speech')) {

      currentStage = 1;

      progress = transcriptionPercent > 0 ? 0.25 + (transcriptionPercent / 100 * 0.25) : 0.3;

      title = 'Transkripsi audio';

      activeMeta = transcriptionPercent > 0 ? `${transcriptionPercent}%` : 'Transkripsi';

    }

    activeMeta = `${Math.round(progress * 100)}%`;
    const message = cleanStageMessage(logs, currentStage, status);

    const stages = stageDefs.map((s, idx) => {

      let state = 'pending';

      let stageMeta = s.idle;

      if (idx < currentStage) {

        state = 'done';

        stageMeta = '100%';

      } else if (idx === currentStage) {

        state = status === 'error' ? 'error' : 'current';

        stageMeta = status === 'error' ? 'Terhenti' : activeMeta;

      }

      return { ...s, state, meta: stageMeta };

    });

    return {

      stageIndex: currentStage,

      progress,

      title: status === 'error' ? 'Proses terhenti' : title,

      message,
      stages,

    };

  }, [status, logs, rankedClips.length]);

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

  useEffect(() => {

    setSourceUrl('');

    setSourceError('');

    if (noSource) return;

    if (media?.type === 'file' && media.payload instanceof Blob) {

      const url = URL.createObjectURL(media.payload);

      setSourceUrl(url);

      return () => URL.revokeObjectURL(url);

    }

    if (!jobId) return;

    const controller = new AbortController();

    apiJson(`/api/source-url/${encodeURIComponent(jobId)}`, { signal: controller.signal })

      .then(data => {

        if (!data.url) throw new Error('Video sumber belum tersedia.');

        if (!controller.signal.aborted) setSourceUrl(getApiUrl(data.url));

      })

      .catch(error => {

        if (!controller.signal.aborted) setSourceError(error.message || 'Video sumber tidak dapat dimuat.');

      });

    return () => controller.abort();

  }, [jobId, media, noSource, retrySource, status]);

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

    if (!thumbnailUrl && sourceUrl) {

      let cancelled = false;

      const video = document.createElement('video');

      video.crossOrigin = 'anonymous';

      video.preload = 'metadata';

      video.src = sourceUrl;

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

  }, [media, sourceUrl, thumbnailUrl]);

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

    catch (error) { setActionError(error.message || 'Pembatalan gagal. Coba lagi.'); }

    finally { setCancelling(false); }

  };

  return (

    <section className="studio-pro" ref={rootRef} aria-label="Studio Clip Pro">

      <header className="studio-header">

        <div className="studio-heading"><Scissors size={22} /><div><h1>Studio Clip<span>.</span></h1><p>{workspaceName}</p></div></div>

        <div className="studio-actions">

          {busy ? (
            <button className="studio-button" onClick={cancel} disabled={!jobId || cancelling}>
              <Square size={14} />{cancelling ? 'Menghentikan…' : 'Hentikan'}
            </button>
          ) : (
            <>
              {status === 'error' && onRetry && (
                <button
                  type="button"
                  className="studio-button !bg-[#0284c7] hover:!bg-[#0369a1] text-white font-bold"
                  onClick={onRetry}
                >
                  <RefreshCw size={14} />
                  <span>Coba Lagi (Retry)</span>
                </button>
              )}
              <button className="studio-button" onClick={onReset}>
                <RefreshCw size={14} />
                <span>{status === 'error' ? 'Ubah Pengaturan' : 'Video baru'}</span>
              </button>
            </>
          )}

          {rankedClips.length > 1 && !busy && <button className="studio-button" onClick={onSchedule}><Calendar size={14} />Jadwalkan</button>}

          <button className="studio-button studio-primary" onClick={onDownloadAll} disabled={!jobId || !rankedClips.length || busy || downloadingAll}>

            {downloadingAll ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{downloadingAll ? 'Mengunduh…' : 'Ekspor semua'}

          </button>

        </div>

      </header>

      <div className={`studio-layout ${resultsCollapsed ? 'has-collapsed-results' : ''}`}>

        <aside className="studio-source">

          <div className="studio-section-title"><h2>Media sumber</h2><Film size={16} /></div>

          <div

            className={`studio-source-cover ${thumbnailUrl ? 'has-thumbnail' : ''}`}

            onClick={() => switchView('source')}

            title="Klik untuk meninjau video sumber"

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

          {noSource && <p className="studio-muted">Sumber tidak tersimpan pada proyek ini. Klip yang tersedia tetap dapat ditinjau.</p>}

          <div className="studio-divider" />

          <h2>Pengaturan klip</h2>

          {settings.length ? <dl className="studio-settings">{settings.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>

            : <p className="studio-muted">Pilih klip untuk mengatur potongan, subtitle, dan framing melalui alat editor.</p>}

          <div className="studio-divider" />

          <h2>Akses workspace</h2>

          <p className="studio-muted">{billingEnabled ? (plan || 'Akun cloud') : 'Self-hosted'}</p>

          {billingEnabled && Number.isFinite(minutes?.remaining) && <p className="studio-mono">{minutes.remaining.toLocaleString()} menit tersisa</p>}

          {jobId && <p className="studio-job studio-mono" title={jobId}>Job: {jobId}</p>}

          <details className="studio-logs"><summary>Log proses ({logs.length})</summary><div>{logs.length ? logs.map((log, i) => <p key={i}>{log}</p>) : <p>Belum ada log untuk sesi ini.</p>}</div></details>

        </aside>

        <div className="studio-main">

          {/* Command Pro progress — tampil saat proses bekerja, lalu bertahan 5 detik setelah selesai. */}
          {progressVisible && (
            <article className={`studio-progress-pro ${status === 'error' ? 'is-error' : ''}`} role="status" aria-live="polite" style={{ '--progress': stageData.progress }}>
              <div className="concept-shell">

                <div className="concept-top">

                  <div>

                    <div className="concept-header-badge">

                      <span className="concept-index">

                        {status === 'complete' ? 'DONE' : status === 'error' ? 'ERR' : busy ? 'LIVE' : `0${Math.max(1, stageData.stageIndex + 1)}`}

                      </span>

                      {busy && (

                        <span className="live-status-pill">

                          <span className="live-light" aria-hidden="true" />

                          <span>MEMPROSES</span>

                        </span>

                      )}

                    </div>

                    {stageData.title && <h2>{stageData.title}</h2>}

                    {stageData.message && <p className="concept-description">{stageData.message}</p>}
                    {status === 'error' && (
                      <div className="flex items-center gap-2.5 mt-3 pt-1 flex-wrap">
                        {onRetry && (
                          <button
                            type="button"
                            onClick={onRetry}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                          >
                            <RefreshCw size={13} />
                            <span>Coba Lagi Sekarang</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onReset}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-all cursor-pointer"
                        >
                          <span>Ubah Pengaturan</span>
                        </button>
                      </div>
                    )}

                  </div>

                  <div className="clip-count">
                    <strong data-count>{Math.round(stageData.progress * 100)}%</strong>
                    <span>{rankedClips.length} klip tersedia</span>
                  </div>
                </div>

                <div className="tracker">

                  <div className="rail" />

                  <div className="rail-fill" />

                  <ol className="stages">

                    {stageData.stages.map((stage, index) => (

                      <li key={stage.id} className={`stage ${stage.state}`} data-stage={index}>

                        <span className="dot">

                          <Check className="dot-check" aria-hidden="true" />

                        </span>

                        <span className="stage-label">{stage.label}</span>

                        <span className="stage-meta">{stage.meta}</span>

                      </li>

                    ))}

                  </ol>

                </div>

              </div>

            </article>

          )}

          {actionError && <p className="studio-error" role="alert">{actionError}</p>}

          <div className="studio-tabs" aria-label="Tampilan preview">

            <button aria-pressed={view === 'source'} onClick={() => switchView('source')}>Sumber</button>

            <button aria-pressed={view === 'clip'} onClick={() => switchView('clip')} disabled={!selected}>Preview klip{selected ? ` ${selected.index + 1}` : ''}</button>

          </div>

          <div hidden={view !== 'source'}>

            <div className="studio-source-player">

              {sourceUrl && !sourceError ? <video ref={sourceRef} src={sourceUrl} controls playsInline preload="metadata" aria-label="Video sumber"

                onLoadedMetadata={e => { const video = e.currentTarget; setMetadata({ duration: Number.isFinite(video.duration) ? video.duration : null, width: video.videoWidth, height: video.videoHeight }); }}

                onTimeUpdate={e => setCurrentTime(e.currentTarget.currentTime)}
                onSeeked={e => updatePlaybackTime(e.currentTarget)}
                onPlay={() => setPlaying(true)}
                onPause={e => { updatePlaybackTime(e.currentTarget); setPlaying(false); }}
                onError={() => setSourceError('Video sumber belum tersedia atau sudah kedaluwarsa. Coba muat ulang.')}
              /> : <div className="studio-empty"><Film size={32} /><h3>{noSource ? 'Sumber tidak tersedia' : 'Preview video sumber'}</h3><p>{sourceError || (busy ? 'Sumber akan tersedia setelah unduhan siap.' : 'Tidak ada video sumber untuk diputar.')}</p>
                {!noSource && jobId && <button className="studio-button" onClick={() => setRetrySource(v => v + 1)}><RefreshCw size={14} />Muat ulang sumber</button>}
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
              <button aria-label="Mundur 5 detik" disabled={!metadata || !!sourceError} onClick={() => seek(currentTime - 5)}><ChevronLeft size={18} /></button>
              <button aria-label={playing ? 'Jeda sumber' : 'Putar sumber'} disabled={!metadata || !!sourceError} onClick={() => { const video = sourceRef.current; if (!video) return; if (video.paused) video.play().catch(() => setActionError('Playback gagal. Gunakan kontrol video untuk mencoba lagi.')); else video.pause(); }}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
              <button aria-label="Maju 5 detik" disabled={!metadata || !!sourceError} onClick={() => seek(currentTime + 5)}><ChevronRight size={18} /></button>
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
            {!resultsCollapsed && <h2>Klip terpilih</h2>}
            <span className="studio-count" title={resultsCollapsed ? `${rankedClips.length} klip terpilih` : undefined}>
              {rankedClips.length}
            </span>
          </div>

 {!resultsCollapsed && <p className="studio-muted">Urut berdasarkan skor potensi</p>}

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
                      {Number.isFinite(clip.predicted_score) && <em> · Skor {clip.predicted_score}/100</em>}
                    </small>
                    <span className="studio-clip-link">Tinjau klip <ChevronRight size={12} /></span>
                  </span>
                )}
              </button>
            ))}
          </div>

          {!rankedClips.length && (
            <div className={`studio-empty ${resultsCollapsed ? 'is-collapsed' : ''}`}>
              <Scissors size={20} />
              {!resultsCollapsed && <p>{busy ? 'Klip muncul satu per satu saat render selesai.' : 'Belum ada hasil. Mulai video baru untuk membuat klip.'}</p>}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}

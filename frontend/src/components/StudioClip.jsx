import React, { useEffect, useRef, useState } from 'react';
import { Scissors, Captions, Crosshair, Type, Languages, Download, Calendar, Film, Loader2, RefreshCw, Square, Play, Pause, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiJson } from '../lib/api';
import { getApiUrl } from '../config';
import './StudioClip.css';

const timecode = (seconds) => Number.isFinite(seconds) && seconds >= 0
  ? `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}` : '—';
const segmentsOf = (clip) => (clip.recipe?.segments?.length ? clip.recipe.segments : [clip])
  .filter(s => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);
const clipTitle = (clip, index) => clip.video_title_for_youtube_short || clip.title || `Klip ${index + 1}`;
const tools = [
  { id: 'cut', label: 'Potong', icon: Scissors },
  { id: 'subtitles', label: 'Subtitle', icon: Captions },
  { id: 'reframe', label: 'Reframe', icon: Crosshair },
  { id: 'hook', label: 'Teks hook', icon: Type },
  { id: 'translate', label: 'Dubbing', icon: Languages },
];

export default function StudioClip({ jobId, status, media, noSource, rankedClips, logs, workspaceName,
  plan, minutes, billingEnabled, onCancel, onReset, onDownloadAll, downloadingAll,
  onSchedule, onEditClip, onReframeClip, renderClip, notice }) {
  const [selectedIndex, setSelectedIndex] = useState(null);
  const [view, setView] = useState(rankedClips.length ? 'clip' : 'source');
  const [toolRequest, setToolRequest] = useState(null);
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceError, setSourceError] = useState('');
  const [retrySource, setRetrySource] = useState(0);
  const [metadata, setMetadata] = useState(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [actionError, setActionError] = useState('');
  const sourceRef = useRef(null);
  const rootRef = useRef(null);
  const selected = rankedClips.find(c => c.index === selectedIndex) || rankedClips[0];
  const busy = status === 'processing';
  const statusLabel = busy ? 'Sedang diproses' : status === 'complete' ? 'Selesai' : 'Proses terhenti';
  const sourceName = media?.payload?.name || media?.sourceName || (media?.type === 'url' ? media.payload : '') || 'Video sumber';
  const ranges = rankedClips.flatMap(({ clip, index }) => segmentsOf(clip).map(s => ({ ...s, index, title: clipTitle(clip, index) })));
  const timelineDuration = metadata?.duration || Math.max(0, ...ranges.map(s => s.end));
  const settings = [
    ['Rasio output', media?.outputFormat], ['Layout', media?.layout],
    ['Subtitle', media?.captionPreset], ['Bahasa', media?.clipLang], ['Durasi target', media?.clipLength],
  ].filter(([, value]) => value);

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

  const pausePlayers = () => rootRef.current?.querySelectorAll('video').forEach(video => video.pause());
  const selectClip = (index) => { pausePlayers(); setSelectedIndex(index); setView('clip'); setToolRequest(null); };
  const switchView = (next) => { pausePlayers(); setView(next); };
  const seek = (seconds) => {
    const video = sourceRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Math.max(0, Math.min(video.duration, seconds));
    setCurrentTime(video.currentTime);
  };
  const openTool = (tool) => {
    if (!selected) return;
    pausePlayers();
    setView('clip');
    if (tool === 'cut') onEditClip(selected.index);
    else if (tool === 'reframe') onReframeClip(selected.index);
    else setToolRequest({ tool, index: selected.index, sequence: (toolRequest?.sequence || 0) + 1 });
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
          {busy ? <button className="studio-button" onClick={cancel} disabled={!jobId || cancelling}><Square size={14} />{cancelling ? 'Menghentikan…' : 'Hentikan'}</button>
            : <button className="studio-button" onClick={onReset}><RefreshCw size={14} />Video baru</button>}
          {rankedClips.length > 1 && !busy && <button className="studio-button" onClick={onSchedule}><Calendar size={14} />Jadwalkan</button>}
          <button className="studio-button studio-primary" onClick={onDownloadAll} disabled={!jobId || !rankedClips.length || busy || downloadingAll}>
            {downloadingAll ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{downloadingAll ? 'Mengunduh…' : 'Ekspor semua'}
          </button>
        </div>
      </header>
      <div className="studio-layout">
        <nav className="studio-rail" aria-label="Alat klip">
          {tools.map(({ id, label, icon: _Icon }) => <button key={id} onClick={() => openTool(id)} disabled={!selected} title={selected ? `${label}: ${clipTitle(selected.clip, selected.index)}` : 'Menunggu klip tersedia'}><_Icon size={20} /><span>{label}</span></button>)}
        </nav>
        <aside className="studio-source">
          <div className="studio-section-title"><h2>Media sumber</h2><Film size={16} /></div>
          <div className="studio-source-symbol"><Film size={32} /><span>{media?.type === 'file' ? 'VIDEO UPLOAD' : media?.type === 'url' ? 'VIDEO URL' : 'PROJECT MEDIA'}</span></div>
          <h3 className="studio-source-name">{sourceName}</h3>
          {metadata && <p className="studio-muted studio-mono">{timecode(metadata.duration)} · {metadata.width} × {metadata.height}</p>}
          {noSource && <p className="studio-muted">Sumber tidak tersimpan pada proyek ini. Klip yang tersedia tetap dapat ditinjau.</p>}
          <div className="studio-divider" />
          <h2>Pengaturan klip</h2>
          {settings.length ? <dl className="studio-settings">{settings.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            : <p className="studio-muted">Pilih klip untuk mengatur potongan, subtitle, dan framing melalui alat editor.</p>}
          <p className="studio-muted">Pengaturan sumber berlaku saat ekstraksi. Gunakan alat di kiri untuk mengedit klip terpilih.</p>
          <div className="studio-divider" />
          <h2>Akses workspace</h2>
          <p className="studio-muted">{billingEnabled ? (plan || 'Akun cloud') : 'Self-hosted'}</p>
          {billingEnabled && Number.isFinite(minutes?.remaining) && <p className="studio-mono">{minutes.remaining.toLocaleString()} menit tersisa</p>}
          {jobId && <p className="studio-job studio-mono" title={jobId}>Job: {jobId}</p>}
          <details className="studio-logs"><summary>Log proses ({logs.length})</summary><div>{logs.length ? logs.map((log, i) => <p key={i}>{log}</p>) : <p>Belum ada log untuk sesi ini.</p>}</div></details>
        </aside>
        <div className="studio-main">
          <div className="studio-section-title"><h2>Ruang editing</h2><span className={`studio-status ${status}`}><i />{statusLabel}</span></div>
          <div className="studio-progress" role="status">
            {busy && <Loader2 size={18} className="animate-spin" />}
            <div><strong>{rankedClips.length ? `${rankedClips.length} klip tersedia` : busy ? 'Menyiapkan klip' : 'Belum ada klip'}</strong><p>{logs.at(-1) || (busy ? 'Menunggu pembaruan proses…' : status === 'error' ? 'Proses tidak selesai. Periksa log atau mulai video baru.' : 'Pilih klip untuk meninjau dan mengedit.')}</p></div>
          </div>
          {actionError && <p className="studio-error" role="alert">{actionError}</p>}
          <div className="studio-tabs" aria-label="Tampilan preview">
            <button aria-pressed={view === 'source'} onClick={() => switchView('source')}>Sumber</button>
            <button aria-pressed={view === 'clip'} onClick={() => switchView('clip')} disabled={!selected}>Preview klip{selected ? ` ${selected.index + 1}` : ''}</button>
          </div>
          <div hidden={view !== 'source'}>
            <div className="studio-source-player">
              {sourceUrl && !sourceError ? <video ref={sourceRef} src={sourceUrl} controls playsInline preload="metadata" aria-label="Video sumber"
                onLoadedMetadata={e => { const video = e.currentTarget; setMetadata({ duration: Number.isFinite(video.duration) ? video.duration : null, width: video.videoWidth, height: video.videoHeight }); }}
                onTimeUpdate={e => setCurrentTime(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
                onError={() => setSourceError('Video sumber belum tersedia atau sudah kedaluwarsa. Coba muat ulang.')}
              /> : <div className="studio-empty"><Film size={32} /><h3>{noSource ? 'Sumber tidak tersedia' : 'Preview video sumber'}</h3><p>{sourceError || (busy ? 'Sumber akan tersedia setelah unduhan siap.' : 'Tidak ada video sumber untuk diputar.')}</p>
                {!noSource && jobId && <button className="studio-button" onClick={() => setRetrySource(v => v + 1)}><RefreshCw size={14} />Muat ulang sumber</button>}
              </div>}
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
            {rankedClips.map(entry => <div key={entry.index} hidden={selected?.index !== entry.index}>{renderClip(entry, toolRequest?.index === entry.index ? toolRequest : null)}</div>)}
          </div>
          <section className="studio-timeline" aria-label="Timeline momen">
            <div className="studio-section-title"><h2>Timeline momen</h2><span>{ranges.length} segmen</span></div>
            {timelineDuration > 0 ? <>
              <div className="studio-ruler">{[0, .25, .5, .75, 1].map(fraction => <span key={fraction}>{timecode(timelineDuration * fraction)}</span>)}</div>
              <div className="studio-tracks">{rankedClips.map(({ index }) => <div className="studio-track" key={index}>{ranges.filter(s => s.index === index).map((segment, n) => <button key={n} aria-label={`Pilih klip ${index + 1}, ${timecode(segment.start)} sampai ${timecode(segment.end)}`} title={segment.title} aria-pressed={selected?.index === index}
                style={{ left: `${segment.start / timelineDuration * 100}%`, width: `${(segment.end - segment.start) / timelineDuration * 100}%` }} onClick={() => selectClip(index)}>{index + 1}</button>)}</div>)}</div>
              <p className="studio-muted">{metadata?.duration ? 'Posisi segmen pada video sumber.' : 'Rentang berdasarkan segmen klip yang tersedia.'} Klik segmen untuk meninjau klip.</p>
            </> : <p className="studio-muted">Timeline muncul setelah momen klip tersedia.</p>}
          </section>
          {notice && <div className="studio-notice">{notice}</div>}
        </div>
        <aside className="studio-results">
          <div className="studio-section-title"><h2>Klip terpilih</h2><span className="studio-count">{rankedClips.length}</span></div>
          <p className="studio-muted">Urut berdasarkan skor potensi</p>
          <div className="studio-clip-list">{rankedClips.map(({ clip, index }) => <button className="studio-clip-item" key={index} aria-pressed={selected?.index === index} onClick={() => selectClip(index)}>
            <span className="studio-clip-number">{String(index + 1).padStart(2, '0')}</span><span><strong>{clipTitle(clip, index)}</strong><small>{timecode(segmentsOf(clip).reduce((sum, s) => sum + s.end - s.start, 0))}{Number.isFinite(clip.predicted_score) && <em> · Skor {clip.predicted_score}/100</em>}</small><span className="studio-clip-link">Tinjau klip <ChevronRight size={12} /></span></span>
          </button>)}</div>
          {!rankedClips.length && <div className="studio-empty"><Scissors size={28} /><p>{busy ? 'Klip muncul satu per satu saat render selesai.' : 'Belum ada hasil. Mulai video baru untuk membuat klip.'}</p></div>}
        </aside>
      </div>
    </section>
  );
}

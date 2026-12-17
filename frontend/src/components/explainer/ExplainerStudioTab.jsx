import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Layers, Loader2, Play, Download, XCircle, RefreshCw, AlertTriangle,
  CheckCircle2, FileText, Volume2, Film, Sparkles, ChevronDown, ChevronUp,
} from 'lucide-react';
import CustomSelect from '../ui/CustomSelect';
import { getApiUrl } from '../../config';
import {
  cancelExplainerJob,
  generateExplainerScript,
  getExplainerHealth,
  getExplainerStatus,
  getExplainerStyles,
  startExplainerJob,
} from '../../services/explainerService';
import StyleCatalogModal from './StyleCatalogModal';

const PHASES = [
  { key: 'script', label: '1. Script' },
  { key: 'qa', label: '2. QA Check' },
  { key: 'audio', label: '3. Audio & TTS' },
  { key: 'render', label: '4. 3D/Canvas Render' },
  { key: 'mux', label: '5. Final MP4' },
];

const DURATION_OPTIONS = [
  { value: 30, label: '30 seconds' },
  { value: 60, label: '60 seconds' },
  { value: 90, label: '90 seconds' },
];

const VOICE_OPTIONS = [
  { value: 'male', label: 'Male narrator' },
  { value: 'female', label: 'Female narrator' },
];

const PHASE_ORDER = { script: 0, qa: 1, audio: 2, render: 3, mux: 4 };
const ACTIVE_JOB_STORAGE_KEY = 'shortscraft_explainer_active_job';

function readStoredJobId() {
  try {
    return sessionStorage.getItem(ACTIVE_JOB_STORAGE_KEY) || null;
  } catch (_) {
    return null;
  }
}

function writeStoredJobId(id) {
  try {
    if (id) sessionStorage.setItem(ACTIVE_JOB_STORAGE_KEY, id);
    else sessionStorage.removeItem(ACTIVE_JOB_STORAGE_KEY);
  } catch (_) { /* ignore storage restrictions */ }
}

export default function ExplainerStudioTab() {
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState('');
  const [styles, setStyles] = useState([]);
  const [categories, setCategories] = useState([]);
  const [styleId, setStyleId] = useState('vox-halftone');
  const [catalogOpen, setCatalogOpen] = useState(false);

  const [topic, setTopic] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [aspect, setAspect] = useState('9:16');
  const [language, setLanguage] = useState('id');
  const [voice, setVoice] = useState('male');
  const [durationSec, setDurationSec] = useState(30);
  const [bgmEnabled, setBgmEnabled] = useState(true);

  const [draft, setDraft] = useState(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState('');

  const [jobId, setJobId] = useState(readStoredJobId);
  const [job, setJob] = useState(null);
  const [logsOpen, setLogsOpen] = useState(true);
  const [error, setError] = useState('');
  const pollRef = useRef(null);
  const failCountRef = useRef(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getExplainerHealth()
      .then((data) => { if (!cancelled) setHealth(data); })
      .catch((e) => { if (!cancelled) setHealthError(e?.message || 'Could not reach the explainer engine.'); });
    getExplainerStyles()
      .then((data) => {
        if (cancelled) return;
        setStyles(data?.styles || []);
        setCategories(data?.categories || []);
        const available = data?.styles || [];
        if (available.length && !available.some((s) => s.id === styleId)) {
          setStyleId(available[0].id);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    inFlightRef.current = false;
  };

  const pollOnce = async (targetJobId) => {
    if (!targetJobId || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const status = await getExplainerStatus(targetJobId);
      failCountRef.current = 0;
      setError('');
      setJob(status);
      if (['completed', 'error', 'cancelled'].includes(status.status)) {
        stopPolling();
        writeStoredJobId(null);
      }
    } catch (e) {
      failCountRef.current += 1;
      if (e?.status === 404 || failCountRef.current >= 5) {
        stopPolling();
        if (e?.status === 404) {
          writeStoredJobId(null);
        } else {
          setError(e?.message || 'Lost connection to the render job.');
        }
      }
    } finally {
      inFlightRef.current = false;
    }
  };

  const startPolling = (targetJobId) => {
    stopPolling();
    failCountRef.current = 0;
    void pollOnce(targetJobId);
    pollRef.current = setInterval(() => {
      if (document.hidden) return;
      void pollOnce(targetJobId);
    }, 1500);
  };

  useEffect(() => {
    if (!jobId) return;
    startPolling(jobId);
    const onVisible = () => {
      if (!document.hidden && pollRef.current) {
        void pollOnce(jobId);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      stopPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  const selectedStyle = useMemo(
    () => styles.find((s) => s.id === styleId) || { id: styleId, name: styleId, engine: 'threejs', category: '' },
    [styles, styleId]
  );

  const busy = job && (job.status === 'queued' || job.status === 'running');

  const refreshStyles = async () => {
    try {
      const data = await getExplainerStyles();
      setStyles(data?.styles || []);
      setCategories(data?.categories || []);
    } catch (_) { /* keep previous list */ }
  };

  const refreshHealth = async () => {
    setHealthError('');
    try {
      setHealth(await getExplainerHealth());
    } catch (e) {
      setHealthError(e?.message || 'Could not reach the explainer engine.');
    }
  };

  const handleDraftScript = async () => {
    if (!topic.trim()) {
      setDraftError('Enter a topic first.');
      return;
    }
    setDraftLoading(true);
    setDraftError('');
    try {
      const result = await generateExplainerScript({
        topic: topic.trim(),
        style_id: styleId,
        aspect,
        duration_sec: durationSec,
        language,
        source_url: sourceUrl.trim() || undefined,
      });
      setDraft(result);
    } catch (e) {
      setDraftError(e?.message || 'Could not draft the script.');
    } finally {
      setDraftLoading(false);
    }
  };

  const handleRender = async () => {
    if (!topic.trim() && !draft?.scenes?.length) {
      setError('Enter a topic before rendering.');
      return;
    }
    setError('');
    setDraftError('');
    if (pollRef.current) clearInterval(pollRef.current);
    try {
      const res = await startExplainerJob({
        topic: topic.trim() || draft?.title || 'Explainer',
        script_scenes: draft?.scenes?.length ? draft.scenes : undefined,
        style_id: styleId,
        aspect,
        language,
        voice,
        duration_sec: durationSec,
        bgm_enabled: bgmEnabled,
        source_url: sourceUrl.trim() || undefined,
      });
      writeStoredJobId(res.job_id);
      setJob({ job_id: res.job_id, status: 'queued', phase: 'script', progress: 0, logs: [] });
      setJobId(res.job_id);
    } catch (e) {
      setError(e?.message || 'Could not start the render.');
    }
  };

  const handleCancel = async () => {
    if (!jobId) return;
    try { await cancelExplainerJob(jobId); } catch (_) { /* status will reflect cancellation */ }
  };

  const currentPhaseIndex = PHASE_ORDER[job?.phase] ?? -1;
  const progress = Math.max(0, Math.min(100, Number(job?.progress) || 0));
  const videoUrl = job?.status === 'completed' && job?.video_url ? getApiUrl(job.video_url) : '';

  return (
    <div className="h-full overflow-y-auto custom-scrollbar p-4 sm:p-6 md:p-8 animate-fade">
      <div className="max-w-6xl mx-auto space-y-5">
        <header className="space-y-2">
          <p className="eyebrow flex items-center gap-2"><Layers size={12} /> EXPLAINER STUDIO · 3D &amp; CANVAS</p>
          <h1 className="font-display lowercase text-2xl sm:text-3xl text-ink">Explainer Studio</h1>
          <p className="text-sm sm:text-base text-muted max-w-2xl">
            Turn a topic or script into a narrated 3D or canvas explainer rendered on the worker.
          </p>
        </header>

        {(healthError || (health && !health.ready)) && (
          <div className="card p-4 flex items-start gap-3 border-warn/40">
            <AlertTriangle size={18} className="text-warn shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-semibold text-ink">Engine not initialized on worker</p>
              <p className="text-xs text-ink2">
                {healthError || `node: ${health?.node_ok ? 'ok' : 'missing'} · playwright: ${health?.playwright_ok ? 'ok' : 'missing'} · three: ${health?.three_ok ? 'ok' : 'missing'} · styles: ${health?.styles_count ?? 0}`}
              </p>
            </div>
            <button type="button" onClick={refreshHealth} className="btn-ghost text-xs shrink-0">
              <RefreshCw size={12} /> recheck
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Input panel */}
          <section className="card p-5 space-y-4">
            <div className="space-y-2">
              <label htmlFor="explainer-topic" className="eyebrow !mb-0">Topic or script</label>
              <textarea
                id="explainer-topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                rows={4}
                placeholder="What is this explainer about?"
                className="input-field w-full resize-y min-h-[110px] text-base"
                disabled={Boolean(busy)}
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="explainer-source" className="eyebrow !mb-0">Reference URL (optional)</label>
              <input
                id="explainer-source"
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://example.com/article"
                className="input-field w-full text-base"
                disabled={Boolean(busy)}
              />
            </div>

            <div className="space-y-2">
              <span className="eyebrow !mb-0">Style</span>
              <div className="flex items-center justify-between gap-3 rounded-card border border-rule bg-paper2 p-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink truncate">{selectedStyle.name}</p>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <span className="readout">{selectedStyle.engine === 'threejs' ? 'THREE.JS' : 'CANVAS'}</span>
                    {selectedStyle.category && <span className="text-xs text-muted">{selectedStyle.category}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCatalogOpen(true)}
                  className="btn-ghost text-xs shrink-0"
                  disabled={Boolean(busy)}
                >
                  browse {styles.length || 132} styles
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-2">
                <span className="eyebrow !mb-0">Aspect ratio</span>
                <div className="flex gap-2">
                  {['9:16', '16:9'].map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspect(ratio)}
                      disabled={Boolean(busy)}
                      className={`btn-ghost flex-1 text-xs ${aspect === ratio ? 'border-brass text-brass' : ''}`}
                    >
                      {ratio === '9:16' ? '9:16 Vertical' : '16:9 Landscape'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <span className="eyebrow !mb-0">Language</span>
                <div className="flex gap-2">
                  {[{ value: 'id', label: 'Indonesian' }, { value: 'en', label: 'English' }].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setLanguage(opt.value)}
                      disabled={Boolean(busy)}
                      className={`btn-ghost flex-1 text-xs ${language === opt.value ? 'border-brass text-brass' : ''}`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-2">
                <span className="eyebrow !mb-0">Voice</span>
                <CustomSelect
                  value={voice}
                  onChange={(e, val) => setVoice(String(val ?? e?.target?.value ?? 'male'))}
                  options={VOICE_OPTIONS}
                  aria-label="Narrator voice"
                  fullWidth
                  disabled={Boolean(busy)}
                />
              </div>
              <div className="space-y-2">
                <span className="eyebrow !mb-0">Target duration</span>
                <CustomSelect
                  value={durationSec}
                  onChange={(e, val) => {
                    const next = Number(val ?? e?.target?.value ?? 30);
                    if (Number.isFinite(next)) setDurationSec(next);
                  }}
                  options={DURATION_OPTIONS}
                  aria-label="Target duration"
                  fullWidth
                  disabled={Boolean(busy)}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-card border border-rule bg-paper2 px-3 py-2">
              <span className="text-sm text-ink2">Background music</span>
              <button
                type="button"
                role="switch"
                aria-checked={bgmEnabled}
                aria-label="Toggle background music"
                onClick={() => setBgmEnabled((v) => !v)}
                disabled={Boolean(busy)}
                className={`relative w-11 h-6 rounded-full border transition-colors ${bgmEnabled ? 'bg-brass border-brass' : 'bg-paper3 border-rule2'}`}
              >
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${bgmEnabled ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>

            {draftError && <p className="text-xs text-danger" role="alert">{draftError}</p>}
            {error && <p className="text-xs text-danger" role="alert">{error}</p>}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleDraftScript}
                disabled={draftLoading || Boolean(busy)}
                className="btn-ghost text-xs"
              >
                {draftLoading ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
                draft script
              </button>
              <button
                type="button"
                onClick={handleRender}
                disabled={Boolean(busy)}
                className="btn-primary text-xs flex items-center gap-2"
              >
                {busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                render explainer video
              </button>
            </div>

            {draft && (
              <div className="rounded-card border border-rule bg-paper2 p-3 space-y-2">
                <p className="text-sm font-semibold text-ink">{draft.title}</p>
                <p className="text-xs text-muted">
                  {draft.scenes?.length || 0} scenes · est. {draft.estimated_duration}s
                </p>
                <ol className="space-y-1.5">
                  {(draft.scenes || []).map((scene, idx) => (
                    <li key={idx} className="text-xs text-ink2">
                      <span className="font-semibold text-ink">{scene.heading}</span> — {scene.text}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </section>

          {/* Preview & progress panel */}
          <section className="card p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="eyebrow !mb-0">Preview &amp; progress</p>
                <p className="text-sm text-ink2 mt-1">
                  {job?.status === 'completed' ? 'Your explainer is ready.' : busy ? 'Rendering on the worker...' : 'Not started yet.'}
                </p>
              </div>
              {busy && (
                <button type="button" onClick={handleCancel} className="btn-ghost text-xs text-danger">
                  <XCircle size={13} /> cancel render
                </button>
              )}
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {PHASES.map((phase, idx) => {
                const done = job?.status === 'completed' || idx < currentPhaseIndex;
                const active = busy && idx === currentPhaseIndex;
                return (
                  <div key={phase.key} className="space-y-1">
                    <div className={`h-1.5 rounded-full ${done ? 'bg-ok' : active ? 'bg-brass' : 'bg-paper3'}`} />
                    <p className={`text-[10px] leading-tight ${done ? 'text-ok' : active ? 'text-brass' : 'text-muted'}`}>
                      {phase.label}
                    </p>
                  </div>
                );
              })}
            </div>

            {(job || busy) && (
              <div className="flex items-center gap-2">
                <div className="flex-1 h-2 rounded-full bg-paper3 overflow-hidden">
                  <div className="h-full bg-brass transition-all" style={{ width: `${progress}%` }} />
                </div>
                <span className="text-xs font-mono text-muted tabular-nums">{progress}%</span>
              </div>
            )}

            {job?.logs?.length > 0 && (
              <div className="rounded-card border border-rule bg-paper2">
                <button
                  type="button"
                  onClick={() => setLogsOpen((v) => !v)}
                  className="w-full flex items-center justify-between px-3 py-2 text-xs text-ink2"
                >
                  <span>Live log ({job.logs.length})</span>
                  {logsOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
                {logsOpen && (
                  <pre className="px-3 pb-3 max-h-44 overflow-auto text-[11px] leading-relaxed text-muted font-mono whitespace-pre-wrap break-words">
                    {job.logs.join('\n')}
                  </pre>
                )}
              </div>
            )}

            {job?.status === 'error' && (
              <div className="rounded-card border border-danger/40 bg-paper2 p-3 flex items-start gap-2">
                <AlertTriangle size={16} className="text-danger shrink-0 mt-0.5" />
                <p className="text-xs text-ink2">{job.error || 'Render failed.'}</p>
              </div>
            )}

            {job?.status === 'cancelled' && (
              <div className="rounded-card border border-rule bg-paper2 p-3 text-xs text-ink2">
                Render cancelled.
              </div>
            )}

            {videoUrl ? (
              <div className="space-y-3">
                <div className="rounded-card border border-rule bg-black/5 overflow-hidden flex items-center justify-center">
                  <video
                    key={videoUrl}
                    src={videoUrl}
                    controls
                    playsInline
                    className={`w-full ${aspect === '9:16' ? 'max-h-[520px] object-contain' : 'object-contain'}`}
                  />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <a href={videoUrl} download className="btn-primary text-xs inline-flex items-center gap-2">
                    <Download size={13} /> download mp4
                  </a>
                  <span className="readout flex items-center gap-1">
                    {job?.status === 'completed' ? <CheckCircle2 size={11} className="text-ok" /> : <Film size={11} />}
                    {aspect.replace(':', 'x')} · {durationSec}s · {selectedStyle.engine === 'threejs' ? 'THREE.JS' : 'CANVAS'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="rounded-card border border-dashed border-rule2 bg-paper2 min-h-[260px] flex flex-col items-center justify-center gap-2 text-center p-6">
                <Sparkles size={22} className="text-muted" />
                <p className="text-sm text-ink2">The rendered video appears here.</p>
                <p className="text-xs text-muted">Choose a style, set the topic, then render.</p>
              </div>
            )}
          </section>
        </div>
      </div>

      <StyleCatalogModal
        isOpen={catalogOpen}
        onClose={() => setCatalogOpen(false)}
        styles={styles}
        categories={categories}
        selectedId={styleId}
        onSelect={(style) => setStyleId(style.id)}
      />
    </div>
  );
}

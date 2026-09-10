import React, { useState } from 'react';
import {
  Plus,
  Play,
  Sparkles,
  Scissors,
  Bot,
  LayoutGrid,
  Clock,
  Check,
  ArrowRight,
  Search,
  Folder,
  ArrowUpRight,
  X
} from 'lucide-react';
import { getApiUrl } from '../config';

const WORKFLOW_CONFIG = {
  all: {
    id: 'all',
    label: 'All',
    tag: 'ALL PROJECTS',
    color: '#0284c7',
    tagClass: 'bg-slate-900/85 border-white/15 text-white/90',
    badgeClass: 'bg-[#0284c7]/10 text-[#0284c7] border-[#0284c7]/30',
    icon: LayoutGrid,
    emptyTitle: 'Belum ada proyek yang dibuat',
    emptyDesc: 'Mulai dengan membuat klip otomatis atau mencoba AI Shorts.',
    createLabel: 'Buat Proyek Pertama',
    workflow: 'clip'
  },
  clip: {
    id: 'clip',
    label: 'Clip Generator',
    tag: 'CLIP GENERATOR',
    color: '#0284c7',
    tagClass: 'bg-sky-950/85 border-sky-400/40 text-sky-200',
    badgeClass: 'bg-sky-500/10 text-sky-600 border-sky-500/30',
    icon: Scissors,
    emptyTitle: 'Belum ada proyek Clip Generator',
    emptyDesc: 'Generate klip pendek viral otomatis dari video YouTube atau rekaman lokal.',
    createLabel: 'Buka Clip Generator',
    workflow: 'clip'
  },
  ugc: {
    id: 'ugc',
    label: 'AI Shorts',
    tag: 'AI SHORTS',
    color: '#9333ea',
    tagClass: 'bg-purple-950/85 border-purple-400/40 text-purple-200',
    badgeClass: 'bg-purple-500/10 text-purple-600 border-purple-500/30',
    icon: Sparkles,
    emptyTitle: 'Belum ada video AI Shorts',
    emptyDesc: 'Buat video promosi UGC otomatis dengan AI actor dan text-to-speech dinamis.',
    createLabel: 'Buat AI Shorts',
    workflow: 'ugc'
  },
  agent: {
    id: 'agent',
    label: 'AI Agent',
    tag: 'AI AGENT',
    color: '#d97706',
    tagClass: 'bg-amber-950/85 border-amber-400/40 text-amber-200',
    badgeClass: 'bg-amber-500/10 text-amber-600 border-amber-500/30',
    icon: Bot,
    emptyTitle: 'Belum ada sesi AI Agent',
    emptyDesc: 'Jalankan agen mandiri untuk riset topik viral, skrip, dan ide konten otomatis.',
    createLabel: 'Mulai AI Agent',
    workflow: 'agent'
  },
  gallery: {
    id: 'gallery',
    label: 'UGC Gallery',
    tag: 'UGC GALLERY',
    color: '#059669',
    tagClass: 'bg-emerald-950/85 border-emerald-400/40 text-emerald-200',
    badgeClass: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30',
    icon: Folder,
    emptyTitle: 'Galeri UGC masih kosong',
    emptyDesc: 'Jelajahi template video, aktor AI, dan kreasi komunitas ShortsCraft.',
    createLabel: 'Buka UGC Gallery',
    workflow: 'gallery'
  },
  youtube: {
    id: 'youtube',
    label: 'YouTube Studio',
    tag: 'YOUTUBE STUDIO',
    color: '#e11d48',
    tagClass: 'bg-rose-950/85 border-rose-400/40 text-rose-200',
    badgeClass: 'bg-rose-500/10 text-rose-600 border-rose-500/30',
    icon: Play,
    emptyTitle: 'Belum ada proyek YouTube Studio',
    emptyDesc: 'Jadwalkan dan publikasikan klip video langsung ke channel YouTube Anda.',
    createLabel: 'Buka YouTube Studio',
    workflow: 'youtube'
  }
};

function ProjectCardThumbnail({ thumbnail, videoUrl, name, duration, type = 'clip' }) {
  const [imgError, setImgError] = useState(false);
  const cfg = WORKFLOW_CONFIG[type] || WORKFLOW_CONFIG.clip;
  const TagIcon = cfg.icon;

  const hasMedia = (thumbnail && !imgError) || Boolean(videoUrl);

  return (
    <div className="h-48 sm:h-52 relative overflow-hidden bg-slate-950 group/thumb flex items-center justify-center">
      {/* Ambient background blur: mengisi ruang samping secara elegan */}
      {thumbnail && !imgError ? (
        <img
          src={thumbnail}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover blur-2xl opacity-40 scale-125 pointer-events-none"
        />
      ) : videoUrl ? (
        <video
          src={`${videoUrl}#t=0.5`}
          preload="metadata"
          muted
          playsInline
          className="absolute inset-0 w-full h-full object-cover blur-2xl opacity-40 scale-125 pointer-events-none"
        />
      ) : null}

      {/* Main frame: object-contain agar 100% utuh dan tidak ada yang terpotong */}
      {thumbnail && !imgError ? (
        <img
          src={thumbnail}
          alt={name}
          onError={() => setImgError(true)}
          className="relative z-10 max-h-full max-w-full object-contain drop-shadow-md group-hover:scale-105 transition-transform duration-500 ease-out"
          loading="lazy"
        />
      ) : videoUrl ? (
        <video
          src={`${videoUrl}#t=0.5`}
          preload="metadata"
          muted
          playsInline
          className="relative z-10 max-h-full max-w-full object-contain drop-shadow-md group-hover:scale-105 transition-transform duration-500 ease-out pointer-events-none"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-center bg-gradient-to-br from-[#e0f2fe] to-[#bae6fd] p-3">
          <div className="font-extrabold text-sm leading-tight text-[#0c4a6e] line-clamp-2 px-2">
            {name}
          </div>
        </div>
      )}

      {hasMedia ? (
        <>
          <div className="absolute inset-0 z-20 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent pointer-events-none" />
          <div className="absolute top-2.5 left-2.5 z-20 bg-slate-900/80 backdrop-blur-md border border-white/15 text-white/90 text-[9px] font-mono font-bold tracking-wider px-2 py-0.5 rounded shadow-sm uppercase pointer-events-none">
            PROJECT CLIP
          </div>
          
          {/* Badge pembeda workflow per kategori dengan warna & ikon khusus */}
          <div className={`absolute top-2.5 left-2.5 z-20 backdrop-blur-md border text-[9px] font-mono font-bold tracking-wider px-2 py-0.5 rounded shadow-sm uppercase pointer-events-none inline-flex items-center gap-1.5 ${cfg.tagClass}`}>
            <TagIcon size={11} />
            <span>{cfg.tag}</span>
          </div>

          <div className="absolute inset-0 z-20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/25 pointer-events-none">
            <div className="w-10 h-10 rounded-full bg-white/95 text-[#0284c7] flex items-center justify-center shadow-xl transform scale-90 group-hover:scale-100 transition-transform">
              <Play size={18} className="fill-current ml-0.5" />
            </div>
          </div>
          <span className="absolute bottom-2.5 right-2.5 z-20 bg-slate-950/85 backdrop-blur-sm border border-white/15 text-white text-[10px] font-mono font-semibold px-2 py-0.5 rounded shadow-sm pointer-events-none">
            {duration}
          </span>
        </>
      ) : (
        <span className="absolute bottom-2 right-2 bg-slate-900/80 text-white text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded">
          {duration}
        </span>
      )}
    </div>
  );
}

export default function NordicDashboard({
  userName,
  workspaceName,
  billingEnabled,
  isManaged,
  plan,
  me,
  apiKey,
  llmOk,
  llmProvider,
  llmModel,
  jobId,
  status,
  results,
  logs,
  historyVideos = [],
  onOpenClip,
  onReopenProject,
  onSelectWorkflow
}) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [showAllProjectsModal, setShowAllProjectsModal] = useState(false);
  const [modalFilter, setModalFilter] = useState('all');
  const [modalSearch, setModalSearch] = useState('');

  const DASHBOARD_MAX_PROJECTS = 6;

  // Group historyVideos by job_id into dynamic projects
  const projects = React.useMemo(() => {
    if (!historyVideos || historyVideos.length === 0) return [];
    const grouped = {};
    historyVideos.forEach(v => {
      const jid = v.job_id || v.id || 'recent';
      if (!grouped[jid]) {
        let detectedType = v.type || 'clip';
        const strId = String(jid).toLowerCase();
        const strFile = String(v.filename || '').toLowerCase();
        if (strId.includes('saas') || strId.includes('ugc') || strFile.includes('saas')) {
          detectedType = 'ugc';
        } else if (strId.includes('agent') || strFile.includes('agent')) {
          detectedType = 'agent';
        } else if (strId.includes('gallery') || strFile.includes('gallery')) {
          detectedType = 'gallery';
        } else if (strId.includes('yt') || strId.includes('youtube')) {
          detectedType = 'youtube';
        }

        grouped[jid] = {
          id: jid,
          type: detectedType,
          name: v.title || v.original_title || `Project #${String(jid).slice(-6)}`,
          clipsCount: 0,
          date: v.created_at || v.timestamp ? new Date(v.created_at || v.timestamp).toLocaleDateString() : 'Recent',
          duration: v.duration ? `${Math.round(v.duration)}s` : 'Clip',
          firstVideo: v
        };
      }
      grouped[jid].clipsCount += 1;
    });

    return Object.values(grouped).map(g => {
      const first = g.firstVideo || {};
      const thumb = first.thumbnail_url || first.thumbnail || null;
      const rawUrl = first.view_url || first.download_url || null;
      const cfg = WORKFLOW_CONFIG[g.type] || WORKFLOW_CONFIG.clip;
      return {
        id: g.id,
        type: g.type,
        typeConfig: cfg,
        name: g.name,
        meta: `${cfg.label} · ${g.clipsCount} clip${g.clipsCount > 1 ? 's' : ''} · ${g.date}`,
        status: 'Completed',
        detail: `${g.clipsCount} clips ready`,
        duration: g.duration,
        raw: first,
        thumbnail: thumb ? getApiUrl(thumb) : null,
        videoUrl: rawUrl ? getApiUrl(rawUrl) : null,
      };
    });
  }, [historyVideos]);

  const tabCounts = React.useMemo(() => {
    const counts = { all: projects.length, clip: 0, ugc: 0, agent: 0, gallery: 0, youtube: 0 };
    projects.forEach(p => {
      if (counts[p.type] !== undefined) {
        counts[p.type] += 1;
      } else {
        counts.clip += 1;
      }
    });
    return counts;
  }, [projects]);

  const filteredProjects = projects.filter(p => {
    const matchesFilter = filter === 'all' || p.type === filter;
    const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const dashboardProjects = filteredProjects.slice(0, DASHBOARD_MAX_PROJECTS);

  const modalFilteredProjects = projects.filter(p => {
    const matchesFilter = modalFilter === 'all' || p.type === modalFilter;
    const matchesSearch = p.name.toLowerCase().includes(modalSearch.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  return (
    <div className="relative z-10 max-w-[1360px] mx-auto px-4 sm:px-9 py-6 sm:py-8 text-[#0f172a]">
      {/* Intro Banner */}
      <div className="flex items-center justify-between gap-5 mb-7 bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] rounded-2xl p-5 sm:p-6 shadow-sm">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-[#020617] m-0 mb-1.5">
            Space for your big ideas.
          </h1>
          <p className="text-xs sm:text-sm text-[#64748b] m-0">
            Welcome back, {userName || 'Creator'}. What are you creating today?
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenClip}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0284c7] hover:bg-[#0369a1] text-white font-bold text-xs sm:text-sm rounded-lg shadow-[0_4px_14px_rgba(2,132,199,0.35)] transition-all shrink-0 cursor-pointer"
        >
          <Plus size={16} />
          <span>Create Project</span>
        </button>
      </div>

      {/* Usage Stats Ribbon */}
      <section className="grid grid-cols-1 md:grid-cols-[1.05fr_1.4fr_1fr] bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] rounded-2xl p-5 sm:p-6 mb-7 gap-6 shadow-sm" aria-label="Subscription and quota balance">
        {billingEnabled && me ? (
          <>
            <div className="usage-cell">
              <div className="flex items-center gap-2 text-xs font-bold text-[#020617] mb-1">
                <span>{plan ? `${plan.toUpperCase()} PLAN` : (me?.plan || 'Creator Plan')}</span>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-[#0284c7]/10 text-[#0284c7]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0284c7] animate-pulse" />
                  Active
                </span>
              </div>
              <small className="text-[11px] text-[#64748b] block mt-1.5">
                Cloud billing enabled
              </small>
            </div>

            <div className="usage-cell md:border-l md:border-[#0f172a]/[0.08] md:pl-6">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono uppercase tracking-wider text-[#64748b]">
                <span>Remaining video minutes</span>
                <button
                  type="button"
                  onClick={onOpenClip}
                  className="text-[#0284c7] hover:underline text-[11px] font-semibold bg-none border-0 p-0 cursor-pointer"
                >
                  View usage
                </button>
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-extrabold font-mono text-[#020617] tracking-tight">
                <span>{me.minutes?.remaining != null ? Math.round(me.minutes.remaining) : 0}</span> <span className="text-xs font-normal text-[#64748b]">/ {me.minutes?.total != null ? Math.round(me.minutes.total) : 100} mins</span>
              </div>
              <div className="h-1.5 rounded-full bg-[#0f172a]/[0.08] mt-2 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#38bdf8] to-[#0284c7] rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, Math.max(0, Math.round(((me.minutes?.remaining || 0) / (me.minutes?.total || 1)) * 100)))}%`
                  }}
                />
              </div>
            </div>

            <div className="usage-cell md:border-l md:border-[#0f172a]/[0.08] md:pl-6">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono uppercase tracking-wider text-[#64748b]">
                <span>AI credits</span>
                <button
                  type="button"
                  onClick={() => onSelectWorkflow && onSelectWorkflow('billing')}
                  className="text-[#0284c7] hover:underline text-[11px] font-semibold bg-none border-0 p-0 cursor-pointer"
                >
                  Top up
                </button>
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-extrabold font-mono text-[#020617] tracking-tight">
                {me.credits != null ? me.credits : 0} <span className="text-xs font-normal text-[#64748b]">credits</span>
              </div>
              <small className="text-[11px] text-[#64748b] block mt-1.5">
                For AI Shorts &amp; generative workflows
              </small>
            </div>
          </>
        ) : (
          <>
            <div className="usage-cell">
              <div className="flex items-center gap-2 text-xs font-bold text-[#020617] mb-1">
                <span>Local Engine Active</span>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-emerald-500/10 text-emerald-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Online
                </span>
              </div>
              <small className="text-[11px] text-[#64748b] block mt-1.5">
                Self-hosted Docker Stack :8001
              </small>
            </div>

            <div className="usage-cell md:border-l md:border-[#0f172a]/[0.08] md:pl-6">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono uppercase tracking-wider text-[#64748b]">
                <span>Video Processing Quota</span>
                <span className="text-emerald-700 text-[11px] font-mono font-semibold">
                  Zero Limit
                </span>
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-extrabold font-mono text-[#020617] tracking-tight">
                <span>Unlimited</span> <span className="text-xs font-normal text-[#64748b]">local minutes</span>
              </div>
              <div className="h-1.5 rounded-full bg-[#0f172a]/[0.08] mt-2 overflow-hidden">
                <div className="h-full bg-gradient-to-r from-emerald-400 to-teal-500 rounded-full w-full" />
              </div>
            </div>

            {(() => {
              const isCustomLlm = (llmProvider && llmProvider !== 'gemini') || (typeof localStorage !== 'undefined' && localStorage.getItem('llm_provider') && localStorage.getItem('llm_provider') !== 'gemini');
              const curEffectiveProvider = llmProvider || (typeof localStorage !== 'undefined' ? localStorage.getItem('llm_provider') : '') || 'gemini';
              const curEffectiveModel = llmModel || (typeof localStorage !== 'undefined' ? localStorage.getItem('llm_model') : '') || '';
              const isReady = llmOk !== undefined ? !!llmOk : (isCustomLlm ? !!curEffectiveModel : !!apiKey);

              const providerTitle = isCustomLlm ? `${(curEffectiveModel || curEffectiveProvider || 'Custom').toUpperCase()} Status` : 'Gemini BYOK Status';
              const providerReadyLabel = isCustomLlm ? `${(curEffectiveModel || curEffectiveProvider).toUpperCase()} API ready` : 'Gemini 2.5 Flash API ready';
              const providerMissingLabel = isCustomLlm ? `Configure ${curEffectiveProvider.toUpperCase()} in Settings` : 'Add Gemini API Key in Settings';

              return (
                <div className="usage-cell md:border-l md:border-[#0f172a]/[0.08] md:pl-6">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono uppercase tracking-wider text-[#64748b]">
                    <span className="truncate max-w-[150px]" title={providerTitle}>{providerTitle}</span>
                    <button
                      type="button"
                      onClick={() => onSelectWorkflow && onSelectWorkflow('settings')}
                      className="text-[#0284c7] hover:underline text-[11px] font-semibold bg-none border-0 p-0 cursor-pointer"
                    >
                      Configure
                    </button>
                  </div>
                  <div className="mt-1 text-xl sm:text-2xl font-extrabold font-mono text-[#020617] tracking-tight flex items-center gap-2">
                    <span>{isReady ? 'Connected' : 'Key Needed'}</span>
                    <span className={`w-2 h-2 rounded-full ${isReady ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                  </div>
                  <small className="text-[11px] text-[#64748b] block mt-1.5 truncate max-w-[220px]" title={isReady ? providerReadyLabel : providerMissingLabel}>
                    {isReady ? providerReadyLabel : providerMissingLabel}
                  </small>
                </div>
              );
            })()}
          </>
        )}
      </section>

      {/* Start from your idea (Workflow Grid) */}
      <section className="mb-7">
        <div className="flex justify-between items-center mb-3.5">
          <div>
            <h2 className="text-base font-bold text-[#020617] m-0">Start from your idea</h2>
            <p className="text-xs text-[#64748b] m-0 mt-0.5">One studio, five ways to craft content.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {/* Card 1: Long-to-Short Clips */}
          <button
            type="button"
            onClick={onOpenClip}
            className="group relative text-left bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] hover:border-[#0284c7]/40 rounded-2xl overflow-hidden hover:-translate-y-0.5 transition-all shadow-sm flex flex-col cursor-pointer"
          >
            <div className="h-[120px] w-full bg-gradient-to-br from-[#0284c7]/15 to-[#e0f2fe] relative overflow-hidden">
              <video
                src="/jadikan_video_yang_awalnya_ada.mp4"
                autoPlay
                muted
                loop
                playsInline
                preload="metadata"
                aria-hidden="true"
                className="absolute inset-0 h-full w-full object-cover"
                onError={event => {
                  event.currentTarget.style.display = 'none';
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/20 via-transparent to-white/10 pointer-events-none" />
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity">
                <span className="w-9 h-9 rounded-full bg-white/90 text-[#0284c7] grid place-items-center shadow-lg">
                  <Play size={16} fill="currentColor" stroke="none" />
                </span>
              </div>
            </div>
            <div className="p-4 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#020617] m-0 mb-1 flex items-center justify-between">
                  <span>Long-to-Short Clips</span>
                  <ArrowRight size={13} className="text-[#64748b] group-hover:text-[#0284c7] group-hover:translate-x-0.5 transition-all" />
                </h3>
                <p className="text-xs text-[#64748b] leading-relaxed m-0 min-h-[36px]">
                  Find key moments. Convert into high-engagement shorts with auto subtitles.
                </p>
              </div>
              <div className="flex items-center gap-1.5 mt-3.5 text-[10px] font-mono text-[#64748b]">
                <Clock size={12} />
                <span>Uses video minutes</span>
              </div>
            </div>
          </button>

          {/* Card 2: AI Product Shorts */}
          <button
            type="button"
            onClick={() => onSelectWorkflow && onSelectWorkflow('ugc')}
            className="group relative text-left bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] hover:border-[#d97706]/40 rounded-2xl overflow-hidden hover:-translate-y-0.5 transition-all shadow-sm flex flex-col cursor-pointer"
          >
            <div className="h-[120px] w-full bg-gradient-to-br from-[#d97706]/12 to-[#fef3c7] flex items-center justify-center relative overflow-hidden">
              <div className="w-9 h-16 bg-white border border-[#d97706]/30 rounded-lg -rotate-12 shadow-sm" />
              <div className="w-[74px] h-[58px] bg-white border border-[#d97706]/20 rounded-lg ml-3 p-2.5 rotate-3 shadow-sm">
                <span className="block h-1 bg-[#d97706]/30 rounded mb-1" />
                <span className="block h-1 bg-[#d97706]/30 rounded mb-1" />
                <span className="block h-1 bg-[#d97706]/30 rounded" />
              </div>
              <Sparkles size={16} className="absolute right-5 top-4 text-[#d97706]" />
            </div>
            <div className="p-4 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#020617] m-0 mb-1 flex items-center justify-between">
                  <span>AI Product Shorts</span>
                  <ArrowRight size={13} className="text-[#64748b] group-hover:text-[#d97706] group-hover:translate-x-0.5 transition-all" />
                </h3>
                <p className="text-xs text-[#64748b] leading-relaxed m-0 min-h-[36px]">
                  From product to viral story. Create ads with AI scripts, actors, and voices.
                </p>
              </div>
              <div className="flex items-center gap-1.5 mt-3.5 text-[10px] font-mono text-[#64748b]">
                <Sparkles size={12} />
                <span>Uses AI credits</span>
              </div>
            </div>
          </button>

          {/* Card 3: YouTube Growth Studio */}
          <button
            type="button"
            onClick={() => onSelectWorkflow && onSelectWorkflow('thumbnails')}
            className="group relative text-left bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] hover:border-[#6366f1]/40 rounded-2xl overflow-hidden hover:-translate-y-0.5 transition-all shadow-sm flex flex-col cursor-pointer"
          >
            <div className="h-[120px] w-full bg-gradient-to-br from-[#6366f1]/12 to-[#e0e7ff] flex items-center justify-center relative overflow-hidden">
              <div className="w-[140px] h-[76px] border border-[#6366f1]/25 rounded-lg bg-white -rotate-3 shadow-sm flex items-center justify-center gap-2">
                <div className="w-7 h-5 bg-[#6366f1]/15 rounded flex items-center justify-center text-[#4f46e5]">
                  <Play size={12} fill="currentColor" stroke="none" />
                </div>
              </div>
              <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded text-[8px] font-mono font-bold bg-white text-[#4f46e5] border border-[#6366f1]/20">
                NEXT BIG IDEA
              </span>
            </div>
            <div className="p-4 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#020617] m-0 mb-1 flex items-center justify-between">
                  <span>YouTube Growth Studio</span>
                  <ArrowRight size={13} className="text-[#64748b] group-hover:text-[#6366f1] group-hover:translate-x-0.5 transition-all" />
                </h3>
                <p className="text-xs text-[#64748b] leading-relaxed m-0 min-h-[36px]">
                  Craft viral titles, split-test thumbnails, and SEO descriptions.
                </p>
              </div>
              <div className="flex items-center gap-1.5 mt-3.5 text-[10px] font-mono text-[#64748b]">
                <Check size={12} />
                <span>Included in Creator &amp; Pro</span>
              </div>
            </div>
          </button>

          {/* Card 4: Full Autopilot Agent */}
          <button
            type="button"
            onClick={() => onSelectWorkflow && onSelectWorkflow('agent')}
            className="group relative text-left bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] hover:border-[#0284c7]/40 rounded-2xl overflow-hidden hover:-translate-y-0.5 transition-all shadow-sm flex flex-col cursor-pointer"
          >
            <div className="h-[120px] w-full bg-gradient-to-br from-[#0284c7]/15 to-[#e0f2fe] flex items-center justify-center relative overflow-hidden">
              <div className="w-16 h-16 border border-[#0284c7]/35 rounded-2xl bg-white grid place-items-center text-[#0284c7] -rotate-6 shadow-sm relative">
                <Bot size={26} />
              </div>
            </div>
            <div className="p-4 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#020617] m-0 mb-1 flex items-center justify-between">
                  <span>Full Autopilot Agent</span>
                  <ArrowRight size={13} className="text-[#64748b] group-hover:text-[#0284c7] group-hover:translate-x-0.5 transition-all" />
                </h3>
                <p className="text-xs text-[#64748b] leading-relaxed m-0 min-h-[36px]">
                  End-to-end pipeline: trend research, scriptwriting, render, and scheduling.
                </p>
              </div>
              <div className="flex items-center gap-1.5 mt-3.5 text-[10px] font-mono text-[#64748b]">
                <Sparkles size={12} />
                <span>Autopilot · minutes + credits</span>
              </div>
            </div>
          </button>

          {/* Card 5: UGC Video Gallery */}
          <button
            type="button"
            onClick={() => onSelectWorkflow && onSelectWorkflow('gallery')}
            className="group relative text-left bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] hover:border-[#f43f5e]/40 rounded-2xl overflow-hidden hover:-translate-y-0.5 transition-all shadow-sm flex flex-col cursor-pointer"
          >
            <div className="h-[120px] w-full bg-gradient-to-br from-[#f43f5e]/12 to-[#ffe4e6] flex items-center justify-center gap-2 relative overflow-hidden">
              <div className="w-12 h-16 rounded-lg border border-[#f43f5e]/25 bg-white shadow-sm grid place-items-center text-[#e11d48] -rotate-6">
                <Play size={14} fill="currentColor" stroke="none" />
              </div>
              <div className="w-12 h-16 rounded-lg border border-[#f43f5e]/25 bg-white shadow-sm grid place-items-center text-[#e11d48] rotate-2 -translate-y-1">
                <LayoutGrid size={14} />
              </div>
              <div className="w-12 h-16 rounded-lg border border-[#f43f5e]/25 bg-white shadow-sm grid place-items-center text-[#e11d48] rotate-6">
                <Play size={14} fill="currentColor" stroke="none" />
              </div>
            </div>
            <div className="p-4 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#020617] m-0 mb-1 flex items-center justify-between">
                  <span>UGC Video Gallery</span>
                  <ArrowRight size={13} className="text-[#64748b] group-hover:text-[#f43f5e] group-hover:translate-x-0.5 transition-all" />
                </h3>
                <p className="text-xs text-[#64748b] leading-relaxed m-0 min-h-[36px]">
                  Manage, curate, and remix generated UGC content in one central hub.
                </p>
              </div>
              <div className="flex items-center gap-1.5 mt-3.5 text-[10px] font-mono text-[#64748b]">
                <Folder size={12} />
                <span>Saved collections</span>
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* In Progress Section (Visible only when status === 'processing') */}
      {status === 'processing' && (
        <section className="mb-7">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-base font-bold text-[#020617] m-0 flex items-center gap-2">
              <span>In Progress</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-[#0284c7]/10 text-[#0284c7]">
                1 Active
              </span>
            </h2>
          </div>

          <div className="flex items-center gap-4 bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] rounded-2xl p-4 sm:p-5 shadow-sm">
            <div className="w-10 h-10 rounded-xl bg-[#0284c7]/10 text-[#0284c7] grid place-items-center shrink-0">
              <Scissors size={20} className="animate-spin" />
            </div>
            <div className="flex-1 min-w-0">
              <b className="block text-xs sm:text-sm font-semibold text-[#020617] truncate">
                Job #{jobId ? String(jobId).slice(-8) : 'Running'}
              </b>
              <p className="text-[11px] text-[#64748b] m-0 mt-0.5 truncate">
                {logs && logs.length > 0 ? logs[logs.length - 1] : 'Processing video stream...'}
              </p>
            </div>
            <div className="w-40 sm:w-48 shrink-0">
              <div className="flex justify-between text-[10px] font-mono text-[#64748b] mb-1.5">
                <span>Status</span>
                <b className="text-[#0284c7]">Processing</b>
              </div>
              <div className="h-1.5 rounded-full bg-[#0f172a]/[0.08] overflow-hidden">
                <div className="h-full bg-gradient-to-r from-[#38bdf8] to-[#0284c7] rounded-full animate-pulse w-3/4" />
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenClip}
              className="text-xs font-semibold text-[#0284c7] hover:underline shrink-0 hidden sm:inline-flex items-center gap-1 cursor-pointer"
            >
              <span>View live log</span>
              <ArrowUpRight size={14} />
            </button>
          </div>
        </section>
      )}

      {/* Recent Projects Section */}
      <section className="mb-8">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-bold text-[#020617] m-0">Recent Projects</h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#0284c7]/10 text-[#0284c7]">
              {projects.length} Total
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowAllProjectsModal(true)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0284c7] hover:text-[#0369a1] bg-[#0284c7]/10 hover:bg-[#0284c7]/15 px-3 py-1.5 rounded-lg transition-all cursor-pointer"
          >
            <span>Lihat Semua Riwayat ({projects.length})</span>
            <ArrowRight size={13} />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {[
              { id: 'all', label: 'All' },
              { id: 'clip', label: 'Clip Generator' },
              { id: 'ugc', label: 'AI Shorts' },
              { id: 'agent', label: 'AI Agent' },
              { id: 'gallery', label: 'UGC Gallery' },
              { id: 'youtube', label: 'YouTube Studio' }
            ].map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  filter === t.id
                    ? 'bg-[#0284c7]/10 text-[#0284c7] border border-[#0284c7]/30'
                    : 'bg-white border border-[#0f172a]/[0.08] text-[#64748b] hover:text-[#0f172a]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 bg-white border border-[#0f172a]/[0.08] focus-within:border-[#0284c7] rounded-lg px-3 py-1.5 sm:w-60">
            <Search size={14} className="text-[#64748b]" />
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search projects..."
              className="w-full bg-transparent border-0 outline-none text-xs text-[#0f172a]"
            />
          </div>
        </div>

        {/* Project Grid / Empty State */}
        {filteredProjects.length === 0 ? (
          <div className="bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] rounded-2xl p-8 sm:p-12 text-center shadow-sm">
            <div className="w-12 h-12 rounded-xl bg-[#0284c7]/10 text-[#0284c7] inline-grid place-items-center mb-3.5 mx-auto">
              <Folder size={24} />
              {React.createElement(WORKFLOW_CONFIG[filter]?.icon || Folder, { size: 24 })}
            </div>
            <h3 className="text-base font-bold text-[#020617] m-0 mb-1">
              {search ? 'No matching projects found' : 'Your first idea starts here'}
              {search
                ? `Tidak ada proyek yang sesuai dengan "${search}"`
                : (WORKFLOW_CONFIG[filter]?.emptyTitle || 'Belum ada proyek')}
            </h3>
            <p className="text-xs text-[#64748b] max-w-md mx-auto m-0 mb-5">
              {search ? `No projects matched "${search}". Try another search term or filter.` : 'No projects created yet. Paste a YouTube URL or upload a video file to generate your first viral clips.'}
              {search
                ? 'Coba gunakan kata kunci pencarian lain atau pilih tab kategori lain.'
                : (WORKFLOW_CONFIG[filter]?.emptyDesc || 'Mulai dengan membuat proyek baru.')}
            </p>
            {!search && (
              <button
                type="button"
                onClick={() => {
                  const targetWf = WORKFLOW_CONFIG[filter]?.workflow || 'clip';
                  if (onSelectWorkflow) onSelectWorkflow(targetWf);
                  else onOpenClip();
                }}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold rounded-lg shadow-sm cursor-pointer"
              >
                <Plus size={14} />
                <span>Create First Project</span>
                <span>{WORKFLOW_CONFIG[filter]?.createLabel || 'Buat Proyek Baru'}</span>
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {dashboardProjects.map(p => (
                <article
                  key={p.id}
                  className="group bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] hover:border-[#0284c7]/30 rounded-2xl overflow-hidden hover:-translate-y-0.5 transition-all shadow-sm"
                >
                  <ProjectCardThumbnail
                    thumbnail={p.thumbnail}
                    videoUrl={p.videoUrl}
                    name={p.name}
                    duration={p.duration}
                    type={p.type}
                  />

                  <div className="p-4">
                    <button
                      type="button"
                      onClick={() => onReopenProject ? onReopenProject(p.id) : onOpenClip()}
                      className="block w-full text-left font-semibold text-xs sm:text-sm text-[#020617] hover:text-[#0284c7] line-clamp-2 leading-snug min-h-[2.5rem] break-words m-0 cursor-pointer"
                      title={p.name}
                    >
                      {p.name}
                    </button>
                    <p className="text-[11px] text-[#64748b] m-0 mt-1 mb-3">
                      {p.meta}
                    </p>

                    <div className="flex items-center justify-between border-t border-[#0f172a]/[0.08] pt-2.5 text-xs">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-700">
                        <Check size={11} />
                        {p.status}
                      </span>

                      <button
                        type="button"
                        onClick={() => onReopenProject ? onReopenProject(p.id) : onOpenClip()}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748b] group-hover:text-[#0284c7] cursor-pointer"
                      >
                        <span>Open project</span>
                        <ArrowRight size={12} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {filteredProjects.length > DASHBOARD_MAX_PROJECTS && (
              <div className="mt-6 flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowAllProjectsModal(true)}
                  className="group inline-flex items-center gap-2.5 px-6 py-3 bg-white/95 hover:bg-white border border-[#0f172a]/10 hover:border-[#0284c7]/30 text-[#0f172a] hover:text-[#0284c7] text-xs font-bold rounded-xl shadow-sm hover:shadow-md transition-all cursor-pointer"
                >
                  <span>Buka Semua Riwayat Proyek ({filteredProjects.length})</span>
                  <ArrowRight size={14} className="transform group-hover:translate-x-1 transition-transform text-[#0284c7]" />
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Pop-up Modal: All Projects History */}
      {showAllProjectsModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-4 sm:p-8 lg:p-12 overflow-y-auto animate-fade"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAllProjectsModal(false);
          }}
        >
          <div className="bg-[#f8fafc] border border-white/20 rounded-2xl sm:rounded-3xl max-w-5xl w-full max-h-[80vh] my-auto flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-4 sm:p-6 border-b border-[#0f172a]/[0.08] bg-white/90 backdrop-blur-md">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#0284c7]/10 text-[#0284c7] flex items-center justify-center">
                  <Folder size={20} />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-extrabold text-[#020617] m-0">
                    Semua Riwayat Proyek
                  </h3>
                  <p className="text-xs text-[#64748b] m-0 mt-0.5">
                    Total {projects.length} proyek tersimpan dalam memori
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowAllProjectsModal(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#64748b] hover:text-[#0f172a] flex items-center justify-center transition-colors cursor-pointer"
                title="Tutup (Esc)"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Toolbar: Search & Filter */}
            <div className="p-4 sm:px-6 bg-white/60 border-b border-[#0f172a]/[0.06] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'clip', label: 'Clip Generator' },
                  { id: 'ugc', label: 'AI Shorts' },
                  { id: 'agent', label: 'AI Agent' }
                ].map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setModalFilter(t.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      modalFilter === t.id
                        ? 'bg-[#0284c7]/10 text-[#0284c7] border border-[#0284c7]/30'
                        : 'bg-white border border-[#0f172a]/[0.08] text-[#64748b] hover:text-[#0f172a]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 bg-white border border-[#0f172a]/[0.08] focus-within:border-[#0284c7] rounded-lg px-3 py-1.5 sm:w-64">
                <Search size={14} className="text-[#64748b]" />
                <input
                  type="search"
                  value={modalSearch}
                  onChange={e => setModalSearch(e.target.value)}
                  placeholder="Cari dalam riwayat..."
                  className="w-full bg-transparent border-0 outline-none text-xs text-[#0f172a]"
                />
              </div>
            </div>

            {/* Modal Scrollable Body */}
            <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-6">
              {modalFilteredProjects.length === 0 ? (
                <div className="text-center py-12">
                  <p className="text-sm text-[#64748b]">Tidak ada proyek yang sesuai dengan pencarian.</p>
                  <div className="w-12 h-12 rounded-xl bg-[#0284c7]/10 text-[#0284c7] inline-grid place-items-center mb-3.5 mx-auto">
                    {React.createElement(WORKFLOW_CONFIG[modalFilter]?.icon || Folder, { size: 24 })}
                  </div>
                  <h4 className="text-sm font-bold text-[#020617] mb-1">
                    {modalSearch ? `Tidak ada proyek untuk "${modalSearch}"` : (WORKFLOW_CONFIG[modalFilter]?.emptyTitle || 'Belum ada proyek')}
                  </h4>
                  <p className="text-xs text-[#64748b]">
                    {modalSearch ? 'Coba kata kunci pencarian lain.' : (WORKFLOW_CONFIG[modalFilter]?.emptyDesc || 'Pilih tab kategori lain untuk melihat riwayat.')}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {modalFilteredProjects.map(p => (
                    <article
                      key={p.id}
                      className="group bg-white border border-[#0f172a]/[0.08] hover:border-[#0284c7]/30 rounded-2xl overflow-hidden hover:-translate-y-0.5 transition-all shadow-sm"
                    >
                      <ProjectCardThumbnail
                        thumbnail={p.thumbnail}
                        videoUrl={p.videoUrl}
                        name={p.name}
                        duration={p.duration}
                        type={p.type}
                      />

                      <div className="p-4">
                        <button
                          type="button"
                          onClick={() => {
                            setShowAllProjectsModal(false);
                            if (onReopenProject) onReopenProject(p.id);
                            else onOpenClip();
                          }}
                          className="block w-full text-left font-semibold text-xs sm:text-sm text-[#020617] hover:text-[#0284c7] line-clamp-2 leading-snug min-h-[2.5rem] break-words m-0 cursor-pointer"
                          title={p.name}
                        >
                          {p.name}
                        </button>
                        <p className="text-[11px] text-[#64748b] m-0 mt-1 mb-3">
                          {p.meta}
                        </p>

                        <div className="flex items-center justify-between border-t border-[#0f172a]/[0.08] pt-2.5 text-xs">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-700">
                            <Check size={11} />
                            {p.status}
                          </span>

                          <button
                            type="button"
                            onClick={() => {
                              setShowAllProjectsModal(false);
                              if (onReopenProject) onReopenProject(p.id);
                              else onOpenClip();
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748b] group-hover:text-[#0284c7] cursor-pointer"
                          >
                            <span>Open project</span>
                            <ArrowRight size={12} />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-[#0f172a]/[0.08] bg-white flex items-center justify-between">
              <span className="text-xs text-[#64748b]">
                Menampilkan {modalFilteredProjects.length} dari {projects.length} proyek
              </span>
              <button
                type="button"
                onClick={() => setShowAllProjectsModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-[#0f172a] text-xs font-bold rounded-lg transition-colors cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] font-mono text-[#64748b] border-t border-[#0f172a]/[0.08] pt-5">
        <span>Interactive Kinetic Grid Background Active · Move cursor or click anywhere.</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-[#0284c7]" />
          {workspaceName || 'Personal workspace'}
        </span>
      </footer>
    </div>
  );
}

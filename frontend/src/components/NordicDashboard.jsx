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
  ArrowUpRight
} from 'lucide-react';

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

  // Group historyVideos by job_id into dynamic projects
  const projects = React.useMemo(() => {
    if (!historyVideos || historyVideos.length === 0) return [];
    const grouped = {};
    historyVideos.forEach(v => {
      const jid = v.job_id || v.id || 'recent';
      if (!grouped[jid]) {
        grouped[jid] = {
          id: jid,
          type: 'clip',
          name: v.title || v.original_title || `Project #${String(jid).slice(-6)}`,
          clipsCount: 0,
          date: v.created_at || v.timestamp ? new Date(v.created_at || v.timestamp).toLocaleDateString() : 'Recent',
          duration: v.duration ? `${Math.round(v.duration)}s` : 'Clip',
          firstVideo: v
        };
      }
      grouped[jid].clipsCount += 1;
    });

    return Object.values(grouped).map(g => ({
      id: g.id,
      type: 'clip',
      name: g.name,
      meta: `Clip Generator · ${g.clipsCount} clip${g.clipsCount > 1 ? 's' : ''} · ${g.date}`,
      status: 'Completed',
      detail: `${g.clipsCount} clips ready`,
      duration: g.duration,
      raw: g.firstVideo
    }));
  }, [historyVideos]);

  const filteredProjects = projects.filter(p => {
    const matchesFilter = filter === 'all' || p.type === filter;
    const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase());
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
                Self-hosted Docker Stack :8000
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
            <div className="h-[120px] w-full bg-gradient-to-br from-[#0284c7]/15 to-[#e0f2fe] flex items-center justify-center relative overflow-hidden">
              <div className="w-[108px] h-[64px] rounded-lg bg-white border border-[#0284c7]/25 -rotate-6 shadow-[0_6px_16px_rgba(2,132,199,0.12)] grid place-items-center text-[#0284c7] relative">
                <Play size={18} fill="currentColor" stroke="none" />
                <span className="absolute bottom-2 left-2.5 w-12 h-1 bg-[#0284c7]/30 rounded-full" />
              </div>
              <ArrowRight size={14} className="mx-2 text-[#64748b]" />
              <div className="w-9 h-[68px] border-2 border-white rounded-lg bg-[#0284c7]/20 shadow-[0_6px_14px_rgba(2,132,199,0.15)] rotate-6" />
              <div className="w-9 h-[60px] border-2 border-white rounded-lg bg-[#7dd3fc]/35 rotate-12 -ml-3" />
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
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-[#020617] m-0">Recent Projects</h2>
          <button
            type="button"
            onClick={() => onSelectWorkflow && onSelectWorkflow('projects')}
            className="text-xs font-semibold text-[#0284c7] hover:underline cursor-pointer"
          >
            View all projects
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
            </div>
            <h3 className="text-base font-bold text-[#020617] m-0 mb-1">
              {search ? 'No matching projects found' : 'Your first idea starts here'}
            </h3>
            <p className="text-xs text-[#64748b] max-w-md mx-auto m-0 mb-5">
              {search ? `No projects matched "${search}". Try another search term or filter.` : 'No projects created yet. Paste a YouTube URL or upload a video file to generate your first viral clips.'}
            </p>
            {!search && (
              <button
                type="button"
                onClick={onOpenClip}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold rounded-lg shadow-sm cursor-pointer"
              >
                <Plus size={14} />
                <span>Create First Project</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProjects.map(p => (
              <article
                key={p.id}
                className="group bg-white/85 backdrop-blur-md border border-[#0f172a]/[0.08] hover:border-[#0284c7]/30 rounded-2xl overflow-hidden hover:-translate-y-0.5 transition-all shadow-sm"
              >
                <div className="h-32 relative overflow-hidden flex items-center justify-center text-center bg-gradient-to-br from-[#e0f2fe] to-[#bae6fd]">
                  <div className="p-3">
                    <span className="block text-[9px] font-mono font-bold tracking-widest text-[#0369a1] uppercase mb-1">
                      PROJECT CLIP
                    </span>
                    <div className="font-extrabold text-sm sm:text-base leading-tight text-[#0c4a6e] line-clamp-2 px-2">
                      {p.name}
                    </div>
                  </div>
                  <span className="absolute bottom-2 right-2 bg-slate-900/80 text-white text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded">
                    {p.duration}
                  </span>
                </div>

                <div className="p-4">
                  <button
                    type="button"
                    onClick={() => onReopenProject ? onReopenProject(p.id) : onOpenClip()}
                    className="block w-full text-left font-semibold text-xs sm:text-sm text-[#020617] hover:text-[#0284c7] truncate m-0 cursor-pointer"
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
        )}
      </section>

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

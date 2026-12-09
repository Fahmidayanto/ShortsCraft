import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  Clock,
  Film,
  Loader2,
  Square,
} from 'lucide-react';

function summarizeCounts(running, queued) {
  const parts = [];
  if (running > 0) parts.push(`${running} running`);
  if (queued > 0) parts.push(`${queued} queued`);
  return parts.join(' · ') || 'Active jobs';
}

function cleanStagePreview(lastLog, status) {
  if (status === 'queued') {
    return 'Waiting in queue for active job to finish';
  }
  const raw = String(lastLog || '').trim();
  if (!raw) return 'Processing video...';
  const stripped = raw
    .replace(/^[^\w]+/, '')
    .replace(/(?:\/?[\w.-]+\/)+[\w.-]+/g, '')
    .trim();
  return stripped || 'Processing video...';
}

export default function ActiveJobsMenu({
  jobs = [],
  runningCount = 0,
  queuedCount = 0,
  currentJobId = null,
  onOpenJob,
  onCancelJob,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [stoppingId, setStoppingId] = useState(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (jobs.length === 0 && isOpen) {
      setIsOpen(false);
    }
  }, [jobs.length, isOpen]);

  if (!jobs.length) return null;

  const hasRunning = runningCount > 0;
  const summaryLabel = summarizeCounts(runningCount, queuedCount);

  const handleOpen = (job) => {
    if (onOpenJob) {
      onOpenJob(job);
    }
    setIsOpen(false);
  };

  const handleStop = async (event, jobId) => {
    event.stopPropagation();
    if (!onCancelJob || stoppingId) return;
    setStoppingId(jobId);
    try {
      await onCancelJob(jobId);
    } finally {
      setStoppingId(null);
    }
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="true"
        aria-label={`Active operations: ${summaryLabel}`}
        className={`h-8 px-2.5 sm:px-3 rounded-lg border text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284c7]/40 ${
          hasRunning
            ? 'bg-sky-50/90 border-sky-200/90 text-[#0369a1] hover:bg-sky-100/80 hover:border-sky-300'
            : 'bg-amber-50/90 border-amber-200/90 text-[#92400e] hover:bg-amber-100/80 hover:border-amber-300'
        }`}
      >
        <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
          {hasRunning && (
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#0284c7] opacity-60" />
          )}
          <span
            className={`relative inline-flex rounded-full h-2 w-2 ${
              hasRunning ? 'bg-[#0284c7]' : 'bg-[#d97706]'
            }`}
          />
        </span>
        <span className="tabular-nums whitespace-nowrap">{summaryLabel}</span>
        <ChevronDown
          size={13}
          className={`shrink-0 transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Active operations"
          className="absolute right-0 top-full mt-2 w-[340px] sm:w-[390px] bg-white rounded-xl border border-[#0f172a]/[0.09] shadow-[0_12px_32px_rgba(15,23,42,0.10)] z-50 overflow-hidden animate-fade"
        >
          <div className="px-4 py-3 border-b border-[#0f172a]/[0.06] bg-slate-50/70 flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-[#0f172a] tracking-tight">
              Active Operations
            </h4>
            <span className="text-[11px] font-medium text-[#475569] tabular-nums">
              {summaryLabel}
            </span>
          </div>

          <ul className="max-h-[340px] overflow-y-auto divide-y divide-[#0f172a]/[0.06]">
            {jobs.map((job) => {
              const isRunning = job.status === 'processing';
              const isCurrent = currentJobId && currentJobId === job.job_id;
              const isStopping = stoppingId === job.job_id;
              const clipProgress =
                typeof job.total_clips === 'number' && job.total_clips > 0
                  ? `${job.clips_ready || 0}/${job.total_clips} clips`
                  : null;

              return (
                <li
                  key={job.job_id}
                  className={`px-4 py-3 transition-colors ${
                    isCurrent ? 'bg-sky-50/40' : 'hover:bg-slate-50/80'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
                        isRunning
                          ? 'bg-sky-50 border-sky-200/80 text-[#0284c7]'
                          : 'bg-amber-50 border-amber-200/80 text-[#b45309]'
                      }`}
                    >
                      {isRunning ? (
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Clock size={14} aria-hidden="true" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p
                          className="text-xs font-semibold text-[#0f172a] truncate"
                          title={job.title}
                        >
                          {job.title}
                        </p>
                        {isCurrent && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-100 text-[#0369a1] shrink-0">
                            Viewing
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 mt-0.5 text-[11px]">
                        <span
                          className={`font-semibold ${
                            isRunning ? 'text-[#0284c7]' : 'text-[#b45309]'
                          }`}
                        >
                          {isRunning ? 'Processing' : 'Queued'}
                        </span>
                        {clipProgress && (
                          <>
                            <span className="text-[#cbd5e1]" aria-hidden="true">·</span>
                            <span className="text-[#475569] font-medium tabular-nums inline-flex items-center gap-1">
                              <Film size={11} aria-hidden="true" />
                              {clipProgress}
                            </span>
                          </>
                        )}
                        <span className="text-[#cbd5e1]" aria-hidden="true">·</span>
                        <span className="text-[#64748b] font-mono text-[10px]">
                          {job.job_id.slice(0, 8)}
                        </span>
                      </div>

                      <p
                        className="text-[11px] text-[#475569] mt-1 truncate"
                        title={cleanStagePreview(job.last_log, job.status)}
                      >
                        {cleanStagePreview(job.last_log, job.status)}
                      </p>

                      <div className="flex items-center gap-2 mt-2.5">
                        <button
                          type="button"
                          onClick={() => handleOpen(job)}
                          className="h-7 px-2.5 rounded-md bg-[#0284c7] hover:bg-[#0369a1] text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284c7]/40"
                        >
                          <span>Open Studio</span>
                          <ArrowUpRight size={12} aria-hidden="true" />
                        </button>
                        {onCancelJob && (
                          <button
                            type="button"
                            onClick={(e) => handleStop(e, job.job_id)}
                            disabled={isStopping}
                            className="h-7 px-2.5 rounded-md bg-white border border-[#0f172a]/[0.12] hover:border-red-300 hover:bg-red-50 hover:text-red-700 text-[#475569] text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40"
                          >
                            {isStopping ? (
                              <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Square size={10} aria-hidden="true" />
                            )}
                            <span>{isStopping ? 'Stopping...' : 'Stop'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

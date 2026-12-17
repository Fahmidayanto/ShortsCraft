import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Clock,
  Film,
  Loader2,
  Square,
} from 'lucide-react';
import './ActiveJobsMenu.css';
import { parseJobStage } from './jobStageUtils';

function summarizeCounts(running, queued) {
  const parts = [];
  if (running > 0) parts.push(`${running} running`);
  if (queued > 0) parts.push(`${queued} queued`);
  return parts.join(' · ') || 'Active jobs';
}

function resolveTitle(job) {
  const raw = String(job.title || '').trim();
  if (!raw || /^Video job\s+[0-9a-f]{6,}/i.test(raw)) return 'Untitled video';
  return raw;
}

function formatSeconds(totalSeconds) {
  const total = Math.max(0, Math.floor(totalSeconds));
  if (total < 60) return `${total}s`;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function resolveElapsed(job, parsedElapsed, nowMs) {
  if (parsedElapsed) return parsedElapsed;
  const startedRaw = job.started_at ?? job.startedAt ?? job.created_at ?? job.createdAt;
  if (startedRaw !== undefined && startedRaw !== null) {
    let startedMs = null;
    if (typeof startedRaw === 'number') {
      startedMs = startedRaw < 1e12 ? startedRaw * 1000 : startedRaw;
    } else {
      const parsedDate = Date.parse(startedRaw);
      if (Number.isFinite(parsedDate)) startedMs = parsedDate;
    }
    if (startedMs) {
      return formatSeconds((nowMs - startedMs) / 1000);
    }
  }
  if (Number.isFinite(Number(job.elapsed_seconds))) {
    return formatSeconds(Number(job.elapsed_seconds));
  }
  return null;
}

export default function ActiveJobsMenu({
  jobs = [],
  runningCount = 0,
  queuedCount = 0,
  currentJobId = null,
  onOpenJob,
  onCancelJob,
  isOpen: controlledOpen,
  onOpenChange,
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setIsOpen = useCallback((value) => {
    const next = typeof value === 'function' ? value(isOpen) : value;
    if (onOpenChange) onOpenChange(next);
    else setInternalOpen(next);
  }, [isOpen, onOpenChange]);
  const [confirmingId, setConfirmingId] = useState(null);
  const [stoppingId, setStoppingId] = useState(null);
  const [stopErrors, setStopErrors] = useState({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const menuRef = useRef(null);
  const triggerRef = useRef(null);
  const confirmTimerRef = useRef(null);

  const clearConfirmTimer = useCallback(() => {
    if (confirmTimerRef.current) {
      clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
  }, []);

  const cancelConfirm = useCallback(() => {
    clearConfirmTimer();
    setConfirmingId(null);
  }, [clearConfirmTimer]);

  const startConfirm = useCallback((jobId) => {
    clearConfirmTimer();
    setConfirmingId(jobId);
    confirmTimerRef.current = setTimeout(() => {
      setConfirmingId(null);
      confirmTimerRef.current = null;
    }, 5000);
  }, [clearConfirmTimer]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        cancelConfirm();
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      if (confirmingId) {
        cancelConfirm();
        return;
      }
      setIsOpen(false);
      if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
        triggerRef.current.focus();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, confirmingId, cancelConfirm, setIsOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  useEffect(() => {
    if (jobs.length === 0 && isOpen) {
      setIsOpen(false);
      cancelConfirm();
    }
  }, [jobs.length, isOpen, cancelConfirm, setIsOpen]);

  useEffect(() => () => clearConfirmTimer(), [clearConfirmTimer]);

  const summaryLabel = useMemo(
    () => summarizeCounts(runningCount, queuedCount),
    [runningCount, queuedCount]
  );

  if (!jobs.length) return null;

  const hasRunning = runningCount > 0;

  const handleOpen = (job) => {
    if (onOpenJob) onOpenJob(job);
    cancelConfirm();
    setIsOpen(false);
  };

  const performStop = async (jobId) => {
    if (!onCancelJob || stoppingId) return;
    clearConfirmTimer();
    setConfirmingId(null);
    setStoppingId(jobId);
    setStopErrors((prev) => {
      if (!prev[jobId]) return prev;
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
    try {
      await onCancelJob(jobId);
    } catch (err) {
      setStopErrors((prev) => ({
        ...prev,
        [jobId]: err?.message || 'Could not stop job. Try again.',
      }));
    } finally {
      setStoppingId(null);
    }
  };

  const dismissError = (jobId) => {
    setStopErrors((prev) => {
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
  };

  return (
    <div className="ops-root" ref={menuRef}>
      <button
        type="button"
        ref={triggerRef}
        onClick={() => {
          cancelConfirm();
          setIsOpen((prev) => !prev);
        }}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-controls="active-operations-panel"
        aria-label={`Active operations: ${summaryLabel}`}
        className={`ops-trigger ${hasRunning ? 'is-running' : 'is-queued'}${isOpen ? ' is-open' : ''}`}
      >
        <span className="ops-trigger-dot" aria-hidden="true">
          {hasRunning && <span className="ping" />}
          <span
            className="core"
            style={{ background: hasRunning ? 'var(--ops-status-run-fg)' : 'var(--warn, #d97706)' }}
          />
        </span>
        <span className="ops-trigger-count" aria-live="polite" aria-atomic="true">
          {summaryLabel}
        </span>
        <ChevronDown
          size={13}
          className={`ops-chevron ${isOpen ? 'is-open' : ''}`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          id="active-operations-panel"
          role="dialog"
          aria-label="Active operations"
          className="ops-popover"
        >
          <div className="ops-header">
            <h4 className="ops-header-title">Active Operations</h4>
            <span className="ops-header-count" aria-live="polite" aria-atomic="true">
              {summaryLabel}
            </span>
          </div>

          <ul className="ops-list">
            {jobs.map((job) => {
              const isRunning = job.status === 'processing';
              const isQueued = job.status === 'queued';
              const isCurrent = Boolean(currentJobId && currentJobId === job.job_id);
              const isConfirming = confirmingId === job.job_id;
              const isStopping = stoppingId === job.job_id;
              const stopError = stopErrors[job.job_id];
              const title = resolveTitle(job);
              const shortId = String(job.job_id || '').slice(0, 8);
              const parsedStage = parseJobStage(job.last_log, job.status);
              const elapsed = resolveElapsed(job, parsedStage.elapsed, nowMs);

              const cp = (job.clip_progress && typeof job.clip_progress === 'object') ? job.clip_progress : {};
              const cpTotal = Number(cp.total) || 0;
              const remotionDone = Array.isArray(cp.remotion_done) ? cp.remotion_done.length : 0;
              const cutDone = Array.isArray(cp.cut_done) ? cp.cut_done.length : 0;
              const logClipsReady = Number(job.clips_ready) || 0;
              const effectiveTotal = cpTotal || Number(job.total_clips) || 0;
              const hasClipTotal = effectiveTotal > 0;
              let clipProgress = null;
              let progressCount = 0;
              if (remotionDone > 0 && hasClipTotal) {
                clipProgress = `${remotionDone}/${effectiveTotal} clips`;
                progressCount = remotionDone;
              } else if (cutDone > 0 && hasClipTotal) {
                clipProgress = `${cutDone}/${effectiveTotal} cut`;
                progressCount = cutDone;
              } else if (hasClipTotal) {
                clipProgress = `${Math.min(logClipsReady, effectiveTotal)}/${effectiveTotal} clips`;
                progressCount = Math.min(logClipsReady, effectiveTotal);
              }
              const hasCompletedCount = progressCount > 0;
              const progressPercent = hasClipTotal
                ? Math.max(0, Math.min(100, Math.round((progressCount / effectiveTotal) * 100)))
                : 0;
              const indeterminate = isRunning && !hasCompletedCount;

              return (
                <li
                  key={job.job_id}
                  className={`ops-row ${isCurrent ? 'is-current' : ''} ${isConfirming ? 'is-confirming' : ''} ${isStopping ? 'is-stopping' : ''}`}
                >
                  <div className="ops-row-main">
                    <div className={`ops-icon-tile ${isRunning ? 'is-running' : 'is-queued'}`}>
                      {isRunning ? (
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Clock size={14} aria-hidden="true" />
                      )}
                    </div>

                    <div className="ops-row-body">
                      <div className="ops-row-title-line">
                        <p className="ops-row-title" title={title}>
                          {title}
                        </p>
                        {isCurrent && <span className="ops-viewing-badge">Viewing</span>}
                      </div>

                      <div className="ops-meta">
                        <span className={`ops-status-pill ${isRunning ? 'is-running' : 'is-queued'}`}>
                          {isRunning ? 'Processing' : 'Queued'}
                        </span>
                        {clipProgress && (
                          <span className="ops-meta-clips">
                            <Film size={11} aria-hidden="true" />
                            {clipProgress}
                          </span>
                        )}
                        <span className="ops-meta-id">#{shortId}</span>
                      </div>

                      <div className="ops-telemetry">
                        <div className="ops-telemetry-row">
                          <span className="ops-stage-tag" title={parsedStage.stage}>
                            {parsedStage.stage}
                          </span>
                          <span
                            className="ops-stage-message"
                            title={isStopping ? 'Stopping job...' : parsedStage.message}
                            aria-live="polite"
                            aria-atomic="true"
                          >
                            {isStopping ? 'Stopping job...' : parsedStage.message}
                          </span>
                          {elapsed && <span className="ops-stage-elapsed">{elapsed}</span>}
                        </div>
                        <div
                          className={`ops-progress ${indeterminate ? 'is-indeterminate' : ''}`}
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={hasCompletedCount ? progressPercent : undefined}
                          aria-label="Job progress"
                        >
                          <div
                            className="ops-progress-fill"
                            style={hasCompletedCount ? { width: `${progressPercent}%` } : undefined}
                          />
                        </div>
                      </div>

                      <div className="ops-actions">
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                performStop(job.job_id);
                              }}
                              disabled={isStopping}
                              className="ops-btn ops-btn-danger"
                            >
                              <Square size={10} aria-hidden="true" />
                              <span>Confirm Stop</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                cancelConfirm();
                              }}
                              disabled={isStopping}
                              className="ops-btn ops-btn-ghost"
                            >
                              Keep Running
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpen(job)}
                              className={isCurrent
                                ? 'ops-btn ops-btn-secondary'
                                : 'ops-btn ops-btn-primary'}
                            >
                              <span>{isCurrent ? 'In Studio' : 'Open Studio'}</span>
                              <ArrowRight size={12} aria-hidden="true" />
                            </button>
                            {onCancelJob && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  startConfirm(job.job_id);
                                }}
                                disabled={isStopping}
                                className="ops-btn ops-btn-secondary"
                              >
                                {isStopping ? (
                                  <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                                ) : (
                                  <Square size={10} aria-hidden="true" />
                                )}
                                <span>{isStopping ? 'Stopping...' : (isQueued ? 'Cancel' : 'Stop')}</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>

                      {stopError && (
                        <div className="ops-error" role="alert">
                          <span>{stopError || 'Could not stop job. Try again.'}</span>
                          <span className="ops-error-actions">
                            <button
                              type="button"
                              className="ops-error-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                performStop(job.job_id);
                              }}
                              disabled={isStopping}
                            >
                              Retry Stop
                            </button>
                            <button
                              type="button"
                              className="ops-error-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                dismissError(job.job_id);
                              }}
                            >
                              Dismiss
                            </button>
                          </span>
                        </div>
                      )}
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

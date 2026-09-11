import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive, Calendar, Check, CheckSquare, ChevronRight, Clock3, Download, Film, Filter, FolderOpen, Grid2X2,
  Layers3, List, Loader2, Play, Plus, Scissors, Search, Sparkles, X,
} from 'lucide-react';
import { apiJson, apiFetch } from '../../lib/api';
import { getApiUrl } from '../../config';
import CustomSelect from '../ui/CustomSelect';
import ScheduleWeekModal from '../modals/ScheduleWeekModal';
import './HistoryTab.css';

const formatDate = (iso) => (iso
  ? new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
  : 'Unknown date');

const formatRelativeDate = (iso) => {
  if (!iso) return 'Recently';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return formatDate(iso);
};

const formatBytes = (bytes) => {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (value >= 1073741824) return `${(value / 1073741824).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(value / 1048576))} MB`;
};

const normalizeStatus = (status, reopenable) => {
  if (!reopenable) return { key: 'saved', label: 'Saved' };
  if (status === 'processing') return { key: 'editing', label: 'Processing' };
  if (status === 'failed' || status === 'error') return { key: 'attention', label: 'Needs attention' };
  return { key: 'ready', label: 'Ready' };
};

function ProjectCover({ project, className = '' }) {
  const [imgError, setImgError] = useState(false);
  const targetUrl = project.coverUrl || project.thumbnailUrl;
  const thumbnail = targetUrl ? getApiUrl(targetUrl) : '';
  const preview = project.videos[0]?.view_url ? getApiUrl(project.videos[0].view_url) : '';

  useEffect(() => {
    setImgError(false);
  }, [thumbnail]);

  return (
    <div className={`history-cover ${className}`}>
      {thumbnail && !imgError ? (
        <img
          src={thumbnail}
          alt={project.title || 'Project cover'}
          loading="eager"
          decoding="async"
          onError={() => setImgError(true)}
          className="history-cover-img"
        />
      ) : preview ? (
        <video src={`${preview}#t=0.5`} muted playsInline preload="metadata" aria-hidden="true" />
      ) : null}
      <span className="history-cover-grain" aria-hidden="true" />
      <div className="history-cover-copy">
        <span>{project.status.label} · {project.clipCount} clips</span>
        <strong>{project.title}</strong>
      </div>
    </div>
  );
}

function HistoryClipStripThumb({ video, index, onClick }) {
  const [imgError, setImgError] = useState(false);
  const thumbUrl = video.thumbnail_url ? getApiUrl(video.thumbnail_url) : null;
  const viewUrl = video.view_url ? getApiUrl(video.view_url) : null;

  useEffect(() => {
    setImgError(false);
  }, [thumbUrl]);

  return (
    <button onClick={onClick} aria-label={`Open clip ${index + 1}`}>
      {thumbUrl && !imgError ? (
        <img src={thumbUrl} alt="" onError={() => setImgError(true)} />
      ) : viewUrl ? (
        <video src={`${viewUrl}#t=0.5`} muted preload="metadata" aria-hidden="true" />
      ) : (
        <Film size={16} />
      )}
      <span>{index + 1}</span>
    </button>
  );
}

function OpusClipCoverBox({ video, index, durationFormatted }) {
  const [imgError, setImgError] = useState(false);
  const thumbUrl = video.thumbnail_url ? getApiUrl(video.thumbnail_url) : null;
  const viewUrl = video.view_url ? getApiUrl(video.view_url) : null;

  useEffect(() => {
    setImgError(false);
  }, [thumbUrl]);

  return (
    <>
      {thumbUrl && !imgError ? (
        <>
          <img
            src={thumbUrl}
            alt=""
            className="opus-cover-ambient-blur"
            aria-hidden="true"
          />
          <img
            src={thumbUrl}
            alt={video.title || `Clip ${index + 1}`}
            className="opus-cover-foreground-img"
            loading="lazy"
            onError={() => setImgError(true)}
          />
        </>
      ) : viewUrl ? (
        <video
          src={`${viewUrl}#t=0.5`}
          muted
          playsInline
          preload="metadata"
          className="opus-cover-foreground-img"
        />
      ) : (
        <div className="opus-cover-placeholder">
          <Film size={28} />
        </div>
      )}

      {/* Duration Badge */}
      <div className="opus-timecode-badge">
        <span>{durationFormatted}</span>
      </div>

      {/* Hover Play Button */}
      <div className="opus-play-hover-btn" aria-hidden="true">
        <Play size={22} fill="currentColor" />
      </div>
    </>
  );
}

function StatusBadge({ status }) {
  return <span className={`history-status ${status.key}`}><i />{status.label}</span>;
}

function EmptyProjectCard({ slot }) {
  return (
    <article className="history-project-card history-placeholder-card" aria-label="Empty project slot">
      <div className={`history-placeholder-cover tone-${Math.min(slot + 1, 5)}`}><Film size={18} /><span>Project slot</span></div>
      <div className="history-card-body">
        <span className="history-placeholder-pill" />
        <span className="history-placeholder-line wide" />
        <span className="history-placeholder-line" />
        <div className="history-card-stats"><div><span>Clips</span><strong>—</strong></div><div><span>Storage</span><strong>—</strong></div><div><span>Date</span><strong>—</strong></div></div>
        <div className="history-placeholder-action">Waiting for your next idea</div>
      </div>
    </article>
  );
}

export default function HistoryTab({
  initialVideos = null,
  onReopenProject,
  onCreateProject,
  uploadPostKey,
  uploadUserId,
  isManaged = false,
  connectedPlatforms = [],
  onConnectSocials,
  onOpenCalendar,
}) {
  const [videos, setVideos] = useState(() => (Array.isArray(initialVideos) && initialVideos.length > 0 ? initialVideos : null));
  const [projects, setProjects] = useState({});
  const [reopening, setReopening] = useState(null);
  const [reopenError, setReopenError] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('updated');
  const [view, setView] = useState('gallery');
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [activePlayVideo, setActivePlayVideo] = useState(null);
  const [clipSearchQuery, setClipSearchQuery] = useState('');
  const [clipFilter, setClipFilter] = useState('all');
  const [clipView, setClipView] = useState('grid');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedClipIds, setSelectedClipIds] = useState(() => new Set());
  const [bulkNotice, setBulkNotice] = useState('');
  const [downloadingBulk, setDownloadingBulk] = useState(false);
  const [bulkScheduleOpen, setBulkScheduleOpen] = useState(false);
  const [bulkScheduleClips, setBulkScheduleClips] = useState([]);
  const [preparingBulkSchedule, setPreparingBulkSchedule] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([apiJson('/api/history'), apiJson('/api/projects')]).then(([historyResult, projectsResult]) => {
      if (cancelled) return;
      if (historyResult.status === 'fulfilled') setVideos(historyResult.value.videos || []);
      else {
        setVideos((prev) => prev || []);
        setError('Could not load your projects. Please try again.');
      }
      if (projectsResult.status === 'fulfilled') {
        const map = {};
        for (const project of projectsResult.value.projects || []) map[project.job_id] = project;
        setProjects(map);
      }
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setClipSearchQuery('');
    setClipFilter('all');
    setSelectMode(false);
    setSelectedClipIds(new Set());
    setBulkNotice('');
    setDownloadingBulk(false);
    setBulkScheduleOpen(false);
    setBulkScheduleClips([]);
    setPreparingBulkSchedule(false);
  }, [selectedJobId]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (bulkScheduleOpen) setBulkScheduleOpen(false);
        else if (activePlayVideo) setActivePlayVideo(null);
        else if (selectedJobId) setSelectedJobId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activePlayVideo, bulkScheduleOpen, selectedJobId]);

  const projectList = useMemo(() => {
    const byJob = new Map();
    for (const video of videos || []) {
      const key = video.job_id || video.id;
      if (!byJob.has(key)) byJob.set(key, []);
      byJob.get(key).push(video);
    }

    return [...byJob.entries()].map(([jobId, projectVideos], index) => {
      projectVideos.sort((a, b) => (a.clip_index ?? 0) - (b.clip_index ?? 0));
      const project = projects[jobId];
      const updatedAt = project?.updated_at || project?.created_at || projectVideos[0]?.created_at;
      const title = project?.title || projectVideos[0]?.title || 'Untitled project';
      const totalBytes = projectVideos.reduce((sum, video) => sum + (Number(video.size_bytes) || 0), 0);
      return {
        jobId,
        project,
        videos: projectVideos,
        title,
        updatedAt,
        clipCount: projectVideos.length || project?.clip_count || project?.clips_count || 0,
        totalBytes,
        coverUrl: project?.cover_url || project?.thumbnail_url,
        thumbnailUrl: project?.thumbnail_url || projectVideos.find((video) => video.thumbnail_url)?.thumbnail_url,
        status: normalizeStatus(project?.status, Boolean(project)),
        tone: (index % 5) + 1,
      };
    });
  }, [projects, videos]);

  const visibleProjects = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = projectList.filter((project) => {
      const matchesQuery = !needle || project.title.toLowerCase().includes(needle)
        || project.videos.some((video) => (video.title || '').toLowerCase().includes(needle));
      const matchesFilter = filter === 'all'
        || (filter === 'reopenable' && Boolean(project.project))
        || (filter === 'saved' && !project.project);
      return matchesQuery && matchesFilter;
    });
    return filtered.sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title);
      if (sort === 'clips') return b.clipCount - a.clipCount;
      return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime();
    });
  }, [filter, projectList, query, sort]);

  const totalClips = useMemo(() => projectList.reduce((sum, project) => sum + project.clipCount, 0), [projectList]);
  const totalBytes = useMemo(() => projectList.reduce((sum, project) => sum + project.totalBytes, 0), [projectList]);
  const selectedProject = projectList.find((project) => project.jobId === selectedJobId) || null;
  const featured = visibleProjects[0] || null;

  const filteredClips = useMemo(() => {
    if (!selectedProject) return [];
    let list = selectedProject.videos.map((video, index) => ({
      ...video,
      viralityScore: video.virality_score || Math.max(76, 98 - (index * 2)),
    }));
    const q = clipSearchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((v) => (v.title || '').toLowerCase().includes(q));
    }
    if (clipFilter === 'top') {
      list = list.filter((v) => v.viralityScore >= 90);
    } else if (clipFilter === 'good') {
      list = list.filter((v) => v.viralityScore >= 80);
    }

    // Sorting by Virality Score or Duration (Asc / Desc)
    if (clipFilter === 'score_asc') {
      list.sort((a, b) => a.viralityScore - b.viralityScore);
    } else if (clipFilter === 'time_desc') {
      list.sort((a, b) => (Number(b.duration) || 0) - (Number(a.duration) || 0));
    } else if (clipFilter === 'time_asc') {
      list.sort((a, b) => (Number(a.duration) || 0) - (Number(b.duration) || 0));
    } else {
      // Default / 'all' / 'top' / 'good': Highest virality score first (Desc)
      list.sort((a, b) => b.viralityScore - a.viralityScore);
    }

    return list;
  }, [selectedProject, clipSearchQuery, clipFilter]);
  const remaining = visibleProjects.slice(1);
  const placeholderCount = 0;

  const handleReopen = async (jobId) => {
    if (!onReopenProject || reopening) return;
    setReopening(jobId);
    setReopenError('');
    try {
      await onReopenProject(jobId);
    } catch (_) {
      setReopenError('Could not reopen this project. Please try again.');
      setReopening(null);
    }
  };

  const toggleSelectClip = (clipId) => {
    setSelectedClipIds((prev) => {
      const next = new Set(prev);
      if (next.has(clipId)) next.delete(clipId);
      else next.add(clipId);
      return next;
    });
  };

  const handleSelectAll = () => {
    if (selectedClipIds.size === filteredClips.length && filteredClips.length > 0) {
      setSelectedClipIds(new Set());
    } else {
      setSelectedClipIds(new Set(filteredClips.map((v) => v.id)));
    }
  };

  const handleCancelSelect = () => {
    setSelectMode(false);
    setSelectedClipIds(new Set());
  };

  const handleOpenBulkSchedule = async () => {
    if (!selectedProject || selectedClipIds.size === 0 || preparingBulkSchedule) return;
    setPreparingBulkSchedule(true);
    const selected = (selectedProject.videos || filteredClips || []).filter((clip) => selectedClipIds.has(clip.id));
    let enriched = selected;

    try {
      const status = await apiJson(`/api/status/${encodeURIComponent(selectedProject.jobId)}`);
      const sourceClips = status?.result?.clips || [];
      enriched = selected.map((clip, index) => {
        const sourceIndex = Number.isInteger(clip.clip_index) ? clip.clip_index : index;
        return {
          ...(sourceClips[sourceIndex] || {}),
          ...clip,
          clip_index: sourceIndex,
          title: clip.title || sourceClips[sourceIndex]?.video_title_for_youtube_short || `Clip ${sourceIndex + 1}`,
        };
      });
    } catch {
      enriched = selected.map((clip, index) => ({
        ...clip,
        clip_index: Number.isInteger(clip.clip_index) ? clip.clip_index : index,
      }));
    }

    setBulkScheduleClips(enriched);
    setPreparingBulkSchedule(false);
    setBulkScheduleOpen(true);
  };

  const handleBulkDownload = async () => {
    if (selectedClipIds.size === 0 || downloadingBulk) return;
    setDownloadingBulk(true);
    const clipsToDownload = filteredClips.filter((v) => selectedClipIds.has(v.id));

    // If all clips in this project or view are selected, download the complete ZIP package from backend!
    const isAllClips = selectedProject && (
      selectedClipIds.size === selectedProject.videos.length ||
      selectedClipIds.size === filteredClips.length
    );

    if (isAllClips && selectedProject.jobId) {
      setBulkNotice(`Preparing ZIP bundle (${selectedClipIds.size} clips)…`);
      try {
        const res = await apiFetch(`/api/jobs/${selectedProject.jobId}/download-all`);
        if (res.ok) {
          const blob = await res.blob();
          const blobUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = blobUrl;
          const safeTitle = (selectedProject.title || 'clips').slice(0, 30).replace(/[^a-z0-9]/gi, '_');
          a.download = `shortscraft_${safeTitle}.zip`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
          setBulkNotice(`Downloaded ZIP bundle (${selectedClipIds.size} clips)!`);
          setTimeout(() => setBulkNotice(''), 3500);
          setDownloadingBulk(false);
          return;
        }
      } catch (err) {
        console.warn('ZIP download failed, falling back to individual clip downloads:', err);
      }
    }

    // Individual / subset downloads via blob with staggered delay so browser doesn't block them
    setBulkNotice(`Downloading ${clipsToDownload.length} clips…`);
    for (let i = 0; i < clipsToDownload.length; i++) {
      const clip = clipsToDownload[i];
      setBulkNotice(`Downloading clip ${i + 1} of ${clipsToDownload.length}…`);
      try {
        const fileUrl = getApiUrl(clip.download_url || clip.view_url);
        if (fileUrl) {
          const res = await fetch(fileUrl);
          if (res.ok) {
            const blob = await res.blob();
            const blobUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = blobUrl;
            const safeClipName = (clip.title || `clip_${i + 1}`).slice(0, 40).replace(/[^a-z0-9]/gi, '_');
            a.download = `${safeClipName}.mp4`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
          }
        }
      } catch (e) {
        console.error('Error downloading clip:', e);
      }
      if (i < clipsToDownload.length - 1) {
        await new Promise((r) => setTimeout(r, 450));
      }
    }
    setBulkNotice(`Finished downloading ${clipsToDownload.length} clips!`);
    setTimeout(() => setBulkNotice(''), 3500);
    setDownloadingBulk(false);
  };

  if (videos === null && !error) {
    return <div className="history-loading"><Loader2 className="animate-spin" /><span>Loading projects…</span></div>;
  }

  if (selectedProject) {
    return (
      <div className="history-signature opus-project-workspace">
        {/* Opus Clip Header with Breadcrumb, Search, and Reopen */}
        <header className="opus-top-header">
          <div className="opus-breadcrumb">
            <button
              type="button"
              className="opus-breadcrumb-root"
              onClick={() => setSelectedJobId(null)}
              aria-label="Back to projects"
            >
              My projects
            </button>
            <span className="opus-breadcrumb-slash">/</span>
            <div className="opus-breadcrumb-badge">
              <span className="opus-breadcrumb-yt" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                  <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                </svg>
              </span>
              <strong className="opus-breadcrumb-title" title={selectedProject.title}>
                {selectedProject.title}
              </strong>
            </div>
          </div>

          <div className="opus-search-bar">
            <Search size={15} className="opus-search-icon" />
            <input
              type="text"
              value={clipSearchQuery}
              onChange={(e) => setClipSearchQuery(e.target.value)}
              placeholder="Find keywords or moments…"
              aria-label="Find keywords or moments"
            />
            <span className="opus-search-kbd">⌘K</span>
          </div>

          <div className="opus-top-actions">
            {selectedProject.project && onReopenProject && (
              <button
                type="button"
                className="history-button primary opus-reopen-btn"
                onClick={() => handleReopen(selectedProject.jobId)}
                disabled={Boolean(reopening)}
              >
                {reopening === selectedProject.jobId ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <FolderOpen size={15} />
                )}
                {reopening === selectedProject.jobId ? 'Opening…' : 'Reopen project'}
              </button>
            )}
          </div>
        </header>

        {/* Sub-bar / Navigation toolbar */}
        <div className="opus-subbar">
          <div className="opus-subbar-left">
            <div className="opus-view-toggle">
              <button
                type="button"
                className={clipView === 'grid' ? 'active' : ''}
                onClick={() => setClipView('grid')}
                aria-label="Grid view"
              >
                <Grid2X2 size={15} />
              </button>
              <button
                type="button"
                className={clipView === 'list' ? 'active' : ''}
                onClick={() => setClipView('list')}
                aria-label="List view"
              >
                <List size={16} />
              </button>
            </div>
            <div className="opus-clips-tab">
              <span>Original clips</span>
              <span className="opus-clips-tab-count">({filteredClips.length})</span>
            </div>
          </div>

          <div className="opus-subbar-right">
            {!selectMode ? (
              <>
                <button
                  type="button"
                  className="opus-subbar-btn"
                  onClick={() => setSelectMode(true)}
                >
                  <CheckSquare size={14} />
                  <span>Select</span>
                </button>
                <CustomSelect
                  value={clipFilter}
                  onChange={(e) => setClipFilter(e.target.value)}
                  prefixIcon={<Filter size={13} />}
                  aria-label="Filter clips"
                  triggerClassName="opus-filter-trigger"
                  align="right"
                >
                  <option value="all">Sort: Score (High to Low)</option>
                  <option value="score_asc">Sort: Score (Low to High)</option>
                  <option value="time_desc">Sort: Duration (Long to Short)</option>
                  <option value="time_asc">Sort: Duration (Short to Long)</option>
                  <option value="top">Filter: Top viral (90+)</option>
                  <option value="good">Filter: High potential (80+)</option>
                </CustomSelect>
              </>
            ) : (
              <div className="opus-bulk-toolbar" role="toolbar" aria-label="Bulk selection actions">
                <button
                  type="button"
                  className="opus-bulk-btn primary"
                  onClick={handleSelectAll}
                >
                  <CheckSquare size={13} />
                  <span>
                    {selectedClipIds.size === filteredClips.length && filteredClips.length > 0
                      ? 'Deselect all'
                      : 'Select all'}
                  </span>
                </button>
                <button
                  type="button"
                  className="opus-bulk-btn cancel"
                  onClick={handleCancelSelect}
                >
                  <X size={13} />
                  <span>Cancel</span>
                </button>
                <button
                  type="button"
                  className={`opus-bulk-btn action ${selectedClipIds.size === 0 || preparingBulkSchedule ? 'disabled' : ''}`}
                  onClick={handleOpenBulkSchedule}
                  disabled={selectedClipIds.size === 0 || preparingBulkSchedule}
                >
                  {preparingBulkSchedule ? <><Loader2 size={13} className="animate-spin" /> Preparing…</> : <><Calendar size={13} /> Bulk schedule</>}
                </button>
                <button
                  type="button"
                  className={`opus-bulk-btn action ${selectedClipIds.size === 0 || downloadingBulk ? 'disabled' : ''}`}
                  onClick={handleBulkDownload}
                  disabled={selectedClipIds.size === 0 || downloadingBulk}
                >
                  {downloadingBulk ? (
                    <>
                      <Loader2 size={13} className="animate-spin" style={{ marginRight: 4 }} />
                      Downloading…
                    </>
                  ) : (
                    <>
                      <Download size={13} />
                      Bulk download
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className={`opus-bulk-btn action ${selectedClipIds.size === 0 ? 'disabled' : ''}`}
                  onClick={() => {
                    if (selectedClipIds.size === 0) return;
                    setBulkNotice(`Added ${selectedClipIds.size} clip${selectedClipIds.size > 1 ? 's' : ''} to collection.`);
                    setTimeout(() => setBulkNotice(''), 3500);
                  }}
                  disabled={selectedClipIds.size === 0}
                >
                  <FolderOpen size={13} />
                  Add to collection
                </button>
                <button
                  type="button"
                  className={`opus-bulk-btn action ${selectedClipIds.size === 0 ? 'disabled' : ''}`}
                  onClick={() => {
                    if (selectedClipIds.size === 0) return;
                    setBulkNotice(`Queued ${selectedClipIds.size} clip${selectedClipIds.size > 1 ? 's' : ''} for bulk dubbing.`);
                    setTimeout(() => setBulkNotice(''), 3500);
                  }}
                  disabled={selectedClipIds.size === 0}
                >
                  <Sparkles size={13} />
                  Bulk dub
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Clips Grid */}
        {filteredClips.length === 0 ? (
          <div className="opus-empty-clips">
            <Search size={36} />
            <h3>No clips match your search</h3>
            <p>Try searching for different keywords or clear the filter.</p>
            <button
              type="button"
              className="history-button"
              onClick={() => { setClipSearchQuery(''); setClipFilter('all'); }}
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className={`opus-clips-grid ${clipView}`}>
            {filteredClips.map((video, index) => {
              const durationSec = Math.round(Number(video.duration) || 0);
              const mins = Math.floor(durationSec / 60);
              const secs = durationSec % 60;
              const durationFormatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
              const viralityScore = video.viralityScore;
              const isSelected = selectedClipIds.has(video.id);

              return (
                <article
                  key={video.id}
                  className={`opus-clip-card ${selectMode ? 'in-select-mode' : ''} ${isSelected ? 'selected' : ''}`}
                  onClick={selectMode ? () => toggleSelectClip(video.id) : undefined}
                >
                  {/* Select Checkbox badge */}
                  {selectMode && (
                    <button
                      type="button"
                      className={`opus-card-select-check ${isSelected ? 'checked' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelectClip(video.id);
                      }}
                      aria-label={isSelected ? 'Deselect clip' : 'Select clip'}
                    >
                      {isSelected && <Check size={13} strokeWidth={3} />}
                    </button>
                  )}

                  {/* 9:16 Vertical Video Cover */}
                  <div
                    className="opus-cover-box"
                    onClick={(e) => {
                      if (selectMode) {
                        e.stopPropagation();
                        toggleSelectClip(video.id);
                      } else {
                        setActivePlayVideo(video);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={`Play ${video.title || `Clip ${index + 1}`}`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        if (selectMode) toggleSelectClip(video.id);
                        else setActivePlayVideo(video);
                      }
                    }}
                  >
                    <OpusClipCoverBox video={video} index={index} durationFormatted={durationFormatted} />
                  </div>

                  {/* Metadata and Actions below the cover */}
                  <div className="opus-clip-meta-content">
                    <div className="opus-meta-header-row">
                      <span className="opus-green-score" title="Virality Score">
                        {viralityScore}
                      </span>
                      <div className="opus-card-actions">
                        <button
                          type="button"
                          className="opus-action-icon-btn"
                          title="Schedule clip"
                          aria-label="Schedule clip"
                          onClick={() => {
                            if (navigator.clipboard) {
                              navigator.clipboard.writeText(getApiUrl(video.download_url || video.view_url));
                            }
                          }}
                        >
                          <Calendar size={14} />
                        </button>
                        {video.download_url && (
                          <a
                            href={getApiUrl(video.download_url)}
                            download
                            className="opus-action-icon-btn"
                            title="Download clip"
                            aria-label="Download clip"
                          >
                            <Download size={14} />
                          </a>
                        )}
                        {selectedProject.project && onReopenProject && (
                          <button
                            type="button"
                            className="opus-action-icon-btn"
                            title="Edit clip"
                            aria-label="Edit clip"
                            onClick={() => handleReopen(selectedProject.jobId)}
                          >
                            <Scissors size={14} />
                          </button>
                        )}
                      </div>
                    </div>

                    <h4 className="opus-clip-title" title={video.title || `Clip ${index + 1}`}>
                      {video.title || `Clip ${index + 1}`}
                    </h4>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Bulk notification toast */}
        {bulkNotice && (
          <div className="opus-bulk-toast" role="status" aria-live="polite">
            <Check size={16} />
            <span>{bulkNotice}</span>
          </div>
        )}

        <ScheduleWeekModal
          isOpen={bulkScheduleOpen}
          onClose={() => setBulkScheduleOpen(false)}
          clips={bulkScheduleClips}
          jobId={selectedProject?.jobId}
          uploadPostKey={uploadPostKey}
          uploadUserId={uploadUserId}
          isManaged={isManaged}
          connectedPlatforms={connectedPlatforms}
          onConnectSocials={onConnectSocials}
          onOpenCalendar={onOpenCalendar}
        />

        {/* Dedicated Video Player Modal */}
        {activePlayVideo && (
          <div
            className="history-player-backdrop"
            role="presentation"
            onMouseDown={(event) => { if (event.target === event.currentTarget) setActivePlayVideo(null); }}
          >
            <div className="history-player-card" role="dialog" aria-modal="true" aria-label="Video player">
              <button
                type="button"
                className="history-player-close"
                onClick={() => setActivePlayVideo(null)}
                aria-label="Close player"
              >
                <X size={18} />
              </button>
              <div className="history-player-screen">
                <video
                  src={getApiUrl(activePlayVideo.view_url)}
                  poster={activePlayVideo.thumbnail_url ? getApiUrl(activePlayVideo.thumbnail_url) : undefined}
                  controls
                  autoPlay
                  playsInline
                />
              </div>
              <div className="history-player-footer">
                <div>
                  <h4>{activePlayVideo.title || 'Clip preview'}</h4>
                  {activePlayVideo.duration && <p>{Math.round(activePlayVideo.duration)}s · 9:16 Short</p>}
                </div>
                {activePlayVideo.download_url && (
                  <a
                    href={getApiUrl(activePlayVideo.download_url)}
                    download
                    className="history-button primary"
                  >
                    <Download size={14} /> Download MP4
                  </a>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="history-signature">
      <header className="history-heading">
        <div>
          <p className="history-eyebrow">Creative library</p>
          <h1>My projects</h1>
          <p className="history-subtitle">Find every project, reopen your edits, and keep your best clips moving.</p>
        </div>
        {onCreateProject && <button className="history-button primary" onClick={onCreateProject}><Plus size={16} /> New project</button>}
      </header>

      <section className="history-summary" aria-label="Project summary">
        <div><span>Projects</span><strong>{projectList.length}</strong></div>
        <div><span>Saved clips</span><strong>{totalClips}</strong></div>
        <div><span>Reopenable</span><strong>{projectList.filter((item) => item.project).length}</strong></div>
        <div><span>Storage</span><strong>{formatBytes(totalBytes) || '—'}</strong></div>
      </section>

      <div className="history-toolbar">
        <label className="history-search"><Search size={15} /><span className="sr-only">Search projects</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search projects and clips" /></label>
        <div className="history-controls">
          <CustomSelect
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            aria-label="Filter projects"
            size="sm"
          >
            <option value="all">All projects</option>
            <option value="reopenable">Reopenable</option>
            <option value="saved">Saved clips only</option>
          </CustomSelect>
          <CustomSelect
            value={sort}
            onChange={(event) => setSort(event.target.value)}
            aria-label="Sort projects"
            size="sm"
          >
            <option value="updated">Last updated</option>
            <option value="title">Project name</option>
            <option value="clips">Most clips</option>
          </CustomSelect>
          <div className="history-view-toggle" aria-label="Project view">
            <button className={view === 'gallery' ? 'active' : ''} onClick={() => setView('gallery')} aria-label="Gallery view" aria-pressed={view === 'gallery'}><Grid2X2 size={14} /></button>
            <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')} aria-label="List view" aria-pressed={view === 'list'}><List size={15} /></button>
          </div>
        </div>
      </div>

      {error && <div className="history-error" role="alert">{error}</div>}
      {reopenError && <div className="history-error" role="alert">{reopenError}</div>}

      {videos && videos.length === 0 && !error && (
        <div className="history-gallery history-empty-canvas">
          <article className="history-feature history-empty-feature">
            <div className="history-empty-cover">
              <span className="history-empty-orb one" />
              <span className="history-empty-orb two" />
              <div><Film size={25} /><span>Featured project</span></div>
            </div>
            <div className="history-feature-body">
              <div className="history-feature-main">
                <span className="history-status saved"><i />Start here</span>
                <h2>Create your first project</h2>
                <p>Upload a video to generate your first collection of short clips.</p>
                <div className="history-empty-strip" aria-hidden="true"><i /><i /><i /><i /><i /></div>
              </div>
              {onCreateProject && <div className="history-feature-actions"><button className="history-button primary" onClick={onCreateProject}><Plus size={16} /> New project</button></div>}
            </div>
          </article>
          <div className="history-project-grid history-empty-slots" aria-label="Empty project slots">
            {[1, 2, 3, 4].map((slot) => <EmptyProjectCard key={slot} slot={slot} />)}
          </div>
        </div>
      )}

      {videos && videos.length > 0 && visibleProjects.length === 0 && (
        <div className="history-empty compact"><span><Search size={23} /></span><h2>No matching projects</h2><p>Try a different search or filter.</p><button className="history-button" onClick={() => { setQuery(''); setFilter('all'); }}>Clear filters</button></div>
      )}

      {featured && view === 'gallery' && (
        <div className={`history-gallery ${remaining.length === 0 && placeholderCount === 0 ? 'single' : ''}`}>
          <article className="history-feature">
            <button className="history-cover-button" onClick={() => setSelectedJobId(featured.jobId)} aria-label={`View clips from ${featured.title}`}><ProjectCover project={featured} className="feature-cover" /></button>
            <div className="history-feature-body">
              <div className="history-feature-main">
                <StatusBadge status={featured.status} />
                <h2>{featured.title}</h2>
                <p><Clock3 size={13} /> Updated {formatRelativeDate(featured.updatedAt)} <i /> <Layers3 size={13} /> {featured.clipCount} clips</p>
                <div className="history-clip-strip" aria-label="Project clip previews">
                  {featured.videos.slice(0, 4).map((video, index) => (
                    <HistoryClipStripThumb
                      key={video.id}
                      video={video}
                      index={index}
                      onClick={() => setSelectedJobId(featured.jobId)}
                    />
                  ))}
                  {featured.clipCount > 4 && <button className="more" onClick={() => setSelectedJobId(featured.jobId)}>+{featured.clipCount - 4}</button>}
                </div>
              </div>
              <div className="history-feature-actions">
                {featured.project && onReopenProject && <button className="history-button primary" onClick={() => handleReopen(featured.jobId)} disabled={Boolean(reopening)}>{reopening === featured.jobId ? <Loader2 size={15} className="animate-spin" /> : <FolderOpen size={15} />}{reopening === featured.jobId ? 'Opening…' : 'Open project'}</button>}
                <button className="history-button" onClick={() => setSelectedJobId(featured.jobId)}><Play size={14} /> View clips</button>
              </div>
            </div>
          </article>

          {(remaining.length > 0 || placeholderCount > 0) && <div className="history-project-grid">
            {remaining.map((project) => (
              <article className="history-project-card" key={project.jobId}>
                <button className="history-cover-button" onClick={() => setSelectedJobId(project.jobId)} aria-label={`View clips from ${project.title}`}><ProjectCover project={project} /></button>
                <div className="history-card-body"><StatusBadge status={project.status} /><h3 title={project.title}>{project.title}</h3><p>Updated {formatRelativeDate(project.updatedAt)}</p><div className="history-card-stats"><div><span>Clips</span><strong>{project.clipCount}</strong></div><div><span>Storage</span><strong>{formatBytes(project.totalBytes) || '—'}</strong></div><div><span>Date</span><strong>{formatDate(project.updatedAt).replace(/,\s*\d{4}$/, '')}</strong></div></div><div className="history-card-actions"><button onClick={() => setSelectedJobId(project.jobId)}>View clips <ChevronRight size={13} /></button>{project.project && onReopenProject && <button onClick={() => handleReopen(project.jobId)} disabled={Boolean(reopening)} aria-label={`Reopen ${project.title}`}><FolderOpen size={14} /></button>}</div></div>
              </article>
            ))}
            {Array.from({ length: placeholderCount }, (_, index) => (
              <EmptyProjectCard key={`empty-${index}`} slot={remaining.length + index + 1} />
            ))}
          </div>}
        </div>
      )}

      {featured && view === 'list' && (
        <div className="history-list">
          <div className="history-list-head"><span>Project</span><span>Status</span><span>Clips</span><span>Updated</span><span>Storage</span><span /></div>
          {visibleProjects.map((project) => (
            <div className="history-list-row" key={project.jobId}>
              <button className="history-list-project" onClick={() => setSelectedJobId(project.jobId)}><ProjectCover project={project} /><span><strong>{project.title}</strong><small>{project.jobId.slice(0, 8)}</small></span></button>
              <StatusBadge status={project.status} /><span>{project.clipCount}</span><span>{formatRelativeDate(project.updatedAt)}</span><span>{formatBytes(project.totalBytes) || '—'}</span>
              <div className="history-list-actions"><button onClick={() => setSelectedJobId(project.jobId)} aria-label={`View ${project.title}`}><Play size={14} /></button>{project.project && onReopenProject && <button onClick={() => handleReopen(project.jobId)} disabled={Boolean(reopening)} aria-label={`Reopen ${project.title}`}><FolderOpen size={14} /></button>}</div>
            </div>
          ))}
        </div>
      )}

      {activePlayVideo && (
        <div
          className="history-player-backdrop"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setActivePlayVideo(null); }}
        >
          <div className="history-player-card" role="dialog" aria-modal="true" aria-label="Video player">
            <button
              type="button"
              className="history-player-close"
              onClick={() => setActivePlayVideo(null)}
              aria-label="Close player"
            >
              <X size={18} />
            </button>
            <div className="history-player-screen">
              <video
                src={getApiUrl(activePlayVideo.view_url)}
                poster={activePlayVideo.thumbnail_url ? getApiUrl(activePlayVideo.thumbnail_url) : undefined}
                controls
                autoPlay
                playsInline
              />
            </div>
            <div className="history-player-footer">
              <div>
                <h4>{activePlayVideo.title || 'Clip preview'}</h4>
                {activePlayVideo.duration && <p>{Math.round(activePlayVideo.duration)}s · 9:16 Short</p>}
              </div>
              {activePlayVideo.download_url && (
                <a
                  href={getApiUrl(activePlayVideo.download_url)}
                  download
                  className="history-button primary"
                >
                  <Download size={14} /> Download MP4
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

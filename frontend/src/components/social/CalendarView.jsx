import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { apiJson } from '../../lib/api';
import { getApiUrl } from '../../config';
import CustomSelect from '../ui/CustomSelect';
import ScheduleWeekModal from '../modals/ScheduleWeekModal';
import './CalendarSocial.css';

const PLATFORMS = {
  tiktok:    { label: 'TikTok',    color: 'var(--tt)' },
  instagram: { label: 'Instagram', color: 'var(--ig)' },
  youtube:   { label: 'YouTube',   color: 'var(--yt)' },
  facebook:  { label: 'Facebook',  color: 'var(--fb)' },
  x:         { label: 'X',         color: 'var(--x)' },
};

const TikTokIcon = ({ size = 16 }) => (
  <svg viewBox="0 0 256 290" width={size} height={size} aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
    <path d="M189.720224,104.421475 C208.398189,117.766281 231.279538,125.618095 255.992548,125.618095 L255.992548,78.0872726 C251.315611,78.0882654 246.650588,77.6008156 242.074913,76.6318726 L242.074913,114.045382 C217.363889,114.045382 194.485518,106.193568 175.80259,92.8497541 L175.80259,189.846306 C175.80259,238.368905 136.447224,277.701437 87.902784,277.701437 C69.7897057,277.701437 52.9543216,272.228299 38.9691786,262.841664 C54.9309256,279.153859 77.1908018,289.273158 101.81744,289.273158 C150.364858,289.273158 189.72221,249.940626 189.72221,201.416041 L189.72221,104.421475 L189.720224,104.421475 Z M206.889179,56.4687254 C197.343701,46.0456391 191.076347,32.5757434 189.720224,17.6842019 L189.720224,11.5707278 L176.531282,11.5707278 C179.851103,30.497877 191.174632,46.6681056 206.889179,56.4687254 L206.889179,56.4687254 Z M69.6735517,225.606854 C64.3403943,218.617757 61.4583846,210.068027 61.4712906,201.277053 C61.4712906,179.084685 79.472186,161.090739 101.680438,161.090739 C105.819294,161.089747 109.933331,161.723134 113.877603,162.974023 L113.877603,114.380938 C109.268175,113.749536 104.616057,113.481488 99.9659254,113.579773 L99.9659254,151.402303 C96.0186741,150.151413 91.9026521,149.516041 87.7628035,149.520012 C65.5545513,149.520012 47.5546487,167.511972 47.5546487,189.707318 C47.5546487,205.401018 56.552118,218.98806 69.6735517,225.606854 Z" fill="#FE2C55"/>
    <path d="M175.80259,92.8487613 C194.485518,106.192575 217.363889,114.044389 242.074913,114.044389 L242.074913,76.6308799 C228.281375,73.6942679 216.070311,66.4897401 206.889179,56.4687254 C191.173639,46.6671128 179.851103,30.4968842 176.531282,11.5707278 L141.8876,11.5707278 L141.8876,201.414056 C141.809172,223.545865 123.839052,241.466346 101.678453,241.466346 C88.6195635,241.466346 77.0180599,235.24466 69.6705734,225.606854 C56.5501325,218.98806 47.5526631,205.400025 47.5526631,189.708311 C47.5526631,167.51495 65.5525657,149.521004 87.760818,149.521004 C92.0158278,149.521004 96.1169583,150.183182 99.9639399,151.403295 L99.9639399,113.580765 C52.272289,114.565593 13.9166419,153.513923 13.9166419,201.415048 C13.9166419,225.326893 23.4680767,247.004014 38.9701714,262.842657 C52.9553144,272.228299 69.7906985,277.70243 87.9037768,277.70243 C136.449209,277.70243 175.803582,238.367912 175.803582,189.846306 L175.803582,92.8487613 L175.80259,92.8487613 Z" fill="#FFFFFF"/>
    <path d="M242.074913,76.6308799 L242.074913,66.5145593 C229.636505,66.5334219 217.442318,63.0517795 206.889179,56.4677326 C216.231139,66.6902795 228.532545,73.7389425 242.074913,76.6308799 Z M176.531282,11.5707278 C176.214589,9.76190185 175.971361,7.9411627 175.80259,6.11347418 L175.80259,0 L127.968973,0 L127.968973,189.845313 C127.89253,211.974144 109.923403,229.894625 87.760818,229.894625 C81.2542071,229.894625 75.1109499,228.350869 69.6705734,225.607847 C77.0180599,235.24466 88.6195635,241.465353 101.678453,241.465353 C123.837066,241.465353 141.810164,223.546857 141.8876,201.415048 L141.8876,11.5707278 L176.531282,11.5707278 Z M99.9659254,113.580765 L99.9659254,102.811203 C95.9690357,102.265179 91.9393845,101.991175 87.9047695,101.99315 C39.3553659,101.99315 0,141.326686 0,189.845313 C0,220.263769 15.4673478,247.071522 38.9711641,262.840672 C23.4690694,247.003021 13.9176347,225.324907 13.9176347,201.414056 C13.9176347,153.513923 52.272289,114.565593 99.9659254,113.580765 Z" fill="#25F4EE"/>
  </svg>
);

const InstagramIcon = ({ size = 16 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="2" y="2" width="20" height="20" rx="5"/>
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/>
    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>
  </svg>
);

const YouTubeIcon = ({ size = 16 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor">
    <path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"/>
    <polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02" fill="#fff"/>
  </svg>
);

/**
 * Format duration strictly to 4 digits MM:SS (e.g. 00:30, 14:20).
 * Never displays long unformatted float strings (e.g. 25.959999999999981).
 */
export const formatDuration = (val) => {
  if (val === undefined || val === null || val === '') return '00:30';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{1,2}:\d{2}$/.test(trimmed)) {
      const [m, s] = trimmed.split(':');
      return `${m.padStart(2, '0')}:${s}`;
    }
    if (/^\d{1,2}:\d{2}:\d{2}$/.test(trimmed)) {
      const [, m, s] = trimmed.split(':');
      return `${m.padStart(2, '0')}:${s}`;
    }
  }
  const num = parseFloat(val);
  if (isNaN(num) || !isFinite(num) || num < 0) return '00:30';
  const total = Math.round(num);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

/**
 * Cover / Thumbnail component for Wizard Project and Clip cards.
 * Ensures a cover is always displayed:
 * 1. Uses explicit thumbnail image if valid.
 * 2. Falls back to native video frame at 0.5s if thumbnail is unavailable/fails.
 * 3. Falls back to clean branded placeholder if neither exists.
 */
function CalCardThumb({ thumbnail, videoUrl, title, duration, height = '126px' }) {
  const [imgErr, setImgErr] = useState(false);
  const [vidErr, setVidErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
    setVidErr(false);
  }, [thumbnail, videoUrl]);

  const finalThumb = thumbnail && !imgErr ? getApiUrl(thumbnail) : null;
  const finalVideo = videoUrl && !vidErr ? getApiUrl(videoUrl) : null;

  return (
    <div className="cal-thumb" style={{ height }}>
      {finalThumb ? (
        <>
          <img
            src={finalThumb}
            alt=""
            aria-hidden="true"
            className="cal-thumb-ambient"
          />
          <img
            src={finalThumb}
            alt={title || ''}
            onError={() => setImgErr(true)}
            className="cal-thumb-media"
            loading="lazy"
          />
        </>
      ) : finalVideo ? (
        <>
          <video
            src={`${finalVideo}#t=0.5`}
            preload="metadata"
            muted
            playsInline
            aria-hidden="true"
            className="cal-thumb-ambient pointer-events-none"
          />
          <video
            src={`${finalVideo}#t=0.5`}
            preload="metadata"
            muted
            playsInline
            onError={() => setVidErr(true)}
            className="cal-thumb-media pointer-events-none"
          />
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)', color: 'rgba(255,255,255,0.7)' }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polygon points="5 3 19 12 5 21 5 3" />
          </svg>
        </div>
      )}
      <span className="dur">{formatDuration(duration)}</span>
    </div>
  );
}

const WIZ_TITLES = ['Step 1 · Select Project', 'Step 2 · Select Clip', 'Step 3 · Confirm & Virality Score', 'Step 4 · Schedule Post'];
const WIZ_NEXTLBL = ['Continue to Clip Selection →', 'Continue to Confirmation →', 'Continue to Schedule Post →', 'Schedule Post'];

export default function CalendarView({
  jobId,
  results,
  historyVideos = [],
  uploadPostKey = '',
  uploadUserId = '',
  isManaged = false,
  connectedPlatforms = null,
  onConnectSocials,
  filter: propFilter,
  setFilter: setPropFilter,
  timezone: propTimezone,
  setTimezone: setPropTimezone,
  openWizardTrigger = 0
}) {
  const [posts, setPosts] = useState([]);
  const [internalFilter, setInternalFilter] = useState('all');
  const [internalTimezone, setInternalTimezone] = useState('Asia/Jakarta');

  const filter = propFilter !== undefined ? propFilter : internalFilter;
  const setFilter = setPropFilter || setInternalFilter;
  const timezone = propTimezone !== undefined ? propTimezone : internalTimezone;
  const setTimezone = setPropTimezone || setInternalTimezone;

  // Month navigation state
  const [monthOffset, setMonthOffset] = useState(0);

  // Step 1: Select Project Modal state
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [chosenProjectId, setChosenProjectId] = useState(null);

  // Step 2: Bulk Schedule Orbit Modal state
  const [scheduleWeekOpen, setScheduleWeekOpen] = useState(false);
  const [scheduleInitialDate, setScheduleInitialDate] = useState('');

  // Modals state
  const [wizOpen, setWizOpen] = useState(false);
  const [wizStep, setWizStep] = useState(1);
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [selectedClipIndex, setSelectedClipIndex] = useState(0);
  const [wizChannels, setWizChannels] = useState({ tiktok: true, instagram: true, youtube: true });
  const [wizCaption, setWizCaption] = useState(
    'Simak highlight video shorts terbaru!\n\n#ShortsCraft #AIVideoStudio #ContentCreator'
  );
  const [wizDate, setWizDate] = useState('');
  const [wizTime, setWizTime] = useState('12:00');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Detail modal state
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailPost, setDetailPost] = useState(null);

  // Video popup player state
  const [activeVideoModal, setActiveVideoModal] = useState(null);

  useEffect(() => {
    if (!activeVideoModal && !projectPickerOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (activeVideoModal) setActiveVideoModal(null);
        else if (projectPickerOpen) setProjectPickerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeVideoModal, projectPickerOpen]);

  // Toast state
  const [toastMsg, setToastMsg] = useState('');
  const [toastVisible, setToastVisible] = useState(false);

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    setToastVisible(true);
    setTimeout(() => {
      setToastVisible(false);
    }, 3200);
  }, []);

  // Fetch real scheduled posts from backend
  const loadScheduledPosts = useCallback(async () => {
    try {
      const resp = await apiJson('/api/social/scheduled');
      const realRows = resp?.scheduled_posts || resp?.data || [];
      if (Array.isArray(realRows)) {
        const formatted = realRows.flatMap((r, i) => {
          const rawDate = r.scheduled_date || r.date || '';
          let dStr = '';
          let tStr = '12:00';
          if (rawDate.includes('T')) {
            dStr = rawDate.split('T')[0];
            tStr = rawDate.split('T')[1].slice(0, 5);
          } else if (rawDate.length >= 10) {
            dStr = rawDate.slice(0, 10);
          }
          const platforms = r.platforms?.length
            ? r.platforms.map((platform) => platform.toLowerCase())
            : [(r.platform || 'tiktok').toLowerCase()];

          const scheduleId = r.job_id || r.id || `sched-${i}`;
          return platforms.map((platform) => {
            const platformResult = r.platform_results?.[platform];
            const platformStatus = platformResult?.success
              ? 'published'
              : (platformResult && r.status === 'failed' ? 'failed' : (r.status || 'pending'));
            return {
            id: `${scheduleId}-${platform}`,
            scheduleId,
            date: dStr,
            time: tStr,
            platform,
            title: r.title || r.caption || 'Scheduled Video Post',
            caption: r.caption || r.description || '',
            status: platformStatus,
            error: platformResult?.error || r.error || null,
            isReal: true,
            raw: r,
            };
          });
        }).filter(p => !!p.date);
        setPosts(formatted);
      }
    } catch (_) {
      // Keep existing real scheduled posts on error
    }
  }, []);

  useEffect(() => {
    loadScheduledPosts();
    const intervalId = window.setInterval(loadScheduledPosts, 30000);
    return () => window.clearInterval(intervalId);
  }, [loadScheduledPosts]);

  // Compute active projects list
  const availableProjects = useMemo(() => {
    const list = [];
    const seenJobIds = new Set();

    if (results?.clips && results.clips.length > 0) {
      const pJobId = jobId || results.job_id || 'current';
      seenJobIds.add(pJobId);
      const firstClip = results.clips[0];
      const thumb = firstClip?.thumbnail_url || firstClip?.thumbnail || (jobId ? `/videos/${jobId}/thumb_clip_1.jpg` : null) || results.thumbnail_url || results.thumbnail || null;
      const vUrl = firstClip?.video_url || results.video_url || null;
      list.push({
        id: pJobId,
        name: results.title || (results.source_url ? results.source_url.replace(/https?:\/\//, '') : 'Active Clip Session'),
        clipsCount: results.clips.length,
        timeAgo: 'Just now',
        duration: formatDuration(results.duration || firstClip?.duration || 30),
        clips: results.clips.map((c, i) => ({
          ...c,
          job_id: pJobId,
          clip_index: c.clip_index ?? i,
        })),
        thumbnail: thumb,
        videoUrl: vUrl,
        icon: ''
      });
    }

    if (Array.isArray(historyVideos) && historyVideos.length > 0) {
      const byJob = new Map();
      historyVideos.forEach((v, idx) => {
        const jId = v.job_id || v.id || `hist-${idx}`;
        if (!byJob.has(jId)) byJob.set(jId, []);
        byJob.get(jId).push(v);
      });

      byJob.forEach((vids, jId) => {
        if (seenJobIds.has(jId)) return;
        seenJobIds.add(jId);

        const first = vids[0] || {};
        let clipList = [];
        if (Array.isArray(first.clips) && first.clips.length > 0) {
          clipList = first.clips.map((c, i) => ({
            ...c,
            job_id: jId,
            clip_index: c.clip_index ?? i,
          }));
        } else {
          vids.sort((a, b) => (a.clip_index ?? 0) - (b.clip_index ?? 0));
          clipList = vids.map((v, i) => ({
            ...v,
            job_id: jId,
            clip_index: v.clip_index ?? i,
            title: v.title || `Clip ${i + 1}`,
            video_url: v.view_url || v.download_url || v.video_url,
            virality_score: v.virality_score || 90,
            duration: v.duration,
            thumbnail_url: v.thumbnail_url || v.thumbnail,
          }));
        }

        const vThumb = first.thumbnail_url || first.thumbnail || (clipList[0]?.thumbnail_url) || (jId && !jId.startsWith('hist-') ? `/videos/${jId}/thumb_clip_1.jpg` : null) || null;
        const vUrl = first.view_url || first.download_url || first.video_url || clipList[0]?.video_url || null;

        list.push({
          id: jId,
          name: first.original_title || first.title || `Project #${String(jId).slice(-6)}`,
          clipsCount: clipList.length,
          timeAgo: first.created_at ? new Date(first.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Recent',
          duration: formatDuration(first.duration || (clipList[0]?.duration) || 30),
          clips: clipList,
          thumbnail: vThumb,
          videoUrl: vUrl,
          icon: ''
        });
      });
    }

    return list;
  }, [results, jobId, historyVideos]);

  // Selected project object
  const activeProject = useMemo(() => {
    if (!selectedProjectId) return availableProjects[0] || null;
    return availableProjects.find(p => p.id === selectedProjectId) || availableProjects[0] || null;
  }, [selectedProjectId, availableProjects]);

  // Clips list for selected project
  const activeClips = useMemo(() => {
    if (activeProject?.clips && activeProject.clips.length > 0) {
      const pId = activeProject.id && activeProject.id !== 'current' ? activeProject.id : jobId;
      return activeProject.clips.map((c, i) => {
        const thumb = c.thumbnail_url || c.thumbnail || (pId && !pId.startsWith('hist-') ? `/videos/${pId}/thumb_clip_${i + 1}.jpg` : null) || activeProject.thumbnail || null;
        const vUrl = c.video_url || c.view_url || c.download_url || activeProject.videoUrl || null;
        return {
          index: i,
          title: c.title || c.video_title_for_youtube_short || `#${i + 1} Shorts Clip`,
          score: c.virality_score || (c.predicted_score ? Math.round(c.predicted_score) : 90),
          duration: formatDuration(c.duration || activeProject.duration || 30),
          videoUrl: vUrl,
          description: c.video_description_for_tiktok || c.video_description_for_instagram || c.description || '',
          thumbnail: thumb
        };
      });
    }
    return [];
  }, [activeProject, jobId]);

  const activeClip = activeClips[selectedClipIndex] || activeClips[0] || null;

  // Selected project object for Step 1 wizard
  const selectedProjectObj = useMemo(() => {
    if (!chosenProjectId) return availableProjects[0] || null;
    return availableProjects.find(p => p.id === chosenProjectId) || availableProjects[0] || null;
  }, [chosenProjectId, availableProjects]);

  // Clips and JobId for ScheduleWeekModal (Bulk Schedule Orbit Modal)
  const modalClips = useMemo(() => {
    if (selectedProjectObj && Array.isArray(selectedProjectObj.clips) && selectedProjectObj.clips.length > 0) {
      return selectedProjectObj.clips;
    }
    if (Array.isArray(results?.clips) && results.clips.length > 0) {
      return results.clips;
    }
    for (const proj of availableProjects) {
      if (Array.isArray(proj.clips) && proj.clips.length > 0) {
        return proj.clips;
      }
    }
    return [];
  }, [selectedProjectObj, results, availableProjects]);

  const modalJobId = useMemo(() => {
    if (selectedProjectObj?.id && !selectedProjectObj.id.startsWith('demo-')) {
      return selectedProjectObj.id;
    }
    if (jobId && !jobId.startsWith('demo-')) return jobId;
    if (results?.job_id) return results.job_id;
    return jobId || 'demo-job';
  }, [selectedProjectObj, jobId, results]);

  // Dynamic calendar date generation based on monthOffset
  const calendarData = useMemo(() => {
    const base = new Date();
    const target = new Date(base.getFullYear(), base.getMonth() + monthOffset, 1);
    const year = target.getFullYear();
    const month = target.getMonth();
    const monthName = target.toLocaleString('en-US', { month: 'long', year: 'numeric' });

    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 = Sunday
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const cells = [];
    const todayStr = base.toISOString().slice(0, 10);

    // Prev month days
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const dayNum = daysInPrevMonth - i;
      const prevDate = new Date(year, month - 1, dayNum);
      const dateStr = prevDate.toISOString().slice(0, 10);
      cells.push({ day: dayNum, date: dateStr, isOut: true, isToday: false, isPast: dateStr < todayStr });
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isToday = dateStr === todayStr;
      const isPast = dateStr < todayStr;
      cells.push({ day: d, date: dateStr, isOut: false, isToday, isPast });
    }

    // Next month days to reach 35 (or 42) cells
    const totalCells = cells.length > 35 ? 42 : 35;
    const remaining = totalCells - cells.length;
    for (let d = 1; d <= remaining; d++) {
      const nextDate = new Date(year, month + 1, d);
      const dateStr = nextDate.toISOString().slice(0, 10);
      cells.push({ day: d, date: dateStr, isOut: true, isToday: false, isPast: false });
    }

    return { monthName, cells, todayStr };
  }, [monthOffset]);

  const counts = useMemo(() => {
    const c = { tiktok: 0, instagram: 0, youtube: 0 };
    posts.forEach(p => { if (c[p.platform] !== undefined) c[p.platform]++; });
    return c;
  }, [posts]);

  // Open wizard -> opens Step 1 (Select Project Modal)
  const handleOpenWizard = (date) => {
    setScheduleInitialDate(date || calendarData.todayStr);
    if (!chosenProjectId && availableProjects.length > 0) {
      setChosenProjectId(availableProjects[0].id);
    }
    setProjectPickerOpen(true);
  };

  // Step 1 -> Step 2 transition
  const handleProceedToSchedule = () => {
    setProjectPickerOpen(false);
    setScheduleWeekOpen(true);
  };

  useEffect(() => {
    if (openWizardTrigger > 0) {
      handleOpenWizard(calendarData.todayStr);
    }
  }, [openWizardTrigger, calendarData.todayStr]);

  // Submit wizard (real POST /api/social/post)
  const handleWizNext = async () => {
    if (wizStep < 4) {
      setWizStep(wizStep + 1);
      return;
    }

    setIsSubmitting(true);
    const selectedPlatforms = Object.keys(wizChannels).filter(k => wizChannels[k]);
    const targetPlatforms = selectedPlatforms.length > 0 ? selectedPlatforms : ['tiktok'];
    const scheduledDateTime = `${wizDate}T${wizTime}:00`;

    try {
      const payload = {
        job_id: activeProject.id !== 'demo-1' && activeProject.id !== 'demo-2' && activeProject.id !== 'demo-3' ? activeProject.id : (jobId || 'demo-job'),
        clip_index: selectedClipIndex,
        platforms: targetPlatforms,
        title: activeClip.title,
        description: wizCaption,
        scheduled_date: scheduledDateTime,
        timezone,
      };
      if (uploadPostKey) payload.api_key = uploadPostKey;
      if (uploadUserId) payload.user_id = uploadUserId;

      await apiJson('/api/social/post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      showToast(`Post scheduled · ${wizDate} ${wizTime}`);
      setWizOpen(false);
      loadScheduledPosts();
    } catch (e) {
      showToast(`Scheduling failed · ${e.message || 'Please try again'}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Detail post
  const handleOpenDetail = (p) => {
    setDetailPost(p);
    setDetailOpen(true);
  };

  // Cancel task (real DELETE /api/social/scheduled/{id})
  const handleCancelTask = async () => {
    if (!detailPost) return;
    try {
      if (detailPost.isReal && detailPost.scheduleId && !detailPost.scheduleId.startsWith('local-') && !detailPost.scheduleId.startsWith('fb-')) {
        await apiJson(`/api/social/scheduled/${detailPost.scheduleId}`, { method: 'DELETE' });
      }
      setPosts(prev => prev.filter(p => p.scheduleId !== detailPost.scheduleId));
      setDetailOpen(false);
      showToast(`Task cancelled successfully (${detailPost.title})`);
    } catch (e) {
      setPosts(prev => prev.filter(p => p.id !== detailPost.id));
      setDetailOpen(false);
      showToast('Scheduled task removed from calendar.');
    }
  };

  const renderIcon = (plat) => {
    if (plat === 'tiktok') return <TikTokIcon />;
    if (plat === 'instagram') return <InstagramIcon />;
    return <YouTubeIcon />;
  };

  return (
    <div className="cal-scope">
      {/* VBODY */}
      <div className="vbody">
        <div className="cal-bar">
          <div className="cal-nav">
            <button className="cal-arrow" onClick={() => setMonthOffset(p => p - 1)} title="Previous Month">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                <path d="M15 18l-6-6 6-6"/>
              </svg>
            </button>
            <div className="cal-month">{calendarData.monthName}</div>
            <button className="cal-arrow" onClick={() => setMonthOffset(p => p + 1)} title="Next Month">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                <path d="M9 18l6-6-6-6"/>
              </svg>
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setMonthOffset(0)}>
              Today
            </button>
          </div>
          <div className="cal-legend" id="cal-legend">
            {counts.tiktok > 0 && (
              <span className="cal-legend-badge" style={{ color: PLATFORMS.tiktok.color }} title={`TikTok: ${counts.tiktok} scheduled`}>
                <TikTokIcon size={14} />
                <b>{counts.tiktok}</b>
              </span>
            )}
            {counts.instagram > 0 && (
              <span className="cal-legend-badge" style={{ color: PLATFORMS.instagram.color }} title={`Instagram: ${counts.instagram} scheduled`}>
                <InstagramIcon size={14} />
                <b>{counts.instagram}</b>
              </span>
            )}
            {counts.youtube > 0 && (
              <span className="cal-legend-badge" style={{ color: PLATFORMS.youtube.color }} title={`YouTube: ${counts.youtube} scheduled`}>
                <YouTubeIcon size={14} />
                <b>{counts.youtube}</b>
              </span>
            )}
          </div>
          <div className="md:hidden flex items-center gap-2">
            <button className="btn btn-primary btn-sm" onClick={() => handleOpenWizard(calendarData.todayStr)}>
              + Schedule
            </button>
          </div>
        </div>

        {posts.length === 0 && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '12px 16px',
            background: 'rgba(56, 189, 248, 0.05)',
            border: '1px solid rgba(56, 189, 248, 0.2)',
            borderRadius: 'var(--r-2)',
            marginBottom: '14px',
            fontSize: '12.5px',
            color: 'var(--ink)',
            flexShrink: 0
          }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ flexShrink: 0 }}>
              <rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>
            </svg>
            <span><b>No scheduled posts for this month.</b> Click any date on the calendar or use the <b>Schedule Post</b> button above to plan publishing.</span>
          </div>
        )}

        <div className="cal-grid-wrap">
          <div className="cal-dow">
            <div>Sun</div><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div>Fri</div><div>Sat</div>
          </div>
          <div className="cal-cells" id="cal-cells">
            {calendarData.cells.map((c, i) => {
              const cls = [
                'cell',
                c.isOut ? 'out' : '',
                c.isToday ? 'today' : '',
                c.isPast && !c.isToday ? 'past' : ''
              ].filter(Boolean).join(' ');

              const dayPosts = !c.isOut
                ? posts.filter(p => p.date === c.date && (filter === 'all' || p.platform === filter))
                : [];

              return (
                <div
                  key={i}
                  className={cls}
                  onClick={() => { if (!c.isOut && !c.isPast) handleOpenWizard(c.date); }}
                >
                  <div className="cell-top">
                    <span className="cell-num">{c.day}</span>
                    {!c.isOut && !c.isPast && (
                      <button
                        className="cell-add"
                        title="Add scheduled task"
                        onClick={(e) => { e.stopPropagation(); handleOpenWizard(c.date); }}
                      >
                        +
                      </button>
                    )}
                  </div>
                  <div className="cell-tasks">
                    {dayPosts.slice(0, 3).map(p => (
                      <button
                        key={p.id}
                        className="chip"
                        style={{ '--pc': PLATFORMS[p.platform]?.color || '#0284c7' }}
                        onClick={(e) => { e.stopPropagation(); handleOpenDetail(p); }}
                      >
                        {renderIcon(p.platform)}
                        <span className="t">{p.time}</span>
                        <span className="n">{p.title}</span>
                      </button>
                    ))}
                    {dayPosts.length > 3 && (
                      <span className="chip-more">+{dayPosts.length - 3} more</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* STEP 1: Select Project Modal (Wizard) */}
      {projectPickerOpen && (
        <div className="cal-overlay" onClick={() => setProjectPickerOpen(false)} role="presentation">
          <div className="cal-dialog" style={{ maxWidth: '640px' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="cal-dlg-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className="cal-wiz-tag">Step 1 of 2</span>
                <h3>Select Source Project</h3>
              </div>
              <button className="cal-dlg-x" onClick={() => setProjectPickerOpen(false)} aria-label="Close modal">&times;</button>
            </div>
            <div className="cal-dlg-body">
              <div className="cal-pane-title">
                <b>Choose video project to schedule</b>
                <span>Select from your active session or clip history to publish on {scheduleInitialDate || 'selected date'}.</span>
              </div>
              {availableProjects.length > 0 ? (
                <div className="cal-pick-grid">
                  {availableProjects.map((p) => {
                    const isSelected = (chosenProjectId || availableProjects[0]?.id) === p.id;
                    return (
                      <div
                        key={p.id}
                        className={`cal-pick ${isSelected ? 'on' : ''}`}
                        onClick={() => setChosenProjectId(p.id)}
                        onDoubleClick={handleProceedToSchedule}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setChosenProjectId(p.id);
                          }
                        }}
                      >
                        <CalCardThumb
                          thumbnail={p.thumbnail}
                          videoUrl={p.videoUrl}
                          title={p.name}
                          duration={p.duration}
                          height="126px"
                        />
                        <div style={{ padding: '2px 4px 4px' }}>
                          <b style={{ display: 'block', fontSize: '12.5px', fontWeight: '700', color: 'var(--ink-strong)', marginBottom: '3px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {p.name}
                          </b>
                          <small style={{ fontSize: '11px', color: 'var(--muted)', display: 'block' }}>
                            {p.clipsCount} clips ready · {p.timeAgo}
                          </small>
                        </div>
                        {isSelected && (
                          <div className="cal-pick-selected-badge" aria-hidden="true">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="cal-pick-empty">
                  No video projects found with ready-to-publish clips.
                </div>
              )}
            </div>
            <div className="cal-dlg-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setProjectPickerOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleProceedToSchedule}
                disabled={availableProjects.length === 0}
              >
                <span>Continue to Bulk Schedule →</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: BULK SCHEDULE ORBIT MODAL (Unified Schedule Popup) */}
      <ScheduleWeekModal
        isOpen={scheduleWeekOpen}
        onClose={() => {
          setScheduleWeekOpen(false);
          loadScheduledPosts();
        }}
        clips={modalClips}
        jobId={modalJobId}
        uploadPostKey={uploadPostKey}
        uploadUserId={uploadUserId}
        isManaged={isManaged}
        connectedPlatforms={connectedPlatforms}
        onConnectSocials={onConnectSocials}
        onOpenCalendar={() => {
          setScheduleWeekOpen(false);
          loadScheduledPosts();
        }}
        initialDate={scheduleInitialDate}
        onScheduledSuccess={loadScheduledPosts}
      />

      {/* MODAL: WIZARD */}
      {wizOpen && (
        <div className="cal-overlay" onClick={() => setWizOpen(false)}>
          <div className="cal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="cal-dlg-head">
              <h3>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>
                </svg>
                <span>{WIZ_TITLES[wizStep - 1]}</span>
              </h3>
              <button className="cal-dlg-x" onClick={() => setWizOpen(false)}>&times;</button>
            </div>
            <div className="cal-wiz-nav">
              {[1, 2, 3, 4].map((n) => {
                const label = ['Project', 'Clip', 'Confirm & Score', 'Schedule'][n - 1];
                const isOn = wizStep === n;
                const isDone = wizStep > n;
                return (
                  <button
                    key={n}
                    className={`cal-wiz-tab ${isOn ? 'on' : ''} ${isDone ? 'done' : ''}`}
                    onClick={() => setWizStep(n)}
                  >
                    <span className="n">
                      {isDone ? (
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                          <polyline points="20 6 9 17 4 12"/>
                        </svg>
                      ) : n}
                    </span>
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="cal-dlg-body">
              {/* STEP 1: Select Project */}
              {wizStep === 1 && (
                <div className="pane on">
                  <div className="cal-pane-title">
                    <b>Select source video project</b>
                    <span>Active projects and ready-to-publish clip history.</span>
                  </div>
                  {availableProjects.length > 0 ? (
                    <div className="cal-pick-grid">
                      {availableProjects.map((p) => {
                        const isSelected = activeProject?.id === p.id;
                        return (
                          <div
                            key={p.id}
                            className={`cal-pick ${isSelected ? 'on' : ''}`}
                            onClick={() => {
                              setSelectedProjectId(p.id);
                              setSelectedClipIndex(0);
                            }}
                          >
                            <CalCardThumb
                              thumbnail={p.thumbnail}
                              videoUrl={p.videoUrl}
                              title={p.name}
                              duration={p.duration}
                              height="126px"
                            />
                            <b>{p.name}</b>
                            <small>{p.clipsCount} clips ready · {p.timeAgo}</small>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ padding: '36px 16px', textAlign: 'center', background: 'var(--surface-2)', borderRadius: 'var(--r-2)', border: '1px dashed var(--line)' }}>
                      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '8px' }}>
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="1.5">
                          <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"/>
                          <line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/>
                          <line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/>
                          <line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="17" x2="22" y2="17"/>
                          <line x1="17" y1="7" x2="22" y2="7"/>
                        </svg>
                      </div>
                      <b style={{ color: 'var(--ink)', fontSize: '14.5px' }}>No Video Projects Found</b>
                      <p style={{ color: 'var(--muted)', fontSize: '13px', marginTop: '6px', maxWidth: '380px', margin: '6px auto 0' }}>
                        No videos or processed clips in library yet. Please create clips first from the <b>Clip Generator</b> menu.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2: Select Clip */}
              {wizStep === 2 && (
                <div className="pane on">
                  <div className="cal-pane-title">
                    <b>Select 9:16 vertical clip</b>
                    <span>Auto-generated clips from: {activeProject?.name || '-'}</span>
                  </div>
                  {activeClips.length > 0 ? (
                    <div className="cal-pick-grid">
                      {activeClips.map((c, i) => {
                        const isSelected = selectedClipIndex === i;
                        return (
                          <div
                            key={i}
                            className={`cal-pick ${isSelected ? 'on' : ''}`}
                            onClick={() => {
                              setSelectedClipIndex(i);
                              if (c.description) setWizCaption(c.description);
                            }}
                          >
                            <CalCardThumb
                              thumbnail={c.thumbnail}
                              videoUrl={c.videoUrl}
                              title={c.title}
                              duration={c.duration}
                              height="136px"
                            />
                            <b>{c.title}</b>
                            <small>Virality Score: {c.score}</small>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ padding: '36px 16px', textAlign: 'center', background: 'var(--surface-2)', borderRadius: 'var(--r-2)', border: '1px dashed var(--line)' }}>
                      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '8px' }}>
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="1.5">
                          <circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>
                        </svg>
                      </div>
                      <b style={{ color: 'var(--ink)', fontSize: '14.5px' }}>No Clips Ready to Schedule</b>
                      <p style={{ color: 'var(--muted)', fontSize: '13px', marginTop: '6px' }}>
                        This project does not have 9:16 vertical clips yet.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 3: Confirm & Score */}
              {wizStep === 3 && (
                <div className="pane on">
                  <div className="cal-pane-title">
                    <b>Confirm clip &amp; virality prediction</b>
                    <span>Analyze hook, flow, engagement, and trend for: {activeClip?.title || '-'}</span>
                  </div>
                  {activeClip ? (
                    <div className="cal-confirm-grid">
                      <div
                        className={`cal-preview-vid ${activeClip.videoUrl ? 'has-play-action' : ''}`}
                        onClick={() => {
                          if (activeClip.videoUrl) {
                            setActiveVideoModal({
                              videoUrl: activeClip.videoUrl,
                              poster: activeClip.thumbnail,
                              title: activeClip.title || 'Clip Preview',
                            });
                          }
                        }}
                        role={activeClip.videoUrl ? 'button' : undefined}
                        tabIndex={activeClip.videoUrl ? 0 : undefined}
                        onKeyDown={(e) => {
                          if (activeClip.videoUrl && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            setActiveVideoModal({
                              videoUrl: activeClip.videoUrl,
                              poster: activeClip.thumbnail,
                              title: activeClip.title || 'Clip Preview',
                            });
                          }
                        }}
                        aria-label={activeClip.videoUrl ? `Play video preview: ${activeClip.title || 'Clip'}` : undefined}
                      >
                        {activeClip.videoUrl ? (
                          <>
                            {activeClip.thumbnail ? (
                              <img
                                src={getApiUrl(activeClip.thumbnail)}
                                alt=""
                                aria-hidden="true"
                                className="cal-preview-ambient pointer-events-none"
                              />
                            ) : (
                              <video
                                src={getApiUrl(activeClip.videoUrl)}
                                aria-hidden="true"
                                className="cal-preview-ambient pointer-events-none"
                                muted
                              />
                            )}
                            {activeClip.thumbnail ? (
                              <img
                                src={getApiUrl(activeClip.thumbnail)}
                                alt={activeClip.title || 'Clip thumbnail'}
                                className="cal-preview-media rounded-xl"
                              />
                            ) : (
                              <video
                                src={getApiUrl(activeClip.videoUrl)}
                                className="cal-preview-media rounded-xl"
                                muted
                              />
                            )}
                            <div className="cal-preview-play-overlay">
                              <div className="cal-preview-play-btn" aria-hidden="true">
                                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                                  <polygon points="6 4 20 12 6 20 6 4" />
                                </svg>
                              </div>
                              <span className="cal-preview-play-hint">Click to play preview</span>
                            </div>
                          </>
                        ) : activeClip.thumbnail ? (
                          <>
                            <img src={getApiUrl(activeClip.thumbnail)} alt="" aria-hidden="true" className="cal-preview-ambient" />
                            <img src={getApiUrl(activeClip.thumbnail)} alt={activeClip.title || ''} className="cal-preview-media rounded-xl" />
                          </>
                        ) : (
                          <>
                            <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
                              <polygon points="5 3 19 12 5 21 5 3"/>
                            </svg>
                            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10.5px' }}>{formatDuration(activeClip.duration)} · 9:16</span>
                          </>
                        )}
                        <div className="cap">"{activeClip.title}"</div>
                      </div>
                      <div className="cal-score-box">
                        <div className="cal-score-top">
                          <div>
                            <div style={{ fontSize: '10px', fontWeight: '700', letterSpacing: '1px', textTransform: 'uppercase', color: 'var(--muted)' }}>
                              AI Virality Score
                            </div>
                            <div className="cal-score-big">{activeClip.score}<span style={{ fontSize: '13px', color: 'var(--muted)' }}>/100</span></div>
                          </div>
                          <span className="badge ok">High Virality Potential</span>
                        </div>
                        <div className="cal-score-dims">
                          <div><b>A-</b><small>Hook</small></div>
                          <div><b>A</b><small>Flow</small></div>
                          <div><b>A+</b><small>Engagement</small></div>
                          <div><b>A</b><small>Trend</small></div>
                        </div>
                        <div className="cal-insight">
                          <b>AI Insight:</b> Strong 3-second hook — rapid transition pacing sustains viewer retention through the end.
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ padding: '36px 16px', textAlign: 'center', color: 'var(--muted)' }}>
                      Please select a clip first in the previous step.
                    </div>
                  )}
                </div>
              )}

              {/* STEP 4: Schedule Post */}
              {wizStep === 4 && (
                <div className="pane on">
                  <div className="cal-f-row">
                    <span className="cal-f-label">Target Channels (multi-select)</span>
                    <div className="cal-pill-row">
                      <button
                        type="button"
                        className={`cal-pill ${wizChannels.tiktok ? 'on' : ''}`}
                        onClick={() => setWizChannels(p => ({ ...p, tiktok: !p.tiktok }))}
                      >
                        {wizChannels.tiktok ? (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" style={{ display: 'inline', marginRight: '4px' }}>
                            <polyline points="20 6 9 17 4 12"/>
                          </svg>
                        ) : ''}
                        TikTok · @shortscraft_id
                      </button>
                      <button
                        type="button"
                        className={`cal-pill ${wizChannels.instagram ? 'on' : ''}`}
                        onClick={() => setWizChannels(p => ({ ...p, instagram: !p.instagram }))}
                      >
                        {wizChannels.instagram ? (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" style={{ display: 'inline', marginRight: '4px' }}>
                            <polyline points="20 6 9 17 4 12"/>
                          </svg>
                        ) : ''}
                        Instagram · @shortscraft.official
                      </button>
                      <button
                        type="button"
                        className={`cal-pill ${wizChannels.youtube ? 'on' : ''}`}
                        onClick={() => setWizChannels(p => ({ ...p, youtube: !p.youtube }))}
                      >
                        {wizChannels.youtube ? (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" style={{ display: 'inline', marginRight: '4px' }}>
                            <polyline points="20 6 9 17 4 12"/>
                          </svg>
                        ) : ''}
                        YouTube · ShortsCraft Studio
                      </button>
                    </div>
                  </div>

                  <div className="cal-f-row">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="cal-f-label">Caption &amp; AI hashtags</span>
                      <button
                        type="button"
                        style={{ fontSize: '11px', fontWeight: '700', color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer' }}
                        onClick={() => {
                          setWizCaption(`${activeClip.title}\n\nCheck out the full video and share it with your audience!\n\n#ShortsCraft #ViralShorts #AICreator`);
                          showToast('AI Caption regenerated!');
                        }}
                      >
                        Regenerate AI Caption
                      </button>
                    </div>
                    <textarea
                      className="cal-ta"
                      value={wizCaption}
                      onChange={(e) => setWizCaption(e.target.value)}
                    />
                    <div className="cal-ta-foot">
                      <div className="cal-tags">
                        <span className="cal-tag">#ViralShorts</span>
                        <span className="cal-tag">#CreatorEconomy</span>
                        <span className="cal-tag">#AIVideoStudio</span>
                      </div>
                      <span style={{ fontFamily: 'var(--font-mono)' }}>
                        {wizCaption.length.toLocaleString('en-US')} / 2,200
                      </span>
                    </div>
                  </div>

                  <div className="cal-dt-row">
                    <div className="cal-f-row">
                      <span className="cal-f-label">Publish Date</span>
                      <input
                        type="date"
                        className="cal-in"
                        value={wizDate}
                        onChange={(e) => setWizDate(e.target.value)}
                      />
                    </div>
                    <div className="cal-f-row">
                      <span className="cal-f-label">Publish Time</span>
                      <input
                        type="time"
                        className="cal-in"
                        value={wizTime}
                        onChange={(e) => setWizTime(e.target.value ? e.target.value.slice(0, 5) : '12:00')}
                      />
                    </div>
                    <div className="cal-f-row">
                      <span className="cal-f-label">Timezone</span>
                      <CustomSelect
                        triggerClassName="cal-in"
                        value={timezone}
                        onChange={(e) => setTimezone(e.target.value)}
                        size="sm"
                        aria-label="Timezone"
                      >
                        <option value="Asia/Jakarta">GMT+07:00 · Jakarta</option>
                        <option value="Asia/Singapore">GMT+08:00 · Singapore</option>
                        <option value="UTC">UTC</option>
                        <option value="America/New_York">GMT-04:00 · New York</option>
                      </CustomSelect>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div className="cal-dlg-foot">
              <button
                className="btn btn-ghost"
                onClick={() => setWizStep(s => s - 1)}
                style={{ visibility: wizStep > 1 ? 'visible' : 'hidden' }}
                disabled={isSubmitting}
              >
                ← Back
              </button>
              <div className="grp">
                <button className="btn btn-ghost" onClick={() => setWizOpen(false)} disabled={isSubmitting}>
                  Cancel
                </button>
                <button
                  className="btn btn-primary"
                  onClick={handleWizNext}
                  disabled={isSubmitting || (wizStep === 1 && availableProjects.length === 0) || (wizStep === 2 && activeClips.length === 0)}
                >
                  <span>{isSubmitting ? 'Scheduling...' : WIZ_NEXTLBL[wizStep - 1]}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DETAIL TASK */}
      {detailOpen && detailPost && (
        <div className="cal-overlay" onClick={() => setDetailOpen(false)}>
          <div className="cal-dialog" style={{ maxWidth: '470px' }} onClick={(e) => e.stopPropagation()}>
            <div className="cal-dlg-head">
              <h3>Scheduled Publishing Task</h3>
              <button className="cal-dlg-x" onClick={() => setDetailOpen(false)}>&times;</button>
            </div>
            <div className="cal-dlg-body">
              <div style={{ display: 'flex', alignItems: 'center', gap: '11px', background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 'var(--r-2)', padding: '12px' }}>
                <div style={{ width: '40px', height: '40px', borderRadius: 'var(--r-1)', background: '#0f172a', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', flexShrink: 0 }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polygon points="5 3 19 12 5 21 5 3"/>
                  </svg>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: '700', fontSize: '13px', color: 'var(--ink-strong)' }}>
                    {detailPost.title}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--muted)' }}>
                    {PLATFORMS[detailPost.platform]?.label || 'Social'} · {detailPost.time}
                  </div>
                </div>
                {detailPost.status === 'published' ? (
                  <span className="badge ok">Published</span>
                ) : detailPost.status === 'publishing' || detailPost.status === 'processing' ? (
                  <span className="badge" style={{ background: 'rgba(2,132,199,.15)', color: '#0284c7' }}>Processing...</span>
                ) : detailPost.status === 'awaiting_user' ? (
                  <span className="badge" style={{ background: 'rgba(245,158,11,.15)', color: '#b45309' }}>Action required</span>
                ) : detailPost.status === 'failed' ? (
                  <span className="badge danger" title={detailPost.error || 'Publishing failed'}>Failed</span>
                ) : (
                  <span className="badge ok">Scheduled</span>
                )}
              </div>
              <div className="cal-f-row">
                <span className="cal-f-label">Scheduled Post Caption</span>
                <div style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 'var(--r-2)', padding: '10px 12px', fontSize: '11.5px', lineHeight: 1.55, color: 'var(--ink)' }}>
                  {detailPost.caption || '"Secrets to creating 10 viral short videos from 1 long video! Watch the full breakdown…"'}
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--muted)' }}>
                <span>Target: <b style={{ color: 'var(--ink-strong)' }}>{detailPost.date} · {detailPost.time}</b></span>
                <span>TZ: <b style={{ color: 'var(--ink-strong)' }}>{detailPost.raw?.timezone || timezone.split('·')[0].trim()}</b></span>
              </div>
            </div>
            <div className="cal-dlg-foot">
              <button className="btn btn-danger" onClick={handleCancelTask}>
                Cancel Schedule
              </button>
              <button className="btn btn-ghost" onClick={() => setDetailOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Video Playback Pop-up Modal */}
      {activeVideoModal && (
        <div
          className="cal-video-popup-backdrop"
          onClick={() => setActiveVideoModal(null)}
          role="presentation"
        >
          <div
            className="cal-video-popup-card"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`Video preview - ${activeVideoModal.title}`}
          >
            <div className="cal-video-popup-header">
              <span title={activeVideoModal.title}>{activeVideoModal.title}</span>
              <button
                type="button"
                className="cal-video-popup-close"
                onClick={() => setActiveVideoModal(null)}
                aria-label="Close video player"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="cal-video-popup-screen">
              <video
                src={getApiUrl(activeVideoModal.videoUrl)}
                poster={activeVideoModal.poster ? getApiUrl(activeVideoModal.poster) : undefined}
                autoPlay
                controls
                playsInline
              />
            </div>
          </div>
        </div>
      )}

      {/* TOAST */}
      <div className={`cal-toast ${toastVisible ? 'show' : ''}`}>
        <i></i>
        <span>{toastMsg}</span>
      </div>
    </div>
  );
}

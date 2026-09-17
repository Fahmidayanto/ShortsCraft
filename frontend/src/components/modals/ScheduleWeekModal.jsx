import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    AlertCircle, Calendar, Check, CheckCircle2, ChevronDown, Clock3, ExternalLink, Flame,
    Hash, Instagram, Lightbulb, Loader2, Play, Plus, RotateCcw, Sparkles, Video, Wand2,
    X, Youtube, Zap,
} from 'lucide-react';
import { gsap } from 'gsap';
import { apiFetch, apiJson } from '../../lib/api';
import { getApiUrl } from '../../config';
import Modal from '../ui/Modal';
import CustomSelect from '../ui/CustomSelect';
import TikTokDraftNotice from '../social/TikTokDraftNotice';
import './ScheduleWeekModal.css';

const VENDING_ICONS = [Sparkles, Zap, Flame, Hash, Lightbulb, Wand2];


const PLATFORM_OPTIONS = [
    { value: 'tiktok', label: 'TikTok', icon: Video },
    { value: 'instagram', label: 'Instagram', icon: Instagram },
    { value: 'youtube', label: 'YouTube', icon: Youtube },
];

const TIMEZONES = [
    { value: 'UTC', label: 'GMT+00:00 · UTC' },
    { value: 'America/Los_Angeles', label: 'GMT-08:00 · Los Angeles' },
    { value: 'America/New_York', label: 'GMT-05:00 · New York' },
    { value: 'Europe/London', label: 'GMT+00:00 · London' },
    { value: 'Europe/Paris', label: 'GMT+01:00 · Paris' },
    { value: 'Asia/Dubai', label: 'GMT+04:00 · Dubai' },
    { value: 'Asia/Kolkata', label: 'GMT+05:30 · India' },
    { value: 'Asia/Bangkok', label: 'GMT+07:00 · Bangkok' },
    { value: 'Asia/Jakarta', label: 'GMT+07:00 · Jakarta' },
    { value: 'Asia/Singapore', label: 'GMT+08:00 · Singapore' },
    { value: 'Asia/Tokyo', label: 'GMT+09:00 · Tokyo' },
    { value: 'Australia/Sydney', label: 'GMT+10:00 · Sydney' },
];

const pad = (value) => String(value).padStart(2, '0');

function localDateValue(offset = 1) {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function detectTimezone() {
    try {
        const value = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return TIMEZONES.some((item) => item.value === value) ? value : 'UTC';
    } catch {
        return 'UTC';
    }
}

function clipTitle(clip, index) {
    return clip?.video_title_for_youtube_short || clip?.title || `Clip ${index + 1}`;
}

function generatedCaption(clip, index) {
    return clip?.video_description_for_instagram
        || clip?.video_description_for_tiktok
        || clip?.description
        || `${clipTitle(clip, index)}. Watch the full clip and share it with your audience.`;
}

function clipIndex(clip, fallback) {
    const value = Number(clip?.clip_index);
    return Number.isInteger(value) && value >= 0 ? value : fallback;
}

function addCadenceDays(date, amount, cadence) {
    const next = new Date(date);
    let remaining = amount;
    while (remaining > 0) {
        next.setDate(next.getDate() + 1);
        if (cadence !== 'weekdays' || (next.getDay() !== 0 && next.getDay() !== 6)) remaining -= 1;
    }
    return next;
}

function formatShortDate(date) {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date);
}

function ClipArtwork({ clip, title, preferVideo = false }) {
    const thumbnail = clip?.thumbnail_url ? getApiUrl(clip.thumbnail_url) : '';
    const video = clip?.view_url || clip?.video_url;
    if (preferVideo && video) return <video src={`${getApiUrl(video)}#t=1.0`} muted playsInline preload="metadata" aria-label={`Preview of ${title}`} />;
    if (thumbnail) return <img src={thumbnail} alt="" loading="lazy" />;
    if (video) return <video src={`${getApiUrl(video)}#t=1.0`} muted playsInline preload="metadata" aria-label={`Preview of ${title}`} />;
    return <Video size={20} aria-hidden="true" />;
}

export default function ScheduleWeekModal({
    isOpen,
    onClose,
    clips = [],
    jobId = null,
    uploadPostKey,
    uploadUserId,
    isManaged,
    connectedPlatforms = null,
    onConnectSocials,
    onOpenCalendar,
    initialDate = null,
    onScheduledSuccess = null,
}) {
    const effectiveJobId = jobId;

    const [activeIndex, setActiveIndex] = useState(0);
    const [startDate, setStartDate] = useState(() => initialDate || localDateValue(1));
    const [time, setTime] = useState('12:00');
    const [timezone, setTimezone] = useState(detectTimezone);
    const [cadence, setCadence] = useState('daily');
    const defaultTimezoneRef = useRef(detectTimezone());
    const defaultStartDateRef = useRef(initialDate || localDateValue(1));
    const isCustomized = startDate !== defaultStartDateRef.current
        || time !== '12:00'
        || cadence !== 'daily'
        || timezone !== defaultTimezoneRef.current;
    const [selectedPlatforms, setSelectedPlatforms] = useState([]);
    const [nativeAccounts, setNativeAccounts] = useState([]);
    const [accountsLoading, setAccountsLoading] = useState(false);
    const [aiCaptions, setAiCaptions] = useState(true);
    const [captions, setCaptions] = useState([]);
    const [isGeneratingCaption, setIsGeneratingCaption] = useState(false);
    const [vendingIconIndex, setVendingIconIndex] = useState(0);
    const [isSettled, setIsSettled] = useState(false);
    const [scheduling, setScheduling] = useState(false);
    const [done, setDone] = useState(false);
    const [progress, setProgress] = useState({ current: 0, results: [] });
    const [isSocialDropdownOpen, setIsSocialDropdownOpen] = useState(false);
    const [socialMenuPos, setSocialMenuPos] = useState({ top: 0, left: 0 });
    const [activeVideoModal, setActiveVideoModal] = useState(null);
    const [customizeTimeOpen, setCustomizeTimeOpen] = useState(false);
    const [customizeTimePos, setCustomizeTimePos] = useState({ top: 0, left: 0 });
    const socialDropdownRef = useRef(null);
    const socialMenuRef = useRef(null);
    const socialTlRef = useRef(null);
    const customizeTimeToggleRef = useRef(null);
    const customizeTimePopoverRef = useRef(null);

    // Vending machine slot spin effect while generating (slower, aesthetic pace)
    useEffect(() => {
        if (!isGeneratingCaption) return;
        const interval = setInterval(() => {
            setVendingIconIndex((prev) => (prev + 1) % VENDING_ICONS.length);
        }, 280);
        return () => clearInterval(interval);
    }, [isGeneratingCaption]);



    useEffect(() => {
        if (!activeVideoModal) return undefined;
        const handleKeyDown = (event) => {
            if (event.key === 'Escape') setActiveVideoModal(null);
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [activeVideoModal]);

    useEffect(() => {
        const handleClickOutside = (event) => {
            const trigger = socialDropdownRef.current;
            const menu = socialMenuRef.current;
            if (trigger && trigger.contains(event.target)) return;
            if (menu && menu.contains(event.target)) return;
            setIsSocialDropdownOpen(false);
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Position the social dropdown menu below its trigger (rendered via portal).
    useEffect(() => {
        if (!isSocialDropdownOpen) return undefined;
        const updatePosition = () => {
            const anchor = socialDropdownRef.current;
            if (!anchor) return;
            const rect = anchor.getBoundingClientRect();
            const menuWidth = 240;
            setSocialMenuPos({
                top: rect.bottom + 6,
                left: Math.max(12, rect.right - menuWidth),
            });
        };
        updatePosition();
        window.addEventListener('resize', updatePosition);
        window.addEventListener('scroll', updatePosition, true);
        return () => {
            window.removeEventListener('resize', updatePosition);
            window.removeEventListener('scroll', updatePosition, true);
        };
    }, [isSocialDropdownOpen]);

    // GSAP kinetic waterfall animation
    useEffect(() => {
        const menu = socialMenuRef.current;
        if (!menu) return;

        if (isSocialDropdownOpen) {
            if (socialTlRef.current) socialTlRef.current.kill();

            gsap.set(menu, {
                display: 'flex',
                autoAlpha: 1,
                scaleY: 0.82,
                scaleX: 0.94,
                y: -8,
                transformOrigin: 'top right',
            });

            const items = menu.querySelectorAll('.schedule-orbit__social-dropdown-item');
            gsap.set(items, { autoAlpha: 0, y: -8 });

            socialTlRef.current = gsap.timeline();
            socialTlRef.current
                .to(menu, {
                    scaleY: 1,
                    scaleX: 1,
                    y: 0,
                    duration: 0.26,
                    ease: 'back.out(1.8)',
                })
                .to(
                    items,
                    {
                        autoAlpha: 1,
                        y: 0,
                        duration: 0.18,
                        stagger: 0.035,
                        ease: 'power2.out',
                    },
                    '-=0.14'
                );
        } else {
            if (socialTlRef.current) socialTlRef.current.kill();

            socialTlRef.current = gsap.timeline();
            socialTlRef.current.to(menu, {
                autoAlpha: 0,
                y: -8,
                scale: 0.95,
                duration: 0.16,
                ease: 'power2.in',
                onComplete: () => {
                    if (menu) {
                        menu.style.display = 'none';
                    }
                },
            });
        }

        return () => {
            if (socialTlRef.current) socialTlRef.current.kill();
        };
    }, [isSocialDropdownOpen]);

    const availablePlatforms = useMemo(() => {
        const vendorConnections = Array.isArray(connectedPlatforms) ? connectedPlatforms : [];
        const nativeConnections = nativeAccounts
            .filter((account) => account?.connected)
            .map((account) => account.platform);
        const knownConnections = new Set([...vendorConnections, ...nativeConnections]);
        return PLATFORM_OPTIONS.map((item) => item.value).filter((value) => knownConnections.has(value));
    }, [connectedPlatforms, nativeAccounts]);

    useEffect(() => {
        if (!isOpen) return undefined;
        let cancelled = false;

        try {
            const cached = JSON.parse(localStorage.getItem('sc_native_accounts') || '[]');
            if (Array.isArray(cached)) setNativeAccounts(cached);
        } catch {
            setNativeAccounts([]);
        }

        setAccountsLoading(true);
        apiJson('/api/social/native/accounts')
            .then((data) => {
                if (cancelled || !Array.isArray(data?.accounts)) return;
                setNativeAccounts(data.accounts);
                try { localStorage.setItem('sc_native_accounts', JSON.stringify(data.accounts)); } catch { /* cache is optional */ }
            })
            .catch(() => {})
            .finally(() => { if (!cancelled) setAccountsLoading(false); });

        return () => { cancelled = true; };
    }, [isOpen]);

    const prevIsOpenRef = useRef(false);
    const prevJobIdRef = useRef(effectiveJobId);
    const prevClipsLenRef = useRef(0);

    useEffect(() => {
        if (!isOpen) {
            prevIsOpenRef.current = false;
            return;
        }
        const justOpened = !prevIsOpenRef.current;
        const jobChanged = prevJobIdRef.current !== effectiveJobId;
        const clipsArrived = clips.length > 0 && prevClipsLenRef.current === 0;
        prevIsOpenRef.current = true;
        prevJobIdRef.current = effectiveJobId;
        prevClipsLenRef.current = clips.length;

        if (justOpened || jobChanged || clipsArrived) {
            setActiveIndex(0);
            if (justOpened) {
                setStartDate(initialDate || localDateValue(1));
            }
            setSelectedPlatforms(Array.isArray(connectedPlatforms) ? connectedPlatforms : []);
            setAiCaptions(true);
            setCaptions(clips.map(generatedCaption));
            setScheduling(false);
            setDone(false);
            setProgress({ current: 0, results: [] });
            setCustomizeTimeOpen(false);
        }
    }, [clips, connectedPlatforms, effectiveJobId, initialDate, isOpen]);

    // Position the customize-time popover below its toggle.
    useEffect(() => {
        if (!customizeTimeOpen) return undefined;
        const updatePosition = () => {
            const anchor = customizeTimeToggleRef.current;
            if (!anchor) return;
            const rect = anchor.getBoundingClientRect();
            const popoverWidth = 280;
            const desiredLeft = rect.right - popoverWidth;
            const maxLeft = window.innerWidth - popoverWidth - 12;
            setCustomizeTimePos({
                top: rect.bottom + 8,
                left: Math.max(12, Math.min(desiredLeft, maxLeft)),
            });
        };
        updatePosition();
        window.addEventListener('resize', updatePosition);
        window.addEventListener('scroll', updatePosition, true);
        return () => {
            window.removeEventListener('resize', updatePosition);
            window.removeEventListener('scroll', updatePosition, true);
        };
    }, [customizeTimeOpen]);

    // Close the popover when clicking outside or pressing Escape.
    useEffect(() => {
        if (!customizeTimeOpen) return undefined;
        const handleClickOutside = (event) => {
            const anchor = customizeTimeToggleRef.current;
            const popover = customizeTimePopoverRef.current;
            if (anchor && anchor.contains(event.target)) return;
            if (popover && popover.contains(event.target)) return;
            setCustomizeTimeOpen(false);
        };
        const handleEscape = (event) => {
            if (event.key === 'Escape') setCustomizeTimeOpen(false);
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleEscape);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [customizeTimeOpen]);

    useEffect(() => {
        if (!isOpen || availablePlatforms.length === 0) return;
        setSelectedPlatforms((current) => Array.from(new Set([
            ...current.filter((platform) => availablePlatforms.includes(platform)),
            ...availablePlatforms,
        ])));
    }, [availablePlatforms, isOpen]);

    const schedule = useMemo(() => {
        const start = new Date(`${startDate}T00:00:00`);
        if (Number.isNaN(start.getTime())) return [];
        return clips.map((clip, index) => ({
            clip,
            index,
            date: addCadenceDays(start, index, cadence),
        }));
    }, [cadence, clips, startDate]);

    if (!isOpen) return null;

    const active = schedule[activeIndex] || schedule[0];
    const destinationCount = clips.length * selectedPlatforms.length;
    const hasNativeConnection = nativeAccounts.some((account) => account?.connected);
    const canPost = Boolean(hasNativeConnection || isManaged || (uploadPostKey && uploadUserId));
    const successCount = (progress?.results || []).filter((item) => item.success).length;
    const failureCount = (progress?.results || []).length - successCount;

    const togglePlatform = (platform) => {
        if (scheduling || done || !availablePlatforms.includes(platform)) return;
        setSelectedPlatforms((current) => (
            current.includes(platform)
                ? current.filter((value) => value !== platform)
                : [...current, platform]
        ));
    };

    const handleGenerateAiCaption = async () => {
        if (!active?.clip || isGeneratingCaption || scheduling || done) return;
        setIsGeneratingCaption(true);
        setIsSettled(false);

        const provider = localStorage.getItem('llm_provider') || '';
        const baseUrl = (localStorage.getItem('llm_base_url') || '').trim();
        const model = (localStorage.getItem('llm_model') || '').trim();
        const apiKey = (localStorage.getItem('llm_api_key') || localStorage.getItem('gemini_key') || '').trim();

        try {
            const clipIdx = typeof active.clip?.index === 'number'
                ? active.clip.index
                : (typeof active.index === 'number' ? active.index : 0);

            const payload = {
                job_id: active.clip?.job_id || effectiveJobId || '',
                clip_index: clipIdx,
                start: typeof active.clip?.start === 'number' ? active.clip.start : undefined,
                end: typeof active.clip?.end === 'number' ? active.clip.end : undefined,
                clip_title: clipTitle(active.clip, active.index),
                viral_hook: active.clip?.viral_hook_text || '',
                transcript: active.clip?.transcript || active.clip?.quote || active.clip?.text || '',
                current_caption: captions[active.index] || active.clip?.video_description_for_tiktok || active.clip?.video_description_for_instagram || '',
                provider: provider || undefined,
                base_url: baseUrl || undefined,
                model: model || undefined,
                api_key: apiKey || undefined,
            };

            const res = await apiFetch('/api/caption/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });

            const data = await res.json();
            if (data?.caption) {
                setCaptions((current) => current.map((caption, idx) => idx === active.index ? data.caption : caption));
            }
        } catch (err) {
            console.error('Failed to generate caption:', err);
        } finally {
            setIsGeneratingCaption(false);
            setIsSettled(true);
            setTimeout(() => setIsSettled(false), 650);
        }
    };

    const handleScheduleAll = async () => {
        if (!canPost || selectedPlatforms.length === 0 || schedule.length === 0) return;
        setScheduling(true);
        setDone(false);
        setProgress({ current: 0, results: [] });
        const results = [];

        for (let position = 0; position < schedule.length; position += 1) {
            const { clip, index, date } = schedule[position];
            const payload = {
                job_id: clip?.job_id || effectiveJobId,
                clip_index: clipIndex(clip, index),
                api_key: uploadPostKey,
                user_id: uploadUserId,
                platforms: selectedPlatforms,
                title: clipTitle(clip, index),
                description: captions[index] || generatedCaption(clip, index),
                scheduled_date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${time}:00`,
                timezone,
            };

            try {
                const response = await apiFetch('/api/social/post', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
                if (!response.ok) throw new Error(await response.text());
                results.push({ index, success: true });
            } catch (error) {
                results.push({ index, success: false, error: error.message });
            }
            setProgress({ current: position + 1, results: [...results] });
        }

        setScheduling(false);
        setDone(true);
        onScheduledSuccess?.();
    };

    const handleClose = () => {
        if (!scheduling) onClose?.();
    };

    return (
    <>
        <Modal isOpen={isOpen} onClose={handleClose} eyebrow="BULK SCHEDULE" size="3xl" hideClose={scheduling}>
            <div className="schedule-orbit">
                {!canPost && (
                    <div className="schedule-orbit__alert" role="alert">
                        <AlertCircle size={16} /> Connect a publishing account before scheduling.
                    </div>
                )}

                <div className="schedule-orbit__workspace">
                    <aside className="schedule-orbit__clip-list">
                        <div className="schedule-orbit__section-heading"><div><span>Selected clips</span><strong>Review queue</strong></div><span>{clips.length}</span></div>

                        <div className="schedule-orbit__clip-scroll">
              {schedule.map(({ clip, index, date }) => {
                                const title = clipTitle(clip, index);
                                const result = (progress?.results || []).find((item) => item.index === index);
                                return (
                                    <button key={`${clipIndex(clip, index)}-${index}`} type="button" className={`schedule-orbit__clip ${activeIndex === index ? 'is-active' : ''}`} onClick={() => setActiveIndex(index)}>
                                        <span className="schedule-orbit__thumb"><ClipArtwork clip={clip} title={title} /></span>
                                        <span className="schedule-orbit__clip-copy"><strong>{title}</strong><small>{captions[index] ? (aiCaptions ? 'AI caption ready' : 'Caption ready') : 'Caption needed'} · {formatShortDate(date)}</small></span>
                                        {result?.success ? <CheckCircle2 size={16} className="is-success" /> : result?.success === false ? <AlertCircle size={16} className="is-failed" /> : <span className="schedule-orbit__score">{clip.viralityScore || clip.virality_score || Math.max(76, 98 - index * 2)}</span>}
                                    </button>
                                );
                            })}
                        </div>
                    </aside>

                    <section className="schedule-orbit__map" aria-label="Publishing orbit">
                        <div className="schedule-orbit__map-toolbar">
                            <div ref={socialDropdownRef} style={{ position: 'relative' }}>
                                <button
                                    type="button"
                                    className="schedule-orbit__social-dropdown-trigger"
                                    onClick={() => setIsSocialDropdownOpen((prev) => !prev)}
                                    disabled={scheduling || done}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        height: '34px',
                                        padding: '0 12px',
                                        borderRadius: '9px',
                                        border: '1px solid var(--orbit-line, #e1e7ed)',
                                        background: selectedPlatforms.length > 0 ? '#effaff' : '#ffffff',
                                        color: selectedPlatforms.length > 0 ? 'var(--orbit-blue-dark, #096ca7)' : 'var(--orbit-ink, #0b1525)',
                                        borderColor: selectedPlatforms.length > 0 ? '#83caed' : 'var(--orbit-line, #e1e7ed)',
                                        fontSize: '12px',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                        transition: 'all 160ms ease',
                                        boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                                    }}
                                >
                                    <span>Social media</span>
                                    <ChevronDown size={14} style={{ transform: isSocialDropdownOpen ? 'rotate(180deg)' : 'none', transition: 'transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1)' }} />
                                </button>
                            </div>

                            <button
                                type="button"
                                ref={customizeTimeToggleRef}
                                className={`schedule-orbit__customize-toggle ${customizeTimeOpen ? 'is-open' : ''} ${isCustomized ? 'is-customized' : ''}`}
                                onClick={() => setCustomizeTimeOpen((prev) => !prev)}
                                disabled={scheduling || done}
                                aria-haspopup="dialog"
                                aria-expanded={customizeTimeOpen}
                            >
                                <span className="schedule-orbit__customize-toggle-track"><span className="schedule-orbit__customize-toggle-thumb" /></span>
                                <b>Customize time</b>
                                <ChevronDown size={13} className="schedule-orbit__customize-toggle-chevron" />
                            </button>
                        </div>
                        <div className="schedule-orbit__map-canvas">
                            <div className="schedule-orbit__ring" aria-hidden="true" />
                            <div className="schedule-orbit__core"><strong>{schedule.length} days</strong><span>{destinationCount} destination posts</span><small>{startDate ? `${formatShortDate(new Date(`${startDate}T00:00:00`))} onward` : 'Choose a start date'}</small></div>
                            <div className="schedule-orbit__nodes">
                                {schedule.map(({ index, date }) => {
                                    const angle = (index * (360 / Math.max(schedule.length, 1))) - 90;
                                    return (
                                        <div
                                            key={index}
                                            className="schedule-orbit__node-anchor"
                                            style={{ transform: `translate(-50%, -50%) rotate(${angle}deg) translateY(-124px)` }}
                                        >
                                            <button
                                                type="button"
                                                className={`schedule-orbit__node ${activeIndex === index ? 'is-active' : ''}`}
                                                style={{ '--init-counter-angle': `${-angle}deg` }}
                                                onClick={() => setActiveIndex(index)}
                                                aria-label={`Open clip ${index + 1}, scheduled ${formatShortDate(date)}`}
                                            >
                                                <strong>{pad(index + 1)}</strong>
                                                <span>{formatShortDate(date)}</span>
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </section>

                    <aside className="schedule-orbit__inspector">
                        {active && (
                            <>
                                <div
                                    className="schedule-orbit__preview"
                                    onClick={() => {
                                        const videoUrl = active.clip?.view_url || active.clip?.video_url;
                                        if (videoUrl) {
                                            setActiveVideoModal({
                                                videoUrl,
                                                poster: active.clip?.thumbnail_url,
                                                title: clipTitle(active.clip, active.index),
                                            });
                                        }
                                    }}
                                    role="button"
                                    tabIndex={0}
                                    aria-label={`Play preview of ${clipTitle(active.clip, active.index)}`}
                                    title="Click to play video"
                                >
                                    <ClipArtwork clip={active.clip} title={clipTitle(active.clip, active.index)} preferVideo />
                                    <div className="schedule-orbit__play-overlay">
                                        <span className="schedule-orbit__play-btn">
                                            <Play size={20} fill="#ffffff" color="#ffffff" style={{ marginLeft: '3px' }} />
                                        </span>
                                    </div>
                                    <span><Video size={13} /> Clip {pad(active.index + 1)}</span>
                                </div>
                                <div className="schedule-orbit__caption-head">
                                    <div>
                                        <small>Caption editor</small>
                                        <strong>{clipTitle(active.clip, active.index)}</strong>
                                    </div>
                                </div>
                                <textarea aria-label={`Caption for ${clipTitle(active.clip, active.index)}`} value={captions[active.index] || ''} maxLength={2200} onChange={(event) => setCaptions((current) => current.map((caption, index) => index === active.index ? event.target.value : caption))} disabled={scheduling || done} />
                                <div className="schedule-orbit__caption-meta">
                                    <span>{(captions[active.index] || '').length.toLocaleString()} / 2,200</span>
                                    <div className="schedule-orbit__caption-actions">
                                        <button
                                            type="button"
                                            className={`schedule-orbit__ai-caption-btn ${isGeneratingCaption ? 'is-generating' : ''}`}
                                            onClick={handleGenerateAiCaption}
                                            disabled={isGeneratingCaption || scheduling || done}
                                            title="Generate viral caption using registered LLM"
                                        >
                                            <span className="schedule-orbit__vending-icon-slot" aria-hidden="true">
                                                {React.createElement(VENDING_ICONS[vendingIconIndex], {
                                                    size: 11,
                                                    className: `schedule-orbit__vending-active-icon ${isSettled ? 'is-settled' : ''}`,
                                                })}
                                            </span>
                                            <span>{isGeneratingCaption ? 'Thinking…' : 'AI caption'}</span>
                                        </button>
                                        <button
                                            type="button"
                                            className="schedule-orbit__restore-btn"
                                            onClick={() => setCaptions((current) => current.map((caption, index) => index === active.index ? generatedCaption(active.clip, active.index) : caption))}
                                            disabled={isGeneratingCaption || scheduling || done}
                                            title="Restore original draft"
                                        >
                                            <RotateCcw size={11} /> Restore AI draft
                                        </button>
                                    </div>
                                </div>


                                <div className="schedule-orbit__slot"><Clock3 size={15} /><span><small>Scheduled slot</small><strong>{formatShortDate(active.date)} · {time}</strong></span></div>
                            </>
                        )}
                    </aside>
                </div>

                {selectedPlatforms.includes('tiktok') && !scheduling && !done && <TikTokDraftNotice />}

                {(scheduling || done) && (
                    <div className={`schedule-orbit__progress ${done && failureCount ? 'has-errors' : ''}`} role="status" aria-live="polite">
                        <div><span>{scheduling ? <Loader2 size={15} className="animate-spin" /> : failureCount ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}{scheduling ? 'Scheduling clips…' : failureCount ? `${successCount} scheduled · ${failureCount} failed` : 'Batch added to Calendar'}</span><strong>{progress?.current || 0}/{schedule.length}</strong></div>
                        <div className="schedule-orbit__progress-track"><span style={{ transform: `scaleX(${schedule.length ? (progress?.current || 0) / schedule.length : 0})` }} /></div>
                    </div>
                )}

                <footer className="schedule-orbit__footer">
                    <p><strong>{clips.length} clips · {selectedPlatforms.length} accounts · {destinationCount} posts</strong><span>Each scheduled post remains editable in Calendar.</span></p>
                    <div>
                        <button type="button" className="schedule-orbit__secondary" onClick={handleClose} disabled={scheduling}>{done ? 'Close' : 'Cancel'}</button>
                        {done ? (
                            <button type="button" className="schedule-orbit__primary" onClick={() => { onClose?.(); onOpenCalendar?.(); }} disabled={!onOpenCalendar}><ExternalLink size={15} /> View Calendar</button>
                        ) : (
                            <button type="button" className="schedule-orbit__primary" onClick={handleScheduleAll} disabled={scheduling || !canPost || selectedPlatforms.length === 0 || schedule.length === 0}><Calendar size={15} />{scheduling ? 'Scheduling…' : 'Schedule post'}</button>
                        )}
                    </div>
                </footer>
            </div>

            {/* Video Playback Pop-up Modal with kinetic spring animation */}
            {activeVideoModal && (
                <div
                    className="schedule-orbit__video-popup-backdrop"
                    onClick={() => setActiveVideoModal(null)}
                    role="presentation"
                >
                    <div
                        className="schedule-orbit__video-popup-card"
                        onClick={(event) => event.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Video preview - ${activeVideoModal.title}`}
                    >
                        <div className="schedule-orbit__video-popup-header">
                            <span>{activeVideoModal.title}</span>
                            <button
                                type="button"
                                className="schedule-orbit__video-popup-close"
                                onClick={() => setActiveVideoModal(null)}
                                aria-label="Close video player"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <div className="schedule-orbit__video-popup-screen">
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
        </Modal>
        {isSocialDropdownOpen && createPortal(
            <div
                ref={socialMenuRef}
                className="schedule-orbit__social-dropdown-menu"
                style={{
                    position: 'fixed',
                    top: `${socialMenuPos.top}px`,
                    left: `${socialMenuPos.left}px`,
                    zIndex: 1050,
                    minWidth: '240px',
                    padding: '6px',
                    borderRadius: '12px',
                    border: '1px solid var(--orbit-line, #e1e7ed)',
                    background: '#ffffff',
                    boxShadow: '0 16px 36px -6px rgba(2, 132, 199, 0.18), 0 8px 18px rgba(15, 23, 42, 0.08)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    transformOrigin: 'top right',
                }}
                onMouseDown={(event) => event.stopPropagation()}
            >
                <div className="schedule-orbit__social-dropdown-item" style={{ padding: '6px 8px 4px', fontSize: '10px', fontWeight: 800, color: 'var(--orbit-muted, #67758a)', textTransform: 'uppercase' }}>
                    Social Media Accounts
                </div>
                {PLATFORM_OPTIONS.map(({ value, label, icon: Icon }) => {
                    const connected = availablePlatforms.includes(value);
                    const selected = selectedPlatforms.includes(value);
                    const nativeAccount = nativeAccounts.find((account) => account?.connected && account.platform === value);
                    const accountName = nativeAccount?.username || nativeAccount?.display_name || nativeAccount?.name || uploadUserId || 'Connected account';
                    return (
                        <button
                            key={value}
                            type="button"
                            className="schedule-orbit__social-dropdown-item"
                            onClick={() => togglePlatform(value)}
                            disabled={!connected || scheduling || done}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                padding: '8px 10px',
                                borderRadius: '8px',
                                border: 'none',
                                background: selected ? '#effaff' : 'transparent',
                                color: selected ? 'var(--orbit-blue-dark, #096ca7)' : 'var(--orbit-ink, #0b1525)',
                                fontSize: '12px',
                                fontWeight: 600,
                                cursor: connected ? 'pointer' : 'not-allowed',
                                opacity: connected ? 1 : 0.5,
                                textAlign: 'left',
                                transition: 'background 140ms ease',
                            }}
                        >
                            <span className={`schedule-orbit__account-icon ${value}`} style={{ width: '22px', height: '22px', borderRadius: '6px' }}>
                                {React.createElement(Icon, { size: 12 })}
                            </span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: '11px', fontWeight: 700, lineHeight: 1.2 }}>{label}</div>
                                <small style={{ fontSize: '9px', color: 'var(--orbit-muted, #67758a)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {connected ? accountName : (accountsLoading ? 'Checking…' : 'Not connected')}
                                </small>
                            </div>
                            {selected && <Check size={14} color="var(--orbit-blue-dark, #096ca7)" />}
                        </button>
                    );
                })}
                <div className="schedule-orbit__social-dropdown-item" style={{ height: '1px', background: 'var(--orbit-line, #e1e7ed)', margin: '4px 0' }} />
                <button
                    type="button"
                    className="schedule-orbit__social-dropdown-item"
                    onClick={() => {
                        setIsSocialDropdownOpen(false);
                        if (onConnectSocials) onConnectSocials();
                    }}
                    disabled={!onConnectSocials || scheduling}
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        padding: '7px 10px',
                        borderRadius: '8px',
                        border: '1px dashed var(--orbit-line, #cbd5e1)',
                        background: '#f8fafc',
                        color: 'var(--orbit-blue-dark, #096ca7)',
                        fontSize: '11px',
                        fontWeight: 800,
                        cursor: 'pointer',
                    }}
                >
                    <Plus size={13} /> Add account
                </button>
            </div>,
            document.body
        )}
        {customizeTimeOpen && createPortal(
            <div
                ref={customizeTimePopoverRef}
                className="schedule-orbit__customize-popover"
                role="dialog"
                aria-label="Customize time"
                style={{ top: `${customizeTimePos.top}px`, left: `${customizeTimePos.left}px` }}
                onMouseDown={(event) => event.stopPropagation()}
            >
                <div className="schedule-orbit__customize-popover-arrow" aria-hidden="true" />
                <div className="schedule-orbit__customize-popover-body">
                    <div className="schedule-orbit__field"><label htmlFor="orbit-start-date">Start date</label><input id="orbit-start-date" type="date" value={startDate} min={localDateValue(0)} onChange={(event) => setStartDate(event.target.value)} disabled={scheduling || done} /></div>
                    <div className="schedule-orbit__field"><label htmlFor="orbit-time">Publish time</label><input id="orbit-time" type="time" value={time} onChange={(event) => setTime(event.target.value)} disabled={scheduling || done} /></div>
                    <div className="schedule-orbit__field"><label htmlFor="orbit-timezone">Timezone</label><CustomSelect id="orbit-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)} disabled={scheduling || done} fullWidth aria-label="Timezone">{TIMEZONES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</CustomSelect></div>
                    <div className="schedule-orbit__field"><span className="schedule-orbit__field-label">Cadence</span><div className="schedule-orbit__segments"><button type="button" className={cadence === 'daily' ? 'is-active' : ''} onClick={() => setCadence('daily')} disabled={scheduling || done}>Daily</button><button type="button" className={cadence === 'weekdays' ? 'is-active' : ''} onClick={() => setCadence('weekdays')} disabled={scheduling || done}>Weekdays</button></div></div>
                </div>
            </div>,
            document.body
        )}
    </>
    );
}

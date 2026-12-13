export type MotionTemplateId =
  | "stat_compare"
  | "checklist_steps"
  | "kinetic_punch"
  | "quote_callout"
  | "article_highlight"
  | "terminal_insert"
  | "timeline_progress"
  | "cause_effect"
  | "mini_callout"
  | "speaker_strap"
  | "custom_html";

export type MotionMode = "cutaway" | "overlay_card";

/**
 * Editorial surfaces from the motion-graphics skill: warm light, clean dark,
 * light grid, dark grid. One flat accent per surface, never a light source.
 */
export type MotionTheme = "warm_light" | "clean_dark" | "light_grid" | "dark_grid";

export interface MotionCue {
  id: string;
  template: MotionTemplateId;
  mode: MotionMode;
  start_offset: number;
  duration: number;
  theme?: MotionTheme;
  data?: Record<string, unknown>;
}

export const MOTION_TEMPLATE_IDS: MotionTemplateId[] = [
  "stat_compare",
  "checklist_steps",
  "kinetic_punch",
  "quote_callout",
  "article_highlight",
  "terminal_insert",
  "timeline_progress",
  "cause_effect",
  "mini_callout",
  "speaker_strap",
  "custom_html",
];

export const MOTION_THEMES: MotionTheme[] = ["warm_light", "clean_dark", "light_grid", "dark_grid"];

export const MOTION_DEFAULT_THEME: MotionTheme = "clean_dark";

export const MOTION_MODES: MotionMode[] = ["cutaway", "overlay_card"];

export const MOTION_CUE_MIN_DURATION = 2.5;
export const MOTION_CUE_MAX_DURATION = 5.5;
export const MOTION_CUE_MIN_START = 3.5;
export const MOTION_CUE_MIN_GAP = 3.0;
export const MOTION_CUE_MIN_GAP_OVERLAY = 1.5;
export const MOTION_CUE_TAIL_GUARD = 1.5;

/**
 * How many cues a clip may carry. Unset (or 0) leaves the count to the
 * timing guardrails, "auto" scales with clip length, a number caps it.
 */
export function motionCueCap(clipDuration?: number): number | null {
  const raw = (process.env.BANG_MOTION_MAX_CUES ?? "").trim().toLowerCase();
  if (!raw || raw === "0") return null;
  if (raw === "auto") {
    if (!clipDuration || !isFinite(clipDuration)) return null;
    return Math.max(2, Math.floor((clipDuration - 5.0) / 7.0));
  }
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** A full-screen cutaway needs the longer breath before the next cue. */
export function motionGap(modeA: MotionMode, modeB: MotionMode): number {
  return Math.max(
    modeA === "overlay_card" ? MOTION_CUE_MIN_GAP_OVERLAY : MOTION_CUE_MIN_GAP,
    modeB === "overlay_card" ? MOTION_CUE_MIN_GAP_OVERLAY : MOTION_CUE_MIN_GAP
  );
}

/**
 * The surface a cue renders on. Unknown and legacy values (the old
 * "editorial_dark") fall back to the neutral dark surface.
 */
export function resolveMotionTheme(raw: unknown): MotionTheme {
  const value = String(raw ?? "").trim().toLowerCase();
  return (MOTION_THEMES as string[]).includes(value) ? (value as MotionTheme) : MOTION_DEFAULT_THEME;
}

/**
 * Custom cues bring their own markup. The payload is capped and screened
 * before it reaches a browser, and it only renders behind a flag.
 */
export const MOTION_CUSTOM_HTML_MAX: Record<string, number> = {
  html: 12 * 1024,
  css: 8 * 1024,
  js: 8 * 1024,
};

/**
 * Patterns a custom cue may not contain: anything that reaches the network,
 * spawns a script, or breaks the deterministic seek.
 */
const CUSTOM_HTML_FORBIDDEN: RegExp[] = [
  /<\s*script/i,
  /<\s*(iframe|object|embed|link|base|meta)\b/i,
  /\bfetch\s*\(/i,
  /xmlhttprequest/i,
  /\bwebsocket\b/i,
  /\beventsource\b/i,
  /sendbeacon/i,
  /(^|[^\w.])import\s*\(/i,
  /\beval\s*\(/i,
  /new\s+function/i,
  /document\s*\.\s*write/i,
  /document\s*\.\s*cookie/i,
  /localstorage/i,
  /sessionstorage/i,
  /indexeddb/i,
  /\bpostmessage\b/i,
  /window\s*\.\s*open/i,
  /location\s*\.\s*(href|assign|replace)/i,
  /\b(settimeout|setinterval)\s*\(/i,
  /requestanimationframe/i,
  /math\s*\.\s*random/i,
  /date\s*\.\s*now/i,
  /performance\s*\.\s*now/i,
];

/** Custom cues are opt-in: the flag stays off until the path is proven. */
export function customHtmlEnabled(): boolean {
  return (process.env.ALLOW_CUSTOM_MOTION_HTML ?? "").trim() === "1";
}

export interface CustomCueValidation {
  ok: boolean;
  reason?: string;
}

/**
 * Screens a custom cue payload: size first, then the forbidden patterns.
 * The same rules run again in the backend sanitizer, so a hostile payload
 * never even reaches the job metadata.
 */
export function validateCustomCuePayload(data: unknown): CustomCueValidation {
  if (!data || typeof data !== "object") return { ok: false, reason: "missing payload" };
  const record = data as Record<string, unknown>;

  for (const [key, limit] of Object.entries(MOTION_CUSTOM_HTML_MAX)) {
    const value = record[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string") return { ok: false, reason: `${key} must be a string` };
    if (new TextEncoder().encode(value).length > limit) {
      return { ok: false, reason: `${key} is larger than ${limit} bytes` };
    }
  }

  const blob = ["html", "css", "js"].map((key) => String(record[key] ?? "")).join("\n");
  for (const pattern of CUSTOM_HTML_FORBIDDEN) {
    if (pattern.test(blob)) return { ok: false, reason: `payload matches ${pattern.source}` };
  }

  return { ok: true };
}

/**
 * Validates and clamps the cue list that reaches the renderer.
 * Guardrails: safe durations, no collision with the auto-hook at the head of
 * the clip, enough air between cues, and a cue count the timing rules carry.
 */
export function sanitizeMotionCues(cues: unknown, clipDuration?: number): MotionCue[] {
  if (!Array.isArray(cues)) return [];

  const cap = motionCueCap(clipDuration);
  const accepted: MotionCue[] = [];

  // Sorting first keeps the overlap check consistent regardless of the order
  // the cues arrived in.
  const candidates = (cues as unknown[])
    .filter((raw): raw is Record<string, unknown> => Boolean(raw) && typeof raw === "object")
    .map((raw, index) => ({
      raw,
      index,
      start: Number.isFinite(Number(raw.start_offset)) ? Number(raw.start_offset) : 0,
    }))
    .sort((a, b) => a.start - b.start || a.index - b.index);

  for (const candidate of candidates) {
    if (cap !== null && accepted.length >= cap) break;

    const source = candidate.raw;
    const template = String(source.template ?? "");
    if (!MOTION_TEMPLATE_IDS.includes(template as MotionTemplateId)) continue;

    // Custom markup only runs when the operator turned it on.
    if (template === "custom_html" && !customHtmlEnabled()) continue;

    const durationRaw = Number(source.duration);
    if (!isFinite(durationRaw)) continue;
    const duration = Math.min(
      MOTION_CUE_MAX_DURATION,
      Math.max(MOTION_CUE_MIN_DURATION, durationRaw)
    );

    const startRaw = Number(source.start_offset);
    if (!isFinite(startRaw)) continue;
    let startOffset = Math.max(MOTION_CUE_MIN_START, startRaw);

    if (clipDuration && isFinite(clipDuration)) {
      const latest = clipDuration - MOTION_CUE_TAIL_GUARD - duration;
      if (latest < MOTION_CUE_MIN_START) continue;
      startOffset = Math.min(startOffset, latest);
    }

    const requestedMode: MotionMode = source.mode === "overlay_card" ? "overlay_card" : "cutaway";
    // A name strap only makes sense over the speaker, never as a full takeover.
    const mode: MotionMode = template === "speaker_strap" ? "overlay_card" : requestedMode;

    const collides = accepted.some((cue) => {
      const gap = motionGap(mode, cue.mode);
      return (
        startOffset < cue.start_offset + cue.duration + gap &&
        cue.start_offset < startOffset + duration + gap
      );
    });
    if (collides) continue;

    accepted.push({
      id: String(source.id ?? `cue_${accepted.length + 1}`),
      template: template as MotionTemplateId,
      mode,
      start_offset: startOffset,
      duration,
      theme: resolveMotionTheme(source.theme),
      data: sanitizeCueData(source.data, template),
    });
  }

  return accepted;
}

function sanitizeCueData(raw: unknown, template = ""): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!raw || typeof raw !== "object") return out;

  const custom = template === "custom_html";

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "string") {
      // A custom cue carries whole documents, so its fields get their own cap.
      const limit = custom ? MOTION_CUSTOM_HTML_MAX[key] ?? 240 : 240;
      out[key] = value.slice(0, limit);
    } else if (typeof value === "number" && isFinite(value)) {
      out[key] = value;
    } else if (typeof value === "boolean") {
      out[key] = value;
    } else if (Array.isArray(value)) {
      out[key] = value
        .filter((item) => typeof item === "string")
        .map((item) => (item as string).slice(0, 140))
        .slice(0, 6);
    }
  }

  // The accent may only land on a word the headline actually carries.
  if (template === "kinetic_punch") {
    const accent = String(out.accent_word ?? "").trim().toLowerCase();
    if (accent && !punchWords(out).some((word) => word.toLowerCase() === accent)) {
      delete out.accent_word;
    }
  }

  return out;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Transcript text lands inside a generated page, so every string is escaped. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

function text(data: Record<string, unknown>, key: string, fallback = ""): string {
  const value = data?.[key];
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return fallback;
}

function list(data: Record<string, unknown>, key: string): string[] {
  const value = data?.[key];
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item : typeof item === "number" ? String(item) : ""))
    .filter((item) => item.length > 0);
}

/** The words a punch headline carries: an explicit list, or the headline itself. */
export function punchWords(data: Record<string, unknown>): string[] {
  const explicit = list(data, "punch_words").slice(0, 12);
  if (explicit.length > 0) return explicit;
  return String(data?.headline ?? "")
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

/**
 * The display size a punch headline gets. A long sentence needs a smaller
 * face, otherwise the headline grows into four tall lines and crowds the
 * stage. The ladder is deterministic, so a cue renders the same every run.
 * Character count decides the floor first: a long sentence drops to 92px
 * even when it is made of many short words.
 */
export function punchFontSizePx(words: string[]): number {
  const count = Math.max(0, words.length);
  const chars = words.join(" ").trim().length;
  if (chars > 32) return 92;
  if (count <= 2 && chars <= 12) return 164;
  if (count === 3 || chars <= 20) return 136;
  return 112;
}

/** Splits "-8%" into parts so the counter can roll the number while the affixes stay still. */
function splitNumeric(raw: string): {
  prefix: string;
  num: number;
  suffix: string;
  plus: boolean;
  roll: boolean;
} {
  const match = raw.match(/^([^\d+-]*)([+-]?)(\d+(?:[.,]\d+)?)(.*)$/);
  if (!match) return { prefix: "", num: 0, suffix: raw, plus: false, roll: false };
  const num = parseFloat(match[3].replace(",", ".")) || 0;
  return {
    prefix: match[1],
    num: match[2] === "-" ? -num : num,
    suffix: match[4],
    plus: match[2] === "+",
    roll: Number.isInteger(num),
  };
}

/** Rolling a rounded number would lie (11,6 becomes 12), so decimals keep their raw text. */
function numericAttrs(raw: string): { attrs: string; display: string } {
  const parts = splitNumeric(raw);
  if (!parts.roll) return { attrs: "", display: raw };
  const attrs = `data-num="${parts.num}" data-prefix="${escapeHtml(parts.prefix)}" data-suffix="${escapeHtml(
    parts.suffix
  )}" data-plus="${parts.plus ? "1" : "0"}"`;
  return { attrs, display: raw };
}

const BASE_CSS = `
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1080px;height:1920px;overflow:hidden;background:transparent}
:root{
  --ink:#EFECE4; --ink-dim:#8B8880; --line:rgba(239,236,228,.15);
  --accent:#C2703C; --positive:#5C8C66; --danger:#B5493A;
  --panel:#202224; --surface:#17181A; --paper:#202224;
  --marker:#B9963F; --grid:rgba(239,236,228,.07); --shadow:rgba(0,0,0,.5);
}
.stage{position:relative;width:1080px;height:1920px;overflow:hidden;
  font-family:'Space Grotesk',system-ui,sans-serif;color:var(--ink);
  background:transparent;-webkit-font-smoothing:antialiased}

/* Surfaces: one flat accent, neutral shadow, zero light source. */
.stage.theme-warm_light{--ink:#17170F;--ink-dim:#6C6858;--line:rgba(23,23,15,.14);
  --accent:#B24A2E;--positive:#4E7A55;--danger:#A8442F;--panel:#FBF8F1;--surface:#F4F1E8;
  --paper:#FBF8F1;--marker:#E4C25C;--grid:rgba(23,23,15,.07);--shadow:rgba(23,23,15,.16)}
.stage.theme-clean_dark{--ink:#EFECE4;--ink-dim:#8B8880;--line:rgba(239,236,228,.15);
  --accent:#C2703C;--positive:#5C8C66;--danger:#B5493A;--panel:#202224;--surface:#17181A;
  --paper:#202224;--marker:#B9963F;--grid:rgba(239,236,228,.07);--shadow:rgba(0,0,0,.5)}
.stage.theme-light_grid{--ink:#14161A;--ink-dim:#63656A;--line:rgba(20,22,26,.14);
  --accent:#2F5A86;--positive:#4C7A5E;--danger:#A8442F;--panel:#F7F6F2;--surface:#F1F0EC;
  --paper:#F7F6F2;--marker:#D9C46A;--grid:rgba(20,22,26,.09);--shadow:rgba(20,22,26,.14)}
.stage.theme-dark_grid{--ink:#E9E7E1;--ink-dim:#86837C;--line:rgba(233,231,225,.15);
  --accent:#5A87B4;--positive:#5C8C66;--danger:#B5493A;--panel:#1C1F23;--surface:#131518;
  --paper:#1C1F23;--marker:#B08A3C;--grid:rgba(233,231,225,.08);--shadow:rgba(0,0,0,.5)}

.rig{position:absolute;inset:0;transform-origin:50% 45%}
.world{position:absolute;inset:0;background:var(--surface)}
.stage.theme-light_grid .world,.stage.theme-dark_grid .world{
  background-image:linear-gradient(var(--grid) 1px,transparent 1px),
    linear-gradient(90deg,var(--grid) 1px,transparent 1px);
  background-size:96px 96px}
/* An overlay card must stay transparent so the speaker shows through. */
.mode-overlay_card .world{background:none}
.camera{position:absolute;inset:0;transform-origin:50% 45%}
/* New templates centre themselves here; the classic ones keep their own zones. */
.center-col{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center}
.mode-overlay_card .center-col{justify-content:flex-start;padding-top:16%}
.pad{position:absolute;inset:0;padding:132px 84px}
.kicker{font-family:'JetBrains Mono',monospace;font-size:30px;letter-spacing:.14em;
  text-transform:uppercase;color:var(--ink-dim)}
.display{font-family:'Syne',system-ui,sans-serif;font-weight:800;line-height:.92;
  letter-spacing:-.02em}
.mono{font-family:'JetBrains Mono',monospace;font-variant-numeric:tabular-nums}
.mode-overlay_card .safe{position:absolute;left:76px;right:76px;top:18%;bottom:38%}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:26px;padding:56px 52px;
  box-shadow:0 34px 80px var(--shadow)}
/* A custom cue owns the whole stage; its own stylesheet can override this. */
.custom{position:absolute;inset:0;padding:96px 72px}
`;

const STAT_COMPARE_CSS = `
.compare{position:absolute;left:84px;right:84px;top:34%;display:flex;gap:56px;align-items:flex-end}
.col{flex:1;display:flex;flex-direction:column;gap:22px}
.bar{position:relative;height:520px;background:rgba(244,241,234,.07);
  border:1px solid var(--line);border-radius:18px;overflow:hidden}
.fill{position:absolute;left:0;right:0;bottom:0;height:var(--h,100%);transform-origin:50% 100%;
  background:var(--tone)}
.col-label{font-size:30px;letter-spacing:.10em;text-transform:uppercase;color:var(--ink-dim)}
.col-value{font-size:132px}
.stamp{position:absolute;right:88px;top:20%;padding:20px 34px;border:3px solid var(--accent);
  color:var(--accent);font-size:40px;letter-spacing:.08em;transform:rotate(-7deg);
  background:var(--panel)}
.foot{position:absolute;left:84px;bottom:150px;font-family:'JetBrains Mono',monospace;
  font-size:26px;color:var(--ink-dim)}
`;

const CHECKLIST_CSS = `
.card-head{display:flex;flex-direction:column;gap:18px;margin-bottom:34px}
.rule{width:120px;height:8px;background:var(--accent)}
.heading{font-family:'Space Grotesk',system-ui,sans-serif;font-weight:700;font-size:76px;line-height:1.02;
  letter-spacing:-.02em}
.rows{list-style:none;display:flex;flex-direction:column;gap:26px}
.row{display:flex;align-items:flex-start;gap:26px;padding:26px 24px;
  border-left:3px solid var(--line)}
.check{width:52px;height:52px;flex:none;overflow:visible}
.check path{fill:none;stroke:var(--accent);stroke-width:2.6;stroke-linecap:round;
  stroke-linejoin:round;stroke-dasharray:40;stroke-dashoffset:40}
.row-text{font-size:44px;line-height:1.16;font-weight:500}
`;

const PUNCH_CSS = `
.stage-wrap{position:absolute;inset:0;display:flex;flex-direction:column;
  align-items:center;justify-content:center;gap:44px;padding:0 90px;text-align:center}
.punch-context{font-family:'JetBrains Mono',monospace;font-size:30px;letter-spacing:.16em;
  text-transform:uppercase;color:var(--ink-dim);max-width:860px;line-height:1.35}
.punch-wrap{position:relative}
/* Space Grotesk keeps the letter rhythm even in Indonesian headlines, where
   Syne's wide A tipped the line off balance. */
.punch{position:relative;z-index:1;font-family:'Space Grotesk',system-ui,sans-serif;font-weight:700;
  font-size:var(--punch-size,136px);line-height:1.02;letter-spacing:-.025em;transform-style:preserve-3d}
/* Every word owns a mask, so it can rise into view on its own beat. */
.punch .word{display:inline-block;overflow:hidden;vertical-align:bottom;
  padding:0 .04em .22em;margin:0 -.04em -.22em}
.punch .word-in{display:inline-block}
.punch .word-in.is-accent{color:var(--accent)}
/* The sweep is an outline, not a fill: a filled accent block would swallow
   the accent word that now carries the accent colour. */
.marker{position:absolute;top:-18%;left:-45%;width:42%;height:136%;z-index:0;
  background:none;border:4px solid var(--accent);border-radius:12px;opacity:.85;
  transform:skewX(-14deg) rotate(-2.5deg)}
/* The rule sits between the context line and the headline, never across text. */
.streak{display:block;width:240px;height:6px;flex:none;margin:0 auto;
  background:var(--accent);opacity:.85}
`;

const SPEAKER_STRAP_CSS = `
.strap{position:absolute;left:0;right:0;top:6%;overflow:hidden;
  background:var(--panel);border:1px solid var(--line);border-radius:18px;
  box-shadow:0 26px 64px var(--shadow)}
.strap-inner{display:flex;align-items:center;gap:28px;padding:26px 32px}
.strap-rule{width:8px;align-self:stretch;flex:none;background:var(--accent)}
.strap-main{display:flex;flex-direction:column;gap:10px;flex:1;min-width:0}
.strap-title{font-family:'Space Grotesk',system-ui,sans-serif;font-weight:700;font-size:54px;line-height:1.02;
  letter-spacing:-.02em}
.strap-sub{font-family:'JetBrains Mono',monospace;font-size:24px;letter-spacing:.10em;
  text-transform:uppercase;color:var(--ink-dim)}
.strap-tag{font-family:'JetBrains Mono',monospace;font-size:22px;letter-spacing:.12em;
  text-transform:uppercase;color:var(--accent);border:1px solid var(--accent);
  border-radius:6px;padding:10px 16px;flex:none}
`;

const QUOTE_CSS = `
.quote-card{position:absolute;left:76px;right:76px;top:20%}
.big{font-family:'Syne',system-ui,sans-serif;font-weight:800;font-size:200px;line-height:.9;
  letter-spacing:-.04em}
.quote-line{font-size:40px;color:var(--ink-dim);margin-top:22px}
.progress{position:absolute;left:0;right:0;bottom:56px;height:10px;background:var(--line)}
.progress span{display:block;height:100%;width:0;background:var(--accent)}
`;

const ARTICLE_CSS = `
.paper{position:relative;margin:0 56px;height:82%;background:var(--paper);
  border:1px solid var(--line);border-radius:8px;padding:84px 62px 60px;
  box-shadow:0 34px 80px var(--shadow);display:flex;flex-direction:column}
.article-source{font-family:'JetBrains Mono',monospace;font-size:26px;letter-spacing:.16em;
  text-transform:uppercase;color:var(--ink-dim);margin-bottom:32px}
.article-headline{font-family:'Instrument Serif',Georgia,serif;font-weight:400;font-size:94px;
  line-height:1.06;letter-spacing:-.01em}
.hl{position:relative;display:inline-block;isolation:isolate}
.hl-mark{position:absolute;left:-2%;right:-2%;bottom:.1em;height:.6em;background:var(--marker);
  opacity:.55;transform:skewX(-9deg) rotate(-1.1deg);transform-origin:0% 50%;z-index:-1}
.article-body{font-size:37px;line-height:1.36;color:var(--ink-dim);margin-top:34px}
.article-byline{font-family:'JetBrains Mono',monospace;font-size:26px;color:var(--ink-dim);
  margin-top:auto;padding-top:26px;border-top:1px solid var(--line)}
.mode-overlay_card .paper{height:auto;margin:0 76px}
`;

const TERMINAL_CSS = `
.terminal{position:relative;margin:0 58px;background:#101214;
  border:1px solid rgba(239,236,228,.14);border-radius:14px;overflow:hidden;
  box-shadow:0 34px 80px var(--shadow)}
.term-bar{display:flex;align-items:center;gap:10px;padding:16px 22px;background:#15181B;
  border-bottom:1px solid rgba(239,236,228,.10)}
.term-dot{width:13px;height:13px;border-radius:50%;background:#2A2E33}
.term-title{margin-left:14px;font-family:'JetBrains Mono',monospace;font-size:22px;color:#6E7378}
.term-body{padding:40px 36px 44px;font-family:'JetBrains Mono',monospace}
.term-cmd{font-size:31px;color:#E8E4DC;white-space:pre-wrap}
.term-prompt{color:#4F8F6D}
.term-cursor{color:#4F8F6D}
.term-rows{margin-top:28px;display:flex;flex-direction:column;gap:16px}
.term-row{font-size:28px;color:#9AA0A6}
.term-row.done{color:#CFCBC2}
.term-mark{color:#4F8F6D}
.term-word{margin-top:32px;font-size:70px;letter-spacing:.06em;color:#E8E4DC}
`;

const TIMELINE_CSS = `
.tl-wrap{position:relative;margin:0 76px}
.tl-track{position:relative;margin-top:74px;padding-top:0}
.tl-line{position:absolute;left:0;right:0;top:11px;height:2px;background:var(--line)}
.tl-fill{position:absolute;left:0;top:11px;width:100%;height:2px;background:var(--accent);
  transform-origin:0% 50%;transform:scaleX(0)}
.tl-nodes{position:relative;display:flex;justify-content:space-between}
.tl-node{max-width:210px}
.tl-node:last-child{text-align:right}
.tl-node:last-child .tl-dot{margin-left:auto}
.tl-dot{display:block;width:24px;height:24px;border-radius:50%;background:var(--surface);
  border:3px solid var(--line)}
.tl-node.reached .tl-dot{border-color:var(--accent);background:var(--accent)}
.tl-label{display:block;font-family:'Syne',system-ui,sans-serif;font-weight:800;font-size:50px;
  margin-top:24px;letter-spacing:-.02em}
.tl-note{display:block;font-size:26px;line-height:1.3;color:var(--ink-dim);margin-top:12px}
`;

const CAUSE_CSS = `
.ce-wrap{position:relative;margin:0 70px;display:flex;flex-direction:column}
.ce-block{background:var(--panel);border:1px solid var(--line);border-radius:20px;padding:46px 42px}
.ce-label{font-family:'JetBrains Mono',monospace;font-size:24px;letter-spacing:.16em;
  text-transform:uppercase;color:var(--accent)}
.ce-title{font-family:'Space Grotesk',system-ui,sans-serif;font-weight:700;font-size:60px;line-height:1.04;
  margin-top:16px;letter-spacing:-.02em}
.ce-text{font-size:33px;line-height:1.32;color:var(--ink-dim);margin-top:14px}
.ce-arrow{position:relative;height:112px;display:flex;align-items:center;justify-content:center}
.ce-arrow-line{position:absolute;top:0;bottom:0;left:50%;width:2px;background:var(--ink-dim);
  transform-origin:50% 0%;transform:scaleY(0)}
.ce-arrow-head{position:absolute;bottom:6px;left:50%;margin-left:-9px;width:0;height:0;
  border-left:9px solid transparent;border-right:9px solid transparent;
  border-top:14px solid var(--ink-dim)}
.ce-arrow-label{position:relative;background:var(--surface);padding:0 18px;
  font-family:'JetBrains Mono',monospace;font-size:24px;letter-spacing:.10em;color:var(--ink-dim)}
`;

const MINI_CSS = `
.mini{position:relative;margin:0 76px;display:flex;align-items:center;
  justify-content:space-between;gap:36px;background:var(--panel);border:1px solid var(--line);
  border-radius:20px;padding:40px 44px;box-shadow:0 34px 80px var(--shadow)}
.mode-cutaway .mini{margin:0 104px;padding:54px 58px}
.mini-main{display:flex;flex-direction:column;gap:14px}
.mini-kicker{font-family:'JetBrains Mono',monospace;font-size:24px;letter-spacing:.14em;
  text-transform:uppercase;color:var(--ink-dim)}
.mini-value{font-family:'Syne',system-ui,sans-serif;font-weight:800;font-size:110px;line-height:.94;
  letter-spacing:-.03em}
.mini-label{font-size:32px;line-height:1.24;color:var(--ink-dim);max-width:420px}
`;

const TEMPLATE_CSS: Record<MotionTemplateId, string> = {
  stat_compare: STAT_COMPARE_CSS,
  checklist_steps: CHECKLIST_CSS,
  kinetic_punch: PUNCH_CSS,
  quote_callout: QUOTE_CSS,
  article_highlight: ARTICLE_CSS,
  terminal_insert: TERMINAL_CSS,
  timeline_progress: TIMELINE_CSS,
  cause_effect: CAUSE_CSS,
  mini_callout: MINI_CSS,
  speaker_strap: SPEAKER_STRAP_CSS,
  // A custom cue brings its own stylesheet.
  custom_html: "",
};

const ROLL_JS = `
function rollCount(el, tl, at){
  if (!el.getAttribute('data-num')) { return; }
  var target = parseFloat(el.getAttribute('data-num')) || 0;
  var pre = el.getAttribute('data-prefix') || '';
  var suf = el.getAttribute('data-suffix') || '';
  var plus = el.getAttribute('data-plus') === '1';
  var proxy = {v:0};
  el.textContent = pre + '0' + suf;
  tl.to(proxy, {v:target, duration:0.85, ease:'power2.out', onUpdate:function(){
    var rounded = Math.round(proxy.v);
    var sign = rounded < 0 ? '-' : (plus && rounded > 0 ? '+' : '');
    el.textContent = pre + sign + Math.abs(rounded) + suf;
  }}, at);
}
`;

/** Scrub bar for `?debug=1`, so a cue can be reviewed frame by frame. */
const DEBUG_JS = `
(function () {
  if (location.search.indexOf('debug') < 0) { return; }
  var wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;left:0;right:0;bottom:0;padding:18px 24px;background:rgba(0,0,0,.85);font:20px monospace;color:#fff;display:flex;gap:18px;align-items:center;z-index:99';
  var input = document.createElement('input');
  input.type = 'range'; input.min = '0'; input.max = String(DURATION); input.step = '0.033';
  input.value = '0'; input.style.flex = '1';
  var label = document.createElement('span');
  label.textContent = '0.00s';
  input.addEventListener('input', function () {
    var t = parseFloat(input.value) || 0;
    window.OPENER.seek(t);
    label.textContent = t.toFixed(2) + 's';
  });
  wrap.appendChild(input); wrap.appendChild(label);
  document.body.appendChild(wrap);
})();
`;

function statCompareMarkup(data: Record<string, unknown>): string {
  const left = numericAttrs(text(data, "left_value", "0"));
  const right = numericAttrs(text(data, "right_value", "0"));
  const tone = (name: string, fallback: string) => {
    const value = text(data, name, fallback);
    return value === "positive" ? "var(--positive)" : value === "danger" ? "var(--danger)" : "var(--ink)";
  };
  // Bar height carries the comparison, so the two columns are read against each other.
  const magnitudes = [Math.abs(splitNumeric(text(data, "left_value", "0")).num), Math.abs(splitNumeric(text(data, "right_value", "0")).num)];
  const peak = Math.max(...magnitudes, 1);
  const heights = magnitudes.map((value) => `${Math.max(18, Math.round((value / peak) * 100))}%`);
  return `
    <div class="world"></div>
    <div class="camera">
      <div class="pad">
        <div class="kicker">${escapeHtml(text(data, "kicker", "DATA POINT"))}</div>
        <div class="compare">
          <div class="col">
            <div class="bar"><span class="fill" style="--h:${heights[0]};--tone:${tone("left_tone", "neutral")}"></span></div>
            <div class="col-label">${escapeHtml(text(data, "left_label", "LEFT"))}</div>
            <div class="col-value display" ${left.attrs}>${escapeHtml(left.display)}</div>
          </div>
          <div class="col">
            <div class="bar"><span class="fill" style="--h:${heights[1]};--tone:${tone("right_tone", "neutral")}"></span></div>
            <div class="col-label">${escapeHtml(text(data, "right_label", "RIGHT"))}</div>
            <div class="col-value display" ${right.attrs}>${escapeHtml(right.display)}</div>
          </div>
        </div>
        <div class="stamp mono">${escapeHtml(text(data, "stamp", "DELTA"))}</div>
        <div class="foot">${escapeHtml(text(data, "footnote", ""))}</div>
      </div>
    </div>`;
}

function checklistMarkup(data: Record<string, unknown>): string {
  const items = list(data, "items");
  const rows = items
    .map(
      (item) => `
      <li class="row">
        <svg class="check" viewBox="0 0 24 24"><path d="M4 12.6 L9.4 18 L20 6.2"/></svg>
        <span class="row-text">${escapeHtml(item)}</span>
      </li>`
    )
    .join("");
  return `
    <div class="camera">
      <div class="safe">
        <div class="panel">
          <div class="card-head">
            <span class="rule"></span>
            <h2 class="heading">${escapeHtml(text(data, "heading", "POINTS"))}</h2>
          </div>
          <ul class="rows">${rows}</ul>
        </div>
      </div>
    </div>`;
}

/**
 * One span per word, so the timeline can lift every word on its own beat.
 * The words are the headline itself, nothing is invented.
 */
function punchWordMarkup(data: Record<string, unknown>): string {
  const words = punchWords(data);
  const tokens = words.length > 0 ? words : ["HEADLINE"];
  const accent = String(data.accent_word ?? "").trim().toLowerCase();

  return tokens
    .map((word) => {
      const isAccent = accent.length > 0 && word.toLowerCase() === accent;
      return `<span class="word"><span class="word-in${isAccent ? " is-accent" : ""}">${escapeHtml(
        word
      )}</span></span>`;
    })
    .join(" ");
}

function punchMarkup(data: Record<string, unknown>): string {
  const size = punchFontSizePx(punchWords(data));
  // A cue may carry the context line as subline or as kicker.
  const context = text(data, "subline", "") || text(data, "kicker", "");
  return `
    <div class="world"></div>
    <div class="camera">
      <div class="stage-wrap">
        ${context ? `<div class="punch-context">${escapeHtml(context)}</div>` : ""}
        <span class="streak"></span>
        <div class="punch-wrap">
          <span class="marker"></span>
          <h1 class="punch" style="--punch-size:${size}px">${punchWordMarkup(data)}</h1>
        </div>
      </div>
    </div>`;
}

function speakerStrapMarkup(data: Record<string, unknown>): string {
  const tag = text(data, "tag", "");
  const tagRow = tag ? `<span class="strap-tag">${escapeHtml(tag)}</span>` : "";
  return `
    <div class="camera">
      <div class="safe">
        <div class="strap">
          <div class="strap-inner">
            <span class="strap-rule"></span>
            <div class="strap-main">
              <span class="strap-title">${escapeHtml(text(data, "title", "SPEAKER"))}</span>
              <span class="strap-sub">${escapeHtml(text(data, "subtitle", ""))}</span>
            </div>
            ${tagRow}
          </div>
        </div>
      </div>
    </div>`;
}

function quoteMarkup(data: Record<string, unknown>): string {
  const raw = text(data, "value", "0");
  const parts = numericAttrs(raw);
  return `
    <div class="camera">
      <div class="safe">
        <div class="panel quote-card">
          <div class="big" ${parts.attrs}>${escapeHtml(parts.display)}</div>
          <div class="quote-line">${escapeHtml(text(data, "context", ""))}</div>
          <div class="progress"><span></span></div>
        </div>
      </div>
    </div>`;
}

/**
 * Splits a headline so the key phrase can carry a physical marker behind it.
 * The phrase has to come from the headline itself, so no word is invented.
 */
export function splitHighlight(
  headline: string,
  phrase: string
): { before: string; mark: string; after: string } {
  const clean = String(headline ?? "").trim();
  const needle = String(phrase ?? "").trim();
  if (!clean) return { before: "", mark: "", after: "" };
  if (!needle) return { before: clean, mark: "", after: "" };
  const at = clean.toLowerCase().indexOf(needle.toLowerCase());
  if (at < 0) return { before: clean, mark: "", after: "" };
  return {
    before: clean.slice(0, at),
    mark: clean.slice(at, at + needle.length),
    after: clean.slice(at + needle.length),
  };
}

function articleHighlightMarkup(data: Record<string, unknown>): string {
  const headline = text(data, "headline", "");
  const parts = splitHighlight(headline, text(data, "highlight", ""));
  const marked = parts.mark
    ? `${escapeHtml(parts.before)}<span class="hl"><span class="hl-mark"></span>${escapeHtml(
        parts.mark
      )}</span>${escapeHtml(parts.after)}`
    : escapeHtml(headline);
  const body = list(data, "body")
    .slice(0, 3)
    .map((line) => `<p class="article-body">${escapeHtml(line)}</p>`)
    .join("");

  return `
    <div class="world"></div>
    <div class="camera">
      <div class="center-col">
        <div class="paper">
          <div class="article-source">${escapeHtml(text(data, "source", "SOURCE"))}</div>
          <h2 class="article-headline">${marked}</h2>
          ${body}
          <div class="article-byline">${escapeHtml(text(data, "byline", ""))}</div>
        </div>
      </div>
    </div>`;
}

function terminalInsertMarkup(data: Record<string, unknown>): string {
  const command = text(data, "command", "");
  const rows = list(data, "lines")
    .slice(0, 6)
    .map(
      (row) => `
      <div class="term-row"><span class="term-mark">◇</span> ${escapeHtml(row)}</div>`
    )
    .join("");
  const success = text(data, "success", "");
  const successRow = success
    ? `<div class="term-row done"><span class="term-mark">✓</span> ${escapeHtml(success)}</div>`
    : "";
  const word = text(data, "word", "");
  const wordRow = word ? `<div class="term-word">${escapeHtml(word)}</div>` : "";

  return `
    <div class="world"></div>
    <div class="camera">
      <div class="center-col">
        <div class="terminal">
          <div class="term-bar">
            <span class="term-dot"></span><span class="term-dot"></span><span class="term-dot"></span>
            <span class="term-title">${escapeHtml(text(data, "title", "terminal"))}</span>
          </div>
          <div class="term-body">
            <div class="term-cmd"><span class="term-prompt">~ $ </span><span class="term-text" data-cmd="${escapeHtml(
              command
            )}"></span><span class="term-cursor">▊</span></div>
            <div class="term-rows">${rows}${successRow}</div>
            ${wordRow}
          </div>
        </div>
      </div>
    </div>`;
}

function timelineProgressMarkup(data: Record<string, unknown>): string {
  const steps = list(data, "steps").slice(0, 4);
  const notes = list(data, "notes");
  const nodes = steps
    .map(
      (step, index) => `
        <div class="tl-node">
          <span class="tl-dot"></span>
          <span class="tl-label">${escapeHtml(step)}</span>
          ${notes[index] ? `<span class="tl-note">${escapeHtml(notes[index])}</span>` : ""}
        </div>`
    )
    .join("");

  return `
    <div class="world"></div>
    <div class="camera">
      <div class="center-col">
        <div class="tl-wrap">
          <div class="kicker">${escapeHtml(text(data, "kicker", "TIMELINE"))}</div>
          <div class="tl-track">
            <div class="tl-line"></div>
            <div class="tl-fill"></div>
            <div class="tl-nodes">${nodes}</div>
          </div>
        </div>
      </div>
    </div>`;
}

function causeEffectMarkup(data: Record<string, unknown>): string {
  return `
    <div class="world"></div>
    <div class="camera">
      <div class="center-col">
        <div class="ce-wrap">
          <div class="ce-block ce-cause">
            <div class="ce-label">${escapeHtml(text(data, "cause_label", "CAUSE"))}</div>
            <div class="ce-title">${escapeHtml(text(data, "cause_title", ""))}</div>
            <div class="ce-text">${escapeHtml(text(data, "cause_text", ""))}</div>
          </div>
          <div class="ce-arrow">
            <span class="ce-arrow-line"></span>
            <span class="ce-arrow-head"></span>
            <span class="ce-arrow-label">${escapeHtml(text(data, "arrow_label", "LEADS TO"))}</span>
          </div>
          <div class="ce-block ce-effect">
            <div class="ce-label">${escapeHtml(text(data, "effect_label", "EFFECT"))}</div>
            <div class="ce-title">${escapeHtml(text(data, "effect_title", ""))}</div>
            <div class="ce-text">${escapeHtml(text(data, "effect_text", ""))}</div>
          </div>
        </div>
      </div>
    </div>`;
}

function miniCalloutMarkup(data: Record<string, unknown>): string {
  const parts = numericAttrs(text(data, "value", ""));
  return `
    <div class="world"></div>
    <div class="camera">
      <div class="center-col">
        <div class="mini">
          <div class="mini-main">
            <div class="mini-kicker">${escapeHtml(text(data, "kicker", ""))}</div>
            <div class="mini-value" ${parts.attrs}>${escapeHtml(parts.display)}</div>
          </div>
          <div class="mini-label">${escapeHtml(text(data, "label", ""))}</div>
        </div>
      </div>
    </div>`;
}

const TEMPLATE_MARKUP: Record<MotionTemplateId, (data: Record<string, unknown>) => string> = {
  stat_compare: statCompareMarkup,
  checklist_steps: checklistMarkup,
  kinetic_punch: punchMarkup,
  quote_callout: quoteMarkup,
  article_highlight: articleHighlightMarkup,
  terminal_insert: terminalInsertMarkup,
  timeline_progress: timelineProgressMarkup,
  cause_effect: causeEffectMarkup,
  mini_callout: miniCalloutMarkup,
  speaker_strap: speakerStrapMarkup,
  // A custom cue brings its own markup.
  custom_html: () => "",
};

/**
 * Camera rig shared by every template. The speaker hands over to the graphic
 * with a focus-in, the frame breathes while the cue plays, and it pulls back
 * to the speaker on the way out. Optical moves only, never light.
 */
function cameraRigJs(mode: MotionMode, duration: number): string {
  const exitAt = Math.max(0.45, duration - 0.35);
  const hold = Math.max(0.2, exitAt - 0.4);

  if (mode === "overlay_card") {
    return `
      tl.fromTo('.rig', {opacity:0}, {opacity:1, duration:0.35, ease:'power2.out'}, 0);
      tl.to('.rig', {scale:1.02, duration:${hold}, ease:'sine.inOut'}, 0.35);
      tl.to('.rig', {scale:0.98, opacity:0, duration:0.35, ease:'power2.in'}, ${exitAt});`;
  }

  return `
      tl.fromTo('.rig', {scale:1.04, y:26, filter:'blur(5px)'}, {scale:1, y:0, filter:'blur(0px)', duration:0.4, ease:'power3.inOut'}, 0);
      tl.to('.rig', {scale:1.025, duration:${hold}, ease:'sine.inOut'}, 0.4);
      tl.to('.rig', {scale:0.98, opacity:0, duration:0.35, ease:'power2.in'}, ${exitAt});`;
}

/** Timeline per template. Every value is a function of timeline time, so a seek is reproducible. */
function buildTimelineJs(cue: MotionCue): string {
  const duration = Math.max(0.5, Number(cue.duration) || 4);
  const template = TEMPLATE_MARKUP[cue.template] ? cue.template : "kinetic_punch";
  const data = cue.data && typeof cue.data === "object" ? cue.data : {};

  return `
      var tl = gsap.timeline({paused:true});
      ${cameraRigJs(cue.mode, duration)}
      ${TEMPLATE_TIMELINE[template](duration, data)}`;
}

const TEMPLATE_TIMELINE: Record<
  MotionTemplateId,
  (duration: number, data: Record<string, unknown>) => string
> = {
  stat_compare: (duration) => `
      tl.fromTo('.camera', {scale:1.07, y:46}, {scale:1, y:0, duration:${duration}, ease:'power2.out'}, 0);
      tl.from('.kicker', {xPercent:-14, opacity:0, duration:0.4, ease:'power3.out'}, 0.1);
      var bars = document.querySelectorAll('.bar .fill');
      for (var i = 0; i < bars.length; i++) {
        tl.from(bars[i], {scaleY:0, duration:0.85, ease:'back.out(1.7)'}, 0.2 + i * 0.12);
      }
      var values = document.querySelectorAll('.col-value');
      for (var v = 0; v < values.length; v++) { rollCount(values[v], tl, 0.42 + v * 0.1); }
      tl.from('.col-label', {y:26, opacity:0, duration:0.45, ease:'power2.out'}, 0.5);
      tl.from('.stamp', {scale:2.1, rotate:-16, opacity:0, duration:0.5, ease:'back.out(2.1)'}, 1.15);
      tl.from('.foot', {y:20, opacity:0, duration:0.4}, 1.5);
      tl.to('.camera', {x:-16, duration:${duration}, ease:'none'}, 0);`,

  checklist_steps: (duration) => `
      tl.from('.panel', {y:70, opacity:0, duration:0.6, ease:'power3.out'}, 0);
      tl.from('.rule', {scaleX:0, transformOrigin:'0% 50%', duration:0.45, ease:'power3.out'}, 0.12);
      tl.from('.heading', {y:34, opacity:0, duration:0.5, ease:'power3.out'}, 0.2);
      var rows = document.querySelectorAll('.row');
      for (var i = 0; i < rows.length; i++) {
        tl.from(rows[i], {x:-54, opacity:0, duration:0.5, ease:'back.out(1.3)'}, 0.42 + i * 0.16);
        var check = rows[i].querySelector('.check path');
        if (check) { tl.to(check, {strokeDashoffset:0, duration:0.4, ease:'power2.inOut'}, 0.62 + i * 0.16); }
      }
      tl.to('.camera', {y:-14, duration:${duration}, ease:'none'}, 0);`,

  kinetic_punch: (duration, data) => {
    const wordCount = Math.max(1, punchWords(data).length);
    // The whole reveal has to land before the camera pulls back.
    const stagger = Math.min(0.11, Math.max(0.05, (duration - 1.0) / wordCount));
    return `
      tl.fromTo('.camera', {scale:1.1, rotateY:-9, rotateX:5}, {scale:1, rotateY:0, rotateX:0, duration:0.85, ease:'power3.out'}, 0);
      var punchContext = document.querySelector('.punch-context');
      if (punchContext) { tl.from(punchContext, {y:22, opacity:0, duration:0.4, ease:'power2.out'}, 0.15); }
      tl.from('.punch .word-in', {yPercent:110, duration:0.5, ease:'power3.out', stagger:${stagger.toFixed(
        3
      )}}, 0.25);
      tl.fromTo('.marker', {left:'-45%'}, {left:'112%', duration:0.7, ease:'power2.inOut'}, 0.3);
      tl.fromTo('.streak', {scaleX:0, transformOrigin:'50% 50%'}, {scaleX:1, duration:0.5, ease:'power3.out'}, 0.2);
      tl.to('.camera', {x:5, duration:0.07, repeat:${Math.max(4, Math.round(duration * 9))}, yoyo:true, ease:'sine.inOut'}, 0.7);
      tl.to('.marker', {opacity:0, duration:0.3, ease:'power2.in'}, 1.0);`;
  },

  quote_callout: (duration) => `
      tl.from('.panel', {y:64, opacity:0, duration:0.55, ease:'power3.out'}, 0);
      var big = document.querySelector('.big');
      if (big) { rollCount(big, tl, 0.25); }
      tl.from('.quote-line', {y:24, opacity:0, duration:0.45, ease:'power2.out'}, 0.75);
      tl.fromTo('.progress span', {width:'0%'}, {width:'100%', duration:${Math.max(
        0.2,
        duration - 0.4
      )}, ease:'none'}, 0.2);
      tl.to('.camera', {y:-12, duration:${duration}, ease:'none'}, 0);`,

  article_highlight: (duration) => `
      tl.from('.paper', {y:40, opacity:0, scale:0.985, duration:0.5, ease:'power3.out'}, 0.08);
      tl.from('.article-source', {opacity:0, y:18, duration:0.4, ease:'power2.out'}, 0.25);
      tl.from('.article-headline', {opacity:0, y:26, duration:0.5, ease:'power3.out'}, 0.35);
      tl.from('.article-body', {opacity:0, y:18, duration:0.45, ease:'power2.out'}, 0.55);
      tl.from('.article-byline', {opacity:0, duration:0.4}, 0.75);
      var marker = document.querySelector('.hl-mark');
      if (marker) {
        tl.fromTo(marker, {scaleX:0}, {scaleX:1, duration:0.7, ease:'power2.inOut'}, 0.95);
      }
      tl.to('.camera', {y:-12, duration:${duration}, ease:'none'}, 0);`,

  terminal_insert: (duration) => `
      tl.from('.terminal', {opacity:0, y:34, rotateX:16, transformOrigin:'50% 30%', duration:0.55, ease:'power3.out'}, 0.05);
      var cmdEl = document.querySelector('.term-text');
      var cmdStr = cmdEl ? (cmdEl.getAttribute('data-cmd') || '') : '';
      if (cmdStr) {
        var cmdProxy = {i:0};
        tl.to(cmdProxy, {i: cmdStr.length, duration:Math.max(0.6, cmdStr.length * 0.045), ease:'none', onUpdate:function(){
          if (cmdEl) { cmdEl.textContent = cmdStr.slice(0, Math.round(cmdProxy.i)); }
        }}, 0.35);
      }
      var termRows = document.querySelectorAll('.term-row');
      for (var r = 0; r < termRows.length; r++) {
        tl.from(termRows[r], {opacity:0, x:-18, duration:0.35, ease:'power2.out'}, 1.1 + r * 0.14);
      }
      var termWord = document.querySelector('.term-word');
      if (termWord) {
        tl.from(termWord, {opacity:0, scale:0.94, duration:0.5, ease:'power3.out'}, 1.1 + termRows.length * 0.14);
      }
      var cursor = document.querySelector('.term-cursor');
      if (cursor) {
        tl.to(cursor, {opacity:0, duration:0.12, repeat:Math.max(1, Math.floor((${duration} - 1.2) / 0.24)), yoyo:true, ease:'none'}, 1.2);
      }
      tl.to('.camera', {y:-10, duration:${duration}, ease:'none'}, 0);`,

  timeline_progress: (duration) => `
      tl.from('.tl-wrap', {opacity:0, y:26, duration:0.5, ease:'power3.out'}, 0.05);
      var tlNodes = document.querySelectorAll('.tl-node');
      for (var n = 0; n < tlNodes.length; n++) {
        tl.from(tlNodes[n], {opacity:0, y:20, duration:0.45, ease:'power2.out'}, 0.3 + n * 0.16);
      }
      var fillProxy = {p:0};
      tl.to(fillProxy, {p:1, duration:Math.max(0.4, ${duration} - 0.9), ease:'none', onUpdate:function(){
        if (!tlNodes.length) { return; }
        for (var k = 0; k < tlNodes.length; k++) {
          var at = tlNodes.length > 1 ? k / (tlNodes.length - 1) : 1;
          if (fillProxy.p >= at) { tlNodes[k].classList.add('reached'); }
          else { tlNodes[k].classList.remove('reached'); }
        }
      }}, 0.45);
      tl.fromTo('.tl-fill', {scaleX:0}, {scaleX:1, duration:Math.max(0.4, ${duration} - 0.9), ease:'none'}, 0.45);
      tl.to('.camera', {x:-14, duration:${duration}, ease:'none'}, 0);`,

  cause_effect: (duration) => `
      tl.from('.ce-cause', {opacity:0, y:28, duration:0.5, ease:'power3.out'}, 0.08);
      tl.fromTo('.ce-arrow-line', {scaleY:0}, {scaleY:1, duration:0.45, ease:'power2.inOut'}, 0.7);
      tl.from('.ce-arrow-label', {opacity:0, duration:0.35}, 0.9);
      tl.from('.ce-arrow-head', {opacity:0, y:-14, duration:0.35, ease:'power2.out'}, 1.05);
      tl.from('.ce-effect', {opacity:0, y:28, duration:0.5, ease:'power3.out'}, 1.25);
      tl.to('.camera', {y:-22, duration:${duration}, ease:'none'}, 0);`,

  mini_callout: (duration) => `
      tl.from('.mini', {opacity:0, y:26, scale:0.97, duration:0.45, ease:'power3.out'}, 0.05);
      tl.from('.mini-kicker', {opacity:0, x:-12, duration:0.35, ease:'power2.out'}, 0.25);
      var miniValue = document.querySelector('.mini-value');
      if (miniValue) { rollCount(miniValue, tl, 0.3); }
      tl.from('.mini-label', {opacity:0, y:14, duration:0.4, ease:'power2.out'}, 0.5);
      tl.to('.camera', {y:-10, duration:${duration}, ease:'none'}, 0);`,

  speaker_strap: (duration) => `
      tl.fromTo('.strap', {scaleX:0, transformOrigin:'0% 50%'}, {scaleX:1, duration:0.5, ease:'power3.inOut'}, 0.05);
      tl.from('.strap-inner', {opacity:0, x:-30, duration:0.45, ease:'power2.out'}, 0.16);
      tl.from('.strap-rule', {scaleY:0, transformOrigin:'50% 0%', duration:0.4, ease:'power3.out'}, 0.24);
      tl.from('.strap-tag', {opacity:0, scale:0.92, duration:0.35, ease:'power2.out'}, 0.3);
      tl.to('.camera', {y:-10, duration:${duration}, ease:'none'}, 0);`,

  // A custom cue brings its own timeline.
  custom_html: () => "",
};

/**
 * Builds the self-contained page for one cue.
 * `gsapSource` is the local GSAP bundle (never a CDN) so renders work offline.
 */
export function buildMotionCueHtml(
  cue: MotionCue,
  opts: { gsapSource: string; fontCss?: string }
): string {
  if (cue.template === "custom_html") {
    return buildCustomMotionHtml(cue, opts);
  }
  const template = TEMPLATE_MARKUP[cue.template] ? cue.template : "kinetic_punch";
  const data = cue.data && typeof cue.data === "object" ? cue.data : {};
  const duration = Math.max(0.5, Number(cue.duration) || 4);
  const mode = cue.mode === "overlay_card" ? "overlay_card" : "cutaway";
  const theme = resolveMotionTheme(cue.theme);
  const markup = TEMPLATE_MARKUP[template](data);
  const inner =
    mode === "cutaway" && !markup.includes('class="world"') ? '<div class="world"></div>' + markup : markup;
  // The rig carries the speaker-to-graphic handover, the camera lives inside it.
  const body = `<div class="rig">${inner}</div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
${opts.fontCss ?? ""}
${BASE_CSS}
${TEMPLATE_CSS[template]}
</style>
</head>
<body class="mode-${mode}">
<div class="stage mode-${mode} theme-${theme}">
${body}
</div>
<script>${opts.gsapSource}</script>
<script>
${ROLL_JS}
var DURATION = ${duration};
${buildTimelineJs({ ...cue, template, duration })}
tl.pause(0);
window.OPENER = {
  ready: true,
  DURATION: DURATION,
  tl: tl,
  seek: function (t) {
    tl.pause();
    tl.time(Math.max(0, Math.min(Number(t) || 0, DURATION)));
  }
};
${DEBUG_JS}
</script>
</body>
</html>`;
}

/**
 * Builds the page for a custom cue: the same shell, stage, theme and camera
 * rig, but the markup, stylesheet and animation come from the cue.
 *
 * The `js` snippet runs right after the timeline is created, so it registers
 * its tweens on `tl` and the same seek contract applies.
 */
export function buildCustomMotionHtml(
  cue: MotionCue,
  opts: { gsapSource: string; fontCss?: string }
): string {
  const validation = validateCustomCuePayload(cue.data);
  if (!validation.ok) {
    // Fail closed: an unscreened payload never becomes a page.
    throw new Error(`custom cue payload rejected: ${validation.reason}`);
  }

  const data = cue.data && typeof cue.data === "object" ? cue.data : {};
  const duration = Math.max(0.5, Number(cue.duration) || 4);
  const mode = cue.mode === "overlay_card" ? "overlay_card" : "cutaway";
  const theme = resolveMotionTheme(cue.theme);
  const html = String(data.html ?? "");
  const css = String(data.css ?? "");
  const js = String(data.js ?? "");
  const world = mode === "cutaway" ? '<div class="world"></div>' : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
${opts.fontCss ?? ""}
${BASE_CSS}
${css}
</style>
</head>
<body class="mode-${mode}">
<div class="stage mode-${mode} theme-${theme}">
<div class="rig">
${world}
<div class="custom">${html}</div>
</div>
</div>
<script>${opts.gsapSource}</script>
<script>
var DURATION = ${duration};
var tl = gsap.timeline({paused:true});
${js}
tl.pause(0);
window.OPENER = {
  ready: true,
  DURATION: DURATION,
  tl: tl,
  seek: function (t) {
    tl.pause();
    tl.time(Math.max(0, Math.min(Number(t) || 0, DURATION)));
  }
};
${DEBUG_JS}
</script>
</body>
</html>`;
}

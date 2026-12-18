import { MOTION_ICON_IDS, motionIconSvg, resolveMotionIcon, type MotionIconId } from "./motion-icons.js";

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
  | "custom_html"
  | "big_number"
  | "donut_progress"
  | "bar_compare"
  | "icon_grid"
  | "reaction_burst"
  | "lower_third";

export type MotionMode = "cutaway" | "overlay_card" | "behind_head";
export interface MotionAnchor {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  top?: number;
  bottom?: number;
  side?: string;
  zone?: string;
}

/**
 * Editorial surfaces from the motion-graphics skill: warm light, clean dark,
 * light grid, dark grid. One flat accent per surface, never a light source.
 */
export type MotionTheme = "warm_light" | "clean_dark" | "light_grid" | "dark_grid";

/** One language of motion per clip: the personality sets the pacing. */
export type MotionPersonality = "calm" | "firm" | "energetic";

/** The three official illustration styles for custom_html scenes. */
export type MotionStyle = "ink_motion" | "clay_motion" | "origami" | "three_3d";

/** How the cue enters the frame. */
export type MotionEntrance = "rise" | "slide_left" | "slide_right" | "scale_pop" | "mask_wipe";

/** How the cue leaves the frame. */
export type MotionExit = "pull_back" | "fade" | "slide_out";

export interface MotionBeat {
  id: string;
  anchor_phrase?: string;
  offset_sec?: number;
  sfx?: string;
  kind?: "beat" | "micro";
}

export interface MotionCue {
  id: string;
  template: MotionTemplateId;
  mode: MotionMode;
  start_offset: number;
  duration: number;
  end_anchor_phrase?: string;
  beats?: MotionBeat[];
  theme?: MotionTheme;
  personality?: MotionPersonality;
  entrance?: MotionEntrance;
  exit?: MotionExit;
  style?: MotionStyle;
  resolved_anchor?: MotionAnchor;
  spatial_anchor?: unknown;
  matte_path?: string;
  hide_bottom_caption?: boolean;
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
  "big_number",
  "donut_progress",
  "bar_compare",
  "icon_grid",
  "reaction_burst",
  "lower_third",
];

export const MOTION_THEMES: MotionTheme[] = ["warm_light", "clean_dark", "light_grid", "dark_grid"];

export const MOTION_DEFAULT_THEME: MotionTheme = "clean_dark";

export const MOTION_MODES: MotionMode[] = ["cutaway", "overlay_card", "behind_head"];
export const MOTION_MODE_MIN_START: Record<MotionMode, number> = {
  cutaway: 3.5,
  overlay_card: 1.5,
  behind_head: 0.5,
};

export const MOTION_PERSONALITIES: MotionPersonality[] = ["calm", "firm", "energetic"];
export const MOTION_ENTRANCES: MotionEntrance[] = [
  "rise",
  "slide_left",
  "slide_right",
  "scale_pop",
  "mask_wipe",
];
export const MOTION_EXITS: MotionExit[] = ["pull_back", "fade", "slide_out"];

export const MOTION_DEFAULT_PERSONALITY: MotionPersonality = "firm";
export const MOTION_DEFAULT_EXIT: MotionExit = "pull_back";

export const MOTION_STYLES: MotionStyle[] = ["ink_motion", "clay_motion", "origami", "three_3d"];

/**
 * Pacing per personality. One clip picks one personality, so every cue in it
 * shares the same timing language.
 */
export interface MotionTiming {
  in: number;
  ease: string;
  stagger: number;
  overshoot: number;
}

export function resolveMotionTiming(personality?: unknown): MotionTiming {
  const value = String(personality ?? "").trim().toLowerCase();
  if (value === "calm") return { in: 0.55, ease: "power2.out", stagger: 0.14, overshoot: 0 };
  if (value === "energetic") return { in: 0.3, ease: "back.out(1.2)", stagger: 0.07, overshoot: 0.1 };
  return { in: 0.45, ease: "power3.out", stagger: 0.1, overshoot: 0 };
}

/** The state a cue starts from, per entrance variant. */
export function entranceFromState(entrance?: unknown): Record<string, number | string> {
  switch (String(entrance ?? "").trim().toLowerCase()) {
    case "slide_left":
      return { x: -80, y: 0, opacity: 0 };
    case "slide_right":
      return { x: 80, y: 0, opacity: 0 };
    case "scale_pop":
      return { scale: 0.86, x: 0, y: 0, opacity: 0 };
    case "mask_wipe":
      return { clipPath: "inset(0 100% 0 0)", x: 0, y: 0, opacity: 1 };
    default:
      return { y: 64, x: 0, opacity: 0 };
  }
}

/** The state a cue ends in, per entrance variant. */
export function entranceToState(entrance?: unknown): Record<string, number | string> {
  switch (String(entrance ?? "").trim().toLowerCase()) {
    case "mask_wipe":
      return { clipPath: "inset(0 0% 0 0)", x: 0, y: 0, opacity: 1 };
    case "scale_pop":
      return { scale: 1, x: 0, y: 0, opacity: 1 };
    default:
      return { x: 0, y: 0, opacity: 1 };
  }
}

/** The state a cue leaves in, per exit variant. */
export function exitToState(exit?: unknown): Record<string, number | string> {
  switch (String(exit ?? "").trim().toLowerCase()) {
    case "fade":
      return { opacity: 0 };
    case "slide_out":
      return { x: 90, opacity: 0 };
    default:
      return { scale: 0.98, opacity: 0 };
  }
}

/**
 * Keeps a clip from repeating itself: a cue that follows a cue with the same
 * template gets a different entrance, and a missing entrance rotates with the
 * cue index. The Python sanitizer runs the same algorithm, so both gates
 * agree on the result.
 */
export function diversifyMotionCues(cues: MotionCue[]): MotionCue[] {
  const out: MotionCue[] = [];
  let previousEntrance = "";

  cues.forEach((cue, index) => {
    const explicit = String(cue.entrance ?? "").trim().toLowerCase();
    let entrance = (MOTION_ENTRANCES as string[]).includes(explicit)
      ? (explicit as MotionEntrance)
      : MOTION_ENTRANCES[index % MOTION_ENTRANCES.length];

    const previous = out[index - 1];
    if (previous && previous.template === cue.template && previousEntrance === entrance) {
      const at = MOTION_ENTRANCES.indexOf(entrance);
      entrance = MOTION_ENTRANCES[(at + 1) % MOTION_ENTRANCES.length];
    }

    previousEntrance = entrance;
    out.push({ ...cue, entrance });
  });

  return out;
}

/**
 * Warns about three cues in a row that share a mode. The layout is never
 * changed behind the curator's back.
 */
export function motionCueModeWarnings(cues: MotionCue[]): string[] {
  const warnings: string[] = [];
  if (!cues.length) return warnings;

  let run = 1;
  for (let index = 1; index < cues.length; index++) {
    if (cues[index].mode === cues[index - 1].mode) {
      run += 1;
      continue;
    }
    if (run >= 3) {
      warnings.push(`${run} consecutive cues share mode '${cues[index - 1].mode}' (kept as is)`);
    }
    run = 1;
  }
  if (run >= 3) {
    warnings.push(`${run} consecutive cues share mode '${cues[cues.length - 1].mode}' (kept as is)`);
  }
  return warnings;
}

function normalizeMotionField(raw: unknown, allowed: readonly string[]): string | undefined {
  const value = String(raw ?? "").trim().toLowerCase();
  return allowed.includes(value) ? value : undefined;
}

export const MOTION_CUE_MIN_DURATION = 2.5;
export const MOTION_CUE_MAX_DURATION = 5.5;
export const MOTION_CUE_STORY_MAX_DURATION = 18.0;
export const MOTION_BEAT_MAX_COUNT = 12;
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

/** True when two cues may overlap in time without colliding. */
export function cuesCanOverlap(modeA: MotionMode, modeB: MotionMode): boolean {
  return (
    (modeA === "behind_head" && modeB === "overlay_card") ||
    (modeA === "overlay_card" && modeB === "behind_head")
  );
}

/** A full-screen cutaway needs the longer breath before the next cue. */
export function motionGap(modeA: MotionMode, modeB: MotionMode): number {
  if (modeA === "cutaway" || modeB === "cutaway") return MOTION_CUE_MIN_GAP;
  return MOTION_CUE_MIN_GAP_OVERLAY;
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
  html: 32 * 1024,
  css: 12 * 1024,
  js: 12 * 1024,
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
  /window\s*\.\s*open\s*\(/i,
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

/** When on, only illustrated custom_html cues pass the gate. */
export function illustrationOnlyEnabled(): boolean {
  const value = (process.env.MOTION_ILLUSTRATION_ONLY ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

/** Opt-in deterministic Three.js 3D style; off keeps 2D cues outward-identical. */
export function threeJsEnabled(): boolean {
  const value = (process.env.MOTION_ENABLE_THREEJS ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

export function behindHeadEnabled(): boolean {
  const value = (process.env.MOTION_ENABLE_BEHIND_HEAD ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

export function domQcEnabled(): boolean {
  const value = (process.env.MOTION_RENDER_DOM_QC ?? "1").trim().toLowerCase();
  return value !== "0" && value !== "false" && value !== "no";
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

function sanitizeMotionBeats(raw: unknown): MotionBeat[] {
  if (!Array.isArray(raw)) return [];
  const out: MotionBeat[] = [];
  const seen = new Set<string>();
  for (let idx = 0; idx < raw.length && out.length < MOTION_BEAT_MAX_COUNT; idx++) {
    const item = raw[idx];
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    let beatId = String(rec.id ?? `beat_${idx + 1}`)
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32);
    if (!beatId) beatId = `beat_${idx + 1}`;
    if (seen.has(beatId)) beatId = `${beatId}_${idx + 1}`.slice(0, 32);
    seen.add(beatId);

    const beat: MotionBeat = { id: beatId };
    const anchor = typeof rec.anchor_phrase === "string" ? rec.anchor_phrase.trim().slice(0, 80) : "";
    if (anchor) beat.anchor_phrase = anchor;
    if (rec.offset_sec !== undefined && rec.offset_sec !== null) {
      const off = Number(rec.offset_sec);
      if (isFinite(off) && off >= 0) {
        beat.offset_sec = Math.round(Math.min(MOTION_CUE_STORY_MAX_DURATION, off) * 1000) / 1000;
      }
    }
    const sfx = typeof rec.sfx === "string" ? rec.sfx.trim().slice(0, 40) : "";
    if (sfx) beat.sfx = sfx;
    const kind = typeof rec.kind === "string" ? rec.kind.trim().toLowerCase() : "";
    if (kind === "beat" || kind === "micro") beat.kind = kind;
    if (anchor || beat.offset_sec !== undefined) out.push(beat);
  }
  return out;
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

    const isBehindHead = source.mode === "behind_head" && behindHeadEnabled();
    if (
      illustrationOnlyEnabled() &&
      !(
        template === "custom_html" ||
        (isBehindHead && (template === "kinetic_punch" || template === "big_number"))
      )
    ) {
      continue;
    }

    // Custom markup only runs when the operator turned it on.
    if (template === "custom_html" && !customHtmlEnabled()) continue;
    if (
      template === "custom_html" &&
      normalizeMotionField(source.style, MOTION_STYLES) === "three_3d" &&
      !threeJsEnabled()
    ) {
      continue;
    }

    const durationRaw = Number(source.duration);
    if (!isFinite(durationRaw)) continue;
    const endAnchor =
      typeof source.end_anchor_phrase === "string"
        ? source.end_anchor_phrase.trim().slice(0, 80)
        : "";
    const beats = sanitizeMotionBeats(source.beats);
    const isStoryCue = Boolean(endAnchor) || beats.length >= 2;
    const maxDuration = isStoryCue ? MOTION_CUE_STORY_MAX_DURATION : MOTION_CUE_MAX_DURATION;
    const duration = Math.min(maxDuration, Math.max(MOTION_CUE_MIN_DURATION, durationRaw));

    const startRaw = Number(source.start_offset);
    if (!isFinite(startRaw)) continue;
    const requestedMode: MotionMode =
      source.mode === "overlay_card"
        ? "overlay_card"
        : isBehindHead
          ? "behind_head"
          : source.mode === "behind_head"
            ? "overlay_card"
            : "cutaway";
    // A name strap only makes sense over the speaker, never as a full takeover.
    const mode: MotionMode =
      template === "speaker_strap" || template === "lower_third"
        ? "overlay_card"
        : requestedMode;
    const minStart = MOTION_MODE_MIN_START[mode] ?? MOTION_CUE_MIN_START;
    let startOffset = Math.max(minStart, startRaw);

    if (clipDuration && isFinite(clipDuration)) {
      const latest = clipDuration - MOTION_CUE_TAIL_GUARD - duration;
      if (latest < minStart) continue;
      startOffset = Math.min(startOffset, latest);
    }

    const collides = accepted.some((cue) => {
      if (cuesCanOverlap(mode, cue.mode)) return false;
      const gap = motionGap(mode, cue.mode);
      return (
        startOffset < cue.start_offset + cue.duration + gap &&
        cue.start_offset < startOffset + duration + gap
      );
    });
    if (collides) continue;

    // The Python gate always writes the resolved personality and exit, so both
    // sides hand the renderer the same shape.
    const personality = normalizeMotionField(source.personality, MOTION_PERSONALITIES) ?? MOTION_DEFAULT_PERSONALITY;
    const entrance = normalizeMotionField(source.entrance, MOTION_ENTRANCES);
    const exit = normalizeMotionField(source.exit, MOTION_EXITS) ?? MOTION_DEFAULT_EXIT;

    accepted.push({
      id: String(source.id ?? `cue_${accepted.length + 1}`),
      template: template as MotionTemplateId,
      mode,
      start_offset: startOffset,
      duration,
      theme: resolveMotionTheme(source.theme),
      personality: personality as MotionPersonality,
      exit: exit as MotionExit,
      ...(entrance ? { entrance: entrance as MotionEntrance } : {}),
      ...(normalizeMotionField(source.style, MOTION_STYLES)
        ? { style: normalizeMotionField(source.style, MOTION_STYLES) as MotionStyle }
        : {}),
      ...(source.resolved_anchor && typeof source.resolved_anchor === "object"
        ? { resolved_anchor: source.resolved_anchor as MotionAnchor }
        : {}),
      ...(source.spatial_anchor !== undefined ? { spatial_anchor: source.spatial_anchor } : {}),
      ...(typeof source.matte_path === "string" ? { matte_path: source.matte_path.slice(0, 500) } : {}),
      ...(source.hide_bottom_caption === true ? { hide_bottom_caption: true } : {}),
      ...(endAnchor ? { end_anchor_phrase: endAnchor } : {}),
      ...(beats.length ? { beats } : {}),
      data: sanitizeCueData(source.data, template),
    });
  }

  return diversifyMotionCues(accepted);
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
      if (key === "items") {
        // Item lists carry plain strings and clean objects side by side.
        const items: unknown[] = [];
        for (const entry of value) {
          if (items.length >= 6) break;
          if (typeof entry === "string") {
            items.push(entry.slice(0, 140));
          } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
            const cleaned = sanitizeCueItem(entry as Record<string, unknown>);
            if (Object.keys(cleaned).length > 0) items.push(cleaned);
          }
        }
        out[key] = items;
      } else if (key !== "icons") {
        out[key] = value
          .filter((item) => typeof item === "string")
          .map((item) => (item as string).slice(0, 140))
          .slice(0, 6);
      }
    }
  }

  // An icon only survives when it maps to a known icon id, so an emoji can
  // never turn into an empty box on a machine without an emoji font.
  const icon = resolveMotionIcon(out.icon);
  if (icon) out.icon = icon;
  else delete out.icon;

  const emoji = resolveMotionIcon(out.emoji);
  if (emoji) out.emoji = emoji;
  else delete out.emoji;

  if (Array.isArray(out.icons)) {
    const icons = (out.icons as unknown[])
      .map((item) => resolveMotionIcon(item))
      .filter((item): item is MotionIconId => Boolean(item));
    if (icons.length > 0) out.icons = icons;
    else delete out.icons;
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

/** Keeps the scalar fields of one cue item, the way the Python gate does. */
function sanitizeCueItem(item: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(item)) {
    if (key === "label" && typeof value === "string") {
      out.label = value.slice(0, 60);
    } else if (key === "value" && typeof value === "string") {
      out.value = value.slice(0, 40);
    } else if (key === "value" && typeof value === "number" && isFinite(value)) {
      out.value = value;
    } else if (key === "icon") {
      const icon = resolveMotionIcon(value);
      if (icon) out.icon = icon;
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

/** Allows only clean hex (#rgb..#rrggbbaa) or numeric rgb/rgba colors. */
export function sanitizeCssColor(raw: unknown, fallback = "#F4BC52"): string {
  const value = String(raw ?? "").trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(value)) return value;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(value)) {
    return value;
  }
  return fallback;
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

/**
 * The display size a comparison value gets. A long value shrinks instead of
 * running past the edge of its column.
 */
export function statValueFontSizePx(raw: string): number {
  const chars = String(raw ?? "").trim().length;
  if (chars <= 4) return 124;
  if (chars <= 7) return 92;
  if (chars <= 11) return 72;
  return 58;
}

/**
 * The words a punch headline carries: an explicit list, or the headline itself.
 */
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

/**
 * The display size a single headline number gets. A long value shrinks instead
 * of running past the edge of its card.
 */
export function bigNumberFontSizePx(raw: string): number {
  const chars = String(raw ?? "").trim().length;
  if (chars <= 3) return 200;
  if (chars <= 5) return 160;
  if (chars <= 8) return 120;
  return 92;
}

/** One cue item: a label, a value and an optional icon. */
export interface MotionCueItem {
  label: string;
  value: string;
  icon: MotionIconId | null;
}

/**
 * Reads the item list of the templates that take objects, such as
 * `bar_compare` and `icon_grid`.
 */
export function cueItemList(
  data: Record<string, unknown>,
  key: string,
  limit = 6
): MotionCueItem[] {
  const raw = data?.[key];
  if (!Array.isArray(raw)) return [];

  const items: MotionCueItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const value = item.value;
    items.push({
      label: typeof item.label === "string" ? item.label : "",
      value: typeof value === "number" ? String(value) : typeof value === "string" ? value : "",
      icon: resolveMotionIcon(item.icon),
    });
    if (items.length >= limit) break;
  }
  return items;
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
.display{font-family:'Space Grotesk',system-ui,sans-serif;font-weight:700;line-height:1;
  letter-spacing:-.025em}
.mono{font-family:'JetBrains Mono',monospace;font-variant-numeric:tabular-nums}
.mode-overlay_card .safe{position:absolute;left:76px;right:76px;top:18%;bottom:38%}
/* A cutaway panel sits in the upper half, clear of the subtitle band. */
.mode-cutaway .safe{position:absolute;inset:0;padding:120px 84px 260px;
  display:flex;align-items:center;justify-content:center}
.mode-cutaway .safe .panel{width:100%}
/* The quote card keeps its own absolute position and width. */
.mode-cutaway .safe .quote-card{width:auto}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:26px;padding:56px 52px;
  box-shadow:0 34px 80px var(--shadow)}
/* A custom cue owns the whole stage; its own stylesheet can override this. */
.custom{position:absolute;inset:0;padding:96px 72px}
`;

const STAT_COMPARE_CSS = `
.compare{position:absolute;left:84px;right:84px;top:23%;display:flex;gap:44px;align-items:flex-end}
.col{flex:1;min-width:0;display:flex;flex-direction:column;gap:22px}
.bar{position:relative;height:360px;background:rgba(244,241,234,.07);
  border:1px solid var(--line);border-radius:18px;overflow:hidden}
.fill{position:absolute;left:0;right:0;bottom:0;height:var(--h,100%);transform-origin:50% 100%;
  background:var(--tone)}
.col-label{font-size:30px;letter-spacing:.10em;text-transform:uppercase;color:var(--ink-dim)}
.col-value{font-size:var(--val-size,124px);line-height:1.02;overflow-wrap:anywhere}
.stamp{position:absolute;right:88px;top:13%;padding:20px 34px;border:3px solid var(--accent);
  color:var(--accent);font-size:40px;letter-spacing:.08em;transform:rotate(-7deg);
  background:var(--panel)}
.foot{position:absolute;left:84px;bottom:32%;font-family:'JetBrains Mono',monospace;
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
.quote-line{font-size:40px;color:var(--ink-dim);margin-top:22px;margin-bottom:44px}
/* The rule lives in the card padding, so a wrapped quote line cannot hit it. */
.progress{position:absolute;left:0;right:0;bottom:28px;height:10px;background:var(--line)}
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

const BIG_NUMBER_CSS = `
.bignum{position:relative;margin:0 84px;display:flex;align-items:center;gap:44px;
  background:var(--panel);border:1px solid var(--line);border-radius:26px;padding:56px 60px;
  box-shadow:0 34px 80px var(--shadow)}
.bignum-icon{display:flex;align-items:center;justify-content:center;width:132px;height:132px;
  flex:none;border-radius:22px;background:var(--surface);border:1px solid var(--line);color:var(--accent)}
.bignum-icon svg{width:78px;height:78px}
.bignum-main{display:flex;flex-direction:column;gap:14px;min-width:0}
.bignum-value{font-family:'Syne',system-ui,sans-serif;font-weight:800;font-size:var(--big-size,180px);
  line-height:.9;letter-spacing:-.04em}
.bignum-label{font-size:34px;line-height:1.24;color:var(--ink-dim);max-width:560px}
.mode-cutaway .bignum{margin:0 110px;padding:66px 70px}
`;

const DONUT_CSS = `
.donut{position:relative;margin:0 84px;display:flex;align-items:center;gap:52px;
  background:var(--panel);border:1px solid var(--line);border-radius:26px;padding:56px 60px;
  box-shadow:0 34px 80px var(--shadow)}
.donut-ring{position:relative;width:300px;height:300px;flex:none}
.donut-ring svg{width:100%;height:100%;transform:rotate(-90deg)}
.donut-track{fill:none;stroke:var(--line);stroke-width:18}
.donut-fill{fill:none;stroke:var(--accent);stroke-width:18}
.donut-value{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
  font-family:'Syne',system-ui,sans-serif;font-weight:800;font-size:92px;letter-spacing:-.03em}
.donut-main{display:flex;flex-direction:column;gap:16px;min-width:0}
.donut-label{font-size:38px;line-height:1.2}
.donut-sub{font-size:28px;line-height:1.3;color:var(--ink-dim)}
.mode-cutaway .donut{margin:0 110px;padding:66px 70px}
`;

const BARS_CSS = `
.bars{position:relative;margin:0 84px;display:flex;flex-direction:column;gap:28px;
  background:var(--panel);border:1px solid var(--line);border-radius:26px;padding:52px 56px;
  box-shadow:0 34px 80px var(--shadow)}
.bars-title{font-family:'Space Grotesk',system-ui,sans-serif;font-weight:700;font-size:52px;line-height:1.06;
  letter-spacing:-.02em}
.bar-row{display:flex;flex-direction:column;gap:12px}
.bar-row-head{display:flex;align-items:baseline;justify-content:space-between;gap:20px}
.bar-row-label{font-size:32px;color:var(--ink)}
.bar-row-value{font-family:'JetBrains Mono',monospace;font-size:28px;color:var(--ink-dim)}
.bar-track{position:relative;height:26px;background:rgba(244,241,234,.07);border-radius:8px;overflow:hidden}
.bar-fill{position:absolute;left:0;top:0;bottom:0;width:var(--w,50%);background:var(--tone,var(--accent));
  transform-origin:0% 50%;transform:scaleX(0)}
.mode-cutaway .bars{margin:0 110px;padding:62px 66px}
`;

const ICON_GRID_CSS = `
.icon-grid{position:relative;margin:0 84px;display:grid;grid-template-columns:repeat(2,1fr);gap:26px;
  background:var(--panel);border:1px solid var(--line);border-radius:26px;padding:52px 56px;
  box-shadow:0 34px 80px var(--shadow)}
.icon-grid.cols-3{grid-template-columns:repeat(3,1fr)}
.icon-cell{display:flex;flex-direction:column;align-items:flex-start;gap:14px;padding:26px 24px;
  border:1px solid var(--line);border-radius:18px}
.icon-cell .icon{width:56px;height:56px;color:var(--accent)}
.icon-cell-label{font-size:30px;line-height:1.22}
.mode-cutaway .icon-grid{margin:0 110px;padding:62px 66px}
`;

const BURST_CSS = `
.burst{position:relative;margin:0 96px;display:flex;align-items:center;gap:34px;
  background:var(--panel);border:1px solid var(--line);border-radius:22px;padding:42px 52px;
  box-shadow:0 34px 80px var(--shadow)}
.burst-icon{flex:none;color:var(--accent)}
.burst-icon svg{width:88px;height:88px}
.burst-text{font-family:'Syne',system-ui,sans-serif;font-weight:800;font-size:86px;line-height:.95;
  letter-spacing:-.03em}
`;

const LOWER_THIRD_CSS = `
.lower-third{position:absolute;left:76px;right:76px;top:52%;display:flex;align-items:stretch;
  background:var(--panel);border:1px solid var(--line);border-radius:16px;overflow:hidden;
  box-shadow:0 26px 64px var(--shadow)}
.lt-bar{width:10px;flex:none;background:var(--accent)}
.lt-main{display:flex;flex-direction:column;gap:8px;padding:26px 34px;flex:1;min-width:0}
.lt-title{font-family:'Space Grotesk',system-ui,sans-serif;font-weight:700;font-size:56px;line-height:1.04;
  letter-spacing:-.02em}
.lt-sub{font-family:'JetBrains Mono',monospace;font-size:24px;letter-spacing:.10em;text-transform:uppercase;
  color:var(--ink-dim)}
.lt-tag{align-self:center;margin-right:30px;padding:12px 20px;border:1px solid var(--accent);
  color:var(--accent);font-family:'JetBrains Mono',monospace;font-size:22px;letter-spacing:.12em;
  text-transform:uppercase;flex:none}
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
  big_number: BIG_NUMBER_CSS,
  donut_progress: DONUT_CSS,
  bar_compare: BARS_CSS,
  icon_grid: ICON_GRID_CSS,
  reaction_burst: BURST_CSS,
  lower_third: LOWER_THIRD_CSS,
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

/**
 * Illustration helpers for custom cues. The stage stops at 68% height, above
 * the subtitle band (70%-84%), and the world/cam pair share one origin so a
 * single camera transform pans across the whole scene.
 */
const CUSTOM_HTML_STAGE_CSS = `
.illus-stage{position:absolute;left:0;right:0;top:0;height:84%;overflow:hidden}
.illus-world{position:absolute;inset:0;transform-origin:50% 50%}
.illus-cam{position:absolute;inset:0;transform-origin:50% 50%}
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
  const leftRaw = text(data, "left_value", "0");
  const rightRaw = text(data, "right_value", "0");
  const left = numericAttrs(leftRaw);
  const right = numericAttrs(rightRaw);
  const tone = (name: string, fallback: string) => {
    const value = text(data, name, fallback);
    return value === "positive"
      ? "var(--positive)"
      : value === "danger"
        ? "var(--danger)"
        : value === "accent"
          ? "var(--accent)"
          : "var(--ink)";
  };
  // Two labels carry no magnitude to compare, so the bars keep readable
  // heights instead of collapsing to a sliver.
  const leftNumeric = /\d/.test(leftRaw);
  const rightNumeric = /\d/.test(rightRaw);
  const bothLabels = !leftNumeric && !rightNumeric;
  // Bar height carries the comparison, so the two columns are read against each other.
  const magnitudes = [Math.abs(splitNumeric(leftRaw).num), Math.abs(splitNumeric(rightRaw).num)];
  const peak = Math.max(...magnitudes, 1);
  const heights = bothLabels
    ? ["42%", "78%"]
    : magnitudes.map((value, index) => {
        const own = index === 0 ? leftNumeric : rightNumeric;
        if (!own) return "42%";
        return `${Math.max(18, Math.round((value / peak) * 100))}%`;
      });
  const rightFallback = bothLabels ? "accent" : "neutral";

  return `
    <div class="world"></div>
    <div class="camera">
      <div class="pad">
        <div class="kicker">${escapeHtml(text(data, "kicker", "DATA POINT"))}</div>
        <div class="compare">
          <div class="col">
            <div class="bar"><span class="fill" style="--h:${heights[0]};--tone:${tone("left_tone", "neutral")}"></span></div>
            <div class="col-label">${escapeHtml(text(data, "left_label", "LEFT"))}</div>
            <div class="col-value display" ${left.attrs} style="--val-size:${statValueFontSizePx(
              leftRaw
            )}px">${escapeHtml(left.display)}</div>
          </div>
          <div class="col">
            <div class="bar"><span class="fill" style="--h:${heights[1]};--tone:${tone(
              "right_tone",
              rightFallback
            )}"></span></div>
            <div class="col-label">${escapeHtml(text(data, "right_label", "RIGHT"))}</div>
            <div class="col-value display" ${right.attrs} style="--val-size:${statValueFontSizePx(
              rightRaw
            )}px">${escapeHtml(right.display)}</div>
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

function bigNumberMarkup(data: Record<string, unknown>): string {
  const raw = text(data, "value", "0");
  const parts = numericAttrs(raw);
  const icon = resolveMotionIcon(data.icon ?? data.emoji);
  const iconRow = icon ? `<span class="bignum-icon">${motionIconSvg(icon, 78)}</span>` : "";
  return `
    <div class="world"></div>
    <div class="camera">
      <div class="safe">
        <div class="bignum">
          ${iconRow}
          <div class="bignum-main">
            <div class="bignum-value" ${parts.attrs} style="--big-size:${bigNumberFontSizePx(
              raw
            )}px">${escapeHtml(parts.display)}</div>
            <div class="bignum-label">${escapeHtml(text(data, "label", ""))}</div>
          </div>
        </div>
      </div>
    </div>`;
}

function donutProgressMarkup(data: Record<string, unknown>): string {
  const raw = text(data, "percent", "0");
  const percent = Math.max(0, Math.min(100, parseFloat(raw) || 0));
  const parts = numericAttrs(`${percent}%`);
  // The ring is a stroked circle, so the fill length is a dash offset.
  const circumference = 2 * Math.PI * 130;
  return `
    <div class="world"></div>
    <div class="camera">
      <div class="safe">
        <div class="donut">
          <div class="donut-ring">
            <svg viewBox="0 0 300 300">
              <circle class="donut-track" cx="150" cy="150" r="130"/>
              <circle class="donut-fill" cx="150" cy="150" r="130"
                stroke-dasharray="${circumference.toFixed(1)}"
                stroke-dashoffset="${circumference.toFixed(1)}"/>
            </svg>
            <div class="donut-value" ${parts.attrs}>${escapeHtml(parts.display)}</div>
          </div>
          <div class="donut-main">
            <div class="donut-label">${escapeHtml(text(data, "label", ""))}</div>
            <div class="donut-sub">${escapeHtml(text(data, "sub", ""))}</div>
          </div>
        </div>
      </div>
    </div>`;
}

function barCompareMarkup(data: Record<string, unknown>): string {
  const items = cueItemList(data, "items", 4);
  const numbers = items.map((item) => parseFloat(item.value)).filter((value) => isFinite(value));
  const peak = numbers.length > 0 ? Math.max(...numbers.map((value) => Math.abs(value))) : 0;
  const rows = items
    .map((item, index) => {
      const width =
        peak > 0 && isFinite(parseFloat(item.value))
          ? Math.max(12, Math.round((Math.abs(parseFloat(item.value)) / peak) * 100))
          : Math.round((1 / Math.max(items.length, 1)) * 100);
      const tone = index === 0 ? "var(--accent)" : "var(--ink-dim)";
      return `
        <div class="bar-row">
          <div class="bar-row-head">
            <span class="bar-row-label">${escapeHtml(item.label)}</span>
            <span class="bar-row-value">${escapeHtml(item.value)}</span>
          </div>
          <div class="bar-track"><span class="bar-fill" style="--w:${width}%;--tone:${tone}"></span></div>
        </div>`;
    })
    .join("");

  return `
    <div class="world"></div>
    <div class="camera">
      <div class="safe">
        <div class="bars">
          <div class="bars-title">${escapeHtml(text(data, "title", ""))}</div>
          ${rows}
        </div>
      </div>
    </div>`;
}

function iconGridMarkup(data: Record<string, unknown>): string {
  const items = cueItemList(data, "items", 6);
  const columns = items.length > 4 ? "cols-3" : "";
  const cells = items
    .map(
      (item) => `
        <div class="icon-cell">
          ${item.icon ? motionIconSvg(item.icon, 56) : ""}
          <span class="icon-cell-label">${escapeHtml(item.label)}</span>
        </div>`
    )
    .join("");

  return `
    <div class="world"></div>
    <div class="camera">
      <div class="safe">
        <div class="icon-grid ${columns}">
          ${cells}
        </div>
      </div>
    </div>`;
}

function reactionBurstMarkup(data: Record<string, unknown>): string {
  const icon = resolveMotionIcon(data.icon ?? data.emoji);
  const iconRow = icon ? `<span class="burst-icon">${motionIconSvg(icon, 88)}</span>` : "";
  return `
    <div class="world"></div>
    <div class="camera">
      <div class="safe">
        <div class="burst">
          ${iconRow}
          <span class="burst-text">${escapeHtml(text(data, "text", ""))}</span>
        </div>
      </div>
    </div>`;
}

function lowerThirdMarkup(data: Record<string, unknown>): string {
  const tag = text(data, "tag", "");
  const tagRow = tag ? `<span class="lt-tag">${escapeHtml(tag)}</span>` : "";
  return `
    <div class="camera">
      <div class="lower-third">
        <span class="lt-bar"></span>
        <div class="lt-main">
          <span class="lt-title">${escapeHtml(text(data, "title", "SPEAKER"))}</span>
          <span class="lt-sub">${escapeHtml(text(data, "subtitle", ""))}</span>
        </div>
        ${tagRow}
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
  big_number: bigNumberMarkup,
  donut_progress: donutProgressMarkup,
  bar_compare: barCompareMarkup,
  icon_grid: iconGridMarkup,
  reaction_burst: reactionBurstMarkup,
  lower_third: lowerThirdMarkup,
  // A custom cue brings its own markup.
  custom_html: () => "",
};

/**
 * Camera rig shared by every template. The speaker hands over to the graphic
 * with a focus-in and the frame breathes while the cue plays. Optical moves
 * only, never light. The cue leaves the frame through its own exit variant,
 * so the rig stays a camera and not a second actor.
 */
function cameraRigJs(mode: MotionMode, duration: number): string {
  const hold = Math.max(0.6, duration - 0.8);

  if (mode === "overlay_card") {
    return `
      tl.fromTo('.rig', {opacity:0}, {opacity:1, duration:0.35, ease:'power2.out'}, 0);
      tl.to('.rig', {scale:1.02, duration:${hold}, ease:'sine.inOut'}, 0.35);`;
  }

  return `
      tl.fromTo('.rig', {scale:1.04, y:26, filter:'blur(5px)'}, {scale:1, y:0, filter:'blur(0px)', duration:0.4, ease:'power3.inOut'}, 0);
      tl.to('.rig', {scale:1.025, duration:${hold}, ease:'sine.inOut'}, 0.4);`;
}

/**
 * The element that carries the entrance of every template. The rig keeps the
 * camera, so the graphic itself owns the way it arrives.
 */
const TEMPLATE_ENTRANCE_TARGET: Record<MotionTemplateId, string> = {
  stat_compare: ".pad",
  checklist_steps: ".panel",
  kinetic_punch: ".punch-wrap",
  quote_callout: ".quote-card",
  article_highlight: ".paper",
  terminal_insert: ".terminal",
  timeline_progress: ".tl-wrap",
  cause_effect: ".ce-wrap",
  mini_callout: ".mini",
  speaker_strap: ".strap-inner",
  big_number: ".bignum",
  donut_progress: ".donut",
  bar_compare: ".bars",
  icon_grid: ".icon-grid",
  reaction_burst: ".burst",
  lower_third: ".lower-third",
  // A custom cue brings its own motion.
  custom_html: "",
};

/** Timeline per template. Every value is a function of timeline time, so a seek is reproducible. */
function buildTimelineJs(cue: MotionCue): string {
  const duration = Math.max(0.5, Number(cue.duration) || 4);
  const template = TEMPLATE_MARKUP[cue.template] ? cue.template : "kinetic_punch";
  const data = cue.data && typeof cue.data === "object" ? cue.data : {};
  const timing = resolveMotionTiming(cue.personality);
  const entranceFrom = entranceFromState(cue.entrance);
  const entranceTo = entranceToState(cue.entrance);
  const exitState = exitToState(cue.exit);
  const target = TEMPLATE_ENTRANCE_TARGET[template] ?? "";
  // The exit has to land before the cue ends, or the next one overlaps it.
  const exitAt = Math.max(0.6, duration - 0.45);

  return `
      var MOTION = ${JSON.stringify(timing)};
      var ENTRANCE = {"from":${JSON.stringify(entranceFrom)},"to":${JSON.stringify(entranceTo)}};
      var EXIT = ${JSON.stringify(exitState)};
      var tl = gsap.timeline({paused:true});
      ${cameraRigJs(cue.mode, duration)}
      ${
        target
          ? `tl.fromTo('${target}', ENTRANCE.from, {...ENTRANCE.to, duration:MOTION.in, ease:MOTION.ease}, 0);
      tl.to('${target}', {scale: 1 + MOTION.overshoot, duration:MOTION.in * 0.5, ease:'power2.out'}, MOTION.in);
      tl.to('${target}', {scale: 1, duration:MOTION.in * 0.6, ease:'power2.inOut'}, MOTION.in * 1.5);`
          : ""
      }
      ${TEMPLATE_TIMELINE[template](duration, data)}
      tl.to('.rig', {...EXIT, duration:0.35, ease:'power2.in'}, ${exitAt});`;
}

const TEMPLATE_TIMELINE: Record<
  MotionTemplateId,
  (duration: number, data: Record<string, unknown>) => string
> = {
  stat_compare: (duration) => `
      tl.fromTo('.camera', {scale:1.07, y:46}, {scale:1, y:0, duration:${duration}, ease:'power2.out'}, 0);
      tl.from('.kicker', {xPercent:-14, opacity:0, duration:MOTION.in, ease:MOTION.ease}, 0.1);
      var bars = document.querySelectorAll('.bar .fill');
      for (var i = 0; i < bars.length; i++) {
        tl.from(bars[i], {scaleY:0, duration:0.85, ease:'back.out(1.7)'}, 0.2 + i * MOTION.stagger);
      }
      var values = document.querySelectorAll('.col-value');
      for (var v = 0; v < values.length; v++) { rollCount(values[v], tl, 0.42 + v * 0.1); }
      tl.from('.col-label', {y:26, opacity:0, duration:0.45, ease:'power2.out'}, 0.5);
      tl.from('.stamp', {scale:2.1, rotate:-16, opacity:0, duration:0.5, ease:'back.out(2.1)'}, 1.15);
      tl.from('.foot', {y:20, opacity:0, duration:0.4}, 1.5);
      tl.to('.camera', {x:-16, duration:${duration}, ease:'none'}, 0);`,

  checklist_steps: (duration) => `
      tl.from('.rule', {scaleX:0, transformOrigin:'0% 50%', duration:MOTION.in, ease:MOTION.ease}, 0.12);
      tl.from('.heading', {y:34, opacity:0, duration:MOTION.in, ease:MOTION.ease}, 0.2);
      var rows = document.querySelectorAll('.row');
      for (var i = 0; i < rows.length; i++) {
        tl.from(rows[i], {x:-54, opacity:0, duration:0.5, ease:'back.out(1.3)'}, 0.42 + i * MOTION.stagger);
        var check = rows[i].querySelector('.check path');
        if (check) { tl.to(check, {strokeDashoffset:0, duration:0.4, ease:'power2.inOut'}, 0.62 + i * MOTION.stagger); }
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
      var big = document.querySelector('.big');
      if (big) { rollCount(big, tl, 0.25); }
      tl.from('.quote-line', {y:24, opacity:0, duration:0.45, ease:'power2.out'}, 0.75);
      tl.fromTo('.progress span', {width:'0%'}, {width:'100%', duration:${Math.max(
        0.2,
        duration - 0.4
      )}, ease:'none'}, 0.2);
      tl.to('.camera', {y:-12, duration:${duration}, ease:'none'}, 0);`,

  article_highlight: (duration) => `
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
      tl.fromTo('.ce-arrow-line', {scaleY:0}, {scaleY:1, duration:0.45, ease:'power2.inOut'}, 0.7);
      tl.from('.ce-arrow-label', {opacity:0, duration:0.35}, 0.9);
      tl.from('.ce-arrow-head', {opacity:0, y:-14, duration:0.35, ease:'power2.out'}, 1.05);
      tl.from('.ce-effect', {opacity:0, y:28, duration:0.5, ease:'power3.out'}, 1.25);
      tl.to('.camera', {y:-22, duration:${duration}, ease:'none'}, 0);`,

  mini_callout: (duration) => `
      tl.from('.mini-kicker', {opacity:0, x:-12, duration:0.35, ease:'power2.out'}, 0.25);
      var miniValue = document.querySelector('.mini-value');
      if (miniValue) { rollCount(miniValue, tl, 0.3); }
      tl.from('.mini-label', {opacity:0, y:14, duration:0.4, ease:'power2.out'}, 0.5);
      tl.to('.camera', {y:-10, duration:${duration}, ease:'none'}, 0);`,

  speaker_strap: (duration) => `
      tl.fromTo('.strap', {scaleX:0, transformOrigin:'0% 50%'}, {scaleX:1, duration:0.5, ease:'power3.inOut'}, 0.05);
      tl.from('.strap-rule', {scaleY:0, transformOrigin:'50% 0%', duration:0.4, ease:'power3.out'}, 0.24);
      tl.from('.strap-tag', {opacity:0, scale:0.92, duration:0.35, ease:'power2.out'}, 0.3);
      tl.to('.camera', {y:-10, duration:${duration}, ease:'none'}, 0);`,

  big_number: (duration) => `
      tl.from('.bignum-icon', {scale:0.55, opacity:0, duration:MOTION.in, ease:'back.out(1.8)'}, 0.1);
      var bigValue = document.querySelector('.bignum-value');
      if (bigValue) { rollCount(bigValue, tl, 0.2); }
      tl.from('.bignum-label', {y:18, opacity:0, duration:MOTION.in, ease:MOTION.ease}, 0.35);
      tl.to('.camera', {x:-12, duration:${duration}, ease:'none'}, 0);`,

  donut_progress: (duration, data) => {
    const percent = Math.max(0, Math.min(100, parseFloat(text(data, "percent", "0")) || 0));
    // The ring is a stroked circle, so the progress is a dash offset.
    const circumference = 2 * Math.PI * 130;
    const target = circumference * (1 - percent / 100);
    return `
      tl.fromTo('.donut-fill', {strokeDashoffset:${circumference.toFixed(2)}}, {strokeDashoffset:${target.toFixed(
      2
    )}, duration:Math.max(0.5, ${duration} - 1.1), ease:'power2.out'}, 0.2);
      var donutValue = document.querySelector('.donut-value');
      if (donutValue) { rollCount(donutValue, tl, 0.2); }
      tl.from('.donut-label', {y:20, opacity:0, duration:MOTION.in, ease:MOTION.ease}, 0.4);
      tl.from('.donut-sub', {y:14, opacity:0, duration:0.4, ease:MOTION.ease}, 0.55);
      tl.to('.camera', {x:-12, duration:${duration}, ease:'none'}, 0);`;
  },

  bar_compare: (duration) => `
      tl.from('.bars-title', {y:18, opacity:0, duration:MOTION.in, ease:MOTION.ease}, 0.12);
      var barFills = document.querySelectorAll('.bar-fill');
      for (var b = 0; b < barFills.length; b++) {
        tl.fromTo(barFills[b], {scaleX:0}, {scaleX:1, duration:0.6, ease:MOTION.ease}, 0.28 + b * MOTION.stagger);
      }
      var barRows = document.querySelectorAll('.bar-row');
      for (var r = 0; r < barRows.length; r++) {
        tl.from(barRows[r], {x:-24, opacity:0, duration:0.4, ease:'power2.out'}, 0.2 + r * MOTION.stagger);
      }
      tl.to('.camera', {x:-14, duration:${duration}, ease:'none'}, 0);`,

  icon_grid: (duration) => `
      var cells = document.querySelectorAll('.icon-cell');
      for (var c = 0; c < cells.length; c++) {
        tl.from(cells[c], {y:20, opacity:0, duration:0.45, ease:MOTION.ease}, 0.22 + c * MOTION.stagger);
      }
      tl.to('.camera', {x:-10, duration:${duration}, ease:'none'}, 0);`,

  reaction_burst: (duration) => `
      tl.from('.burst-icon', {scale:0.35, opacity:0, duration:MOTION.in, ease:'back.out(2.2)'}, 0.08);
      tl.from('.burst-text', {scale:0.78, opacity:0, duration:MOTION.in, ease:MOTION.ease}, 0.16);
      tl.to('.camera', {x:8, duration:${duration}, ease:'none'}, 0);`,

  lower_third: (duration) => `
      tl.from('.lt-bar', {scaleY:0, transformOrigin:'50% 0%', duration:MOTION.in, ease:MOTION.ease}, 0.05);
      tl.from('.lt-title', {x:-26, opacity:0, duration:MOTION.in, ease:MOTION.ease}, 0.14);
      tl.from('.lt-sub', {x:-20, opacity:0, duration:0.4, ease:'power2.out'}, 0.26);
      tl.from('.lt-tag', {scale:0.9, opacity:0, duration:0.35, ease:'power2.out'}, 0.34);
      tl.to('.camera', {y:-6, duration:${duration}, ease:'none'}, 0);`,

  // A custom cue brings its own timeline.
  custom_html: () => "",
};

/**
 * Builds the self-contained page for one cue.
 * `gsapSource` is the local GSAP bundle (never a CDN) so renders work offline.
 */
export function anchorCss(cue: MotionCue): string {
  const a = cue.resolved_anchor;
  if (!a) return "";
  const rawW = Math.max(1, Number(a.width ?? 1080));
  const rawH = Math.max(1, Number(a.height ?? 1920));
  const safeMargin = cue.mode === "overlay_card" ? 24 : 0;
  const w = cue.mode === "overlay_card" ? Math.min(rawW, 1080 - safeMargin * 2) : rawW;
  const h = cue.mode === "overlay_card" ? Math.min(rawH, 1920 - safeMargin * 2) : rawH;
  const rawX = Number(a.x ?? 0);
  const rawY = Number(a.y ?? a.top ?? 0);
  const x = cue.mode === "overlay_card"
    ? Math.max(safeMargin, Math.min(rawX, 1080 - safeMargin - w))
    : rawX;
  const y = cue.mode === "overlay_card"
    ? Math.max(safeMargin, Math.min(rawY, 1920 - safeMargin - h))
    : rawY;
  const overlayCustomReset = cue.mode === "overlay_card"
    ? "\n.mode-overlay_card .custom{padding:0;display:flex;align-items:center;justify-content:center;overflow:visible;}\n.mode-overlay_card .custom > *{max-width:100%;box-sizing:border-box;}"
    : "";
  return `.rig{position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;}${overlayCustomReset}`;
}

export function buildBehindHeadHtml(
  cue: MotionCue,
  opts: { gsapSource: string; fontCss?: string }
): string {
  const data = cue.data && typeof cue.data === "object" ? cue.data : {};
  const duration = Math.max(0.5, Number(cue.duration) || 4);
  const words = punchWords(data);
  const headline = escapeHtml(
    String(data.headline ?? data.text ?? data.title ?? (words.length ? words.join(" ") : "HEADLINE"))
  );
  const kicker = escapeHtml(String(data.kicker ?? ""));
  const accent = sanitizeCssColor(data.accent, "#F4BC52");
  const bhBeatsMap: Record<string, number> = {};
  if (Array.isArray(cue.beats)) {
    for (const beat of cue.beats) {
      if (beat && typeof beat.id === "string" && typeof beat.offset_sec === "number" && isFinite(beat.offset_sec)) {
        bhBeatsMap[beat.id] = Math.round(Math.max(0, Math.min(duration, beat.offset_sec)) * 1000) / 1000;
      }
    }
  }
  const safeBeatsJson = JSON.stringify(bhBeatsMap).replace(/</g, "\\u003c");
  const style = `${opts.fontCss ?? ""}
${BASE_CSS}
${anchorCss(cue)}
.bh-stage{position:relative;width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px 48px;box-sizing:border-box}
.bh-kicker{font-family:'Space Grotesk',Arial,sans-serif;font-weight:700;font-size:34px;letter-spacing:.12em;text-transform:uppercase;color:${accent};margin-bottom:14px}
.bh-title{font-family:'Space Grotesk',Arial,sans-serif;font-weight:700;font-size:clamp(64px,11vw,118px);line-height:1.02;color:#FFFFFF;text-shadow:0 6px 24px rgba(0,0,0,.35);max-width:100%}`;
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><style>${style}</style></head>
<body class="mode-behind_head">
<div class="stage mode-behind_head">
<div class="rig"><div class="bh-stage"><div class="bh-kicker">${kicker}</div><div class="bh-title">${headline}</div></div></div>
</div>
<script>${opts.gsapSource}</script>
<script>
var DURATION = ${duration};
var BEATS = window.SC_BEATS = ${safeBeatsJson};
function beatAt(id, fallback) {
  return (typeof BEATS[id] === "number" && isFinite(BEATS[id])) ? BEATS[id] : (Number(fallback) || 0);
}
window.beatAt = beatAt;
var tl = gsap.timeline({paused:true});
tl.fromTo('.rig', {opacity:0, y:24, scale:0.96}, {opacity:1, y:0, scale:1, duration:0.35, ease:'back.out(1.4)'}, 0);
tl.to('.rig', {opacity:0, y:-16, duration:0.3, ease:'power2.in'}, ${Math.max(0.5, duration - 0.32)});
tl.pause(0);
var _seekHooks = [];
window.OPENER = {
  ready: false, DURATION: DURATION, tl: tl,
  onSeek: function (fn) { if (typeof fn === "function") _seekHooks.push(fn); },
  seek: function (t) {
    var clamped = Math.max(0, Math.min(Number(t) || 0, DURATION));
    tl.pause(); tl.time(clamped);
    for (var i = 0; i < _seekHooks.length; i++) { try { _seekHooks[i](clamped, DURATION); } catch (err) {} }
  }
};
window.OPENER.seek(0);
window.OPENER.ready = true;
${DEBUG_JS}
</script>
</body></html>`;
}

export function buildMotionCueHtml(
  cue: MotionCue,
  opts: { gsapSource: string; fontCss?: string }
): string {
  if (cue.template === "custom_html") {
    return buildCustomMotionHtml(cue, opts);
  }
  if (cue.mode === "behind_head") {
    return buildBehindHeadHtml(cue, opts);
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
${anchorCss(cue)}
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
var _seekHooks = [];
window.OPENER = {
  ready: false,
  DURATION: DURATION,
  tl: tl,
  onSeek: function (fn) {
    if (typeof fn === "function") _seekHooks.push(fn);
  },
  seek: function (t) {
    var clamped = Math.max(0, Math.min(Number(t) || 0, DURATION));
    tl.pause();
    tl.time(clamped);
    for (var i = 0; i < _seekHooks.length; i++) {
      try { _seekHooks[i](clamped, DURATION); } catch (err) {}
    }
  }
};
window.OPENER.seek(0);
window.OPENER.ready = true;
${DEBUG_JS}
</script>
</body>
</html>`;
}

/** Swaps Syne font-family tokens for the bundled Space Grotesk family. */
function swapSyneToSpaceGrotesk(value: string): string {
  return String(value ?? "").replace(/(["']?)\bSyne\b\1/gi, "'Space Grotesk'");
}

/**
 * Replaces Syne with Space Grotesk in custom cue CSS and drops the Syne-only
 * weight 800 to 700, so the bundled SpaceGrotesk-700 face renders every glyph
 * at a consistent width (no oversized capital A).
 */
export function normalizeCustomMotionCss(css: string): string {
  const source = String(css ?? "");
  const fixBlock = (block: string) => {
    if (!/font-family\s*:\s*[^;{}]*\bSyne\b/i.test(block)) return block;
    return block
      .replace(/(font-family\s*:\s*)([^;{}]*)/gi, (_m, prefix: string, value: string) => (
        `${prefix}${swapSyneToSpaceGrotesk(value)}`
      ))
      .replace(/(font-weight\s*:\s*)800\b/gi, "$1700");
  };
  let out = source.replace(/[^{}]*\{[^{}]*\}/g, fixBlock);
  out = out.replace(/(font-family\s*:\s*)([^;{}]*)/gi, (match, prefix: string, value: string) => (
    /\bSyne\b/i.test(value) ? `${prefix}${swapSyneToSpaceGrotesk(value)}` : match
  ));
  return out;
}

/**
 * Normalizes inline markup font references (SVG font-family attributes and
 * style="" declarations) from Syne to Space Grotesk.
 */
export function normalizeCustomMotionHtml(html: string): string {
  const source = String(html ?? "");
  const fixInlineStyle = (style: string) => {
    if (!/font-family\s*:\s*[^;]*\bSyne\b/i.test(style)) return style;
    return style
      .replace(/(font-family\s*:\s*)([^;]*)/gi, (_m, prefix: string, value: string) => (
        `${prefix}${swapSyneToSpaceGrotesk(value)}`
      ))
      .replace(/(font-weight\s*:\s*)800\b/gi, "$1700");
  };
  const fixFontFamilyAttr = (markup: string) => markup.replace(
    /(font-family\s*=\s*)(["'])([^"']*)\2/gi,
    (_m, prefix: string, quote: string, value: string) => (
      /\bSyne\b/i.test(value)
        ? `${prefix}${quote}${value.replace(/(["']?)\bSyne\b\1/gi, "Space Grotesk")}${quote}`
        : `${prefix}${quote}${value}${quote}`
    )
  );
  // Normalize whole tags that referenced Syne so sibling attributes such as
  // font-weight="800" drop to 700 alongside the family swap.
  let out = source.replace(/<[^>]+>/g, (tag) => {
    if (!/\bSyne\b/i.test(tag)) return tag;
    let fixed = tag;
    fixed = fixed.replace(/(\bstyle\s*=\s*)(["'])([\s\S]*?)\2/gi, (_m, prefix: string, quote: string, style: string) => (
      `${prefix}${quote}${fixInlineStyle(style)}${quote}`
    ));
    fixed = fixFontFamilyAttr(fixed);
    fixed = fixed.replace(
      /(font-weight\s*=\s*)(["']?)800\2/gi,
      (_m, prefix: string, quote: string) => `${prefix}${quote}700${quote}`
    );
    return fixed;
  });
  out = out.replace(/(\bstyle\s*=\s*)(["'])([\s\S]*?)\2/gi, (_m, prefix: string, quote: string, style: string) => (
    `${prefix}${quote}${fixInlineStyle(style)}${quote}`
  ));
  out = fixFontFamilyAttr(out);
  return out;
}

/**
 * Replaces a redeclared timeline variable inside custom cue JS with the host
 * `tl`, so an agent that writes `const tl = gsap.timeline(...)` still mounts
 * its tweens on the shared timeline instead of throwing a SyntaxError.
 */
export function normalizeCustomMotionJs(js: string): string {
  return String(js ?? "").replace(
    /(^|[\r\n;])(\s*)(?:const|let|var)\s+tl\s*=\s*gsap\.timeline\s*\((?:[^()]|\([^()]*\))*\)\s*;?/g,
    (_match, lead: string, space: string) => `${lead}${space}/* reused host tl */`
  );
}

/**
 * Builds the page for a custom cue: the same shell, stage, theme and camera
 * rig, but the markup, stylesheet and animation come from the cue.
 *
 * The cue's `js` runs in its own isolated script inside try/catch, after the
 * host timeline and `window.OPENER` exist, so one bad widget cannot take the
 * seek contract down with it.
 */
export function buildCustomMotionHtml(
  cue: MotionCue,
  opts: { gsapSource: string; fontCss?: string; threeSource?: string }
): string {
  const validation = validateCustomCuePayload(cue.data);
  if (!validation.ok) {
    // Fail closed: an unscreened payload never becomes a page.
    throw new Error(`custom cue payload rejected: ${validation.reason}`);
  }

  const data = cue.data && typeof cue.data === "object" ? cue.data : {};
  const duration = Math.max(0.5, Number(cue.duration) || 4);
  const mode: MotionMode =
    cue.mode === "overlay_card"
      ? "overlay_card"
      : cue.mode === "behind_head"
        ? "behind_head"
        : "cutaway";
  const theme = resolveMotionTheme(cue.theme);
  const html = normalizeCustomMotionHtml(String(data.html ?? ""));
  const css = normalizeCustomMotionCss(String(data.css ?? ""));
  const js = normalizeCustomMotionJs(String(data.js ?? ""));
  const world = mode === "cutaway" ? '<div class="world"></div>' : "";
  const beatsMap: Record<string, number> = {};
  const autoMicroTimes: number[] = [];
  if (Array.isArray(cue.beats)) {
    for (const beat of cue.beats) {
      if (beat && typeof beat.id === "string" && typeof beat.offset_sec === "number" && isFinite(beat.offset_sec)) {
        const clampedBeat = Math.round(Math.max(0, Math.min(duration, beat.offset_sec)) * 1000) / 1000;
        beatsMap[beat.id] = clampedBeat;
        if (
          mode === "cutaway" &&
          beat.id.startsWith("auto_micro_") &&
          clampedBeat > 0.45 &&
          clampedBeat < duration - 0.60
        ) {
          autoMicroTimes.push(clampedBeat);
        }
      }
    }
  }
  const autoMicroPulseJs = autoMicroTimes
    .map(
      (tM) =>
        `tl.to('.rig', {scale:1.022, duration:0.27, ease:'sine.out'}, ${tM.toFixed(3)});\n` +
        `tl.to('.rig', {scale:1.0, duration:0.28, ease:'sine.in'}, ${(tM + 0.27).toFixed(3)});`
    )
    .join("\n");
  const safeBeatsJson = JSON.stringify(beatsMap).replace(/</g, "\\u003c");
  const safeThreeSource = String(opts.threeSource ?? "").replace(/<\/script>/gi, "<\\/script>");
  const threeScript =
    cue.style === "three_3d" && opts.threeSource
      ? `<script>${safeThreeSource}</script>
<script>
window.SC_THREE = {
  createRenderer: function (canvas, rendererOpts) {
    var o = rendererOpts || {};
    var renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: o.antialias !== false,
      alpha: o.alpha !== false,
      preserveDrawingBuffer: true,
      powerPreference: o.powerPreference || "high-performance"
    });
    renderer.setPixelRatio(1);
    renderer.setSize(1080, 1920, false);
    return renderer;
  }
};
</script>`
      : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
${opts.fontCss ?? ""}
${BASE_CSS}
${CUSTOM_HTML_STAGE_CSS}
${anchorCss(cue)}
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
${threeScript}
<script>
var DURATION = ${duration};
var BEATS = window.SC_BEATS = ${safeBeatsJson};
function beatAt(id, fallback) {
  return (typeof BEATS[id] === "number" && isFinite(BEATS[id])) ? BEATS[id] : (Number(fallback) || 0);
}
window.beatAt = beatAt;
var tl = gsap.timeline({paused:true});
window.gsap = window.gsap || gsap;
tl.fromTo('.rig', {opacity:0, scale:1.05, filter:'blur(5px)'}, {opacity:1, scale:1, filter:'blur(0px)', duration:0.38, ease:'power3.out'}, 0);
${autoMicroPulseJs}
tl.to('.rig', {opacity:0, scale:0.96, duration:0.35, ease:'power2.in'}, ${Math.max(0.5, duration - 0.35)});
var _seekHooks = [];
window.OPENER = {
  ready: false,
  DURATION: DURATION,
  tl: tl,
  onSeek: function (fn) {
    if (typeof fn === "function") _seekHooks.push(fn);
  },
  seek: function (t) {
    var clamped = Math.max(0, Math.min(Number(t) || 0, DURATION));
    tl.pause();
    tl.time(clamped);
    for (var i = 0; i < _seekHooks.length; i++) {
      try { _seekHooks[i](clamped, DURATION); } catch (err) {}
    }
  }
};
</script>
<script>
(function (tl, gsap, DURATION) {
  try {
${js}
  } catch (err) {
    console.error('[custom-motion-js]', err && err.message ? err.message : String(err));
  }
})(window.OPENER.tl, window.gsap, window.OPENER.DURATION);
window.OPENER.tl.pause(0);
window.OPENER.seek(0);
(function fitAnchoredOverlay() {
  if ("${mode}" !== "overlay_card") return;
  var rig = document.querySelector('.rig');
  var custom = document.querySelector('.custom');
  if (!rig || !custom || !custom.firstElementChild) return;
  var child = custom.firstElementChild;
  var availW = rig.clientWidth || 0;
  var availH = rig.clientHeight || 0;
  if (availW <= 0 || availH <= 0) return;
  var rect = child.getBoundingClientRect();
  var scaleW = rect.width > availW ? (availW / rect.width) : 1;
  var scaleH = rect.height > availH ? (availH / rect.height) : 1;
  var fit = Math.min(1, scaleW, scaleH);
  if (fit < 0.995) {
    custom.style.transformOrigin = 'center center';
    custom.style.transform = 'scale(' + fit.toFixed(4) + ')';
  }
})();
window.OPENER.ready = true;
${DEBUG_JS}
</script>
</body>
</html>`;
}

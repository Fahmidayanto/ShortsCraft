/**
 * Offline icon library for motion cues.
 *
 * The render runs in headless Chromium on Colab, where no emoji font is
 * guaranteed, so an emoji character can turn into an empty box. Every icon is
 * an inline SVG path instead: flat stroke, `currentColor`, 24x24 viewBox.
 *
 * The Python sanitizer in `backend/hooks/agent_hook.py` mirrors the emoji alias
 * map below, so both gates resolve the same character to the same icon id.
 */

export const MOTION_ICON_IDS = [
  "money",
  "chart_up",
  "chart_down",
  "warning",
  "check",
  "cross",
  "brain",
  "clock",
  "person",
  "people",
  "target",
  "bulb",
  "lock",
  "rocket",
  "fire",
  "heart",
  "question",
  "star",
  "arrow_right",
  "calendar",
  "book",
  "bank",
  "phone",
  "globe",
] as const;

export type MotionIconId = (typeof MOTION_ICON_IDS)[number];

export const MOTION_ICON_PATHS: Record<MotionIconId, string> = {
  money: `<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="3"/>`,
  chart_up: `<path d="M3 20.5h18"/><path d="M6 16l4.2-5.4L13.6 14 20 7"/><path d="M20 7h-4.4"/><path d="M20 7v4.4"/>`,
  chart_down: `<path d="M3 20.5h18"/><path d="M6 8l4.2 5.4L13.6 10 20 17"/><path d="M20 17h-4.4"/><path d="M20 17v-4.4"/>`,
  warning: `<path d="M12 4.2 21.2 19.8H2.8z"/><path d="M12 10v4.2"/><path d="M12 17.3v.2"/>`,
  check: `<path d="M4 12.6 9.4 18 20 6.2"/>`,
  cross: `<path d="M6.2 6.2 17.8 17.8"/><path d="M17.8 6.2 6.2 17.8"/>`,
  brain: `<path d="M9.2 5.4A3 3 0 0 0 6 8.4a3 3 0 0 0-1.4 5.4A3 3 0 0 0 8 19.4a3 3 0 0 0 4.2 1.4V5.4z"/><path d="M14.8 5.4A3 3 0 0 1 18 8.4a3 3 0 0 1 1.4 5.4 3 3 0 0 1-3.4 5.6 3 3 0 0 1-4.2 1.4V5.4z"/>`,
  clock: `<circle cx="12" cy="12" r="8.4"/><path d="M12 7.4V12l3.4 2"/>`,
  person: `<circle cx="12" cy="8.2" r="3.6"/><path d="M5.2 20a6.8 6.8 0 0 1 13.6 0"/>`,
  people: `<circle cx="9.2" cy="8.6" r="3.1"/><path d="M3.2 19.6a6 6 0 0 1 12 0"/><path d="M16.2 6.1a3.1 3.1 0 0 1 0 5.4"/><path d="M17.2 14.6a6 6 0 0 1 3.6 5"/>`,
  target: `<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="4.4"/><circle cx="12" cy="12" r="1"/>`,
  bulb: `<path d="M9.6 16.8a5.8 5.8 0 1 1 4.8 0v1.6H9.6z"/><path d="M10.2 21h3.6"/>`,
  lock: `<rect x="4.6" y="10.4" width="14.8" height="10" rx="2.2"/><path d="M8 10.4V8a4 4 0 0 1 8 0v2.4"/>`,
  rocket: `<path d="M12 3c3.4 2.2 5.4 6 5.4 10.1l-2.7 2.3H9.3L6.6 13.1C6.6 9 8.6 5.2 12 3z"/><circle cx="12" cy="10" r="1.8"/><path d="M9.3 15.4 7 19.6l3.4-1.1"/><path d="M14.7 15.4 17 19.6l-3.4-1.1"/>`,
  fire: `<path d="M12 3c2.9 3.5 5.4 5.7 5.4 9.4a5.4 5.4 0 0 1-10.8 0c0-2.1 1-3.5 2.1-4.9.3 1.4 1 2.2 1.9 2.2 1.3 0 1.9-1.1 1.3-2.8-.4-1.3-.4-2.6.1-3.9z"/>`,
  heart: `<path d="M12 20s-7.4-4.4-7.4-9.3A4.1 4.1 0 0 1 12 8.3a4.1 4.1 0 0 1 7.4 2.4C19.4 15.6 12 20 12 20z"/>`,
  question: `<circle cx="12" cy="12" r="8.4"/><path d="M9.7 9.5a2.4 2.4 0 0 1 4.6.7c0 1.7-2.3 2-2.3 3.5"/><path d="M12 17v.2"/>`,
  star: `<path d="m12 4 2.5 5.1 5.6.8-4 4 1 5.6-5.1-2.7-5 2.7 1-5.6-4.1-4 5.7-.8z"/>`,
  arrow_right: `<path d="M4 12h14.5"/><path d="m13.4 6.6 5.4 5.4-5.4 5.4"/>`,
  calendar: `<rect x="3.6" y="5.6" width="16.8" height="14.8" rx="2.2"/><path d="M3.6 10h16.8"/><path d="M8 3.6v4"/><path d="M16 3.6v4"/>`,
  book: `<path d="M4 5.6A2.1 2.1 0 0 1 6.1 4H11v16H6.1A2.1 2.1 0 0 1 4 18.9z"/><path d="M20 5.6A2.1 2.1 0 0 0 17.9 4H13v16h4.9A2.1 2.1 0 0 0 20 18.9z"/>`,
  bank: `<path d="M3.6 9.4 12 4l8.4 5.4"/><path d="M6 9.8v8.6"/><path d="M10 9.8v8.6"/><path d="M14 9.8v8.6"/><path d="M18 9.8v8.6"/><path d="M3.2 20h17.6"/>`,
  phone: `<path d="M6.6 3.6h3l1.5 4-2 1.5a12 12 0 0 0 5.8 5.8l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.6 5.8a2 2 0 0 1 2-2.2z"/>`,
  globe: `<circle cx="12" cy="12" r="8.4"/><path d="M3.6 12h16.8"/><path d="M12 3.6a13 13 0 0 1 0 16.8 13 13 0 0 1 0-16.8z"/>`,
};

/**
 * Emoji characters mapped to a canonical icon id. The variation selectors are
 * stripped before the lookup, so "⚠️" and "⚠" resolve to the same icon.
 */
export const MOTION_ICON_EMOJI_ALIAS: Record<string, MotionIconId> = {
  "\u{1F4B0}": "money",
  "\u{1F4C8}": "chart_up",
  "\u{1F4C9}": "chart_down",
  "\u{26A0}": "warning",
  "\u{2714}": "check",
  "\u{2705}": "check",
  "\u{2713}": "check",
  "\u{274C}": "cross",
  "\u{1F9E0}": "brain",
  "\u{23F0}": "clock",
  "\u{1F552}": "clock",
  "\u{1F464}": "person",
  "\u{1F465}": "people",
  "\u{1F3AF}": "target",
  "\u{1F4A1}": "bulb",
  "\u{1F512}": "lock",
  "\u{1F680}": "rocket",
  "\u{26A1}": "rocket",
  "\u{1F525}": "fire",
  "\u{2665}": "heart",
  "\u{2764}": "heart",
  "\u{2753}": "question",
  "\u{2B50}": "star",
  "\u{27A1}": "arrow_right",
  "\u{279C}": "arrow_right",
  "\u{2192}": "arrow_right",
  "\u{1F4C5}": "calendar",
  "\u{1F4D6}": "book",
  "\u{1F4DA}": "book",
  "\u{1F4D5}": "book",
  "\u{1F3E6}": "bank",
  "\u{1F4DE}": "phone",
  "\u{1F4F1}": "phone",
  "\u{1F310}": "globe",
};

const VARIATION_SELECTORS = /[\uFE0E\uFE0F]/g;

/**
 * Resolves a raw icon value to a canonical icon id. An id passes through, an
 * emoji character maps through the alias table, anything else is dropped.
 */
export function resolveMotionIcon(raw: unknown): MotionIconId | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  const known = MOTION_ICON_IDS as readonly string[];
  if (known.includes(value)) return value as MotionIconId;
  const stripped = value.replace(VARIATION_SELECTORS, "");
  if (known.includes(stripped)) return stripped as MotionIconId;
  const alias = MOTION_ICON_EMOJI_ALIAS[stripped];
  return alias ?? null;
}

/**
 * Inline SVG for an icon. A missing icon renders nothing, so the cue still
 * shows its text.
 */
export function motionIconSvg(
  icon: MotionIconId | null,
  size: number,
  className = "icon"
): string {
  if (!icon) return "";
  const paths = MOTION_ICON_PATHS[icon];
  return `<svg class="${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

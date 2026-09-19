import { staticFile } from "remotion";

/**
 * CSS @font-face declaration for NotoSerif-Bold (bundled locally).
 * Use in components via: <style>{notoSerifFontFace}</style>
 */
export const NOTO_SERIF_FONT_FAMILY = "NotoSerif-Bold";

export const notoSerifFontFace = `
@font-face {
  font-family: '${NOTO_SERIF_FONT_FAMILY}';
  src: url('${staticFile("fonts/NotoSerif-Bold.ttf")}') format('truetype');
  font-weight: 700;
  font-style: normal;
}
`;

/**
 * Dancing Script variable font (bundled locally). Used by CinematicSubtitles
 * for emphasis words with styleVariant === "script".
 */
export const DANCING_SCRIPT_FONT_FAMILY = "DancingScript";

export const dancingScriptFontFace = `
@font-face {
  font-family: '${DANCING_SCRIPT_FONT_FAMILY}';
  src: url('${staticFile("fonts/DancingScript-Bold.ttf")}') format('truetype-variations'),
       url('${staticFile("fonts/DancingScript-Bold.ttf")}') format('truetype');
  font-weight: 700;
  font-style: normal;
}
`;

/**
 * Noto Color Emoji (bundled locally). Used by CinematicSubtitles for floating
 * emoji glyphs so they render in color instead of black/monochrome.
 */
export const NOTO_COLOR_EMOJI_FONT_FAMILY = "NotoColorEmoji";

export const notoColorEmojiFontFace = `
@font-face {
  font-family: '${NOTO_COLOR_EMOJI_FONT_FAMILY}';
  src: url('${staticFile("fonts/NotoColorEmoji.ttf")}') format('truetype');
  font-weight: 400;
  font-style: normal;
}
`;

/**
 * Map of subtitle font families to their CSS-safe names.
 * These match the options available in SubtitleModal.jsx.
 */
export const SUBTITLE_FONTS: Record<string, string> = {
  Verdana: "Verdana, Geneva, sans-serif",
  Arial: "Arial, Helvetica, sans-serif",
  Impact: "Impact, Haettenschweiler, sans-serif",
  Helvetica: "Helvetica, Arial, sans-serif",
  Georgia: "Georgia, 'Times New Roman', serif",
  "Courier New": "'Courier New', Courier, monospace",
};

export function getFontStack(fontFamily: string): string {
  return SUBTITLE_FONTS[fontFamily] ?? fontFamily;
}

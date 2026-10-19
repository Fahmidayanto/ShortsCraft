import { apiJson } from '../lib/api';

/**
 * Service for subtitle previews, preset catalogs, rendering, and removal.
 */

/**
 * Registry of available subtitle presets.
 */
export const SUBTITLE_PRESETS = [
  { id: 'dynamic', label: 'Dynamic', style: 'karaoke', effect: 'dynamic', highlightColor: '#F8FF62', baseOpacity: 1.0, uppercase: false, fontName: 'Arial', borderWidth: 2, fontSize: 44 },
  { id: 'neon_scribble', label: 'Neon Scribble', style: 'karaoke', effect: 'neon_scribble', highlightColor: '#00F5D4', baseOpacity: 1.0, uppercase: false, fontName: 'Outfit', borderWidth: 4, fontSize: 84 },
  { id: 'slime_drip', label: 'Slime Drip', style: 'karaoke', effect: 'slime_drip', highlightColor: '#FFD304', baseOpacity: 1.0, uppercase: true, fontName: 'Rubik Wet Paint', borderWidth: 8, fontSize: 96 },
  { id: 'beveled_cutout', label: '3D Beveled', style: 'karaoke', effect: 'beveled_cutout', highlightColor: '#FFC400', baseOpacity: 1.0, uppercase: false, fontName: 'Jolly Lodger', borderWidth: 8, fontSize: 96 },
  { id: 'multi_style', label: 'Multi-Style', style: 'karaoke', effect: 'multi_style', highlightColor: '#82FF00', baseOpacity: 1.0, uppercase: true, fontName: 'Poppins', borderWidth: 4, fontSize: 46 },
  { id: 'tiktok', label: 'TikTok', style: 'karaoke', effect: 'none', highlightColor: '#FE2C55', baseOpacity: 0.75, uppercase: false, fontName: 'Verdana', borderWidth: 2, fontSize: 44 },
  { id: 'reels', label: 'Reels', style: 'karaoke', effect: 'none', highlightColor: '#E1306C', baseOpacity: 0.7, uppercase: false, fontName: 'Verdana', borderWidth: 2, fontSize: 40 },
  { id: 'shorts', label: 'Shorts Pop', style: 'karaoke', effect: 'pop', highlightColor: '#FF0000', baseOpacity: 0.7, uppercase: false, fontName: 'Anton', borderWidth: 2, fontSize: 44 },
  { id: 'gold', label: 'Gold Glow', style: 'karaoke', effect: 'glow', highlightColor: '#FFD700', baseOpacity: 0.6, uppercase: false, fontName: 'Verdana', borderWidth: 2, fontSize: 44 },
  { id: 'neon', label: 'Neon', style: 'karaoke', effect: 'glow', highlightColor: '#00FF88', baseOpacity: 0.55, uppercase: false, fontName: 'Verdana', borderWidth: 2, fontSize: 44 },
  { id: 'cyber', label: 'Cyber', style: 'karaoke', effect: 'glow', highlightColor: '#00FFFF', baseOpacity: 0.5, uppercase: false, fontName: 'Verdana', borderWidth: 2, fontSize: 44 },
  { id: 'minimal', label: 'Minimal', style: 'karaoke', effect: 'none', highlightColor: '#FFFFFF', baseOpacity: 0.65, uppercase: false, fontName: 'Arial', borderWidth: 1, fontSize: 32 },
  { id: 'beast', label: 'Beast', style: 'karaoke', effect: 'pop', highlightColor: '#FFD700', baseOpacity: 1.0, uppercase: true, fontName: 'Impact', borderWidth: 3, fontSize: 48 },
  { id: 'classic', label: 'Classic', style: 'classic', effect: 'none', highlightColor: '#FFD700', baseOpacity: 1.0, uppercase: false, fontName: 'Verdana', borderWidth: 2, fontSize: 40 },
];

/**
 * Preview dynamic kinetic subtitle plans without burning to video.
 *
 * @param {Object} payload - Subtitle layout configuration.
 * @param {Array<{ text: string, startMs: number, endMs: number }>} payload.words - Timestamped words.
 * @param {string} [payload.position='bottom'] - Position: top | middle | bottom.
 * @param {number} [payload.font_size=44] - Base font size.
 * @param {string} [payload.font_name='Arial'] - Font family.
 * @param {string} [payload.effect='dynamic'] - Dynamic effect key.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ phrases: any[], [key: string]: any }>}
 */
export async function previewSubtitles(payload, options = {}) {
  return apiJson('/api/subtitle/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Returns available subtitle presets, fonts, and animation options.
 *
 * @returns {{ presets: typeof SUBTITLE_PRESETS, positions: string[], animations: string[] }}
 */
export function getSubtitlesStyles() {
  return {
    presets: SUBTITLE_PRESETS,
    positions: ['top', 'middle', 'bottom'],
    animations: ['pop', 'word-highlight', 'karaoke', 'none'],
  };
}

/**
 * Burns or renders styled subtitles into a video clip.
 *
 * @param {Object} payload - Subtitle burn parameters.
 * @param {string} payload.job_id - Job identifier.
 * @param {number} payload.clip_index - Clip index.
 * @param {string} [payload.preset] - Preset identifier (e.g. 'dynamic', 'neon_scribble').
 * @param {string} [payload.position] - Placement.
 * @param {string} [payload.font_name] - Font family.
 * @param {number} [payload.font_size] - Font size.
 * @param {string} [payload.highlight_color] - Active karaoke color.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ success: boolean, video_url: string }>}
 */
export async function addSubtitles(payload, options = {}) {
  return apiJson('/api/subtitle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Strips burned subtitles and restores the original clean video clip.
 *
 * @param {Object} payload - Subtitle removal parameters.
 * @param {string} payload.job_id - Job identifier.
 * @param {number} payload.clip_index - Clip index.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ success: boolean, video_url: string }>}
 */
export async function removeSubtitles(payload, options = {}) {
  return apiJson('/api/subtitle/remove', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

import { apiJson } from '../lib/api';

/**
 * Service for thumbnail generation, AI title proposals, frame extraction, and publishing.
 */

/**
 * Generates viral, high-CTR thumbnail title proposals based on video context.
 *
 * @param {Object} payload - Title generation prompt and video context.
 * @param {string} [payload.topic] - Core subject or summary of the video.
 * @param {string} [payload.transcript] - Transcribed audio excerpt.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ titles: string[] }>}
 */
export async function generateThumbnailTitles(payload, options = {}) {
  return apiJson('/api/thumbnail/titles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Uses vision AI to analyze and describe thumbnail layout, expression, and focal points.
 *
 * @param {Object} payload - Image description parameters.
 * @param {string} [payload.image_url] - Image URL to inspect.
 * @param {string} [payload.image_base64] - Base64-encoded image data.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ description: string, focal_point?: { x: number, y: number } }>}
 */
export async function describeThumbnail(payload, options = {}) {
  return apiJson('/api/thumbnail/describe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Extracts candidate thumbnail screenshot frames from a video processing session.
 *
 * @param {string} jobIdOrSessionId - Job or thumbnail session identifier.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ frames: Array<{ time: number, url: string, score?: number }> }>}
 */
export async function getThumbnailFrames(jobIdOrSessionId, options = {}) {
  return apiJson(`/api/thumbnail/frames/${encodeURIComponent(jobIdOrSessionId)}`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Publishes or applies a generated thumbnail to a video clip or social platform.
 *
 * @param {Object} payload - Publishing parameters.
 * @param {string} payload.thumbnail_url - Target thumbnail image URL.
 * @param {string} [payload.job_id] - Job identifier.
 * @param {number} [payload.clip_index] - Clip index.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ success: boolean, publish_id?: string, [key: string]: any }>}
 */
export async function publishThumbnail(payload, options = {}) {
  return apiJson('/api/thumbnail/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

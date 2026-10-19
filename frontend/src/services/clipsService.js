import { apiFetch, apiJson } from '../lib/api';

/**
 * Service for clip editing, reframing, caption generation, visual effects, and translation.
 */

/**
 * Re-renders a clip from an edited Edit Decision List (EDL).
 *
 * @param {Object} payload - Rerender parameters.
 * @param {string} payload.job_id - Job identifier.
 * @param {number} payload.clip_index - Clip index within the job.
 * @param {Array<{ start: number, end: number }>} [payload.segments] - Optional segments list.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ success: boolean, video_url: string, duration: number }>}
 */
export async function rerenderClip(payload, options = {}) {
  return apiJson('/api/clip/rerender', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Applies custom framing coordinates and crop overrides per detected scene.
 *
 * @param {Object} payload - Reframe parameters.
 * @param {string} payload.job_id - Job identifier.
 * @param {number} payload.clip_index - Clip index within the job.
 * @param {Record<string, { crop_x: number, crop_y?: number }>} payload.crop_overrides - Per-scene crop centers.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ success: boolean, video_url: string }>}
 */
export async function reframeClip(payload, options = {}) {
  return apiJson('/api/clip/reframe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Fetches word-level timestamped transcript data for a specific clip.
 *
 * @param {string} jobId - Job identifier.
 * @param {number} clipIndex - Clip index.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ captions: Array<{ text: string, startMs: number, endMs: number }>, durationSec: number, language: string }>}
 */
export async function getClipTranscript(jobId, clipIndex, options = {}) {
  return apiJson(`/api/clip/${encodeURIComponent(jobId)}/${encodeURIComponent(clipIndex)}/transcript`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Fetches the clip's editable EDL recipe and word timeline.
 *
 * @param {string} jobId - Job identifier.
 * @param {number} clipIndex - Clip index.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ segments: Array<{ start: number, end: number }>, transcript: any, source_available: boolean }>}
 */
export async function getClipEdl(jobId, clipIndex, options = {}) {
  return apiJson(`/api/clip/${encodeURIComponent(jobId)}/${encodeURIComponent(clipIndex)}/edl`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Fetches detected visual scene cuts with candidate source frames for reframing.
 *
 * @param {string} jobId - Job identifier.
 * @param {number} clipIndex - Clip index.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ scenes: Array<{ scene_index: number, start: number, end: number, preview_frame_url?: string }> }>}
 */
export async function getClipScenes(jobId, clipIndex, options = {}) {
  return apiJson(`/api/clip/${encodeURIComponent(jobId)}/${encodeURIComponent(clipIndex)}/scenes`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Generates an automated AI visual effects configuration for Remotion rendering.
 *
 * @param {Object} payload - Effects generation parameters.
 * @param {string} payload.job_id - Job identifier.
 * @param {number} payload.clip_index - Clip index.
 * @param {string} [payload.input_filename] - Specific input video filename.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ effects: any[], [key: string]: any }>}
 */
export async function generateEffects(payload, options = {}) {
  return apiJson('/api/effects/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Burns or updates a hook headline banner on a clip.
 *
 * @param {Object} payload - Hook configuration.
 * @param {string} payload.job_id - Job identifier.
 * @param {number} payload.clip_index - Clip index.
 * @param {string} [payload.text] - Hook headline text.
 * @param {string} [payload.style="classic"] - Hook style preset.
 * @param {number} [payload.duration_seconds] - Visibility duration in seconds.
 * @param {boolean} [payload.remove=false] - When true, strips the burned hook.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ success: boolean, video_url: string }>}
 */
export async function addHook(payload, options = {}) {
  return apiJson('/api/hook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Fetches the list of supported languages for AI dubbing and translation.
 *
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ languages: Array<{ code: string, name: string }> }>}
 */
export async function getLanguages(options = {}) {
  return apiJson('/api/translate/languages', {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Translates and dubs a video clip into a target language using voice cloning.
 *
 * @param {Object} payload - Translation request parameters.
 * @param {string} payload.job_id - Job identifier.
 * @param {number} payload.clip_index - Clip index.
 * @param {string} payload.target_language - Target language code (e.g. 'es', 'id', 'de').
 * @param {string} [payload.source_language] - Optional source language code.
 * @param {string} [payload.elevenlabs_key] - Optional ElevenLabs API key.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ success: boolean, video_url: string, target_language: string }>}
 */
export async function translateClip(payload, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (payload.elevenlabs_key) {
    headers['X-ElevenLabs-Key'] = payload.elevenlabs_key;
  }

  return apiJson('/api/translate', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Generates an AI social media caption with relevant tags for a clip.
 *
 * @param {Object} payload - Caption generation prompt and metadata.
 * @param {string} [payload.clip_title] - Title or summary of the clip.
 * @param {string} [payload.transcript] - Clip spoken transcript text.
 * @param {string} [payload.platform] - Target social network (tiktok, instagram, youtube).
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ caption: string, hashtags?: string[] }>}
 */
export async function generateCaption(payload, options = {}) {
  return apiJson('/api/caption/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

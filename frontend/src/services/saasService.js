import { apiFetch, apiJson } from '../lib/api';

/**
 * Service for SaaS UGC Short generation, website analysis, AI actor management, and TTS voice selection.
 */

/**
 * Analyzes a SaaS product landing page or description to extract product value proposition, features, and hooks.
 *
 * @param {Object} payload - Analysis parameters.
 * @param {string} [payload.url] - SaaS website URL.
 * @param {string} [payload.description] - Product description.
 * @param {string} [payload.gemini_key] - Optional custom Gemini API key.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ product_name: string, tagline: string, scripts: any[], [key: string]: any }>}
 */
export async function analyzeSaasVideo(payload, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (payload.gemini_key) {
    headers['X-Gemini-Key'] = payload.gemini_key;
  }

  return apiJson('/api/saasshorts/analyze', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Uploads a custom UGC avatar/actor portrait image.
 *
 * @param {FormData} formData - Multipart form containing the actor image file.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ url: string, [key: string]: any }>}
 */
export async function uploadActor(formData, options = {}) {
  const res = await apiFetch('/api/saasshorts/actor-upload', {
    method: 'POST',
    headers: options.headers,
    body: formData,
    signal: options.signal,
  });
  return res.json();
}

/**
 * Generates synthetic AI actor candidate options or fetches pre-rendered gallery actors.
 *
 * @param {Object} [payload={}] - Actor generation parameters or filter.
 * @param {string} [payload.actor_description] - Visual description of the desired avatar.
 * @param {number} [payload.num_options=3] - Number of candidate portraits to generate.
 * @param {string} [payload.fal_key] - Optional Fal.ai API key.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ images: string[] }>}
 */
export async function getActorOptions(payload = {}, options = {}) {
  if (payload && payload.actor_description) {
    const headers = { 'Content-Type': 'application/json', ...options.headers };
    if (payload.fal_key) headers['X-Fal-Key'] = payload.fal_key;

    return apiJson('/api/saasshorts/actor-options', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        actor_description: payload.actor_description,
        num_options: payload.num_options || 3,
      }),
      signal: options.signal,
    });
  }

  return apiJson('/api/saasshorts/actor-gallery', {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Starts automated SaaS Short generation (script, ElevenLabs voiceover, actor sync, and B-roll composition).
 *
 * @param {Object} payload - Generation parameters.
 * @param {Object} payload.script - Structured script object with scene breakdown and narration.
 * @param {string} payload.voice_id - ElevenLabs voice identifier.
 * @param {string} [payload.selected_actor_url] - Selected avatar portrait image URL.
 * @param {string} [payload.actor_description] - Text description of the avatar.
 * @param {string} [payload.video_mode='ugc'] - Video presentation mode.
 * @param {boolean} [payload.share_to_gallery=false] - Whether to publish to public UGC gallery.
 * @param {string} [payload.fal_key] - Optional Fal.ai key.
 * @param {string} [payload.elevenlabs_key] - Optional ElevenLabs key.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ job_id: string, status: string }>}
 */
export async function generateSaasShort(payload, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (payload.fal_key) headers['X-Fal-Key'] = payload.fal_key;
  if (payload.elevenlabs_key) headers['X-ElevenLabs-Key'] = payload.elevenlabs_key;

  return apiJson('/api/saasshorts/generate', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Polls the generation status and live logs for a SaaS video job.
 *
 * @param {string} jobId - SaaS generation job identifier.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ status: 'processing'|'completed'|'failed', logs: string[], result?: { video_url: string } }>}
 */
export async function getSaasStatus(jobId, options = {}) {
  return apiJson(`/api/saasshorts/status/${encodeURIComponent(jobId)}`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Fetches available text-to-speech voices for narration.
 *
 * @param {Object} [options={}] - Request options.
 * @param {string} [options.elevenlabs_key] - Optional ElevenLabs API key.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ voices: Array<{ voice_id: string, name: string, preview_url?: string }> }>}
 */
export async function getSaasVoices(options = {}) {
  const headers = { ...options.headers };
  if (options.elevenlabs_key) {
    headers['X-ElevenLabs-Key'] = options.elevenlabs_key;
  }

  return apiJson('/api/saasshorts/voices', {
    signal: options.signal,
    headers,
  });
}

import { apiFetch, apiJson } from '../lib/api';

/**
 * Service for managing video processing jobs, uploads, tracking telemetry, and downloads.
 */

/**
 * Reserves an upload slot and optionally uploads the video file.
 *
 * @param {File|Blob|null} [file=null] - Optional file to immediately upload via PUT.
 * @param {Object} [options={}] - Additional options.
 * @param {string} [options.filename] - Original file name for slot reservation.
 * @param {HeadersInit} [options.headers] - Custom request headers.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ upload_id: string, upload_url: string, method: string, max_mb: number, expires_in: number }>}
 */
export async function createUpload(file = null, options = {}) {
  const filename = file?.name || options.filename || 'video.mp4';
  const slotData = await apiJson('/api/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify({ filename }),
    signal: options.signal,
  });

  if (file && slotData?.upload_url) {
    await apiFetch(slotData.upload_url, {
      method: 'PUT',
      headers: options.headers,
      body: file,
      signal: options.signal,
    });
  }

  return slotData;
}

/**
 * Initiates video processing pipeline.
 *
 * @param {FormData|Object} payload - Process configuration or multipart form.
 * @param {Object} [options={}] - Request options.
 * @param {HeadersInit} [options.headers] - Additional request headers.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ job_id: string, status: string, [key: string]: any }>}
 */
export async function startProcess(payload, options = {}) {
  const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;

  if (isFormData) {
    const res = await apiFetch('/api/process', {
      method: 'POST',
      headers: options.headers,
      body: payload,
      signal: options.signal,
    });
    return res.json();
  }

  return apiJson('/api/process', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Fetches the current execution status and logs for a job.
 *
 * @param {string} jobId - Unique job identifier.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ status: string, logs: string[], result?: { clips: any[] } }>}
 */
export async function getJobStatus(jobId, options = {}) {
  return apiJson(`/api/status/${encodeURIComponent(jobId)}`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Fetches face and active-speaker tracking telemetry for a given job and playback timestamp.
 *
 * @param {string} jobId - Unique job identifier.
 * @param {Object} [options={}] - Options including optional time.
 * @param {number} [options.time] - Video timestamp in seconds.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ tracking?: { faces?: any[], active_speaker?: any }, [key: string]: any }>}
 */
export async function getTrackingStatus(jobId, options = {}) {
  const query = typeof options.time === 'number'
    ? `?time=${encodeURIComponent(options.time.toFixed(3))}`
    : '';

  return apiJson(`/api/status/${encodeURIComponent(jobId)}/tracking/frame${query}`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Cancels a running job and terminates its worker process.
 *
 * @param {string} jobId - Unique job identifier.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ status: string, job_id: string }>}
 */
export async function cancelJob(jobId, options = {}) {
  return apiJson(`/api/job/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Retrieves a temporary signed URL for streaming the original source video.
 *
 * @param {string} jobId - Unique job identifier.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ url: string }>}
 */
export async function getSourceUrl(jobId, options = {}) {
  return apiJson(`/api/source-url/${encodeURIComponent(jobId)}`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Downloads all finished clips for a job bundled into a single ZIP archive.
 *
 * @param {string} jobId - Unique job identifier.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<Response>} Raw response stream containing the ZIP file.
 */
export async function downloadAllClips(jobId, options = {}) {
  return apiFetch(`/api/jobs/${encodeURIComponent(jobId)}/download-all`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Re-runs an existing job starting from a specific pipeline phase with optional setting overrides.
 *
 * @param {string} jobId - Unique job identifier.
 * @param {Object} payload - Rerun configuration including `from_phase` and phase overrides.
 * @param {Object} [options={}] - Request options.
 * @param {HeadersInit} [options.headers] - Custom request headers.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ job_id: string, status: string, [key: string]: any }>}
 */
export async function rerunJobPhase(jobId, payload, options = {}) {
  return apiJson(`/api/jobs/${encodeURIComponent(jobId)}/rerun`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

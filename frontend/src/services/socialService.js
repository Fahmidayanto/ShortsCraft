import { apiFetch, apiJson } from '../lib/api';

/**
 * Service for social multi-platform publishing, scheduling, and engagement analytics.
 */

/**
 * Publishes or schedules video clips across connected social media accounts.
 *
 * @param {FormData|Object} payload - Publishing payload containing video file/URL, caption, and accounts.
 * @param {Object} [options={}] - Request options.
 * @param {HeadersInit} [options.headers] - Additional request headers.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ success: boolean, results?: any[], [key: string]: any }>}
 */
export async function postToSocials(payload, options = {}) {
  const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;

  if (isFormData) {
    const res = await apiFetch('/api/social/post', {
      method: 'POST',
      headers: options.headers,
      body: payload,
      signal: options.signal,
    });
    return res.json();
  }

  return apiJson('/api/social/post', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

/**
 * Fetches pending scheduled posts for a social profile.
 *
 * @param {string} [profileId] - Optional social profile identifier.
 * @param {Object} [options={}] - Request options.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ profile_username: string, scheduled_posts: Array<{ job_id: string, scheduled_date: string, [key: string]: any }> }>}
 */
export async function getScheduledPosts(profileId, options = {}) {
  const query = profileId ? `?user=${encodeURIComponent(profileId)}` : '';
  return apiJson(`/api/social/scheduled${query}`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Cancels a scheduled social post before publication.
 *
 * @param {string} postId - Scheduled post or job ID.
 * @param {Object} [options={}] - Request options.
 * @param {string} [options.profileId] - Optional profile username ownership check.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ success: boolean, job_id: string }>}
 */
export async function cancelScheduledPost(postId, options = {}) {
  const query = options.profileId ? `?user=${encodeURIComponent(options.profileId)}` : '';
  return apiJson(`/api/social/scheduled/${encodeURIComponent(postId)}${query}`, {
    method: 'DELETE',
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Fetches aggregated profile analytics (followers, views, engagement) across platforms.
 *
 * @param {string} [profileId] - Profile identifier.
 * @param {Object} [options={}] - Query options.
 * @param {string} [options.platforms="tiktok,instagram,youtube"] - Comma-separated platform filter.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<Record<string, any>>}
 */
export async function getSocialAnalytics(profileId, options = {}) {
  const params = new URLSearchParams();
  if (profileId) params.set('user', profileId);
  if (options.platforms) params.set('platforms', options.platforms);

  const query = params.toString() ? `?${params.toString()}` : '';
  return apiJson(`/api/social/analytics${query}`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Fetches detailed per-post performance metrics.
 *
 * @param {string|Object} [postIdOrOptions] - Specific post ID or query parameters object.
 * @param {Object} [options={}] - Additional request options when first param is string.
 * @returns {Promise<{ posts?: any[], [key: string]: any }>}
 */
export async function getPostAnalytics(postIdOrOptions, options = {}) {
  const params = new URLSearchParams();

  if (typeof postIdOrOptions === 'string') {
    params.set('post_id', postIdOrOptions);
    if (options.profileId) params.set('user', options.profileId);
    if (options.platform) params.set('platform', options.platform);
  } else if (postIdOrOptions && typeof postIdOrOptions === 'object') {
    Object.entries(postIdOrOptions).forEach(([k, v]) => {
      if (v !== undefined && v !== null) params.set(k, String(v));
    });
  }

  const query = params.toString() ? `?${params.toString()}` : '';
  return apiJson(`/api/social/analytics/posts${query}`, {
    signal: options.signal,
    headers: options.headers,
  });
}

/**
 * Fetches total impressions and views over a specific time window.
 *
 * @param {string} [profileId] - Profile identifier.
 * @param {Object} [options={}] - Filter options.
 * @param {'last_day'|'last_week'|'last_month'|'last_3months'|'last_year'} [options.period='last_month'] - Time period preset.
 * @param {boolean} [options.breakdown=true] - Include per-platform breakdown.
 * @param {string} [options.platform] - Filter by specific platform.
 * @param {AbortSignal} [options.signal] - Abort signal.
 * @returns {Promise<{ total_impressions: number, breakdown?: Record<string, number> }>}
 */
export async function getTotalImpressions(profileId, options = {}) {
  const params = new URLSearchParams();
  if (profileId) params.set('user', profileId);
  if (options.period) params.set('period', options.period);
  if (options.breakdown !== undefined) params.set('breakdown', String(options.breakdown));
  if (options.platform) params.set('platform', options.platform);

  const query = params.toString() ? `?${params.toString()}` : '';
  return apiJson(`/api/social/analytics/impressions${query}`, {
    signal: options.signal,
    headers: options.headers,
  });
}

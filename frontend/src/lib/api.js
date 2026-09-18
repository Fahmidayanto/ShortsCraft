// Centralized API client for cloud mode.
// Adds the Authorization: Bearer header from the stored session token, and turns
// a 402 (quota exceeded) into a typed QuotaError the UI can catch to prompt a top-up.
import { getApiUrl } from '../config';

export const AUTH_TOKEN_KEY = 'shortscraft_auth';

export const getToken = () => localStorage.getItem(AUTH_TOKEN_KEY) || '';
export const setToken = (t) => localStorage.setItem(AUTH_TOKEN_KEY, t);
export const clearToken = () => localStorage.removeItem(AUTH_TOKEN_KEY);

export class QuotaError extends Error {
  constructor(detail) {
    super('quota_exceeded');
    this.name = 'QuotaError';
    this.minutesRequired = detail?.minutes_required;
    this.minutesRemaining = detail?.minutes_remaining;
  }
}

// Sanitize header string to ensure strict ByteString / ISO-8859-1 compliance (0x00 - 0xFF)
export function sanitizeHeaderString(val) {
  if (val == null) return '';
  return String(val).replace(/[^\x00-\xFF]/g, '').trim();
}

export function buildSafeHeaders(rawHeaders = {}) {
  const safe = new Headers();
  if (!rawHeaders) return safe;

  const entries = rawHeaders instanceof Headers
    ? Array.from(rawHeaders.entries())
    : Array.isArray(rawHeaders)
      ? rawHeaders
      : Object.entries(rawHeaders);

  for (const [key, val] of entries) {
    if (key && val != null) {
      const cleanKey = String(key).replace(/[^\x21-\x7E]/g, '');
      const cleanVal = sanitizeHeaderString(val);
      if (cleanKey && cleanVal) {
        safe.set(cleanKey, cleanVal);
      }
    }
  }
  return safe;
}

// Drop-in fetch wrapper. Always attaches the bearer token when present.
export async function apiFetch(path, options = {}) {
  const headers = buildSafeHeaders(options.headers || {});
  const token = sanitizeHeaderString(getToken());
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(getApiUrl(path), { credentials: 'include', ...options, headers });

  if (res.status === 402) {
    let detail = {};
    try {
      const body = await res.clone().json();
      detail = body.detail || body;
    } catch (_) { /* ignore */ }
    throw new QuotaError(detail);
  }
  return res;
}

// A failed request, carrying the server's own explanation. Callers that show an
// alert should prefer `detail` — the generic "something went wrong" strings hid
// real, actionable messages (e.g. a declined card blocking checkout).
export class ApiError extends Error {
  constructor(status, detail, raw) {
    super(`${status}: ${raw}`);   // message kept verbatim for existing callers
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

// Convenience JSON helper.
export async function apiJson(path, options = {}) {
  const res = await apiFetch(path, options);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let detail = '';
    try {
      const parsed = JSON.parse(text);
      const d = parsed.detail !== undefined ? parsed.detail : (parsed.message || parsed.error);
      if (typeof d === 'string') {
        detail = d;
      } else if (Array.isArray(d)) {
        detail = d.map((item) => (item?.msg || item?.message || (typeof item === 'string' ? item : JSON.stringify(item)))).join('. ');
      } else if (d && typeof d === 'object') {
        detail = d.msg || d.message || JSON.stringify(d);
      }
    } catch (_) { /* not JSON — leave detail empty and fall back to the caller's copy */ }
    throw new ApiError(res.status, detail, text);
  }
  return res.json();
}

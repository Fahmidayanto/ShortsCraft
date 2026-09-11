/**
 * User Store Service for ShortsCraft.
 * 
 * Persists user preferences, BYOK API keys, and job state to the cloud database
 * (Neon PostgreSQL) via backend API endpoints, eliminating browser localStorage.
 */
import { apiJson, apiFetch } from './api';

/**
 * Fetch UI preferences from Neon DB.
 */
export async function loadUserPreferences() {
  try {
    return await apiJson('/api/user/preferences');
  } catch (err) {
    console.warn('[userStore] Failed to load preferences from DB:', err);
    return null;
  }
}

/**
 * Update UI preferences in Neon DB (UPSERT).
 */
export async function saveUserPreferences(patch) {
  try {
    return await apiJson('/api/user/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  } catch (err) {
    console.warn('[userStore] Failed to save preferences to DB:', err);
    return null;
  }
}

/**
 * Fetch all configured BYOK keys for the current user.
 */
export async function loadUserKeys() {
  try {
    const data = await apiJson('/api/user/keys');
    return data?.keys || [];
  } catch (err) {
    console.warn('[userStore] Failed to load BYOK keys from DB:', err);
    return [];
  }
}

/**
 * Save / update a BYOK key in Neon DB (encrypted server-side with Fernet).
 */
export async function saveUserKey(provider, apiKey, baseUrl = '', modelName = '', extraConfig = {}) {
  try {
    return await apiJson('/api/user/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider,
        api_key: apiKey,
        base_url: baseUrl || null,
        model_name: modelName || null,
        extra_config: extraConfig || {},
      }),
    });
  } catch (err) {
    console.error('[userStore] Failed to save key to DB:', err);
    throw err;
  }
}

/**
 * Delete a BYOK key from Neon DB.
 */
export async function deleteUserKey(provider) {
  try {
    return await apiJson(`/api/user/keys/${encodeURIComponent(provider)}`, {
      method: 'DELETE',
    });
  } catch (err) {
    console.warn('[userStore] Failed to delete key from DB:', err);
    return null;
  }
}

/**
 * Fetch recent jobs and clips for the user from Neon DB.
 */
export async function loadUserJobs(limit = 30) {
  try {
    const data = await apiJson(`/api/user/jobs?limit=${limit}`);
    return data?.jobs || [];
  } catch (err) {
    console.warn('[userStore] Failed to load jobs from DB:', err);
    return [];
  }
}


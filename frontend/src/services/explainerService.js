import { apiJson } from '../lib/api';

export async function getExplainerHealth(options = {}) {
  return apiJson('/api/explainer/health', { signal: options.signal });
}

export async function getExplainerStyles(params = {}, options = {}) {
  const query = new URLSearchParams();
  if (params.category) query.set('category', params.category);
  if (params.q) query.set('q', params.q);
  if (params.engine) query.set('engine', params.engine);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return apiJson(`/api/explainer/styles${suffix}`, { signal: options.signal });
}

export async function generateExplainerScript(payload, options = {}) {
  return apiJson('/api/explainer/script', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

export async function startExplainerJob(payload, options = {}) {
  return apiJson('/api/explainer/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
}

export async function getExplainerStatus(jobId, options = {}) {
  return apiJson(`/api/explainer/status/${encodeURIComponent(jobId)}`, { signal: options.signal });
}

export async function cancelExplainerJob(jobId, options = {}) {
  return apiJson(`/api/explainer/cancel/${encodeURIComponent(jobId)}`, {
    method: 'POST',
    signal: options.signal,
  });
}

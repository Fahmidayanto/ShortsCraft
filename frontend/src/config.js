// Configuration for API endpoints
// Supports:
// 1. window.__VITE_API_URL__ (runtime injection)
// 2. localStorage 'VITE_API_URL' (dynamic configuration without rebuild)
// 3. import.meta.env.VITE_API_URL (build-time variable)
// 4. '' (empty relative path for local dev proxy)

export const getApiBaseUrl = () => {
  if (typeof window !== 'undefined') {
    try {
      const runtime = window.__VITE_API_URL__ || localStorage.getItem('VITE_API_URL');
      if (runtime && typeof runtime === 'string') {
        return runtime.trim().replace(/\/+$/, '');
      }
    } catch (_) {}
  }
  const envUrl = import.meta.env.VITE_API_URL;
  return envUrl ? String(envUrl).trim().replace(/\/+$/, '') : '';
};

export const API_BASE_URL = getApiBaseUrl();

export const getApiUrl = (path) => {
  if (!path) return getApiBaseUrl();
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return `${base}${normalizedPath}`;
};

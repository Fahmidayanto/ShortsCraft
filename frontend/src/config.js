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

const encodePathSafely = (rawPath) => {
  const qIdx = rawPath.indexOf('?');
  const pathname = qIdx >= 0 ? rawPath.slice(0, qIdx) : rawPath;
  const query = qIdx >= 0 ? rawPath.slice(qIdx) : '';
  const encodedPathname = pathname
    .split('/')
    .map((seg) => {
      if (!seg) return seg;
      try {
        return encodeURIComponent(decodeURIComponent(seg));
      } catch (_) {
        return encodeURIComponent(seg);
      }
    })
    .join('/');
  return `${encodedPathname}${query}`;
};

export const getApiUrl = (path) => {
  if (!path) return getApiBaseUrl();
  if (path.startsWith('http://') || path.startsWith('https://')) {
    try {
      const idx = path.indexOf('/', path.indexOf('://') + 3);
      if (idx === -1) return path;
      return `${path.slice(0, idx)}${encodePathSafely(path.slice(idx))}`;
    } catch (_) {
      return path;
    }
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return `${base}${encodePathSafely(normalizedPath)}`;
};

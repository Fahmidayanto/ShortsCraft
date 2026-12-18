// Account + optional billing state. Password sessions use HttpOnly cookies;
// legacy magic-link and Google redirects retain their existing bearer flow.
// - Reads /api/config to discover the enabled account methods.
// - Handles the magic-link and Google OAuth redirect hashes.
// - Exposes the current user, plan and minute balance to the app.
import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { getApiUrl } from '../config';
import { apiFetch, apiJson, setToken, clearToken } from '../lib/api';
import { track, identify, reset as resetAnalytics } from '../lib/analytics';
import { report as reportAttribution } from '../lib/attribution';

const AuthContext = createContext(null);
// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [config, setConfig] = useState({ billingEnabled: false, googleAuthEnabled: false });
  const [me, setMe] = useState(null);           // /api/me payload, or null when signed out
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const processingHash = useRef(false);

  const refreshMe = useCallback(async () => {
    try {
      const data = await apiJson('/api/me');
      setMe(data);
      // Same profileId (user uuid) the server-side events use.
      identify(data?.user, { plan: data?.plan || 'free' });
      return data;
    } catch (e) {
      // Stale/invalid token: drop it and fall back to anonymous BYOK.
      if (e.status === 401) { clearToken(); setMe(null); return null; }
      throw new Error('Could not reach your account. Please try again.');
    }
  }, []);

  // Handle auth redirect hashes: #/auth/verify?ml=... and #/auth/callback?token=...
  const handleAuthHash = useCallback(async () => {
    const hash = window.location.hash || '';
    const match = hash.match(/^#\/auth\/(verify|callback)\??(.*)$/);
    if (!match) return false;
    if (processingHash.current) return true;
    processingHash.current = true;
    const [, kind, query] = match;
    const params = new URLSearchParams(query);

    setSigningIn(true);
    setAuthError('');
    let destination = '#app';
    try {
      if (kind === 'callback') {
        const token = params.get('token');
        if (!token) throw new Error('Missing sign-in token');
        if (token) {
          setToken(token);
          // Scrub the token from the URL immediately (replaceState, no new
          // history entry) so the bearer token isn't left reachable via Back.
          try {
            window.history.replaceState(null, document.title,
              window.location.pathname + window.location.search);
          } catch (_) { /* ignore */ }
        }
      } else if (kind === 'verify') {
        const ml = params.get('ml');
        if (!ml) throw new Error('Missing sign-in token');
        if (ml) {
          const data = await apiJson('/api/auth/magic-link/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: ml }),
          });
          if (data.token) setToken(data.token);
        }
      }
      const signedInMe = await refreshMe();
      if (!signedInMe?.user) throw new Error('Invalid session');
      // This handler only runs on the auth redirect, so a resolved user here is
      // a fresh sign-in / sign-up — the top of the conversion funnel.
      if (signedInMe?.user) {
        track('Signup', { props: { method: kind === 'verify' ? 'magic_link' : 'google' } });
        // Server-side twin of the Signup event: the one place we learn which
        // channel produced an account. Awaited but never allowed to throw.
        await reportAttribution(apiJson);
      }
      // Everyone lands in the app. First-time (unpaid) sign-in gets the Clip
      // Generator tutorial, not a pricing dump — they need one successful job
      // before the rest of the tools unlock. os_welcomed keeps this once-only
      // even if they skip the tutorial.
      const paid = ['starter', 'creator', 'pro'].includes(signedInMe?.plan);
      let welcomed = false;
      try { welcomed = localStorage.getItem('os_welcomed') === '1'; } catch (_) { /* ignore */ }
      if (signedInMe?.user && !paid && !welcomed) {
        try {
          localStorage.setItem('os_show_clip_tutorial', '1');
          localStorage.setItem('os_welcomed', '1');
        } catch (_) { /* ignore */ }
      }
    } catch (e) {
      setAuthError('This sign-in link is invalid or expired. Please sign in again.');
      destination = '#/sign-in';
    } finally {
      processingHash.current = false;
      setSigningIn(false);
      // Clear the sensitive hash, land wherever we resolved above.
      window.location.hash = destination;
    }
    return true;
  }, [refreshMe]);

  useEffect(() => {
    (async () => {
      try {
        const cfg = await (await fetch(getApiUrl('/api/config'))).json();
        setConfig(cfg);
        if (cfg.authEnabled || cfg.billingEnabled) {
          const handled = await handleAuthHash();
          if (!handled) await refreshMe();
        } else if (window.location.hash.startsWith('#/auth/')) {
          setAuthError('Sign-in is temporarily unavailable. Please try again shortly.');
          window.location.hash = '#/sign-in';
        }
      } catch (_) { /* config fetch failed — stay in BYOK */ }
      setLoading(false);
    })();
  }, [handleAuthHash, refreshMe]);

  useEffect(() => {
    if (!config.authEnabled && !config.billingEnabled) return;
    const listener = () => { void handleAuthHash(); };
    window.addEventListener('hashchange', listener);
    return () => window.removeEventListener('hashchange', listener);
  }, [config.authEnabled, config.billingEnabled, handleAuthHash]);

  const requestMagicLink = useCallback(async (email) => {
    const res = await apiFetch('/api/auth/magic-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    if (res.status === 429) throw new Error('Too many attempts. Try again in a few minutes.');
    if (!res.ok) throw new Error('Could not send your link. Check your email address and try again.');
    return true;
  }, []);

  const loginWithGoogle = useCallback(() => {
    window.location.href = getApiUrl('/api/auth/google');
  }, []);

  const passwordAuth = useCallback(async (action, payload) => {
    try {
      const res = await apiJson(`/api/auth/${action}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, ...(action === 'sign-up' ? { terms_accepted: true } : {}) }),
      });
      if (res?.token) {
        setToken(res.token);
      }
      setAuthError('');
      const account = await refreshMe();
      if (!account?.user) throw new Error('Your session could not be started. Please sign in again.');
      return account;
    } catch (error) {
      throw new Error(error.detail || error.message || 'Could not connect to your account. Please try again.');
    }
  }, [refreshMe]);

  const logout = useCallback(async () => {
    try {
      if (config.passwordAuthEnabled) await apiJson('/api/auth/logout', { method: 'POST' });
    } catch (_) { /* ignore network error on logout */ }
    clearToken();
    setMe(null);
    resetAnalytics();
    window.location.hash = '#/sign-in';
  }, [config.passwordAuthEnabled]);

  const value = {
    billingEnabled: config.billingEnabled,
    authEnabled: config.authEnabled || config.billingEnabled,
    passwordAuthEnabled: !!config.passwordAuthEnabled,
    magicLinkEnabled: config.magicLinkEnabled ?? config.billingEnabled,
    localLlm: config.localLlm || null,
    serverLlmConfigured: !!config.serverLlmConfigured,
    googleAuthEnabled: config.googleAuthEnabled,
    jobRetentionSeconds: config.jobRetentionSeconds || null,
    loading,
    signingIn,
    authError,
    user: me?.user || null,
    me,
    plan: me?.plan || null,
    entitled: !!me?.entitled,
    minutes: me?.minutes || null,
    isSignedIn: !!me?.user,
    // Managed = signed-in AND entitled (active plan or top-up credit).
    isManaged: !!(config.billingEnabled && me?.entitled),
    refreshMe,
    requestMagicLink,
    signIn: (payload) => passwordAuth('sign-in', payload),
    signUp: (payload) => passwordAuth('sign-up', payload),
    loginWithGoogle,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

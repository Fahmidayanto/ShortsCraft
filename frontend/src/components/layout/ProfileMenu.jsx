import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, CreditCard, LogIn, LogOut, Settings, Sparkles } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import './TopbarUtility.css';

export default function ProfileMenu({
  onNavigateTab,
  onSignIn,
  authEnabled = false,
  isOpen: controlledOpen,
  onOpenChange,
}) {
  const { user, isManaged, billingEnabled, logout } = useAuth();
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setIsOpen = useCallback((value) => {
    const next = typeof value === 'function' ? value(isOpen) : value;
    if (onOpenChange) onOpenChange(next);
    else setInternalOpen(next);
  }, [isOpen, onOpenChange]);

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const menuRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      setIsOpen(false);
      if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
        triggerRef.current.focus();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, setIsOpen]);

  const localName = (() => {
    try {
      return localStorage.getItem('os_user_name') || 'Creator';
    } catch {
      return 'Creator';
    }
  })();
  const displayName = user ? (user.name || (user.email ? user.email.split('@')[0] : 'Creator')) : localName;
  const subtitle = user ? (user.email || 'Signed in') : 'Local Workspace';
  const initial = String(user?.name || user?.email || localName || 'C').trim().charAt(0).toUpperCase() || 'C';

  const navigate = (tab) => {
    setIsOpen(false);
    if (onNavigateTab) onNavigateTab(tab);
  };

  const handleSignOut = async () => {
    if (!logout || busy) return;
    setBusy(true);
    setError('');
    try {
      await logout();
      setIsOpen(false);
    } catch (_) {
      setError('Could not sign out. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        ref={triggerRef}
        onClick={() => setIsOpen((prev) => !prev)}
        className={`topbar-trigger topbar-account-trigger${isOpen ? ' is-open' : ''}`}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-controls="account-panel"
        aria-label="Account menu"
        title={displayName}
      >
        <span className="topbar-trigger-avatar" aria-hidden="true">{initial}</span>
        <span className="topbar-trigger-name">{displayName}</span>
        <ChevronDown
          size={13}
          aria-hidden="true"
          style={{ transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform var(--topbar-transition)' }}
        />
      </button>

      {isOpen && (
        <div
          id="account-panel"
          role="menu"
          aria-label="Account menu"
          className="topbar-popover is-account"
        >
          <div className="topbar-account-head">
            <span className="topbar-avatar" aria-hidden="true">{initial}</span>
            <div className="min-w-0">
              <div className="topbar-account-name" title={displayName}>{displayName}</div>
              <div className="topbar-account-sub" title={subtitle}>{subtitle}</div>
            </div>
          </div>

          {user ? (
            <>
              {billingEnabled && !isManaged && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOpen(false);
                    window.location.hash = '#/pricing';
                  }}
                  className="topbar-menu-item"
                >
                  <Sparkles size={16} aria-hidden="true" />
                  Upgrade plan
                </button>
              )}
              {billingEnabled && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOpen(false);
                    window.location.hash = '#/account';
                  }}
                  className="topbar-menu-item"
                >
                  <CreditCard size={16} aria-hidden="true" />
                  Account &amp; billing
                </button>
              )}
              {!billingEnabled && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => navigate('settings')}
                  className="topbar-menu-item"
                >
                  <Settings size={16} aria-hidden="true" />
                  Workspace settings
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => navigate('settings')}
                className="topbar-menu-item"
              >
                <Settings size={16} aria-hidden="true" />
                Workspace settings
              </button>
              {authEnabled && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOpen(false);
                    if (onSignIn) onSignIn();
                  }}
                  className="topbar-menu-item"
                >
                  <LogIn size={16} aria-hidden="true" />
                  Sign in
                </button>
              )}
            </>
          )}

          {user && logout && (
            <div className="topbar-menu-sep">
              <button
                type="button"
                role="menuitem"
                disabled={busy}
                onClick={handleSignOut}
                className="topbar-menu-item is-danger"
              >
                <LogOut size={16} aria-hidden="true" />
                {busy ? 'Signing out...' : 'Sign out'}
              </button>
            </div>
          )}

          {error && (
            <div className="topbar-error" role="alert">
              <span>{error}</span>
              <button type="button" className="topbar-error-btn" onClick={handleSignOut}>
                Retry
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

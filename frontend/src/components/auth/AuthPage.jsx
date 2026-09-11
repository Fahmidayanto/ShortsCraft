import { useState, useEffect, useRef } from 'react';
import { Eye, EyeOff, Loader2, AlertCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import './auth.css';

const FLOAT_ANIMS = ['flt-a', 'flt-b', 'flt-c', 'flt-d', 'flt-e', 'flt-f', 'flt-g', 'flt-h', 'flt-i', 'flt-j'];
const FLOAT_DUR = [4.8, 5.2, 4.5, 5.8, 5.0, 6.0, 4.7, 5.5, 5.3, 4.9];
const STRENGTH_COLORS = ['#ef4444', '#f59e0b', '#0284c7', '#10b981'];
const STRENGTH_LABELS = ['Weak', 'Fair', 'Good', 'Strong'];

export default function AuthPage({ initialMode = 'signin', onSuccess, embedded = false, initialError = '' }) {
  const { signIn, signUp, loginWithGoogle, loading, isSignedIn, authError } = useAuth();

  const [mode, setMode] = useState(initialMode === 'signup' ? 'signup' : 'signin');
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError || authError || '');

  const cardsRef = useRef([]);
  const videoRef = useRef(null);

  // Force DOM property muted for reliable background video autoplay
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.defaultMuted = true;
    video.muted = true;
    const playPromise = video.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        // Ignored if browser strictly blocks autoplay
      });
    }
  }, []);

  // Auto-redirect to workspace if already signed in
  useEffect(() => {
    if (isSignedIn && !embedded) {
      if (onSuccess) onSuccess();
      else window.location.hash = '#app';
    }
  }, [isSignedIn, embedded, onSuccess]);

  // Sync authError from context
  useEffect(() => {
    if (authError) setError(authError);
  }, [authError]);

  // Scatter Engine for Floating Cards
  useEffect(() => {
    const rand = (a, b) => a + Math.random() * (b - a);
    const hits = (a, b, gap = 22) => !(
      a.x + a.w + gap <= b.x ||
      b.x + b.w + gap <= a.x ||
      a.y + a.h + gap <= b.y ||
      b.y + b.h + gap <= a.y
    );

    const scatterCards = () => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      if (W <= 900) return;

      const cx = W / 2;
      const cy = H / 2;
      const CARD_W = 210;
      const EDGE = 80;
      const GAP = 22;

      // Safe zone around center auth card
      const AX1 = cx - 215;
      const AX2 = cx + 215;
      const AY1 = cy - 300;
      const AY2 = cy + 300;

      const LX1 = EDGE;
      const LX2 = AX1 - CARD_W - 10;
      const RX1 = AX2 + 10;
      const RX2 = W - EDGE - CARD_W;
      const leftOK = LX2 > LX1 + 20;
      const rightOK = RX2 > RX1 + 20;

      const placed = [];
      let lc = 0;
      let rc = 0;

      cardsRef.current.forEach((cardEl, idx) => {
        if (!cardEl) return;
        const cardH = Math.max(cardEl.offsetHeight || 120, 120);
        const yMin = EDGE;
        const yMax = H - EDGE - cardH;

        if (yMax <= yMin) {
          cardEl.style.display = 'none';
          return;
        }

        let x = 0;
        let y = 0;
        let ok = false;
        let tries = 0;

        while (!ok && tries < 250) {
          let zone;
          if (!leftOK && !rightOK) break;
          else if (!leftOK) zone = 'right';
          else if (!rightOK) zone = 'left';
          else zone = lc <= rc ? 'left' : 'right';

          x = zone === 'left' ? rand(LX1, LX2) : rand(RX1, RX2);

          const r = Math.random();
          if (r < 0.40) y = rand(yMin, Math.min(yMax, cy - 200));
          else if (r < 0.80) y = rand(Math.max(yMin, cy + 160), yMax);
          else y = rand(yMin, yMax);
          y = Math.max(yMin, Math.min(yMax, y));

          const rect = { x, y, w: CARD_W, h: cardH };

          if (hits(rect, { x: AX1, y: AY1, w: AX2 - AX1, h: AY2 - AY1 }, 20)) {
            tries++;
            continue;
          }
          if (placed.some(p => hits(rect, p, GAP))) {
            tries++;
            continue;
          }

          ok = true;
          placed.push(rect);
          if (zone === 'left') lc++;
          else rc++;
        }

        if (ok) {
          cardEl.style.display = '';
          cardEl.style.left = `${Math.round(x)}px`;
          cardEl.style.top = `${Math.round(y)}px`;

          const anim = FLOAT_ANIMS[idx % FLOAT_ANIMS.length];
          const dur = FLOAT_DUR[idx % FLOAT_DUR.length];
          const fd = rand(0.5, 2.0).toFixed(2);
          const ed = (idx * 0.09 + 0.05).toFixed(2);

          cardEl.style.animation = `authCardArrive .55s cubic-bezier(.34,1.56,.64,1) ${ed}s both, ${anim} ${dur}s ease-in-out ${fd}s infinite`;
          cardEl.style.opacity = '';
        } else {
          cardEl.style.display = 'none';
        }
      });
    };

    const timer = setTimeout(scatterCards, 60);

    const handleResize = () => {
      clearTimeout(window.__scatterResizeTimer);
      window.__scatterResizeTimer = setTimeout(scatterCards, 250);
    };

    window.addEventListener('resize', handleResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  // Subtle mouse parallax
  useEffect(() => {
    let rafId;
    const handleMouseMove = (e) => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const dx = (e.clientX / window.innerWidth - 0.5) * 8;
        const dy = (e.clientY / window.innerHeight - 0.5) * 5;
        cardsRef.current.forEach((cardEl, i) => {
          if (!cardEl) return;
          const d = 0.5 + (i % 3) * 0.25;
          cardEl.style.marginLeft = `${(dx * d).toFixed(1)}px`;
          cardEl.style.marginTop = `${(dy * d).toFixed(1)}px`;
        });
      });
    };
    window.addEventListener('mousemove', handleMouseMove);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', handleMouseMove);
    };
  }, []);

  // Card click pop animation
  const handleCardClick = (e) => {
    const el = e.currentTarget;
    const prevAnim = el.style.animation;
    el.style.animation = 'authClickPop .4s cubic-bezier(.34,1.56,.64,1) both';
    setTimeout(() => {
      el.style.animation = prevAnim;
    }, 420);
  };

  // Password strength calculation
  const getPasswordStrength = (val) => {
    let score = 0;
    if (val.length >= 8) score++;
    if (/[A-Z]/.test(val)) score++;
    if (/[0-9]/.test(val)) score++;
    if (/[^A-Za-z0-9]/.test(val)) score++;
    return score;
  };
  const pwStrength = getPasswordStrength(password);

  // Switch between Sign In and Sign Up tabs
  const switchMode = (newMode) => {
    setMode(newMode);
    setError('');
    setPassword('');
    if (!embedded) {
      window.history.replaceState(null, '', `#/${newMode === 'signup' ? 'sign-up' : 'sign-in'}`);
    }
  };

  // Form Submission
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError('');

    if (!email.trim() || !password) {
      setError('Please fill in all required fields.');
      return;
    }

    if (mode === 'signup' && !agreedTerms) {
      setError('Please agree to the Terms of Service & Privacy Policy.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'signup') {
        const fullName = `${firstName.trim()} ${lastName.trim()}`.trim() || email.split('@')[0];
        await signUp({
          email: email.trim(),
          password,
          name: fullName,
          remember,
        });
      } else {
        await signIn({
          email: email.trim(),
          password,
          remember,
        });
      }

      if (onSuccess) onSuccess();
      else window.location.hash = '#app';
    } catch (err) {
      setError(err?.detail || err?.message || 'Authentication failed. Please check your credentials.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nordic-auth-root">
      <div className="auth-blob auth-b1" />
      <div className="auth-blob auth-b2" />

      {/* ══ Video Background Canvas ══ */}
      <div className="auth-bg-canvas-wrap">
        <div className="auth-bg-layer-video">
          <video
            ref={videoRef}
            className="auth-bg-video-el"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            src="/explodedview_buatkan_animasi.mp4"
          />
          <div className="auth-bg-video-scrim" />
        </div>
      </div>

      {/* ══ Center Auth Card ══ */}
      <div className="auth-center-wrap">
        <div className="auth-card">
          {/* Mascot Robot */}
          <div className="auth-robot-wrap">
            <div className="auth-robot-ring" />
            <div className="auth-robot-ring2" />
            <div className="auth-robot-glow" />
            <svg className="auth-robot-svg" width="62" height="70" viewBox="0 0 62 70" fill="none">
              <line x1="31" y1="8" x2="31" y2="1" stroke="#7dd3fc" strokeWidth="2" strokeLinecap="round" />
              <circle cx="31" cy="1" r="2.5" fill="#0284c7">
                <animate attributeName="opacity" values="1;.3;1" dur="1.5s" repeatCount="indefinite" />
              </circle>
              <rect x="7" y="8" width="48" height="33" rx="11" fill="#e0f2fe" stroke="#0284c7" strokeWidth="1.5" />
              <g className="auth-robot-eye">
                <rect x="12" y="17" width="13" height="9" rx="4.5" fill="#0284c7" />
                <rect x="15.5" y="20" width="5" height="5" rx="2.5" fill="white" />
                <rect x="17" y="21.5" width="2.5" height="2.5" rx="1.25" fill="#020617" />
              </g>
              <g className="auth-robot-eye">
                <rect x="37" y="17" width="13" height="9" rx="4.5" fill="#0284c7" />
                <rect x="40.5" y="20" width="5" height="5" rx="2.5" fill="white" />
                <rect x="42" y="21.5" width="2.5" height="2.5" rx="1.25" fill="#020617" />
              </g>
              <rect x="19" y="30" width="24" height="3.5" rx="1.75" fill="rgba(2,132,199,.15)" />
              <rect x="21" y="31" width="7" height="2" rx="1" fill="#0284c7">
                <animate attributeName="width" values="7;15;7;10;7" dur="1.2s" repeatCount="indefinite" />
              </rect>
              <rect x="25" y="41" width="12" height="6" rx="3" fill="#bae6fd" />
              <rect x="3" y="47" width="56" height="21" rx="10" fill="#e0f2fe" stroke="#0284c7" strokeWidth="1.5" />
              <circle cx="19" cy="57" r="3.5" fill="#10b981">
                <animate attributeName="opacity" values="1;.2;1" dur="1.5s" repeatCount="indefinite" />
              </circle>
              <circle cx="31" cy="57" r="3.5" fill="#0284c7">
                <animate attributeName="opacity" values="1;.2;1" dur="2s" repeatCount="indefinite" begin=".4s" />
              </circle>
              <circle cx="43" cy="57" r="3.5" fill="#f59e0b">
                <animate attributeName="opacity" values="1;.2;1" dur="1.8s" repeatCount="indefinite" begin=".8s" />
              </circle>
              <rect x="-2" y="49" width="8" height="8" rx="4" fill="#bae6fd" stroke="#0284c7" strokeWidth="1" />
              <rect x="56" y="49" width="8" height="8" rx="4" fill="#bae6fd" stroke="#0284c7" strokeWidth="1" />
            </svg>
          </div>

          <div className="auth-title-brand">
            Open<span>Shorts</span>
          </div>
          <p className="auth-subtitle-text">
            {mode === 'signup' ? 'Create your creator workspace' : 'Sign in to your workspace'}
          </p>

          {/* Tab Switcher */}
          <div className="auth-tab-wrap">
            <button
              type="button"
              className={`auth-tab-btn ${mode === 'signin' ? 'is-active' : ''}`}
              onClick={() => switchMode('signin')}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`auth-tab-btn ${mode === 'signup' ? 'is-active' : ''}`}
              onClick={() => switchMode('signup')}
            >
              Sign Up
            </button>
          </div>

          {/* Google OAuth Button */}
          <button
            type="button"
            className="auth-google-btn"
            onClick={loginWithGoogle}
            disabled={busy || loading}
          >
            <svg width="15" height="15" viewBox="0 0 48 48" fill="none">
              <path d="M44.5 20H24v8.5h11.8C34.7 33.9 30.1 37 24 37c-7.2 0-13-5.8-13-13s5.8-13 13-13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 5 29.6 3 24 3 12.4 3 3 12.4 3 24s9.4 21 21 21c10.5 0 20-7.6 20-21 0-1.3-.2-2.7-.5-4z" fill="#FFC107" />
              <path d="M6.3 14.7l7 5.1C15.1 16.1 19.2 13 24 13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 5 29.6 3 24 3c-7.7 0-14.4 4.4-17.7 11.7z" fill="#FF3D00" />
              <path d="M24 45c5.5 0 10.5-1.8 14.3-4.9l-6.6-5.6C29.8 35.8 27 37 24 37c-6.1 0-10.7-3.1-11.8-7.5l-6.9 5.3C8.2 41 15.5 45 24 45z" fill="#4CAF50" />
              <path d="M44.5 20H24v8.5h11.8c-.6 2.8-2.3 5.1-4.8 6.5l6.6 5.6c3.9-3.6 6.4-8.9 6.4-15.6 0-1.3-.2-2.7-.5-4z" fill="#1976D2" />
            </svg>
            {mode === 'signup' ? 'Sign up with Google' : 'Continue with Google'}
          </button>

          <div className="auth-separator">or email</div>

          {/* Error Message */}
          {error && (
            <div className="auth-alert-error" role="alert">
              <AlertCircle size={14} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit}>
            {mode === 'signup' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div className="auth-input-group">
                  <label className="auth-input-label">First Name</label>
                  <input
                    type="text"
                    className="auth-text-input"
                    placeholder="Alex"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    autoComplete="given-name"
                  />
                </div>
                <div className="auth-input-group">
                  <label className="auth-input-label">Last Name</label>
                  <input
                    type="text"
                    className="auth-text-input"
                    placeholder="Doe"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    autoComplete="family-name"
                  />
                </div>
              </div>
            )}

            <div className="auth-input-group">
              <label className="auth-input-label">Email</label>
              <input
                type="email"
                className="auth-text-input"
                placeholder="creator@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </div>

            <div className="auth-input-group">
              <label className="auth-input-label">Password</label>
              <div className="auth-password-wrapper">
                <input
                  type={showPassword ? 'text' : 'password'}
                  className="auth-text-input"
                  placeholder={mode === 'signup' ? 'Min 8 characters' : '••••••••'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required
                />
                <button
                  type="button"
                  className="auth-pw-toggle-btn"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>

              {/* Password Strength Meter (Signup only) */}
              {mode === 'signup' && (
                <div style={{ marginTop: '5px' }}>
                  <div className="auth-strength-bars">
                    {[0, 1, 2, 3].map((idx) => (
                      <div
                        key={idx}
                        className="auth-strength-bar"
                        style={{
                          background: password && idx < pwStrength ? STRENGTH_COLORS[pwStrength - 1] : 'rgba(15,23,42,.08)'
                        }}
                      />
                    ))}
                  </div>
                  <div
                    className="auth-strength-text"
                    style={{ color: password ? STRENGTH_COLORS[pwStrength - 1] : '#64748b' }}
                  >
                    {password ? (STRENGTH_LABELS[pwStrength - 1] || 'Strong') : 'Enter a password'}
                  </div>
                </div>
              )}
            </div>

            {mode === 'signin' && (
              <a href="#/sign-in" className="auth-forgot-link" onClick={(e) => { e.preventDefault(); alert('Password reset: please contact administrator or check email.'); }}>
                Forgot password?
              </a>
            )}

            {mode === 'signup' && (
              <label className="auth-checkbox-wrap" style={{ marginTop: '8px' }}>
                <input
                  type="checkbox"
                  checked={agreedTerms}
                  onChange={(e) => setAgreedTerms(e.target.checked)}
                />
                <span>I agree to <a href="#legal">Terms</a> &amp; <a href="#legal">Privacy</a></span>
              </label>
            )}

            {mode === 'signin' && (
              <label className="auth-checkbox-wrap">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                <span>Remember this device</span>
              </label>
            )}

            <button
              type="submit"
              className="auth-primary-btn"
              disabled={busy || loading}
            >
              {busy ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Connecting...</span>
                </>
              ) : mode === 'signup' ? (
                'Create Free Account →'
              ) : (
                'Sign In to Workspace →'
              )}
            </button>
          </form>

          <p className="auth-footer-prompt">
            {mode === 'signup' ? (
              <>Have an account? <button type="button" className="auth-link-accent bg-transparent border-0 cursor-pointer" onClick={() => switchMode('signin')}>Sign in</button></>
            ) : (
              <>No account yet? <button type="button" className="auth-link-accent bg-transparent border-0 cursor-pointer" onClick={() => switchMode('signup')}>Sign up free</button></>
            )}
          </p>
        </div>
      </div>

      {/* ══ 10 Floating Feature Cards (Responsive Scatter) ══ */}
      <div className="fc dark" ref={(el) => (cardsRef.current[0] = el)} onClick={handleCardClick}>
        <div className="live"><span className="ld" />LIVE · 847 renders</div>
        <div className="logo-r">
          <div className="li">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
            </svg>
          </div>
          <span className="ln">Open<span>Shorts</span></span>
        </div>
        <div className="kpis">
          <div className="kpi"><span className="kn">40+</span><span className="kl">Clips/vid</span></div>
          <div className="kpi"><span className="kn">3.2s</span><span className="kl">Speed</span></div>
          <div className="kpi"><span className="kn">∞</span><span className="kl">Free</span></div>
        </div>
      </div>

      <div className="fc" ref={(el) => (cardsRef.current[1] = el)} onClick={handleCardClick}>
        <span className="fc-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polygon points="5 3 19 12 5 21 5 3"/>
          </svg>
        </span>
        <div className="fc-tag ft-b">AI EXTRACTION</div>
        <h4>Smart Clip Detection</h4>
        <p>AI finds peak moments & auto-reframes to 9:16.</p>
        <div className="prog">
          <div className="prog-row"><span>Accuracy</span><span>94%</span></div>
          <div className="prog-t"><div className="prog-f" style={{ width: '94%', background: '#0284c7' }} /></div>
        </div>
      </div>

      <div className="fc" ref={(el) => (cardsRef.current[2] = el)} onClick={handleCardClick}>
        <span className="fc-icon" style={{ fontWeight: 800, fontSize: '11px' }}>CC</span>
        <div className="fc-tag ft-g">CAPTIONS</div>
        <h4>Word-by-Word Subs</h4>
        <p>Kinetic captions auto-synced to speech.</p>
        <div className="prog">
          <div className="prog-row"><span>Sync rate</span><span>97%</span></div>
          <div className="prog-t"><div className="prog-f" style={{ width: '97%', background: '#10b981' }} /></div>
        </div>
      </div>

      <div className="fc" ref={(el) => (cardsRef.current[3] = el)} onClick={handleCardClick}>
        <div className="fc-tag ft-g">COMMUNITY</div>
        <h4>2,000+ Creators</h4>
        <div className="avs">
          <div className="av av-0">A</div>
          <div className="av av-1">B</div>
          <div className="av av-2">C</div>
          <div className="av av-3">D</div>
          <div className="av av-m">+2K</div>
        </div>
        <p>Active this month</p>
      </div>

      <div className="fc" ref={(el) => (cardsRef.current[4] = el)} onClick={handleCardClick}>
        <div className="fc-tag ft-b">WEEKLY</div>
        <h4>Clips Rendered</h4>
        <div className="chart">
          <div className="br" style={{ height: '32%', background: 'rgba(2,132,199,.2)' }} />
          <div className="br" style={{ height: '55%', background: 'rgba(2,132,199,.35)' }} />
          <div className="br" style={{ height: '70%', background: 'rgba(2,132,199,.5)' }} />
          <div className="br" style={{ height: '45%', background: 'rgba(2,132,199,.65)' }} />
          <div className="br" style={{ height: '85%', background: 'rgba(2,132,199,.8)' }} />
          <div className="br" style={{ height: '100%', background: '#0284c7' }} />
          <div className="br" style={{ height: '75%', background: 'rgba(2,132,199,.7)' }} />
        </div>
        <p style={{ fontSize: '9px', color: '#64748b', fontFamily: 'var(--font-mono)', marginTop: '4px' }}>Mon — Sun</p>
      </div>

      <div className="fc" ref={(el) => (cardsRef.current[5] = el)} onClick={handleCardClick}>
        <span className="fc-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>
          </svg>
        </span>
        <div className="fc-tag ft-p">FACE TRACKING</div>
        <h4>AI Reframing</h4>
        <p>MediaPipe + YOLO · 30fps precision.</p>
        <div className="prog">
          <div className="prog-row"><span>Accuracy</span><span>99%</span></div>
          <div className="prog-t"><div className="prog-f" style={{ width: '99%', background: '#8b5cf6' }} /></div>
        </div>
      </div>

      <div className="fc" ref={(el) => (cardsRef.current[6] = el)} onClick={handleCardClick}>
        <div className="fc-tag ft-g">USER LOVE</div>
        <div className="fc-num" style={{ color: '#10b981' }}>98%</div>
        <div className="fc-lbl">Satisfaction rate</div>
        <div className="bdgs">
          <span className="bdg bd-b">MIT</span>
          <span className="bdg bd-g">Self-host</span>
          <span className="bdg bd-a">No mark</span>
          <span className="bdg bd-p">Free CC</span>
        </div>
      </div>

      <div className="fc" ref={(el) => (cardsRef.current[7] = el)} onClick={handleCardClick}>
        <div className="fc-tag ft-b">THIS WEEK</div>
        <div className="fc-num" style={{ color: '#0284c7' }}>12.4K</div>
        <div className="fc-lbl">Videos processed</div>
        <div className="fc-delta">↑ 340% vs last week</div>
        <div className="prog" style={{ marginTop: '8px' }}>
          <div className="prog-row"><span>Capacity</span><span>62%</span></div>
          <div className="prog-t"><div className="prog-f" style={{ width: '62%', background: '#0284c7' }} /></div>
        </div>
      </div>

      <div className="fc" ref={(el) => (cardsRef.current[8] = el)} onClick={handleCardClick}>
        <span className="fc-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/>
            <path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/>
          </svg>
        </span>
        <div className="fc-tag ft-a">PUBLISH</div>
        <h4>Platform Reach</h4>
        <div className="pfs">
          <div className="pf"><span className="pf-n">TikTok</span><div className="pf-t"><div className="pf-f" style={{ width: '78%', background: '#222' }} /></div><span className="pf-p">78%</span></div>
          <div className="pf"><span className="pf-n">Reels</span><div className="pf-t"><div className="pf-f" style={{ width: '65%', background: '#d6249f' }} /></div><span className="pf-p">65%</span></div>
          <div className="pf"><span className="pf-n">Shorts</span><div className="pf-t"><div className="pf-f" style={{ width: '51%', background: '#f00' }} /></div><span className="pf-p">51%</span></div>
        </div>
      </div>

      <div className="fc" ref={(el) => (cardsRef.current[9] = el)} onClick={handleCardClick} style={{ paddingLeft: '20px' }}>
        <div className="qb" />
        <div className="stars" style={{ display: 'flex', gap: '3px' }}>
          {[1, 2, 3, 4, 5].map((s) => (
            <svg key={s} width="13" height="13" viewBox="0 0 24 24" fill="#f59e0b" stroke="none">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
            </svg>
          ))}
        </div>
        <p className="qt">"40 viral clips from a 2-hr podcast in under 10 min."</p>
        <div className="qa-nm">Alex M.</div>
        <div className="qa-rl">Creator · 2.3M followers</div>
      </div>

      {/* ══ Bottom Status Bar ══ */}
      <div className="auth-sbar">
        <span className="auth-sd" />
        <span>All systems operational</span>
        <span className="auth-sdiv" />
        <span>ShortsCraft v2.4.1</span>
        <span className="auth-sdiv" />
        <span>Neon Postgres Connected</span>
      </div>
    </div>
  );
}

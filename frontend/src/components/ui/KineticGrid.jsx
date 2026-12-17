import React, { useEffect, useRef } from 'react';

export default function KineticGrid({ theme = 'nordic' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const CELL_SIZE = 55;
    const INFLUENCE_RADIUS = 260;
    const MAX_WARP = 24;
    const DOT_SPACING = 28;
    const LERP_SPEED = 0.08;
    const LINE_BASE = { r: 2, g: 132, b: 199, a: 0.15 };
    const NODE_BASE_RADIUS = 1.8;
    const NODE_ACTIVE_RADIUS = 3.2;

    let mouse = { x: -9999, y: -9999 };
    let targetMouse = { x: -9999, y: -9999 };
    let ripples = [];
    let size = { w: window.innerWidth, h: window.innerHeight };
    let animId = null;
    let isRunning = false;

    const themes = {
      nordic: {
        bg: '#F8FAFC',
        lineBase: { r: 2, g: 132, b: 199, a: 0.15 },
        nodeBase: { r: 2, g: 132, b: 199, a: 0.25 },
        dots: 'rgba(2, 132, 199, 0.08)',
        lineActive: { r: 2, g: 132, b: 199, a: 0.95 },
        nodeActive: { r: 2, g: 132, b: 199, a: 1.0 },
        glow: '2,132,199',
        ripple: '2,132,199'
      }
    };

    function lerpN(a, b, t) {
      return a + (b - a) * t;
    }

    function lerpColor(base, active, t) {
      const r = Math.round(lerpN(base.r, active.r, t));
      const g = Math.round(lerpN(base.g, active.g, t));
      const b = Math.round(lerpN(base.b, active.b, t));
      const a = lerpN(base.a, active.a, t);
      return `rgba(${r},${g},${b},${a.toFixed(3)})`;
    }

    function scheduleFrame() {
      if (isRunning || document.hidden) return;
      isRunning = true;
      animId = requestAnimationFrame(loop);
    }

    function stopLoop() {
      if (animId) {
        cancelAnimationFrame(animId);
        animId = null;
      }
      isRunning = false;
    }

    function resize() {
      size.w = window.innerWidth;
      size.h = window.innerHeight;
      canvas.width = size.w;
      canvas.height = size.h;
      if (!document.hidden) {
        draw(performance.now());
      }
    }

    const onMouseMove = (e) => {
      targetMouse.x = e.clientX;
      targetMouse.y = e.clientY;
      scheduleFrame();
    };

    const onClick = (e) => {
      ripples.push({
        x: e.clientX,
        y: e.clientY,
        radius: 0,
        opacity: 1,
        born: performance.now()
      });
      scheduleFrame();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        draw(performance.now());
        if (ripples.length > 0) scheduleFrame();
      }
    };

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('click', onClick);
    document.addEventListener('visibilitychange', onVisibilityChange);
    resize();

    function getWarpedPoint(gx, gy, col, row, curMouse, curRipples, cols, rows) {
      const edgeMargin = 1.5;
      const colPin = Math.min(col / edgeMargin, (cols - 1 - col) / edgeMargin, 1);
      const rowPin = Math.min(row / edgeMargin, (rows - 1 - row) / edgeMargin, 1);
      const pinFactor = colPin * colPin * rowPin * rowPin;

      const dx = gx - curMouse.x;
      const dy = gy - curMouse.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const proximity = Math.max(0, 1 - dist / INFLUENCE_RADIUS) * pinFactor;

      let rx = 0;
      let ry = 0;
      for (const r of curRipples) {
        const rdx = gx - r.x;
        const rdy = gy - r.y;
        const rdist = Math.sqrt(rdx * rdx + rdy * rdy);
        const waveWidth = 55;
        const diff = rdist - r.radius;
        if (Math.abs(diff) < waveWidth) {
          const strength = (1 - Math.abs(diff) / waveWidth) * r.opacity * 18 * pinFactor;
          const angle = Math.atan2(rdy, rdx);
          const sign = diff < 0 ? -1 : 1;
          rx += Math.cos(angle) * strength * sign * -1;
          ry += Math.sin(angle) * strength * sign * -1;
        }
      }

      if (dist < INFLUENCE_RADIUS && dist > 0 && pinFactor > 0) {
        const t = dist / INFLUENCE_RADIUS;
        const eased = t < 0.01 ? 0 : (1 - t) * (1 - t) * Math.min(1, dist / 60);
        const warpAmt = eased * MAX_WARP * pinFactor;
        const angle = Math.atan2(dy, dx);
        return {
          pt: {
            x: gx - Math.cos(angle) * warpAmt + rx,
            y: gy - Math.sin(angle) * warpAmt + ry
          },
          proximity
        };
      }

      return { pt: { x: gx + rx, y: gy + ry }, proximity };
    }

    function draw(now) {
      const W = size.w;
      const H = size.h;
      const currentTheme = themes[theme] || themes.nordic;

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = currentTheme.bg;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = currentTheme.dots || 'rgba(2, 132, 199, 0.08)';
      for (let x = DOT_SPACING / 2; x < W; x += DOT_SPACING) {
        for (let y = DOT_SPACING / 2; y < H; y += DOT_SPACING) {
          ctx.beginPath();
          ctx.arc(x, y, 0.75, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (let i = ripples.length - 1; i >= 0; i--) {
        const r = ripples[i];
        const age = (now - r.born) / 1000;
        r.radius = Math.max(0, age * 420);
        r.opacity = Math.max(0, 1 - age * 1.15);
        if (r.opacity <= 0) ripples.splice(i, 1);
      }

      const cols = Math.max(2, Math.ceil(W / CELL_SIZE)) + 1;
      const rows = Math.max(2, Math.ceil(H / CELL_SIZE)) + 1;
      const cellW = W / (cols - 1);
      const cellH = H / (rows - 1);

      const pts = [];
      const prox = [];

      for (let row = 0; row < rows; row++) {
        pts[row] = [];
        prox[row] = [];
        for (let col = 0; col < cols; col++) {
          const res = getWarpedPoint(col * cellW, row * cellH, col, row, mouse, ripples, cols, rows);
          pts[row][col] = res.pt;
          prox[row][col] = res.proximity;
        }
      }

      const drawSeg = (p1, p2, pr1, pr2) => {
        const avg = (pr1 + pr2) / 2;
        const t = avg * avg * (3 - 2 * avg);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.strokeStyle = lerpColor(currentTheme.lineBase || LINE_BASE, currentTheme.lineActive, t);
        ctx.lineWidth = lerpN(0.85, 1.6, t);
        ctx.stroke();
      };

      ctx.lineCap = 'butt';

      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols - 1; col++) {
          drawSeg(pts[row][col], pts[row][col + 1], prox[row][col], prox[row][col + 1]);
        }
      }

      for (let col = 0; col < cols; col++) {
        for (let row = 0; row < rows - 1; row++) {
          drawSeg(pts[row][col], pts[row + 1][col], prox[row][col], prox[row + 1][col]);
        }
      }

      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const p = pts[row][col];
          const pr = prox[row][col];
          const t = pr * pr * (3 - 2 * pr);
          const r = lerpN(NODE_BASE_RADIUS, NODE_ACTIVE_RADIUS, t);

          if (t > 0.3) {
            const glowR = r + lerpN(0, 6, (t - 0.3) / 0.7);
            const grd = ctx.createRadialGradient(p.x, p.y, r * 0.5, p.x, p.y, glowR);
            grd.addColorStop(0, `rgba(${currentTheme.glow},${(t * 0.35).toFixed(3)})`);
            grd.addColorStop(1, `rgba(${currentTheme.glow},0)`);
            ctx.beginPath();
            ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
            ctx.fillStyle = grd;
            ctx.fill();
          }

          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fillStyle = lerpColor(currentTheme.nodeBase || { r: 2, g: 132, b: 199, a: 0.25 }, currentTheme.nodeActive, t);
          ctx.fill();
        }
      }

      for (const r of ripples) {
        const safeRadius = Math.max(0, r.radius);
        ctx.beginPath();
        ctx.arc(r.x, r.y, safeRadius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${currentTheme.ripple},${(r.opacity * 0.4).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }

    function loop(now) {
      if (document.hidden) {
        stopLoop();
        return;
      }
      mouse.x = lerpN(mouse.x, targetMouse.x, LERP_SPEED);
      mouse.y = lerpN(mouse.y, targetMouse.y, LERP_SPEED);
      draw(now);

      const settled =
        Math.abs(mouse.x - targetMouse.x) < 0.35 &&
        Math.abs(mouse.y - targetMouse.y) < 0.35 &&
        ripples.length === 0;
      if (settled) {
        mouse.x = targetMouse.x;
        mouse.y = targetMouse.y;
        stopLoop();
        return;
      }
      animId = requestAnimationFrame(loop);
    }

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('click', onClick);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stopLoop();
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        zIndex: 0,
        pointerEvents: 'none'
      }}
    />
  );
}


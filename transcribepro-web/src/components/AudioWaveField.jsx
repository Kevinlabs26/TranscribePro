'use client';

import { useEffect, useRef } from 'react';

/**
 * AudioWaveField — full-viewport "recording studio" canvas backdrop.
 *
 *   • Oscilloscope lines drift idly; the cursor drags a spring-loaded
 *     "wave packet" — ripples radiate outward from a point that lags
 *     behind the pointer, so waves visibly slide as you move.
 *   • Fast movement / clicks inject energy (bigger ripples); a click
 *     also spawns an expanding sound-ring.
 *   • Bottom equalizer strip bounces under the cursor's x position.
 *
 * Mount it with `className="fixed inset-0 -z-10"` (or `absolute inset-0`
 * inside a relative hero). Cost-aware: DPR capped, loop paused when the
 * tab is hidden, single static frame for prefers-reduced-motion, and
 * pointer-events are disabled so it never blocks interaction.
 */
const LINE_COUNT = 8;
const BAR_COUNT = 48;
const INFLUENCE_RADIUS = 300;
const NEAR_RADIUS = 420;   // waves are only prominent around the cursor
const SEGMENT_STRIDE = 5;  // polyline points per alpha-sampled segment (5×6px)

// Violet → blue → cyan, interpolated horizontally.
const STOPS = [[139, 92, 246], [96, 165, 250], [34, 211, 238]];
function colorAt(t, a) {
  const seg = t < 0.5 ? 0 : 1;
  const k = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const c0 = STOPS[seg];
  const c1 = STOPS[seg + 1];
  const r = Math.round(c0[0] + (c1[0] - c0[0]) * k);
  const g = Math.round(c0[1] + (c1[1] - c0[1]) * k);
  const b = Math.round(c0[2] + (c1[2] - c0[2]) * k);
  return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
}

export default function AudioWaveField({ className = 'absolute inset-0' }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let W = 0;
    let H = 0;
    let barGrad = null;

    const pointer = { x: -1e4, y: -1e4, energy: 0, inside: false };
    const trail = { x: -1e4, y: -1e4 };

    const lines = Array.from({ length: LINE_COUNT }, (_, i) => {
      const centered = Math.abs(i - (LINE_COUNT - 1) / 2) / ((LINE_COUNT - 1) / 2);
      return {
        y: (i + 1) / (LINE_COUNT + 1),
        phase: Math.random() * Math.PI * 2,
        speed: 0.5 + Math.random() * 0.9,
        amp: 4 + Math.random() * 6,
        alpha: 0.42 - centered * 0.22,
      };
    });

    const resize = () => {
      const r = wrap.getBoundingClientRect();
      W = Math.max(1, r.width);
      H = Math.max(1, r.height);
      const dpr = Math.min(1.75, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      barGrad = ctx.createLinearGradient(0, H, 0, 0);
      barGrad.addColorStop(0, 'rgba(139, 92, 246, 0.22)');
      barGrad.addColorStop(0.55, 'rgba(99, 102, 241, 0.10)');
      barGrad.addColorStop(1, 'rgba(34, 211, 238, 0)');
    };

    const drawLine = (line, t) => {
      const baseY = line.y * H;
      const step = 6;
      const r2 = INFLUENCE_RADIUS * INFLUENCE_RADIUS;
      const nr2 = NEAR_RADIUS * NEAR_RADIUS;
      ctx.lineWidth = 1.7;
      // Pre-compute the (disturbed) polyline, then stroke it in short
      // segments so opacity can fall off with distance from the cursor:
      // waves are vivid near the pointer, almost invisible elsewhere.
      const pts = [];
      for (let x = -step; x <= W + step; x += step) {
        const nx = x / W;
        let y = baseY
          + Math.sin(nx * 9 + t * line.speed + line.phase) * line.amp
          + Math.sin(nx * 23 - t * line.speed * 1.6 + line.phase) * line.amp * 0.35;
        const dx = x - trail.x;
        const dy = baseY - trail.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < r2 * 6) {
          const falloff = Math.exp(-d2 / r2);
          if (falloff > 0.004) {
            const dist = Math.sqrt(d2);
            y += falloff * Math.sin(dist * 0.05 - t * 9 + line.phase) * (14 + pointer.energy * 64);
          }
        }
        pts.push(x, y);
      }
      const n = pts.length / 2;
      const stride = SEGMENT_STRIDE;
      for (let s = 0; s < n - 1; s += stride) {
        const hi = Math.min(s + stride, n - 1);
        const mid = (s + hi) >> 1;
        const midX = pts[mid * 2];
        const midY = pts[mid * 2 + 1];
        const ndx = midX - trail.x;
        const ndy = midY - trail.y;
        const near = Math.exp(-(ndx * ndx + ndy * ndy) / nr2);
        const a = line.alpha * (0.07 + near * 0.93);
        ctx.strokeStyle = colorAt(Math.max(0, Math.min(1, midX / W)), a);
        ctx.beginPath();
        ctx.moveTo(pts[s * 2], pts[s * 2 + 1]);
        for (let j = s + 1; j <= hi; j++) ctx.lineTo(pts[j * 2], pts[j * 2 + 1]);
        ctx.stroke();
      }
    };

    const drawEq = (t) => {
      const bw = W / BAR_COUNT;
      ctx.fillStyle = barGrad;
      for (let i = 0; i < BAR_COUNT; i++) {
        const cx = i * bw + bw / 2;
        const idle =
          6 +
          Math.abs(Math.sin(i * 0.55 + t * 2.1)) * 12 +
          Math.abs(Math.sin(i * 0.21 - t * 1.25)) * 9;
        const dx = cx - pointer.x;
        const boost = Math.exp(-(dx * dx) / (160 * 160)) * (30 + pointer.energy * 120);
        const h = idle + boost;
        const x = cx - bw * 0.3;
        const w = bw * 0.6;
        const y = H - h;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(x, y, w, h, Math.min(w / 2, 3));
          ctx.fill();
        } else {
          ctx.fillRect(x, y, w, h);
        }
      }
    };

    let raf = 0;
    let running = false;
    let lastTick = 0;
    // Cost-saving: when the user is idle (pointer not moving, low energy)
    // and the canvas is fully on-screen, drop to ~8 fps. Movement / click
    // instantly returns to 60 fps. Visually this is invisible because the
    // spring trail has already settled and the EQ bars only react to the
    // cursor; a 120ms tick on idle looks identical to a 16ms one.
    let throttleMs = 0;
    const IDLE_FPS_MS = 1000 / 8; // ~8 fps on idle cursor
    const start = performance.now();

    const frame = (now) => {
      if (!running) return;
      const t = (now - start) / 1000;
      // Idle detection — if no recent activity and pointer energy has
      // dissipated, render at the lower fps. This is the dominant cost
      // saving: a stationary cursor on the hero used to burn 60 fps of
      // 8-line + 80-bar canvas work for nothing visible.
      const active = lastActive > 0 && (now - lastActive) < ACTIVE_WINDOW_MS;
      const nextThrottle = active ? 0 : IDLE_FPS_MS;
      if (nextThrottle !== throttleMs) throttleMs = nextThrottle;
      if (throttleMs > 0 && now - lastTick < throttleMs) {
        raf = requestAnimationFrame(frame);
        return;
      }
      lastTick = now;
      // Spring-lag trail: the disturbance point chases the cursor.
      trail.x += (pointer.x - trail.x) * 0.085;
      trail.y += (pointer.y - trail.y) * 0.085;
      ctx.clearRect(0, 0, W, H);
      for (const line of lines) drawLine(line, t);
      drawEq(t);
      pointer.energy *= 0.93;
      raf = requestAnimationFrame(frame);
    };

    const play = () => {
      if (reduce || running || document.hidden) return;
      running = true;
      lastTick = 0;            // draw on the very next frame regardless of throttle
      raf = requestAnimationFrame(frame);
    };
    const pause = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const toLocal = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    // "Activity" timestamp — any recent movement/click within the last
    // ACTIVE_WINDOW_MS keeps the loop at 60 fps. After that, it drops to
    // the idle rate. We sample this in frame() rather than via timers,
    // so we don't need an extra interval.
    let lastActive = 0;
    const ACTIVE_WINDOW_MS = 800;

    const onPointerMove = (e) => {
      const p = toLocal(e);
      const moved = Math.hypot(p.x - pointer.x, p.y - pointer.y);
      pointer.x = p.x;
      pointer.y = p.y;
      pointer.inside = p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H;
      pointer.energy = Math.min(1, pointer.energy + Math.min(1, moved / 45) * 0.32);
      lastActive = performance.now();
    };
    const onPointerLeave = () => {
      pointer.x = -1e4;
      pointer.y = -1e4;
      pointer.inside = false;
      pointer.energy = 0;
      // Cursor is gone — let the loop settle into idle mode on the next tick.
    };

    resize();
    if (reduce) {
      ctx.clearRect(0, 0, W, H);
      for (const line of lines) drawLine(line, 1.2);
      drawEq(1.2);
      return () => {};
    }

    const ro = new ResizeObserver(() => {
      resize();
      if (!running) {
        ctx.clearRect(0, 0, W, H);
        for (const line of lines) drawLine(line, (performance.now() - start) / 1000);
        drawEq((performance.now() - start) / 1000);
      }
    });
    ro.observe(wrap);

    // Pause the canvas once it scrolls fully out of view. The hero is
    // only the first ~700px of the page; once the user is reading FAQ /
    // pricing, the audio metaphor is off-screen and we can stop drawing.
    // We trigger `play()` again automatically when it scrolls back in.
    let inView = true;
    const visIo = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          inView = e.isIntersecting;
          if (!inView) pause();
          else if (!document.hidden) play();
        }
      },
      { threshold: 0.01 }
    );
    visIo.observe(wrap);

    const onVisibility = () => {
      if (document.hidden) pause();
      else if (inView) play();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
    document.addEventListener('visibilitychange', onVisibility);
    play();

    return () => {
      pause();
      ro.disconnect();
      visIo.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div ref={wrapRef} className={'pointer-events-none overflow-hidden ' + className} aria-hidden="true">
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
}

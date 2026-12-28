'use client';

import { useEffect, useRef } from 'react';
import { still } from './motion';
import { toneOf, PLACES, type Place } from './tones';

export { TONES, toneOf } from './tones';

const RAMP = ' .:-=+*#%@';
const wave = (x: number, s: number) => Math.sin(x * 1.7 + s) * 0.5 + Math.sin(x * 3.9 + s * 2.3) * 0.28 + Math.sin(x * 8.3 + s * 0.7) * 0.12;
const speck = (c: number, r: number, s: number) => { const v = Math.sin(c * 127.1 + r * 311.7 + s) * 43758.5; return v - Math.floor(v); };
export { PLACES, type Place } from './tones';

/** The colours of a picture, for the words beneath it. */
export const paint = (seed: number) => { const t = toneOf(seed); return { '--sky': t.sky, '--ground': t.ground, '--light': t.light } as React.CSSProperties; };

/** Brightness from 0 to 1 and a tone (0 land, 1 light) for one character. x runs -1 to 1, y 0 to 1 from the top. */
function look(place: Place, x: number, y: number, c: number, r: number, k: number, s: number, t: number): [number, number] {
  const sx = ((s >> 5) % 100) / 130 - 0.38, R = place === 'planet' ? 0.36 : 0.2 + ((s * 7) % 19) / 95, sy = place === 'sea' ? 0.54 : place === 'peaks' ? 0.42 : 0.3 + ((s >> 3) % 10) / 80;
  const dx = (x - sx), dy = (y - sy) * k, d = Math.hypot(dx, dy);
  const star = speck(c, r, s) > 0.972 ? 0.12 + 0.2 * Math.abs(Math.sin(t * 0.9 + c)) : 0;
  const disc = d < R ? 0.62 + (1 - d / R) * 0.38 + Math.sin(c * 0.8 + r * 1.7 + t) * 0.04 : d < R * 1.9 ? Math.max(0, 0.32 - (d - R) * 0.9) * (0.7 + 0.3 * Math.sin(d * 24 - t * 1.4)) : 0;
  const land = (h: number, tone: number): [number, number] | null => (y > h ? [Math.max(0.12, tone - (y - h) * 1.1 + speck(c, r, s) * 0.12), 0] : null);
  if (place === 'sea' && y > 0.56) {
    const z = Math.sin(x * 9 + t * 1.2 + r * 1.9) + Math.sin(x * 4.2 - t * 0.7 + r), path = Math.abs(dx) < 0.32 - (y - 0.56) * 0.35 + Math.sin(r * 2 + t * 2) * 0.05;
    return path && Math.sin(c * 1.3 + t * 2 + r * 2) > -0.2 ? [0.62, 1] : [z > 0.9 ? 0.5 : z > 0 ? 0.3 : 0.12, 0];
  }
  if (place === 'peaks') {
    const near = land(0.76 + wave(x * 1.1, s) * 0.16, 0.5); if (near) return near;
    const far = land(0.6 + Math.abs(wave(x * 0.9 + 2, s * 1.7)) * -0.26 + 0.05, 0.84); if (far) return far;
  }
  if (place === 'dunes') {
    for (let i = 2; i >= 0; i--) { const h = 0.58 + i * 0.14 + Math.sin(x * (1.6 + i * 0.5) + s + i * 2) * 0.07; if (y > h) return [Math.max(0.1, 0.75 - (y - h) * 3 + Math.sin((x * 14 + (y - h) * 60)) * 0.12), 0]; }
    if (Math.hypot(dx - 0.16, dy + 0.05) < R * 0.9) return [star, 1];
  }
  if (place === 'city') {
    // A night sky: a thin moon rather than another sun.
    const mx = x - 0.5 + (s % 9) / 8, my = (y - 0.17) * k, m = Math.hypot(mx, my);
    const b = Math.floor((x + 1) * 7.5), h = 0.36 + speck(b, 3, s) * 0.36;
    if (y > h) return (c % 3 === 1 && r % 2 === 0 && speck(c, r, s) > 0.42 + 0.06 * Math.sin(t * 0.4 + c)) ? [0.8, 1] : [0.3 + speck(b, 9, s) * 0.3, 0];
    return [m < 0.17 && Math.hypot(mx - 0.09, my + 0.04) > 0.15 ? 0.85 : star, 1];
  }
  if (place === 'planet') {
    const q = dx * 0.94 + dy * 0.34, w = -dx * 0.34 + dy * 0.94, ring = Math.hypot(q, w * 3.6);
    if (ring > R * 1.45 && ring < R * 2.05 && !(d < R && w < 0)) return [0.45 + 0.25 * Math.sin(q * 20 + t), 1];
    if (d < R) return [Math.max(0.2, 0.9 - Math.hypot(dx + 0.14, dy + 0.14) * 1.5 + Math.sin(w * 32) * 0.08), 0];
    return [star, 1];
  }
  if (place === 'pines') {
    for (const [n, base, tone] of [[6, 0.98, 0.42], [10, 0.8, 0.72]] as const) { const u = (x + 1) * n * 0.5 + (s % 7) * 0.1, i = Math.floor(u), top = base - 0.3 - speck(i, n, s) * 0.16, w = (y - top) * 1.6; if (y > top && (y > base || Math.abs(u - i - 0.5) < Math.min(0.5, (w % 0.17) * 1.4 + w * 0.5))) return [tone - (y > base ? 0.15 : 0) + speck(c, r, s) * 0.1, 0]; }
    // Northern lights above the trees.
    const fold = x * 3.2 + Math.sin(x * 2.1 + s + t * 0.25) * 1.3, edge = 0.5 + Math.sin(fold) * 0.14, up = edge - y;
    return [up > 0 && up < 0.44 ? Math.max(star, (1 - up / 0.44) * (0.42 + 0.34 * Math.sin(fold * 6 + t * 0.6))) : star, 1];
  }
  return disc > star ? [disc, 1] : [star, 1];
}

/**
 * A small landscape made of letters, always the same for the same seed. It is
 * drawn once, or about 12 times a second while `live` and in front.
 */
export default function Art({ seed, place, live, cell = 11 }: { seed: number; place?: Place; live?: boolean; cell?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current, g = el?.getContext('2d');
    if (!el || !g) return;
    const { mid, light } = toneOf(seed), where = place ?? PLACES[(seed >>> 7) % PLACES.length];
    let cols = 0, rows = 0, cw = 0, t = (seed % 60) / 6;
    const lh = cell * 1.12;
    const draw = () => {
      g.clearRect(0, 0, el.width, el.height);
      const k = (rows * lh) / (cols * cw / 2);
      for (let r = 0; r < rows; r++) {
        let a = '', b = '';
        for (let c = 0; c < cols; c++) {
          const [v, tone] = look(where, (c / cols) * 2 - 1, r / rows, c, r, k, seed % 1000, t);
          const ch = RAMP[Math.max(0, Math.min(9, Math.round(v * 9)))];
          a += tone ? ' ' : ch; b += tone ? ch : ' ';
        }
        const y = (r + 0.85) * lh;
        g.fillStyle = mid; g.fillText(a, 0, y); g.fillStyle = light; g.fillText(b, 0, y);
      }
    };
    const size = () => {
      const w = el.clientWidth, h = el.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
      if (!w || !h) return;
      el.width = w * dpr; el.height = h * dpr; g.scale(dpr, dpr);
      g.font = `600 ${cell}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
      cw = g.measureText('0').width; cols = Math.ceil(w / cw); rows = Math.ceil(h / lh);
      draw();
    };
    const watch = new ResizeObserver(size); watch.observe(el);
    const timer = live && !still() ? setInterval(() => { if (!document.hidden && !el.closest('[inert]')) { t += 0.085; draw(); } }, 85) : undefined;
    return () => { watch.disconnect(); clearInterval(timer); };
  }, [seed, place, live, cell]);
  return <div className="art" aria-hidden="true"><canvas ref={ref} /></div>;
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { building, street } from '@/lib/hub/building';
import { seedOf } from '@/lib/hub/deck';
import { lookIn, readPrefs } from '@/lib/hub/prefs';
import { QX, QY, TALL, scene, type Cells, type Setting } from '@/lib/hub/relief';
import type { Found, Outline } from '@/lib/hub/shapes';
import { TEMPLATES } from '@/lib/hub/templates';
import Art, { paint, type Place } from './Art';
import { still } from './motion';

/** What to draw: something for these words, a building for a company, or a logo. */
export type Subject = { q: string; or?: string; pick?: string; vary?: boolean } | { company: string; score: number | null; setting: Setting } | { logo: string; setting: Setting } | { street: 'day' | 'night' };
interface Parts { body: Path2D | HTMLImageElement; line?: Path2D; lit?: Path2D; dark?: Path2D; back?: Path2D; setting: Setting; flies?: boolean }

const DRAW_MS = 900;
const known = new Map<string, Promise<Parts>>();

function load(of: Subject, small: boolean): Promise<Parts> {
  if ('company' in of || 'street' in of) { const b = 'street' in of ? street(of.street === 'night') : building(of.company, of.score, small); return Promise.resolve({ body: new Path2D(b.body), line: new Path2D(b.line), lit: new Path2D(b.lit), dark: new Path2D(b.dark), setting: 'street' in of ? 'city' : of.setting }); }
  const key = JSON.stringify(of), had = known.get(key);
  if (had) return had;
  const made: Promise<Parts> = 'logo' in of
    ? new Promise((ok, no) => { const img = new Image(); img.onload = () => ok({ body: img, setting: of.setting }); img.onerror = no; img.src = of.logo; })
    : fetch(`/api/art?${new URLSearchParams({ q: of.q, or: of.or ?? '', pick: of.pick ?? '', vary: of.vary ? '1' : '' })}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error('No picture')))).then((f: Found) => ({ body: new Path2D(f.main.body + f.main.line), line: new Path2D(f.main.line), back: f.back ? new Path2D(f.back.body + f.back.line) : undefined, setting: f.setting ?? (['hills', 'city', 'peaks', 'hills'] as const)[seedOf(of.q) % 4], flies: f.flies }));
  known.set(key, made); made.catch(() => known.delete(key));
  return made;
}

const board = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true })!; };
/** How much of each sample is covered. White in a photo counts as nothing, so a logo on white works too. */
function read(g: CanvasRenderingContext2D, photo: boolean): Float32Array {
  const { width: w, height: h } = g.canvas, a = g.getImageData(0, 0, w, h).data, out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = (a[i * 4 + 3] / 255) * (photo && a[i * 4] + a[i * 4 + 1] + a[i * 4 + 2] > 720 ? 0 : 1);
  return out;
}
/** Where the ink is, in a box of 256. */
function edges(shape: Path2D | HTMLImageElement): [x: number, y: number, w: number, h: number] {
  const g = board(128, 128), photo = shape instanceof HTMLImageElement;
  if (photo) g.drawImage(shape, 0, 0, 128, 128); else { g.scale(0.5, 0.5); g.fill(shape); }
  const m = read(g, photo); let l = 128, t = 128, r = 0, b = 0;
  for (let i = 0; i < m.length; i++) if (m[i] > 0.4) { const x = i % 128, y = Math.floor(i / 128); l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1); }
  return r > l ? [l * 2, t * 2, (r - l) * 2, (b - t) * 2] : [0, 0, 256, 256];
}

function compose(parts: Parts, cols: number, rows: number, seed: number, small: boolean): Cells {
  const w = cols * QX, h = rows * QY, ground = Math.round(rows * (small ? 0.9 : 0.86)), foot = ground * QY;
  /** Draws a shape standing at `cx`, no taller or wider than asked. */
  const stand = (shape: Path2D | HTMLImageElement, at: [number, number, number, number], tall: number, wide: number, cx: number, base: number) => {
    const g = board(w, h), s = Math.min(tall / at[3], wide / at[2]);
    g.setTransform(s, 0, 0, s, cx - (at[0] + at[2] / 2) * s, base - (at[1] + at[3]) * s);
    if (shape instanceof HTMLImageElement) g.drawImage(shape, 0, 0, 256, 256); else g.fill(shape);
    return read(g, shape instanceof HTMLImageElement);
  };
  const at = edges(parts.body), beside = parts.back && !small, tall = h * (small ? (parts.flies ? 0.68 : 0.8) : parts.flies ? 0.6 : parts.lit ? 0.8 : beside ? 0.68 : 0.72), wide = w * (beside ? 0.56 : parts.lit ? 0.92 : 0.8), right = seed % 3 !== 0, cx = w * (beside ? (right ? 0.37 : 0.63) : 0.5), base = parts.flies ? foot - h * 0.12 : foot;
  const layer = (p?: Path2D) => (p ? stand(p, at, tall, wide, cx, base) : undefined);
  return scene({
    cols, rows, seed, ground, small, flies: parts.flies, setting: parts.setting,
    layers: { body: layer(parts.body as Path2D)!, line: layer(parts.line) ?? new Float32Array(w * h), lit: layer(parts.lit), dark: layer(parts.dark),
      back: beside ? stand(parts.back!, edges(parts.back!), h * 0.56, w * 0.32, w * (right ? 0.81 : 0.19), foot - h * 0.03) : undefined },
  });
}

/** A picture made of characters. With `live` it is drawn once and then stays still. */
export function Drawing({ of, live }: { of: Subject; live?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), key = JSON.stringify(of);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = ref.current, g = el?.getContext('2d');
    if (!el || !g) return;
    let gone = false, frame = 0, watch: ResizeObserver | undefined;
    const seed = seedOf(key), ink = getComputedStyle(el).color, light = getComputedStyle(el).getPropertyValue('--light') || ink;
    load(JSON.parse(key) as Subject, el.clientWidth < 250).then((parts) => {
      if (gone) return;
      const paint = (first: boolean) => {
        const w = el.clientWidth, h = el.clientHeight, dpr = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
        cancelAnimationFrame(frame);
        if (!w || !h) return;
        el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
        const small = w < 250, cols = small ? Math.round(Math.max(30, Math.min(58, w / 2.9))) : Math.round(Math.min(170, w / (w > 420 ? 4 : 3.4))), cw = w / cols, lh = cw * TALL, rows = Math.max(8, Math.ceil(h / lh));
        const cells = compose(parts, cols, rows, seed, small);
        g.setTransform(dpr, 0, 0, dpr, 0, 0); g.font = `600 ${cw / 0.602}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`; g.textBaseline = 'middle';
        // Each character is drawn once, when its turn comes, so a frame costs little.
        const order = cells.text.flatMap((ch, k) => (ch === ' ' ? [] : [{ k, at: 0.7 * ((k % cols) / cols) + 0.2 * (1 - cells.tone[k]) + 0.1 * (((k * 7919) % 101) / 101) }]));
        const drop = (k: number) => { g.globalAlpha = Math.min(1, cells.tone[k]); g.fillStyle = cells.warm[k] ? light : ink; g.fillText(cells.text[k], (k % cols) * cw, (Math.floor(k / cols) + 0.5) * lh); };
        if (!first || !live || still()) { order.forEach((o) => drop(o.k)); return; }
        order.sort((a, b) => a.at - b.at);
        let n = 0; const start = performance.now();
        const step = (t: number) => { const now = (t - start) / DRAW_MS; while (n < order.length && order[n].at <= now) drop(order[n++].k); if (n < order.length) frame = requestAnimationFrame(step); };
        frame = requestAnimationFrame(step);
      };
      let size = '';
      watch = new ResizeObserver(() => { const now = `${el.clientWidth}x${el.clientHeight}`; if (now === size) return; const first = !size; size = now; paint(first); });
      watch.observe(el);
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; watch?.disconnect(); cancelAnimationFrame(frame); };
  }, [key, live]);
  // Without a network there is still a scene.
  if (failed) return <Art seed={seedOf(key)} live={live} cell={live ? 11 : 8} />;
  return <div className="art drawn" aria-hidden="true"><canvas ref={ref} /></div>;
}

/** The value once it has stopped changing for a moment, so typing does not redraw at every letter. */
export function useSettled<T>(value: T, ms = 400): T {
  const [now, setNow] = useState(value);
  useEffect(() => { const t = setTimeout(() => setNow(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return now;
}

/** Other pictures for a space, from any words the owner types. */
export function Pictures({ words, tone, value, choose }: { words: string; tone: number; value: string | null; choose: (name: string | null) => void }) {
  const [text, setText] = useState(''), asked = useSettled(text.trim() || words), [found, setFound] = useState<{ for: string; names: string[] } | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/art?${new URLSearchParams({ list: asked })}`).then((r) => r.json()).then((l: Outline[]) => { if (live) setFound({ for: asked, names: l.map((o) => o.name) }); }).catch(() => { if (live) setFound({ for: asked, names: [] }); });
    return () => { live = false; };
  }, [asked]);
  return <div className="pictures">
    <input type="search" value={text} maxLength={80} placeholder="Draw something else, like a guitar" aria-label="Draw something else" onChange={(e) => setText(e.target.value)} />
    {found && !found.names.length && <p className="hint">No picture for “{found.for}”. Try a thing you can see, like a boat or a book.</p>}
    <div className="scenes" role="group" aria-label="Pictures">
      <button type="button" aria-pressed={!value} onClick={() => choose(null)}><span className="poster" style={paint(tone)}><Drawing of={{ q: words }} /></span>From its name</button>
      {found?.names.map((n) => <button type="button" key={n} aria-pressed={value === n} onClick={() => choose(n)}><span className="poster" style={paint(tone)}><Drawing of={{ q: words, pick: n }} /></span>{n.replace(/-/g, ' ')}</button>)}</div>
  </div>;
}

interface Has { name: string; template: string; item_many?: string; prefs?: unknown }
export const about = (s: Has) => `${TEMPLATES.find((t) => t.id === s.template)?.name ?? ''} ${s.item_many ?? ''}`;

/** The face of a space: the scene its owner chose, or a drawing of what it is about. */
export function Cover({ space, live }: { space: Has; live?: boolean }) {
  const prefs = readPrefs(space), look = lookIn(prefs, seedOf(space.name));
  return look.place ? <Art seed={look.seed} place={look.place as Place} live={live} cell={live ? 11 : 8} /> : <Drawing of={{ q: space.name, or: about(space), pick: prefs.picture ?? undefined }} live={live} />;
}

/** The face of one thing: the scene its owner chose, a building for its company, or a drawing of what it is. */
export function ItemArt({ space, item, live, cell }: { space: Has; item: { company: string | null; title: string; score: number | null }; live?: boolean; cell?: number }) {
  const look = lookIn(readPrefs(space), seedOf(item.company ?? item.title)), place = space.template === 'flat' ? item.title : ['jobs', 'clients'].includes(space.template) ? item.company : null;
  if (look.place) return <Art seed={look.seed} place={look.place as Place} live={live} cell={cell} />;
  return <Drawing of={place ? { company: place, score: item.score, setting: space.template === 'flat' ? 'hills' : 'city' } : { q: `${item.title} ${item.company ?? ''}`, or: `${space.name} ${about(space)}`, vary: true }} live={live} />;
}

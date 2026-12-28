import { seedOf } from './deck';

export interface Shape { body: string; line: string; lit?: string; dark?: string }

const box = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
const poly = (...p: number[]) => `M${p[0]} ${p[1]}` + p.slice(2).reduce((s, v, i) => s + (i % 2 ? ` ${v}` : `L${v}`), '') + 'z';
const BASE = 250, W = 11, H = 13;

/** A street at the end of the day: rooftops against the sky, some windows lit, and the sun or the moon above. */
export function street(night: boolean): Shape {
  const body: string[] = [], line: string[] = [], lit: string[] = [], dark: string[] = [];
  // Each house: where it starts, how wide, how tall, and its roof.
  const HOUSES: [number, number, number, 'flat' | 'gable' | 'tank' | 'step'][] = [[0, 34, 74, 'gable'], [37, 30, 112, 'flat'], [70, 40, 62, 'step'], [113, 28, 134, 'tank'], [144, 38, 84, 'gable'], [185, 30, 104, 'step'], [218, 38, 66, 'flat']];
  HOUSES.forEach(([x, w, h, roof], n) => {
    const y = BASE - h; body.push(box(x, y, w, h)); line.push(box(x, y, w, 3));
    if (roof === 'gable') body.push(poly(x - 2, y, x + w / 2, y - 20, x + w + 2, y));
    if (roof === 'tank') { body.push(box(x + 6, y - 16, 16, 12), box(x + 8, y - 4, 3, 4), box(x + 17, y - 4, 3, 4)); }
    if (roof === 'step') body.push(box(x + 6, y - 9, w - 12, 9));
    const bays = w > 32 ? 3 : 2, ww = 6, gap = (w - bays * ww) / (bays + 1);
    for (let f = 0; y + 11 + f * 16 < BASE - 14; f++) for (let b = 0; b < bays; b++) ((f * 5 + b * 3 + n * 7) % 11 < (night ? 6 : 3) ? lit : dark).push(box(x + gap + b * (ww + gap), y + 11 + f * 16, ww, 8));
  });
  body.push(night ? 'M199 66a21 21 0 1 0 19 31a17 17 0 0 1 -19 -31z' : 'M199 66a19 19 0 1 0 .1 0z');
  return { body: body.join(''), line: line.join(''), lit: lit.join(''), dark: dark.join('') };
}

/**
 * A building for a company, as outlines in a box of 256 by 256. The same name
 * always gives the same building. Every window is the same size, and the lit
 * ones show the fit: all for five out of five, a third when nothing is known.
 */
export function building(name: string, score: number | null, small = false): Shape {
  let state = seedOf(name) || 1;
  const next = (n: number) => { state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x6d2b79f5) | 0; return ((state ^ (state >>> 13)) >>> 0) % n; };
  const wide = 6 + next(6), tall = 8 + next(7);
  const body: string[] = [], line: string[] = [], windows: string[] = [];
  /** One block with its windows. */
  const block = (x: number, bays: number, floors: number, { gap = wide, rise = tall, low = 34 } = {}) => {
    const w = bays * W + (bays + 1) * gap, h = floors * (H + rise) + rise + low, y = BASE - h;
    // On a small card there are fewer and bigger windows, so how many are lit can be seen.
    if (small) { bays = Math.max(2, Math.round(bays / 2)); floors = Math.max(2, Math.round(floors / 2)); }
    const ww = small ? (w - (bays + 1) * gap) / bays : W, wh = small ? (h - low - (floors + 1) * rise) / floors : H;
    // A block in front hides the windows behind it.
    for (let i = windows.length - 1; i >= 0; i--) { const [wx, wy, wide1] = windows[i].slice(1).split(/[ hv]/).map(Number); if (wx + wide1 > x - 2 && wx < x + w + 2 && wy + wh > y - 2) windows.splice(i, 1); }
    body.push(box(x, y, w, h)); line.push(box(x, y, w, 5), box(x, BASE - low, w, 3));
    for (let f = 0; f < floors; f++) for (let b = 0; b < bays; b++) windows.push(box(x + gap + b * (ww + gap), y + rise + 3 + f * (wh + rise), ww, wh));
    return { x, y, w, mid: x + w / 2 };
  };
  const kind = next(8), a = 3 + next(3);
  let main;
  if (kind === 0) { main = block(78, 4 + next(2), 7); const m = main.mid; body.push(box(m - 3, main.y - 34, 6, 34)); line.push(box(m - 10, main.y - 22, 20, 4), box(m - 7, main.y - 30, 14, 3)); } // a tower with a mast
  else if (kind === 1) { main = block(34, 9, 3 + next(2)); for (let i = 0; i < 4; i++) body.push(poly(main.x + i * main.w / 4, main.y, main.x + i * main.w / 4, main.y - 26, main.x + (i + 1) * main.w / 4, main.y)); } // a works
  else if (kind === 2) { const s = block(36, 3, 4 + next(2)); main = block(s.x + s.w + 6, 4, 7); body.push(box(main.x + 14, main.y - 18, 34, 18)); line.push(box(main.x + 14, main.y - 18, 34, 3)); } // two towers
  else if (kind === 3) { main = block(58, a + 2, 4); const m = main.mid; body.push(poly(main.x - 7, main.y, m, main.y - 52, main.x + main.w + 7, main.y)); line.push(poly(main.x - 7, main.y, m, main.y - 52, main.x + main.w + 7, main.y, m, main.y - 42)); } // a gabled house
  else if (kind === 4) { main = block(44, 8, 3 + next(2), { rise: 13 }); const m = main.mid; body.push(`M${m - 42} ${main.y}a42 46 0 0 1 84 0z`, box(m - 3, main.y - 64, 6, 20)); line.push(`M${m - 42} ${main.y}a42 46 0 0 1 84 0h-6a36 40 0 0 0 -72 0z`, box(m - 46, main.y - 6, 92, 5)); } // a hall with a dome
  else if (kind === 5) { const g = block(38, 8, 2); const m1 = g.x + 20; block(m1, 6, 4); main = block(m1 + 20, 4, 7); } // steps
  else if (kind === 6) { main = block(62, a + 2, 6 + next(2)); const x = main.x + 12; body.push(box(x, main.y - 30, 28, 20), box(x + 3, main.y - 10, 4, 10), box(x + 21, main.y - 10, 4, 10)); line.push(poly(x - 3, main.y - 30, x + 14, main.y - 42, x + 31, main.y - 30)); } // a water tank
  else { main = block(52, a + 3, 5 + next(2), { low: 44 }); const m = main.mid; body.push(box(m - 40, main.y - 24, 80, 18), box(m - 34, main.y - 6, 4, 6), box(m + 30, main.y - 6, 4, 6)); line.push(box(m - 40, main.y - 24, 80, 4), box(m - 40, main.y - 10, 80, 4)); } // a sign on the roof

  // The way in, with a canopy.
  const m = main.mid; line.push(box(m - 20, BASE - 27, 40, 5)); const door = box(m - 9, BASE - 20, 18, 20);
  const lights = Math.max(1, Math.round(windows.length * (score === null ? 0.34 : Math.min(1, Math.max(0.1, (score / 5) ** 2)))));
  const order = windows.map((w) => ({ w, k: next(9973) })).sort((p, q) => p.k - q.k).map((o) => o.w);
  return { body: body.join(''), line: line.join(''), lit: order.slice(0, lights).join('') + door, dark: order.slice(lights).join('') };
}

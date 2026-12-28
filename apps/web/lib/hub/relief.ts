/**
 * Turns flat shapes into a lit scene made of characters. The shapes are raised
 * like a coin, lit from the upper left and stood on ground, with a sky and
 * something far away behind them. No randomness: the same input always gives
 * the same picture.
 */
export type Setting = 'hills' | 'sea' | 'city' | 'peaks' | 'room';
export const SETTINGS: Setting[] = ['hills', 'sea', 'city', 'peaks', 'room'];
/** Samples in one character: four across, seven down, so a sample is square. */
export const QX = 4, QY = 7;
export const TALL = 1.75;

/** How much of each sample a layer covers, 0 to 1, row by row. */
export interface Layers {
  body: Float32Array; line: Float32Array;
  /** Windows with the light on, and with it off. */
  lit?: Float32Array; dark?: Float32Array;
  /** Something smaller that stands further back. */
  back?: Float32Array;
}
export interface Scene { cols: number; rows: number; layers: Layers; setting: Setting; seed: number; /** The row the thing stands on. */ ground: number; /** It is in the air, so it has no foot on the ground. */ flies?: boolean; /** A small picture leaves out the little things. */ small?: boolean }
export interface Cells { cols: number; rows: number; text: string[]; /** How bright each character is, 0 to 1. */ tone: Float32Array; /** Drawn in the warm colour. */ warm: Uint8Array }

const RAMP = ".,:;~-=+*coxXO%#&@";

/** A blur in one pass each way, twice, so it looks round. */
function blur(from: Float32Array, w: number, h: number, r: number): Float32Array {
  let a = from;
  for (let pass = 0; pass < 4; pass++) {
    const across = pass % 2 === 0, out = new Float32Array(w * h), n = across ? w : h, lines = across ? h : w, step = across ? 1 : w, next = across ? w : 1;
    for (let l = 0; l < lines; l++) {
      let sum = 0;
      for (let i = 0; i < Math.min(r, n); i++) sum += a[l * next + i * step];
      for (let i = 0; i < n; i++) {
        if (i + r < n) sum += a[l * next + (i + r) * step];
        if (i - r - 1 >= 0) sum -= a[l * next + (i - r - 1) * step];
        out[l * next + i * step] = sum / (2 * r + 1);
      }
    }
    a = out;
  }
  return a;
}

/** The same number for the same place, between 0 and 1. */
const grain = (x: number, y: number, seed: number) => { let h = Math.imul(x + 1, 374761393) + Math.imul(y + 1, 668265263) + Math.imul(seed | 0, 2246822519) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export function scene({ cols, rows, layers, setting, seed, ground, flies, small }: Scene): Cells {
  const w = cols * QX, h = rows * QY, { body, line, lit, dark, back } = layers;
  const near = blur(body, w, h, 3), mid = blur(body, w, h, 9), wide = blur(body, w, h, Math.round(w / 14)), soft = blur(line, w, h, 1);
  const raised = new Float32Array(w * h);
  for (let i = 0; i < raised.length; i++) raised[i] = body[i] * (near[i] * 0.45 + mid[i] * 1.2 + wide[i] * wide[i] * (lit ? 2.2 : 7)) + soft[i] * 0.9 - (dark ? dark[i] * 0.8 : 0);
  const text = Array<string>(cols * rows).fill(' '), tone = new Float32Array(cols * rows), warm = new Uint8Array(cols * rows);
  const put = (x: number, y: number, ch: string, v: number, hot = false) => { if (x < 0 || y < 0 || x >= cols || y >= rows) return; const k = y * cols + x; text[k] = ch; tone[k] = clamp(v); warm[k] = hot ? 1 : 0; };
  const phase = (seed % 628) / 100, horizon = Math.min(rows - 2, Math.round(ground - rows * (setting === 'sea' ? 0.1 : setting === 'room' ? 0.06 : 0.04)));

  // How tall the far things are at each column.
  const far = Array.from({ length: cols }, (_, x) => {
    const u = x / cols;
    if (setting === 'sea' || setting === 'room') return 0;
    if (setting === 'city') { const block = Math.floor((x + (seed % 7)) / 6), t = grain(block, 1, seed); return Math.round(rows * (0.12 + t * t * 0.38)); }
    if (setting === 'peaks') { const a = Math.abs(((u * 2.3 + phase) % 1) - 0.5) * 2, b = Math.abs(((u * 4.1 + phase * 2) % 1) - 0.5) * 2; return Math.round(rows * (0.1 + Math.max(a * 0.42, b * 0.24))); }
    return Math.round(rows * (0.13 + 0.07 * Math.sin(u * 7 + phase) + 0.04 * Math.sin(u * 17 + phase * 3)));
  });

  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    let inside = 0, light = 0, ridge = 0, on = 0, off = 0, behind = 0, gx = 0, gy = 0, bx = 0, by = 0;
    for (let j = 0; j < QY; j++) for (let i = 0; i < QX; i++) {
      const X = x * QX + i, Y = y * QY + j, k = Y * w + X, l = Y * w + Math.max(0, X - 1), r = Y * w + Math.min(w - 1, X + 1), u = Math.max(0, Y - 1) * w + X, d = Math.min(h - 1, Y + 1) * w + X;
      inside += body[k]; ridge += line[k]; if (lit) on += lit[k]; if (dark) off += dark[k];
      if (back) { behind += back[k]; bx += back[l] - back[r]; by += back[u] - back[d]; }
      const dx = (raised[l] - raised[r]) * 3.2, dy = (raised[u] - raised[d]) * 3.2;
      light += Math.max(0, (dx * -0.55 + dy * -0.62 + 0.56) / Math.hypot(dx, dy, 1)); gx += dx; gy += dy;
    }
    const n = QX * QY, g = grain(x, y, seed);
    inside /= n; light /= n; ridge /= n; on /= n; off /= n; behind /= n;

    if (inside > 0.36) {
      if (on > 0.3) { put(x, y, '#%&@'[Math.floor(g * 4)], 1, true); continue; }
      if (off > 0.3) { put(x, y, g > 0.5 ? '.' : ':', 0.16); continue; }
      const v = clamp(ridge > 0.45 ? 0.34 + light * 0.72 : (lit ? 0.2 : 0.12) + light ** 1.5 * 0.86 + (g - 0.5) * 0.08);
      const edge = inside < 0.82 || (ridge > 0.25 && ridge < 0.62), turn = ((Math.atan2(gy, gx) * 180 / Math.PI) % 180 + 180) % 180;
      put(x, y, edge ? (turn < 22 || turn > 158 ? '|' : turn < 68 ? '/' : turn < 112 ? (inside < 0.6 ? '_' : '-') : '\\') : RAMP[Math.min(RAMP.length - 1, 1 + Math.floor(v * (RAMP.length - 1)))], 0.3 + v * 0.8, v > 0.8 && !lit);
      continue;
    }
    if (behind > 0.36) {
      const m = Math.hypot(bx, by), v = clamp(0.32 - (bx + by) / n * 1.4 + (g - 0.5) * 0.1);
      put(x, y, behind < 0.8 && m > 0.5 ? (Math.abs(bx) > Math.abs(by) * 2 ? '|' : Math.abs(by) > Math.abs(bx) * 2 ? '-' : bx * by > 0 ? '/' : '\\') : RAMP[2 + Math.floor(v * 9)], 0.2 + v * 0.5);
      continue;
    }

    // A dark gap round the thing keeps it clear of what is behind.
    if (y <= horizon && mid[(y * QY + 3) * w + x * QX + 2] > 0.1) continue;
    if (y > horizon) {
      // The ground, wider apart the nearer it comes, with the shadow or the reflection of the thing.
      const depth = (y - horizon) / Math.max(1, rows - horizon);
      const sx = setting === 'sea' ? x * QX + Math.round(Math.sin(y * 1.7) * 3) : Math.round(x * QX - (y - ground) * QX * 1.9), sy = Math.round((2 * ground - y) * QY - (y - ground) * QY * (setting === 'sea' ? 0.4 : 1.6)) - 3;
      const cast = !flies && y >= ground && sx >= 0 && sx < w && sy >= 0 && sy < h ? mid[sy * w + sx] : 0;
      if (setting === 'sea') {
        const wave = Math.sin(x * (0.5 - depth * 0.28) + y * 2.1 + phase) + Math.sin(x * 0.13 - y * 0.9);
        if (cast > 0.4 && g > 0.25) put(x, y, g > 0.6 ? '~' : '=', 0.5 - depth * 0.2);
        else if (wave > -0.15) put(x, y, wave > 1.1 ? '~' : wave > 0.4 ? '-' : '.', 0.2 + wave * 0.12);
      } else if (setting === 'room') {
        const board = (y - horizon) % 2 === 0;
        put(x, y, cast > 0.35 ? '.' : board ? ((x + y * 7) % 23 === 0 ? '+' : '-') : g > 0.55 ? '.' : ' ', cast > 0.35 ? 0.1 : board ? 0.26 : 0.16);
      } else if (cast > 0.35) put(x, y, ':', 0.1);
      else if (g < 0.74 - depth * 0.15) put(x, y, g < 0.05 ? '"' : g < 0.3 ? ',' : g < 0.5 ? '.' : depth < 0.12 ? '_' : '-', 0.3 - depth * 0.12);
      continue;
    }

    const up = horizon - y, top = far[x];
    if (up < top) {
      const slope = (far[Math.min(cols - 1, x + 1)] ?? top) - (far[Math.max(0, x - 1)] ?? top), crest = up >= top - 1;
      if (setting === 'city') {
        const wall = far[Math.max(0, x - 1)] !== top || far[Math.min(cols - 1, x + 1)] !== top;
        if (crest) put(x, y, '_', 0.3); else if (wall) put(x, y, '|', 0.24);
        else if ((x + up) % 2 === 0 && grain(x, y, seed + 5) > 0.8) put(x, y, grain(y, x, seed) > 0.6 ? '#' : ':', 0.34, true); else put(x, y, '.', 0.12);
      } else put(x, y, crest ? (slope > 0 ? '/' : slope < 0 ? '\\' : '-') : setting === 'peaks' ? (slope > 0 ? (g > 0.4 ? ';' : ':') : g > 0.6 ? '.' : ' ') : g > 0.35 ? ':' : '.', crest ? 0.3 : setting === 'peaks' && slope > 0 ? 0.2 : 0.14);
      continue;
    }
    if (setting === 'room') { // A wall, with light falling across it from a window.
      const beam = ((x + y * 1.1 + phase * 4) % 34) < 13 && y > rows * 0.12;
      if (y === horizon) put(x, y, '_', 0.34); else if (beam ? g < 0.8 : g < 0.4) put(x, y, beam ? (g < 0.4 ? ':' : '.') : '.', beam ? 0.22 : 0.12);
      continue;
    }
    // The sky: brighter towards the light, and thinner towards the top.
    const glow = clamp(1 - Math.hypot((x / cols - 0.3) * 1.2, y / Math.max(1, horizon) - 0.45) * 1.15), cloud = Math.sin(x * 0.07 + phase + Math.sin(y * 0.5) * 0.8) * Math.sin(y * 0.42 + phase * 2), v = glow * 0.62 + (cloud > 0.45 ? 0.35 : 0) + 0.16;
    if (setting === 'sea' && y === horizon) put(x, y, '_', 0.4);
    else if (g < v * 0.92) put(x, y, v > 0.75 && g < 0.3 ? ':' : cloud > 0.45 && g < 0.35 ? '-' : g < 0.01 ? '+' : '.', 0.1 + v * 0.2);
  }

  // Little things to find: birds, somebody out walking, a lamp that is on.
  if (!small && setting !== 'room') {
    const free = (x: number, y: number, ww: number, hh: number) => { for (let j = 0; j < hh; j++) for (let i = 0; i < ww; i++) { const X = (x + i) * QX + 2, Y = (y + j) * QY + 3; if (X < 0 || Y < 0 || X >= w || Y >= h || body[Y * w + X] > 0.2 || (back && back[Y * w + X] > 0.2)) return false; } return true; };
    const stamp = (x: number, y: number, art: string[], v: number, hot = '') => { if (!free(x, y, Math.max(...art.map((s) => s.length)), art.length)) return; art.forEach((s, j) => [...s].forEach((ch, i) => { if (ch !== ' ') put(x + i, y + j, ch, hot.includes(ch) ? 1 : v, hot.includes(ch)); })); };
    const at = (k: number, from: number, to: number) => Math.round(cols * (from + grain(k, 9, seed) * (to - from)));
    stamp(at(1, 0.06, 0.2), Math.round(rows * 0.16), ['~v~'], 0.6); stamp(at(2, 0.72, 0.9), Math.round(rows * 0.24), ['-v-'], 0.5); stamp(at(2, 0.72, 0.9) + 5, Math.round(rows * 0.2), ['v'], 0.4);
    if (setting === 'sea') stamp(at(3, 0.04, 0.16), horizon - 2, ['  |\\', ' _|_\\_', ' \\___/'], 0.62);
    else {
      stamp(at(4, 0.8, 0.9), ground - 2, [' o', '/|\\', '/ \\'], 0.85);
      stamp(at(5, 0.05, 0.14), ground - 6, ['.-.', '|*|', "'|'", ' |', ' |', ' |', ' |'], 0.7, '*');
    }
  }
  return { cols, rows, text, tone, warm };
}

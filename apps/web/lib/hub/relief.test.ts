import { expect, it } from 'vitest';
import { building } from './building';
import { QX, QY, SETTINGS, scene } from './relief';

const cols = 80, rows = 40, w = cols * QX, h = rows * QY;
const block = (x0: number, y0: number, x1: number, y1: number) => { const m = new Float32Array(w * h); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * w + x] = 1; return m; };
const layers = { body: block(100, 60, 220, 238), line: block(100, 60, 220, 66) };

it('fills more than half the picture, in many tones, the same way each time', () => {
  for (const setting of SETTINGS) {
    const a = scene({ cols, rows, layers, setting, seed: 7, ground: 34 }), full = a.text.filter((c) => c !== ' ').length / a.text.length;
    expect(a.text.every((c) => c.length === 1)).toBe(true); expect(full).toBeGreaterThan(0.45);
    expect(new Set([...a.tone].map((t) => Math.round(t * 10))).size).toBeGreaterThan(5);
    expect(scene({ cols, rows, layers, setting, seed: 7, ground: 34 })).toEqual(a);
  }
});
it('is lit from the upper left', () => {
  const { tone } = scene({ cols, rows, layers, setting: 'hills', seed: 7, ground: 34 }), row = 20 * cols;
  expect(tone[row + 27]).toBeGreaterThan(tone[row + 52]);
});
it('gives each name its own building, and a better fit more light', () => {
  const lights = (s: number | null) => building('Tessel', s).lit!.split('M').length, names = ['Meridian Pay', 'Kestrel Labs', 'Tessel', 'Brightwell', '株式会社', '', 'A'];
  expect(building('Tessel', 4)).toEqual(building('Tessel', 4)); expect(new Set(names.map((n) => building(n, 4).body)).size).toBe(names.length);
  expect(lights(5)).toBeGreaterThan(lights(4)); expect(lights(4)).toBeGreaterThan(lights(3)); expect(building('Tessel', 5).dark).toBe('');
});

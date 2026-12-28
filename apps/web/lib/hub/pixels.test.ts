import { describe, expect, it } from 'vitest';
import { creature, MARK_RUNS } from './pixels';

const drawn = (name: string) => creature(name).map((p) => `${p.x},${p.y}`).sort().join(' ');
describe('creatures', () => {
  it('stay the same for a name, whatever its case', () => expect(drawn('Scout')).toBe(drawn('scout ')));
  it('are the same on both sides and have two eyes', () => {
    for (const n of ['Scout', 'a', '?', 'Muse 2', '']) {
      const on = new Set(creature(n).map((p) => `${p.x},${p.y}`));
      for (const p of creature(n)) expect(on.has(`${7 - p.x},${p.y}`)).toBe(true);
      expect(creature(n).filter((p) => p.eye)).toHaveLength(2);
    }
  });
  it('differ between most names', () => {
    const names = Array.from({ length: 40 }, (_, i) => `agent ${i}`);
    expect(new Set(names.map(drawn)).size).toBeGreaterThan(35);
  });
});
it('the mark fits its grid', () => { for (const r of MARK_RUNS) expect(r.x + r.w).toBeLessThanOrEqual(16); });

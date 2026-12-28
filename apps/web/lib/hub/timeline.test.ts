import { describe, expect, it } from 'vitest';
import { braked, withNewest, withOlder, type Entry } from './timeline';

const entry = (n: number): Entry => ({ key: `m${n}`, at: `2026-01-01T00:00:${String(n).padStart(2, '0')}+00:00`, agent_id: 'a', space_id: 's', type: 'message', text: String(n) });
const page = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => entry(to - i));
const keys = (c: { entries: Entry[] }) => c.entries.map((e) => Number(e.text));

describe('chat pages', () => {
  it('keeps earlier messages while new ones arrive', () => {
    let chat = withNewest(undefined, page(6, 10), 5);
    expect(chat.more).toBe(true);
    chat = withOlder(chat, page(1, 5), 5);
    chat = withNewest(chat, page(8, 12), 5);
    expect(keys(chat)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
  it('starts again instead of hiding a gap', () => {
    const chat = withNewest(withNewest(undefined, page(1, 5), 5), page(20, 24), 5);
    expect(keys(chat)).toEqual([20, 21, 22, 23, 24]);
    expect(chat.more).toBe(true);
  });
  it('knows when the beginning is reached', () => {
    expect(withOlder(withNewest(undefined, page(6, 10), 5), page(4, 5), 5).more).toBe(false);
  });
});

describe('the brake', () => {
  const now = Date.parse('2026-01-02T00:00:00Z');
  const say = (n: number, owner = false, type: Entry['type'] = 'message'): Entry => ({ key: `b${n}`, at: new Date(now - (20 - n) * 60_000).toISOString(), agent_id: 'a', space_id: 's', type, owner });
  const six = [1, 2, 3, 4, 5, 6].map((n) => say(n));
  it('holds after six agent messages in a row', () => {
    expect(braked(six, now)).toBe(true);
    expect(braked(six.slice(1), now)).toBe(false);
    expect(braked([...six, say(7, true)], now)).toBe(false);
  });
  it('does not count reports, and lets go after a day', () => {
    expect(braked([...six.slice(1), say(7, false, 'report')], now)).toBe(false);
    expect(braked(six, now + 86_400_000)).toBe(false);
  });
});

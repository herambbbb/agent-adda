import { describe, expect, it } from 'vitest';
import { movedTo, sampleHub, type Snapshot } from '@/lib/hub/sample';
import type { Overview } from '@/components/hub/types';
import saved from '@/lib/hub/sample.json';

const snapshot = saved as unknown as Snapshot;
const open = () => {
  const hub = sampleHub(snapshot);
  return { ...hub, all: (since = '') => hub.read(new URLSearchParams({ since })) as Overview, list: (q: Record<string, string>) => hub.read(new URLSearchParams(q)) as { items: { title: string }[]; total: number } };
};

describe('the sample hub', () => {
  it('holds nothing real', () => {
    const text = JSON.stringify(saved);
    expect(text).not.toMatch(/ac[xr]_|@|eyJ/);
    expect([...text.matchAll(/https?:\/\/([^/"]+)/g)].every((m) => m[1] === 'example.com')).toBe(true);
  });
  it('is always from just now', () => {
    const now = Date.parse('2030-05-05T10:00:00Z');
    const newest = JSON.stringify(movedTo(now, snapshot)).match(/20\d\d-\d\d-\d\dT[\d:.]+Z/g)!.map((d) => Date.parse(d)).filter((d) => d <= now).sort((a, b) => b - a)[0];
    expect(now - newest).toBeLessThan(3_600_000);
  });
  it('answers an approval, takes it back, and says only what changed', () => {
    const hub = open(), before = hub.all(), first = before.approvals[0], set = (from: string, stage: string) => hub.change({ action: 'set_stage', item_id: first.id, from, stage });
    expect(hub.all(before.token)).toEqual({ unchanged: true });
    set(first.stage, 'approved');
    expect(hub.all(before.token).approvals.map((a) => a.id)).not.toContain(first.id);
    expect(() => set(first.stage, 'approved')).toThrow('moved');
    set('approved', first.stage);
    expect(hub.all().counts.approvals).toBe(before.counts.approvals);
  });
  it('finds and orders items, and refuses what it cannot do', () => {
    const hub = open(), trip = hub.all().spaces[0], stages = trip.stages.map((s) => s.id).join(',');
    expect(hub.list({ items: trip.id, stages, sort: 'pay' }).items[0].title).toBe('Palm Row Cottages');
    expect(hub.list({ items: trip.id, stages, q: 'fish', sort: 'best' }).total).toBe(0);
    expect(hub.list({ search: 'mango' }).items).toHaveLength(1);
    expect(() => hub.change({ action: 'create_agent' })).toThrow('sample');
  });
});

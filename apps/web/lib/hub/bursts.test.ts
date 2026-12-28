import { describe, expect, it } from 'vitest';
import { bursts } from './bursts';
import type { Entry } from './timeline';

let n = 0;
const e = (type: Entry['type'], agent_id: string, more: Partial<Entry> = {}): Entry => ({ key: `k${++n}`, at: new Date(2026, 0, 2, 10, n).toISOString(), agent_id, space_id: 's', type, ...more });

describe('bursts', () => {
  it('gives each agent one row between two messages and keeps messages in place', () => {
    const rows = bursts([e('found', 'a'), e('found', 'b'), e('found', 'a'), e('message', 'a', { text: 'hi' }), e('report', 'a', { did: 'x' })]);
    expect(rows.map((r) => (r.type === 'burst' ? `${r.agent_id}${r.found.length}${r.runs.length}` : r.text))).toEqual(['b10', 'a20', 'hi', 'a01']);
  });
  it('counts a repeated report once, but not one with a new problem', () => {
    const [row] = bursts([e('report', 'a', { did: 'x' }), e('report', 'a', { did: 'x' }), e('report', 'a', { did: 'x', blockers: 'login' })]);
    expect(row.type === 'burst' && row.runs.length).toBe(2);
  });
  it('keeps only the last move of an item and starts again each day', () => {
    const rows = bursts([e('moved', 'a', { item_id: 'i', stage: 'one' }), e('moved', 'a', { item_id: 'i', stage: 'two' }), { ...e('found', 'a'), at: new Date(2026, 0, 3, 9).toISOString() }]);
    expect(rows).toHaveLength(2);
    expect(rows[0].type === 'burst' && rows[0].moved.map((m) => m.stage)).toEqual(['two']);
  });
});

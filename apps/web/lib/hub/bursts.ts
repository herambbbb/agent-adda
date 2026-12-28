import type { Entry } from './timeline';

/** What one agent did between two messages, told once instead of line by line. */
export interface Burst { key: string; type: 'burst'; agent_id: string; at: string; entries: Entry[]; runs: Entry[]; found: Entry[]; moved: Entry[] }
export type Row = (Entry & { type: 'message' }) | Burst;

const dayOf = (iso: string) => new Date(iso).toDateString();
const same = (a: Entry, b: Entry) => (a.did ?? '') === (b.did ?? '') && (a.blockers ?? '') === (b.blockers ?? '');

/** Messages stay as they are. Between them, each agent gets one row a day, placed where it last did something. */
export function bursts(entries: Entry[]): Row[] {
  const out: Row[] = [];
  let open = new Map<string, Burst>();
  const flush = () => { out.push(...[...open.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))); open = new Map(); };
  let day = '';
  for (const e of entries) {
    if (dayOf(e.at) !== day) { flush(); day = dayOf(e.at); }
    if (e.type === 'message') { flush(); out.push(e as Entry & { type: 'message' }); continue; }
    const b = open.get(e.agent_id) ?? { key: `b${e.key}`, type: 'burst' as const, agent_id: e.agent_id, at: e.at, entries: [], runs: [], found: [], moved: [] };
    open.set(e.agent_id, b);
    b.at = e.at;
    b.entries.push(e);
    // An agent that reports the same thing again has not done it again.
    if (e.type === 'report') { const i = b.runs.findIndex((r) => same(r, e)); if (i >= 0) b.runs.splice(i, 1); b.runs.push(e); }
    else if (e.type === 'found') b.found.push(e);
    else { const i = b.moved.findIndex((m) => m.item_id === e.item_id); if (i >= 0) b.moved.splice(i, 1); b.moved.push(e); }
  }
  flush();
  return out;
}

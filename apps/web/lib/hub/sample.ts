import type { Fresh, Item, ItemEvent, Overview, Space } from '@/components/hub/types';
import type { Entry } from './timeline';

/** A made-up hub, as the server would have sent it at `at`. Made by scripts/sample.mjs. */
export interface Snapshot { at: string; overview: Overview; pages: { item: Item; events: ItemEvent[] }[] }

const NOT_HERE = 'That does not work in the sample. In your own hub it does.';
const DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d/;

/** The same data as if it had been saved just now, so nothing in it looks old. */
export function movedTo(now: number, from: Snapshot): Snapshot {
  const by = now - Date.parse(from.at);
  return JSON.parse(JSON.stringify(from), (_key, v) => (typeof v === 'string' && DATE.test(v) ? new Date(Date.parse(v) + by).toISOString() : v));
}

const price = (i: Item) => Number((i.comp ?? i.fields.Price ?? '').match(/\d[\d,]*/)?.[0].replace(/,/g, '') ?? 0);
const ORDER: Record<string, (a: Item, b: Item) => number> = {
  new: (a, b) => (a.created_at < b.created_at ? 1 : -1), pay: (a, b) => price(b) - price(a), name: (a, b) => (a.company ?? a.title).localeCompare(b.company ?? b.title),
  fit: () => 0,
};

/** Answers what HubApp asks, from memory. Reloading the page starts it again. */
export function sampleHub(given: Snapshot) {
  const { overview, pages } = structuredClone(given);
  let version = 1;
  const items = () => pages.map((p) => p.item);
  const kind = (i: Item) => overview.spaces.find((s) => s.id === i.space_id)?.stages.find((s) => s.id === i.stage)?.kind;
  // What needs a decision or work comes first, then the best fit.
  const rank = (i: Item) => (['approval', 'approved', 'todo'].indexOf(kind(i) ?? '') + 4) % 4;
  const said = new Map(overview.fresh.map((f) => [f.id, f.said]));
  const best = (a: Item, b: Item) => Number(b.score ?? -1) - Number(a.score ?? -1);

  function now(): Overview {
    const count = (s: Space) => Object.fromEntries(s.stages.map((x) => [x.id, items().filter((i) => i.space_id === s.id && i.stage === x.id).length]));
    const approvals = items().filter((i) => kind(i) === 'approval').sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1));
    return structuredClone({
      ...overview, token: `sample-${version}`, approvals,
      fresh: items().filter((i) => kind(i) === 'todo').sort(best).map((i): Fresh => ({ ...i, said: said.get(i.id) ?? null })),
      counts: { ...overview.counts, approvals: approvals.length, spaces: Object.fromEntries(overview.spaces.map((s) => [s.id, count(s)])) },
    });
  }

  function read(q: URLSearchParams): unknown {
    if (q.has('item')) {
      const page = pages.find((p) => p.item.id === q.get('item'));
      if (!page) throw new Error('That no longer exists');
      return structuredClone(page);
    }
    const words = (q.get('q') ?? q.get('search') ?? '').toLowerCase();
    const found = items().filter((i) => !words || JSON.stringify([i.title, i.company, i.fields]).toLowerCase().includes(words)).sort(best);
    if (q.has('search')) return { items: found.slice(0, 24) };
    if (q.has('items')) {
      const stages = (q.get('stages') ?? '').split(','), least = Number(q.get('min') || 0);
      const list = found.filter((i) => i.space_id === q.get('items') && stages.includes(i.stage) && (!least || Number(i.score) >= least));
      const order = ORDER[q.get('sort') ?? 'best'];
      if (order) list.sort(order);
      else list.sort((a, b) => rank(a) - rank(b));
      return { items: list.slice(0, Number(q.get('limit') || 50)), total: list.length };
    }
    if (q.has('chat')) return { entries: [] };
    if (q.has('versions')) return { versions: [] };
    return q.get('since') === `sample-${version}` ? { unchanged: true } : now();
  }

  function change(b: Record<string, unknown>): unknown {
    const page = pages.find((p) => p.item.id === b.item_id), at = new Date().toISOString();
    if (b.action === 'set_stage' && page) {
      if (b.from && b.from !== page.item.stage) throw new Error('It has moved since you opened it');
      page.item.stage = String(b.stage);
      page.events.unshift({ id: 1 + Math.max(0, ...page.events.map((e) => e.id)), agent_id: null, by_owner: true, kind: page.item.stage, note: null, created_at: at,
        data: b.proposal ? { proposal: String(b.proposal) } : null });
    } else if (b.action === 'decide_lesson') {
      const lesson = overview.lessons.find((l) => l.id === b.lesson_id);
      if (lesson && b.status === 'approved') Object.assign(lesson, { status: 'approved', decided_at: at, ...(b.body ? { body: b.body } : {}) });
      else overview.lessons = overview.lessons.filter((l) => l !== lesson);
    } else if (b.action === 'send_message') {
      const entry: Entry = { key: `m${b.client_id}`, at, agent_id: 'you', space_id: String(b.space_id), type: 'message', owner: true, text: String(b.text), client_id: String(b.client_id) };
      (overview.chats[entry.space_id] ??= []).unshift(entry);
    } else if (b.action === 'seen') {
      overview.seen.push(String(b.id));
    } else if (b.action === 'show_tips') {
      overview.seen = overview.seen.filter((x) => !x.startsWith('tip-'));
    } else throw new Error(NOT_HERE);
    version += 1;
    return { ok: true };
  }
  return { read, change };
}

let hub: Promise<ReturnType<typeof sampleHub>> | undefined;
/** Stands in for the server on the sample page. The data is fetched only there. */
export async function askSample(url: string, init?: RequestInit): Promise<any> {
  hub ??= import('./sample.json').then((m) => sampleHub(movedTo(Date.now(), m.default as unknown as Snapshot)));
  const { read, change } = await hub;
  return init?.method === 'POST' ? change(JSON.parse(String(init.body))) : read(new URL(url, 'https://sample').searchParams);
}

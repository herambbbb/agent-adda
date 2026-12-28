import { FIRST_SPACE, SEEN_IDS } from './first-run';
import { createHash, randomBytes } from 'node:crypto';
import { getSupabaseClient } from '@/lib/db';
import { ownerRow } from '@/lib/owner';
import { postMessage } from '@/lib/hub/post';
import { HubError } from '@/lib/hub/actions';
import { later, seal, testWake, wakeForApproval, wakeForOwnerMessage } from '@/lib/hub/wake';
import { answersAsRules, TEMPLATES, type SpaceStage } from '@/lib/hub/templates';
import { canSendTo } from '@/lib/hub/outbound';
import { containsSecret, itemKey, jobKey, normalizeJobUrl } from '@/lib/hub/job-input';
import { changedPrefs, nameOfLink, readPrefs } from '@/lib/hub/prefs';

/** What the owner sees and does. Callers must have checked that this is the owner. */

const KEY_DAYS = 90;
/** Names in the page's own set of icons. */
const SPACE_ICONS = ['briefcase', 'plane', 'key', 'cart', 'book', 'pen', 'agents', 'calendar', 'home', 'search', 'star', 'heart', 'coin', 'camera', 'car', 'leaf', 'music', 'gift', 'list', 'bolt'];
const BRANDS = ['claude', 'grok', 'muse', 'instinct', 'chatgpt'];

type Row = Record<string, any>;

async function must<T>(query: PromiseLike<{ data: T | null; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await query;
  if (error) {
    console.error(`[hub] ${what}: ${error.message}`);
    throw new HubError(`Could not ${what}`, 500);
  }
  return data as T;
}

/** How much of a chat is sent at once. */
const CHAT_PAGE = 80;
const SORTS = ['best', 'fit', 'new', 'pay', 'name'];

function limit(v: string | null, usual: number): number {
  const n = Number(v ?? usual);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 1000) : usual;
}
function when(v: string | null): string {
  if (!v || Number.isNaN(Date.parse(v))) throw new HubError('Bad date', 400);
  return v;
}

/**
 * What the owner's page reads. Everything on it by default; or an older part
 * of one chat, one space's list, or one item's history.
 */
export async function hubRead(q: URLSearchParams): Promise<Row> {
  if (q.has('chat')) {
    return { entries: await rpc('hub_timeline', {
      p_space: id(q.get('chat')), p_limit: CHAT_PAGE, p_before: when(q.get('before')), p_before_key: str(q.get('key'), 'key', 80),
    }, 'load earlier messages') };
  }
  if (q.has('items')) {
    const sort = q.get('sort') ?? 'best';
    if (!SORTS.includes(sort)) throw new HubError('Unknown order', 400);
    const number = (name: string) => (q.get(name) ? limit(q.get(name), 0) : null);
    return rpc('hub_owner_items', {
      p_space: id(q.get('items')), p_stages: str(q.get('stages'), 'Steps', 2000).split(','), p_query: str(q.get('q'), 'Search', 200, true) || null,
      p_sort: sort, p_min_score: number('min'), p_days: number('days'), p_has_pay: q.get('pay') === '1', p_limit: limit(q.get('limit'), 50),
    }, 'load the list');
  }
  if (q.has('search')) return { items: await search(str(q.get('search'), 'Search', 200)) };
  if (q.has('brief')) return away(when(q.get('brief')));
  if (q.has('versions')) return { versions: await versions(str(q.get('versions'), 'Document', 40)) };
  if (q.has('item')) {
    const page = await rpc('hub_owner_item_page', { p_item: id(q.get('item')) }, 'open it');
    if (!page) throw new HubError('That no longer exists', 404);
    return page;
  }
  // Most visits find nothing new, so ask that first.
  const today = when(q.get('today') ?? new Date().toISOString().slice(0, 10));
  const approvals = limit(q.get('approvals'), 50);
  const [change, seen] = await Promise.all([rpc('hub_change_token', {}, 'load the hub'), seenIds()]);
  const token = createHash('sha256').update(`${change} ${seen} ${today} ${approvals}`).digest('hex').slice(0, 24);
  if (q.get('since') === token) return { unchanged: true };
  return { token, ...(await overview(today, approvals)), seen };
}

const openRows = () => must<Row[]>(getSupabaseClient().from('hub_spaces').select('id, template, stages').is('archived_at', null), 'load your spaces');

/** The best few matches from every space. */
async function search(query: string): Promise<Row[]> {
  const pages = await Promise.all((await openRows()).map((s) => rpc('hub_owner_items', {
    p_space: s.id, p_stages: (s.stages as SpaceStage[]).map((x) => x.id), p_query: query, p_sort: 'best', p_min_score: null, p_days: null, p_has_pay: false, p_limit: 8,
  }, 'search')));
  return pages.flatMap((p) => p.items).slice(0, 24);
}

/** What the agents got done since a moment, for the summary on Home. */
async function away(since: string): Promise<Row> {
  const spaces = await openRows();
  const [counts, fresh] = await Promise.all([
    rpc('hub_owner_counts', { p_today: since }, 'count your items'),
    must<Row[]>(getSupabaseClient().from('hub_jobs').select('title, company, score, stage, space_id').in('space_id', spaces.map((s) => s.id))
      .gte('created_at', since).order('score', { ascending: false, nullsFirst: false }).limit(50), 'find the best new one'),
  ]);
  const best = fresh.find((j) => (spaces.find((s) => s.id === j.space_id)!.stages as SpaceStage[]).some((x) => x.id === j.stage && x.kind !== 'closed'));
  return { found: counts.found_today, done: counts.done_today, best: best ? { title: best.title, company: best.company, score: best.score } : null };
}

/** Finished things with nothing recorded for as long as their space allows. Being found again by another agent is not news about them. */
async function quiet(spaces: Row[]): Promise<Row[]> {
  const pages = await Promise.all(spaces.map(async (s) => {
    const { remind } = readPrefs(s as { template: string }), first = (s.stages as SpaceStage[]).find((x) => x.kind === 'done');
    if (!remind || !first) return [];
    const before = Date.now() - remind * 86_400_000;
    const items = await must<Row[]>(getSupabaseClient().from('hub_jobs')
      .select('id, space_id, title, company, found_by, applied_by, applied_at, events:hub_job_events(kind, created_at)')
      .eq('space_id', s.id).eq('stage', first.id).lt('applied_at', new Date(before).toISOString()).order('applied_at').limit(200), 'load what is waiting for a reply');
    return items.filter((j) => (j.events as Row[]).every((e) => e.kind === 'found_again' || Date.parse(e.created_at) < before));
  }));
  return pages.flat().sort((a, b) => Date.parse(a.applied_at) - Date.parse(b.applied_at)).slice(0, 20)
    .map((j) => ({ id: j.id, space_id: j.space_id, title: j.title, company: j.company, applied_at: j.applied_at, agent_id: j.applied_by ?? j.found_by }));
}

const FRESH = 40;
/** The best things nobody has decided on yet, each with the newest note an agent left on it. */
async function fresh(spaces: Row[]): Promise<Row[]> {
  const pages = await Promise.all(spaces.map((s) => {
    const todo = (s.stages as SpaceStage[]).filter((x) => x.kind === 'todo').map((x) => x.id);
    return todo.length ? rpc('hub_owner_items', { p_space: s.id, p_stages: todo, p_query: null, p_sort: 'best', p_min_score: null, p_days: null, p_has_pay: false, p_limit: FRESH }, 'load what is new') : { items: [] };
  }));
  // What has no fit yet is shown, since nobody has judged it.
  const items: Row[] = pages.flatMap((p, i) => { const { min_fit } = readPrefs(spaces[i] as { template: string }); return p.items.filter((x: Row) => x.score === null || Number(x.score) >= min_fit); });
  if (!items.length) return [];
  const notes = await must<Row[]>(getSupabaseClient().from('hub_job_events').select('job_id, agent_id, note').in('job_id', items.map((i) => i.id))
    .eq('by_owner', false).not('note', 'is', null).order('id', { ascending: false }).limit(1000), 'load the notes');
  const newest = new Map<string, Row>();
  for (const n of notes) if (!newest.has(n.job_id)) newest.set(n.job_id, n);
  return items.map((i) => ({ ...i, said: newest.has(i.id) ? { agent_id: newest.get(i.id)!.agent_id, note: newest.get(i.id)!.note } : null }));
}

/** Saved versions of the profile, the lessons, or one space's rules, newest first. */
async function versions(of: string): Promise<Row[]> {
  const db = getSupabaseClient();
  if (of === 'profile') return must(db.from('hub_profile').select('id, body, created_at').order('id', { ascending: false }).limit(50), 'load the versions');
  if (of === 'lessons') return must(db.from('hub_lesson_log').select('id, lesson_id, title, body, status, created_at').order('id', { ascending: false }).limit(100), 'load the versions');
  return must(db.from('hub_rules').select('id, body, created_at').eq('space_id', id(of)).order('id', { ascending: false }).limit(50), 'load the versions');
}

/** Refuse to save over a version the page had not seen. */
function sameVersion(latest: Row | null, from: unknown): void {
  if (from !== undefined && (latest?.id ?? null) !== from) throw new HubError('This was changed somewhere else since you opened it. Copy your text, then reload.', 409);
}
const latestRules = (space: string) => must<Row | null>(getSupabaseClient().from('hub_rules').select('id, body, created_at')
  .eq('space_id', space).order('id', { ascending: false }).limit(1).maybeSingle(), 'load the rules');
const latestProfile = () => must<Row | null>(getSupabaseClient().from('hub_profile').select('id, body, created_at')
  .order('id', { ascending: false }).limit(1).maybeSingle(), 'load your profile');

/** Whether this hub is still being set up and nothing was put in the space it started with. */
async function untouchedFirst(): Promise<boolean> {
  const db = getSupabaseClient();
  if ((await seenIds()).includes('setup')) return false;
  const [space, agents, items] = await Promise.all([
    must<Row | null>(db.from('hub_spaces').select('id').eq('id', FIRST_SPACE).is('archived_at', null).maybeSingle(), 'load your spaces'),
    must<Row[]>(db.from('hub_space_agents').select('agent_id').eq('space_id', FIRST_SPACE).limit(1), 'load your spaces'),
    must<Row[]>(db.from('hub_jobs').select('id').eq('space_id', FIRST_SPACE).limit(1), 'load your spaces'),
  ]);
  return !!space && !agents.length && !items.length;
}

/** Setup steps and tips the owner is done with. */
const seenIds = async (): Promise<string[]> => (await must<Row[]>(getSupabaseClient().from('hub_seen').select('id').order('id'), 'load the hub')).map((s) => s.id);

async function overview(today: string, approvalLimit: number): Promise<Row> {
  const db = getSupabaseClient();
  const allSpaces = await must<Row[]>(db.from('hub_spaces')
    .select('*, agents:hub_space_agents(agent_id, auto_act, read_through)').order('created_at'), 'load your spaces');
  const open = allSpaces.filter((s) => !s.archived_at);
  const [chats, approvals, counts, lessons, reports, rules, members, tokens, grants, profile, wakes, waitingReply, undecided, unsure] = await Promise.all([
    Promise.all(open.map(async (s) => [s.id, await rpc('hub_timeline', { p_space: s.id, p_limit: CHAT_PAGE }, 'load the chat')])),
    rpc('hub_owner_approvals', { p_limit: approvalLimit }, 'load your approvals'),
    rpc('hub_owner_counts', { p_today: today }, 'count your items'),
    must<Row[]>(db.from('hub_lessons').select('*').neq('status', 'rejected').order('created_at', { ascending: false }).limit(1000), 'load the playbook'),
    must<Row[]>(db.from('hub_reports').select('*').order('created_at', { ascending: false }).limit(80), 'load reports'),
    Promise.all(open.map((s) => latestRules(s.id))),
    must<Row[]>(db.from('hub_agents').select('*').order('label'), 'load agents'),
    must<Row[]>(db.from('connector_tokens').select('agent_id, expires_at, last_used_at, audience, agents(name)')
      .is('revoked_at', null).gt('expires_at', new Date().toISOString()), 'load connections'),
    // Claude's access tokens last an hour; the sign-in behind them lasts longer.
    must<Row[]>(db.from('oauth_refresh_tokens').select('agent_id, agents(name)')
      .is('revoked_at', null).is('consumed_at', null).gt('expires_at', new Date().toISOString()), 'load sign-ins'),
    latestProfile(),
    must<Row[]>(db.from('hub_wakes').select('agent_id, url, last_wake_at, last_error'), 'load wake-ups'),
    quiet(open),
    fresh(open),
    rpc('hub_owner_unsure', {}, 'load what may be done'),
  ]);

  const memberIds = new Set(members.filter((m) => !m.removed_at).map((m) => m.agent_id));
  const live = new Map<string, Row>();
  const waiting = new Map<string, string>();
  for (const t of tokens) {
    const seen = live.get(t.agent_id);
    if (!seen || t.expires_at > seen.expires_at) live.set(t.agent_id, t);
    if (t.audience && !memberIds.has(t.agent_id)) waiting.set(t.agent_id, t.agents?.name ?? 'Unnamed connector');
  }
  const signedIn = new Set(grants.map((g) => g.agent_id));
  for (const g of grants) {
    if (!memberIds.has(g.agent_id)) waiting.set(g.agent_id, g.agents?.name ?? 'Unnamed connector');
  }
  return {
    spaces: allSpaces.map((s) => ({ ...s, rules: rules[open.indexOf(s)] ?? null })),
    chats: Object.fromEntries(chats), chat_page: CHAT_PAGE, approvals, counts, lessons, reports, profile, quiet: waitingReply, unsure, fresh: undecided.filter((x) => !x.unsure && !x.stuck),
    agents: members.map((m) => {
      const t = live.get(m.agent_id);
      const w = wakes.find((x) => x.agent_id === m.agent_id);
      return { ...m, wake: w ? { host: new URL(w.url).host, at: w.last_wake_at, error: w.last_error } : null, connection: signedIn.has(m.agent_id) || t?.audience ? 'signed_in' : t ? 'key' : 'none', key_expires_at: t && !t.audience ? t.expires_at : null, last_request: t?.last_used_at ?? null };
    }),
    // Signed in through Claude but not yet let into the hub.
    waiting: [...waiting].map(([agent_id, name]) => ({ agent_id, name })),
  };
}

function str(v: unknown, field: string, max: number, optional = false): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s && !optional) throw new HubError(`${field} is required`, 400);
  if (s.length > max) throw new HubError(`${field} is too long`, 400);
  return s;
}

function id(v: unknown): string {
  if (typeof v !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)) throw new HubError('Bad id', 400);
  return v;
}

/**
 * Give this agent one new key. The database ends its old connection in the same
 * step, so if this fails the agent stays connected as it was. The key is
 * returned once and stored as a hash.
 */
async function issueKey(agentId: string): Promise<{ key: string; expires_at: string }> {
  const key = `acx_${randomBytes(32).toString('hex')}`;
  const expires_at = new Date(Date.now() + KEY_DAYS * 86_400_000).toISOString();
  await rpc('hub_owner_new_key', { p_agent: agentId, p_hash: createHash('sha256').update(key).digest('hex'), p_expires: expires_at }, 'create the key');
  return { key, expires_at };
}

async function requireMember(agentId: string): Promise<void> {
  const row = await must<Row | null>(getSupabaseClient().from('hub_agents').select('agent_id').eq('agent_id', agentId).is('removed_at', null).maybeSingle(), 'find the agent');
  if (!row) throw new HubError('That agent is not in the hub', 404);
}

async function addMember(agentId: string, body: Row): Promise<void> {
  const label = agentName(body.label);
  // An upsert, so an agent that was removed can come back.
  const { error } = await getSupabaseClient().from('hub_agents').upsert({
    agent_id: agentId, label, role: str(body.role, 'Role', 2000, true), brand: brand(body.brand),
    paused: false, removed_at: null,
  });
  if (error) throw nameTaken(error, label, 'add the agent');
  // An agent that comes back starts afresh, without its old permissions.
  await rpc('hub_owner_set_agent_spaces', { p_agent: agentId, p_spaces: [] }, 'add the agent');
  await rpc('hub_owner_set_agent_spaces', { p_agent: agentId, p_spaces: ids(body.space_ids) }, 'add the agent to its spaces');
}

async function rpc(name: string, args: Row, what: string): Promise<any> {
  const { data, error } = await getSupabaseClient().rpc(name, args);
  if (!error) return data;
  if (error.hint === 'not_found') throw new HubError('That no longer exists', 404);
  if (error.hint === 'conflict') throw new HubError('This changed since you opened it. Check it again.', 409);
  console.error(`[hub] ${what}: ${error.message}`);
  throw new HubError(`Could not ${what}`, 500);
}

function ids(v: unknown): string[] {
  if (!Array.isArray(v) || v.length > 100) throw new HubError('Choose from the list', 400);
  return v.map(id);
}

async function openSpace(v: unknown): Promise<Row> {
  const row = await must<Row | null>(getSupabaseClient().from('hub_spaces').select('*').eq('id', id(v)).is('archived_at', null).maybeSingle(), 'find the space');
  if (!row) throw new HubError('That space no longer exists', 404);
  return row;
}

/** Short names the owner typed: no blanks, no repeats. */
function names(v: unknown, field: string, max: number): string[] {
  if (!Array.isArray(v)) throw new HubError(`${field} must be a list`, 400);
  const list = v.map((n) => str(n, field, 40, true)).filter(Boolean);
  if (list.length > max) throw new HubError(`Use at most ${max} for ${field.toLowerCase()}`, 400);
  if (new Set(list.map((n) => n.toLowerCase())).size !== list.length) throw new HubError(`${field} has the same name twice`, 400);
  return list;
}

/**
 * The owner's edited steps. Existing ones keep their id and kind, so what an
 * agent may do in them cannot change by accident. New ones are finished steps;
 * finished steps can go when nothing is in them.
 */
async function editedStages(space: Row, v: unknown): Promise<SpaceStage[]> {
  if (!Array.isArray(v)) throw new HubError('Steps must be a list', 400);
  const given = v as { id?: string; name?: string }[];
  names(given.map((g) => g?.name), 'Steps', 20);
  const old = space.stages as SpaceStage[];
  const kept: SpaceStage[] = [];
  for (const o of old) {
    const g = given.find((x) => x?.id === o.id);
    if (g) { kept.push({ ...o, name: str(g.name, 'Step', 40) }); continue; }
    if (o.kind !== 'done') throw new HubError(`"${o.name}" is needed, but you can rename it`, 400);
    const used = await must<Row[]>(getSupabaseClient().from('hub_jobs').select('id').eq('space_id', space.id).eq('stage', o.id).limit(1), 'check the steps');
    if (used.length) throw new HubError(`Move everything out of "${o.name}" first`, 409);
  }
  const added = given.filter((g) => !g.id).map((g): SpaceStage => ({ id: `step_${randomBytes(3).toString('hex')}`, name: str(g.name, 'Step', 40), kind: 'done' }));
  const lastOpen = kept.findIndex((s) => s.kind === 'closed');
  kept.splice(lastOpen, 0, ...added);
  if (!kept.some((s) => s.kind === 'done')) throw new HubError('Keep at least one finished step', 400);
  return kept;
}

/** "Owner" and "You" are how the hub marks the owner's own messages. */
function agentName(v: unknown): string {
  const label = str(v, 'Name', 40);
  if (/^(owner|you)$/i.test(label)) throw new HubError('Choose another name; that one means you', 400);
  return label;
}

function brand(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (!BRANDS.includes(v as string)) throw new HubError('Unknown logo', 400);
  return v as string;
}

function spaceNameTaken(error: { code?: string; message: string }, name: string): HubError {
  if (error.code === '23505') return new HubError(`There is already a space called ${name}`, 409);
  console.error(`[hub] save the space: ${error.message}`);
  return new HubError('Could not save the space', 500);
}

function nameTaken(error: { code?: string; message: string }, label: string, what: string): HubError {
  if (error.code === '23505') return new HubError(`There is already an agent called ${label}`, 409);
  console.error(`[hub] ${what}: ${error.message}`);
  return new HubError(`Could not ${what}`, 500);
}

export async function hubOwnerAction(body: Row, email: string | undefined): Promise<Row> {
  const db = getSupabaseClient();
  // Every agent in a space reads what the owner writes there. The wake-up key is
  // the one secret meant to be sent; it is encrypted and never shown.
  if (body.action !== 'save_wake' && containsSecret(body)) {
    throw new HubError('This looks like it contains a key or password. Agents can read it, so remove it first.', 400);
  }
  switch (body.action) {
    case 'send_message': {
      const text = str(body.text, 'Message', 8000);
      const space = await openSpace(body.space_id);
      const author = await ownerRow();
      if (!author) throw new HubError('Could not send the message', 500);
      // The page names each message, so sending one again after a lost reply
      // does not post it twice.
      const client_id = body.client_id === undefined ? undefined : id(body.client_id);
      const sent = async () => !!client_id && !!(await must<Row | null>(db.from('messages').select('id').eq('metadata->>client_id', client_id).maybeSingle(), 'check the message'));
      if (await sent()) return {};
      try {
        await postMessage(space.channel_id, author, text, { source: 'dashboard', user_email: email, ...(client_id ? { client_id } : {}) });
      } catch (e) {
        if (await sent()) return {};
        throw e;
      }
      later(() => wakeForOwnerMessage(text, space.id));
      return {};
    }
    case 'set_stage': {
      const itemId = id(body.item_id);
      const item = await must<Row | null>(db.from('hub_jobs').select('space_id').eq('id', itemId).maybeSingle(), 'find it');
      if (!item) throw new HubError('That no longer exists', 404);
      const stages = (await openSpace(item.space_id)).stages as SpaceStage[];
      const to = stages.find((s) => s.id === body.stage);
      if (!to) throw new HubError('Unknown step', 400);
      await rpc('hub_owner_set_stage', { p_job: itemId, p_stage: to.id, p_note: str(body.note, 'Note', 2000, true) || null, p_from: body.from === undefined ? null : str(body.from, 'Step', 40), p_proposal: str(body.proposal, 'What to do', 2000, true) || null }, 'move it');
      const ask = stages.find((s) => s.kind === 'approval');
      if (to.kind === 'approved' && ask) later(() => wakeForApproval(itemId, ask.id));
      return {};
    }
    case 'ask_again': {
      if (typeof body.at !== 'string' || Number.isNaN(Date.parse(body.at))) throw new HubError('Bad time', 400);
      await rpc('hub_owner_ask_again', { p_job: id(body.item_id), p_stage: str(body.stage, 'Step', 40), p_from: str(body.from, 'Step', 40), p_agent: id(body.agent_id), p_at: body.at }, 'take that back');
      return {};
    }
    case 'still_stuck':
      await rpc('hub_owner_still_stuck', { p_job: id(body.item_id), p_stage: str(body.stage, 'Step', 40), p_from: str(body.from, 'Step', 40) }, 'take that back');
      return {};
    case 'confirm_done':
      await rpc('hub_confirm', { p_agent: null, p_job: id(body.item_id), p_proof: null }, 'confirm it');
      return {};
    case 'add_item': {
      const space = await openSpace(body.space_id), jobs = space.template === 'jobs';
      const url = body.url ? normalizeJobUrl(str(body.url, 'Link', 2000)) : null;
      if (body.url && !url) throw new HubError('That link does not look right. It should start with https://', 400);
      const title = str(body.title, 'Name', 300, !!url) || nameOfLink(url!), notes = str(body.notes, 'Note', 2000, true) || null;
      const first = (space.stages as SpaceStage[]).find((x) => x.kind === 'todo')!;
      const { data, error } = await db.from('hub_jobs').insert({ space_id: space.id, stage: first.id, key: jobs && url ? jobKey(title, undefined, url) : itemKey(title, url), url, title, notes }).select('id').single();
      if (error?.code === '23505') throw new HubError(`That is already in ${space.name}`, 409);
      if (error) { console.error(`[hub] add an item: ${error.message}`); throw new HubError('Could not add it', 500); }
      await must(db.from('hub_job_events').insert({ job_id: data.id, by_owner: true, kind: 'found' }), 'save its history');
      return { item_id: data.id, title };
    }
    case 'follow_up': {
      // The note is what stops the reminder for another week, on every device.
      const itemId = id(body.item_id);
      const asked = str(body.asked, 'Agent', 40, true);
      const item = await must<Row | null>(db.from('hub_jobs').select('id').eq('id', itemId).maybeSingle(), 'find it');
      if (!item) throw new HubError('That no longer exists', 404);
      await must(db.from('hub_job_events').insert({ job_id: itemId, by_owner: true, kind: 'note', note: asked ? `Asked ${asked} to follow up` : 'No follow-up for now' }), 'save that');
      return {};
    }
    case 'settle_detail': {
      if (!Number.isSafeInteger(body.event_id) || typeof body.use !== 'boolean') throw new HubError('Bad choice', 400);
      await rpc('hub_owner_settle', { p_event: body.event_id, p_name: str(body.name, 'Detail', 60), p_use: body.use }, 'save your choice');
      return {};
    }
    case 'seen': {
      if (!SEEN_IDS.includes(body.id as string)) throw new HubError('Unknown step', 400);
      await must(db.from('hub_seen').upsert({ id: body.id }, { ignoreDuplicates: true }), 'save that');
      return {};
    }
    case 'show_tips':
      await must(db.from('hub_seen').delete().like('id', 'tip-%'), 'show the tips');
      return {};
    case 'create_space': {
      const template = TEMPLATES.find((t) => t.id === body.template);
      if (!template) throw new HubError('Choose a template', 400);
      const name = str(body.name, 'Name', 40);
      if (body.answers !== undefined && !Array.isArray(body.answers)) throw new HubError('Answers must be a list', 400);
      const answers = ((body.answers ?? []) as unknown[]).slice(0, template.questions.length).map((a) => str(a, 'Answer', 600, true));
      // The first space takes the place of the one a new hub starts with, unless that is in use.
      const away = await untouchedFirst();
      if (away) await must(db.from('hub_spaces').update({ archived_at: new Date().toISOString() }).eq('id', FIRST_SPACE), 'make the space');
      const { data, error } = await db.rpc('hub_owner_create_space', {
        p_space: { name, icon: template.icon, template: template.id, item_one: template.item_one, item_many: template.item_many, stages: template.stages, fields: template.fields },
        p_rules: template.rules + answersAsRules(template, answers), p_agents: ids(body.agent_ids),
      });
      if (error) {
        if (away) await db.from('hub_spaces').update({ archived_at: null }).eq('id', FIRST_SPACE);
        throw spaceNameTaken(error, name);
      }
      // The space is made already, so a failure here only leaves the usual look.
      const { error: plain } = await db.from('hub_spaces').update({ prefs: template.prefs }).eq('id', data);
      if (plain) console.error(`[hub] save the look: ${plain.message}`);
      return { space_id: data };
    }
    case 'update_space': {
      const space = await openSpace(body.space_id);
      const change: Row = {};
      if (body.name !== undefined) change.name = str(body.name, 'Name', 40);
      if (body.item_one !== undefined) change.item_one = str(body.item_one, 'Word for one', 30);
      if (body.item_many !== undefined) change.item_many = str(body.item_many, 'Word for many', 30);
      if (body.fields !== undefined) change.fields = names(body.fields, 'Details', 20);
      if (body.stages !== undefined) change.stages = await editedStages(space, body.stages);
      if (body.icon !== undefined) {
        if (!SPACE_ICONS.includes(body.icon)) throw new HubError('Choose an icon from the list', 400);
        change.icon = body.icon;
      }
      if (body.prefs !== undefined) {
        try { change.prefs = changedPrefs(space as { template: string }, body.prefs); } catch (e) { throw new HubError((e as Error).message, 400); }
      }
      if (!Object.keys(change).length) throw new HubError('Nothing to change', 400);
      const { error } = await db.from('hub_spaces').update(change).eq('id', space.id);
      if (error) throw spaceNameTaken(error, change.name);
      return {};
    }
    case 'set_space_agents':
      await rpc('hub_owner_set_space_agents', { p_space: (await openSpace(body.space_id)).id, p_agents: ids(body.agent_ids) }, 'save the agents');
      return {};
    case 'set_auto_act': {
      if (typeof body.on !== 'boolean') throw new HubError('on must be true or false', 400);
      await must(db.from('hub_space_agents').update({ auto_act: body.on })
        .eq('space_id', (await openSpace(body.space_id)).id).eq('agent_id', id(body.agent_id)), 'save the permission');
      return {};
    }
    case 'archive_space':
      await must(db.from('hub_spaces').update({ archived_at: new Date().toISOString() }).eq('id', (await openSpace(body.space_id)).id), 'archive the space');
      return {};
    case 'restore_space': {
      const { data, error } = await db.from('hub_spaces').update({ archived_at: null }).eq('id', id(body.space_id)).select('id').maybeSingle();
      if (error) throw spaceNameTaken(error, 'that');
      if (!data) throw new HubError('That space no longer exists', 404);
      return {};
    }
    case 'decide_lesson': {
      if (body.status !== 'approved' && body.status !== 'rejected') throw new HubError('Unknown decision', 400);
      const change: Row = { status: body.status, decided_at: new Date().toISOString() };
      if (body.body !== undefined) change.body = str(body.body, 'Lesson', 2000);
      let update = db.from('hub_lessons').update(change).eq('id', id(body.lesson_id));
      if (body.from !== undefined) update = update.eq('status', str(body.from, 'Status', 20));
      const changed = await must<Row[]>(update.select('id'), 'save the decision');
      if (!changed.length) throw new HubError('This was already decided', 409);
      return {};
    }
    case 'add_lesson':
      await must(db.from('hub_lessons').insert({
        space_id: body.space_id ? (await openSpace(body.space_id)).id : null,
        title: str(body.title, 'Title', 160), body: str(body.body, 'Lesson', 2000),
        status: 'approved', decided_at: new Date().toISOString(),
      }), 'save the lesson');
      return {};
    case 'save_rules': {
      const space = await openSpace(body.space_id);
      sameVersion(await latestRules(space.id), body.from);
      await must(db.from('hub_rules').insert({ space_id: space.id, body: str(body.body, 'Rules', 20000) }), 'save the rules');
      return {};
    }
    case 'save_profile':
      sameVersion(await latestProfile(), body.from);
      await must(db.from('hub_profile').insert({ body: str(body.body, 'About you', 20000, true) }), 'save your profile');
      return {};
    case 'create_agent': {
      const label = agentName(body.label);
      const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent';
      // The random tail keeps a re-created "Muse" from taking over the old one's history.
      const agent = await must<Row>(db.from('agents')
        .insert({ name: `hub-${slug}-${randomBytes(3).toString('hex')}`, description: `Agent hub: ${label}`, active: true })
        .select('id').single(), 'create the agent');
      try {
        await addMember(agent.id, body);
        return { agent_id: agent.id, ...(await issueKey(agent.id)) };
      } catch (e) {
        await db.from('agents').delete().eq('id', agent.id);
        throw e;
      }
    }
    case 'add_connected': {
      const agentId = id(body.agent_id);
      const live = await Promise.all((['connector_tokens', 'oauth_refresh_tokens'] as const).map((table) =>
        must<Row[]>(db.from(table).select('id').eq('agent_id', agentId).is('revoked_at', null).not('audience', 'is', null).limit(1), 'find the connection')));
      if (!live.flat().length) throw new HubError('That connection has ended', 404);
      await addMember(agentId, body);
      return {};
    }
    case 'update_agent': {
      const agentId = id(body.agent_id);
      const change: Row = {};
      if (body.label !== undefined) change.label = agentName(body.label);
      if (body.brand !== undefined) change.brand = brand(body.brand);
      if (body.role !== undefined) change.role = str(body.role, 'Role', 2000, true);
      if (body.paused !== undefined) {
        if (typeof body.paused !== 'boolean') throw new HubError('paused must be true or false', 400);
        change.paused = body.paused;
      }
      if (!Object.keys(change).length) throw new HubError('Nothing to change', 400);
      await requireMember(agentId);
      const { error } = await db.from('hub_agents').update(change).eq('agent_id', agentId);
      if (error) throw nameTaken(error, change.label, 'save the agent');
      return {};
    }
    case 'new_key': {
      const agentId = id(body.agent_id);
      await requireMember(agentId);
      return issueKey(agentId);
    }
    case 'disconnect_agent': {
      const agentId = id(body.agent_id);
      await requireMember(agentId);
      await rpc('hub_owner_disconnect', { p_agent: agentId }, 'end the connection');
      return {};
    }
    case 'save_wake': {
      const agentId = id(body.agent_id);
      await requireMember(agentId);
      const url = str(body.url, 'Address', 2000);
      const secret = str(body.key, 'Key', 2000).replace(/^(authorization:\s*)?bearer\s+/i, '');
      if (!/^[\x21-\x7e]+$/.test(secret)) throw new HubError('The key has characters that cannot be right. Copy it again.', 400);
      if (!(await canSendTo(url))) throw new HubError('Use a public https address', 400);
      await must(db.from('hub_wakes').upsert({ agent_id: agentId, url, secret: seal(secret), last_wake_at: null, last_error: null }), 'save the wake-up');
      return {};
    }
    case 'test_wake': {
      const problem = await testWake(id(body.agent_id));
      if (problem === null) throw new HubError('This agent has no wake-up link', 404);
      return { problem };
    }
    case 'delete_wake':
      await must(db.from('hub_wakes').delete().eq('agent_id', id(body.agent_id)), 'remove the wake-up');
      return {};
    case 'remove_agent': {
      const { error } = await db.rpc('hub_owner_remove_agent', { p_agent: id(body.agent_id) });
      if (error?.hint === 'not_found') throw new HubError('That agent is not in the hub', 404);
      if (error) {
        console.error(`[hub] remove agent: ${error.message}`);
        throw new HubError('Could not remove the agent', 500);
      }
      return {};
    }
    default:
      throw new HubError('Unknown action', 400);
  }
}

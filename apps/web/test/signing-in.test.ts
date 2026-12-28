import { createHash } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Tables, type Row } from './tables';

/** An app connecting to the hub, step by step, through the real routes. */

const db = { now: new Tables() };
const person = { now: null as { id: string; email: string } | null };
vi.mock('@/lib/db', () => ({ getSupabaseClient: () => db.now }));
vi.mock('@/lib/supabase-server', () => ({ createSupabaseServer: async () => ({ auth: { getUser: async () => ({ data: { user: person.now } }) } }) }));
vi.mock('@/lib/hub/actions', () => ({ runHubAction: vi.fn(async () => ({ data: 'hello' })) }));

const { POST: register } = await import('@/app/api/oauth/register/route');
const { GET: authorize } = await import('@/app/api/oauth/authorize/route');
const { POST: approve } = await import('@/app/api/oauth/authorize/approve/route');
const { POST: token } = await import('@/app/api/oauth/token/route');
const { handleMcpPost } = await import('@/lib/mcp-endpoint');

const SITE = 'https://hub.test', CLAUDE = 'https://claude.ai/callback', OTHER = 'https://app.example/back';
const VERIFIER = 'v'.repeat(50), CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const HOUR = 3_600_000;
let caller = 0;

/** Each request comes from its own address, except where the limit is what is tested. */
const send = (path: string, body: BodyInit, headers: Record<string, string> = {}) =>
  new NextRequest(SITE + path, { method: 'POST', body, headers: { 'x-forwarded-for': `203.0.113.7, 10.0.${caller >> 8}.${caller++ & 255}`, ...headers } });
const signUp = async (address = CLAUDE, name = 'Claude') =>
  (await (await register(send('/api/oauth/register', JSON.stringify({ redirect_uris: [address], client_name: name })))).json()).client_id as string;
const asks = (client_id: string, change: Record<string, string> = {}) => new URLSearchParams({
  client_id, redirect_uri: CLAUDE, response_type: 'code', code_challenge: CHALLENGE, code_challenge_method: 'S256', scope: 'read-write', state: 'xyz', resource: `${SITE}/mcp`, ...change,
});
const allow = (client: string, change = {}, headers = {}) => approve(send('/api/oauth/authorize/approve', asks(client, change), headers));
const codeFrom = (answer: Response) => new URL(answer.headers.get('location')!).searchParams.get('code')!;
const trade = (fields: Record<string, string>) => token(send('/api/oauth/token', new URLSearchParams(fields)));
const first = (client: string, code: string, change = {}) =>
  trade({ grant_type: 'authorization_code', client_id: client, code, redirect_uri: CLAUDE, code_verifier: VERIFIER, ...change });
const swap = (client: string, refresh_token: string) => trade({ grant_type: 'refresh_token', client_id: client, refresh_token });
const tryKey = (key: string | null, method = 'tools/list', headers = {}) => handleMcpPost(send('/mcp',
  JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {} }),
  { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(key ? { authorization: `Bearer ${key}` } : {}), ...headers }));
async function connect() {
  const client = await signUp();
  const keys = await (await first(client, codeFrom(await allow(client)))).json() as { access_token: string; refresh_token: string; scope: string; expires_in: number };
  return { client, ...keys };
}
const swaps = () => db.now.of('oauth_refresh_tokens');
const live = (table: string) => db.now.of(table).filter((row) => !row.revoked_at && !row.consumed_at);

beforeEach(() => {
  db.now = new Tables();
  person.now = { id: 'owner', email: 'sam.lee@example.com' };
  db.now.of('admin_users').push({ user_id: 'owner' });
  process.env.PUBLIC_URL = SITE;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('an app introduces itself', () => {
  it('and gets a name to use, with nothing it has to keep secret', async () => {
    const answer = await register(send('/api/oauth/register', JSON.stringify({ redirect_uris: [CLAUDE], client_name: 'x'.repeat(500) })));
    expect(answer.status).toBe(201);
    const app = await answer.json();
    expect(app.client_id).toMatch(/^acl_/);
    expect(app.client_name).toHaveLength(200);
    expect(app).not.toHaveProperty('client_secret');
  });

  it.each([
    ['nothing', undefined], ['none', []], ['six', Array(6).fill(CLAUDE)], ['plain http', ['http://app.example/back']],
    ['a script', ['javascript:alert(1)']], ['a # part', ['https://app.example/#x']], ['not text', [7]], ['one bad of two', [CLAUDE, 'ftp://app.example']],
  ])('but not with these addresses: %s', async (_name, redirect_uris) => {
    expect((await register(send('/api/oauth/register', JSON.stringify({ redirect_uris })))).status).toBe(400);
    expect(db.now.of('oauth_clients')).toHaveLength(0);
  });

  it('may be a program on the same computer', async () => {
    expect(await signUp('http://localhost:4000/back')).toMatch(/^acl_/);
    expect(await signUp('http://127.0.0.1:4000/back')).toMatch(/^acl_/);
  });
});

describe('the owner is asked', () => {
  const ask = async (client: string, change = {}) => authorize(new NextRequest(`${SITE}/api/oauth/authorize?${asks(client, change)}`));

  it('on this site, with what the app wants carried along', async () => {
    const to = new URL((await ask(await signUp())).headers.get('location')!);
    expect(to.origin + to.pathname).toBe(`${SITE}/oauth/consent`);
    expect(to.searchParams.get('state')).toBe('xyz');
  });

  it.each([
    ['another address', { redirect_uri: 'https://evil.example/callback' }], ['a longer address', { redirect_uri: `${CLAUDE}/more` }],
    ['the address plus a question', { redirect_uri: `${CLAUDE}?a=1` }], ['no proof', { code_challenge: '' }], ['weak proof', { code_challenge_method: 'plain' }],
    ['a key straight away', { response_type: 'token' }], ['an unknown right', { scope: 'read admin' }],
  ])('but a request with %s stops here and is not sent on', async (_name, change) => {
    const client = await signUp();
    for (const answer of [await ask(client, change), await allow(client, change)]) {
      expect(answer.status).toBe(400);
      expect(answer.headers.get('location')).toBeNull();
    }
    expect(db.now.of('oauth_authorization_codes')).toHaveLength(0);
  });

  it('and only the owner, pressing the button on this site, can allow it', async () => {
    const client = await signUp();
    expect((await allow(client, {}, { origin: 'https://evil.example' })).status).toBe(403);
    person.now = { id: 'guest', email: 'guest@example.com' };
    expect((await allow(client)).status).toBe(403);
    person.now = null;
    expect((await allow(client)).status).toBe(401);
    expect(db.now.of('oauth_authorization_codes')).toHaveLength(0);
  });

  it('and the app gets its code back with its own note', async () => {
    const answer = await allow(await signUp(), {}, { origin: SITE });
    expect(answer.status).toBe(303);
    const to = new URL(answer.headers.get('location')!);
    expect(to.origin + to.pathname).toBe(CLAUDE);
    expect(to.searchParams.get('state')).toBe('xyz');
    expect(db.now.of('oauth_authorization_codes')[0].code_hash).toBe(sha(to.searchParams.get('code')!));
  });
});

describe('each app is its own agent', () => {
  const agentOf = async (address: string, name: string, client?: string) => {
    const app = client ?? await signUp(address, name);
    codeFrom(await allow(app, { redirect_uri: address }));
    const { agent_id } = db.now.of('oauth_authorization_codes').at(-1)!;
    return db.now.of('agents').find((agent) => agent.id === agent_id)!.name as string;
  };

  it('named after where its key goes, whatever it calls itself', async () => {
    expect(await agentOf(CLAUDE, 'Claude')).toBe('sam-lee-claude-ai');
    expect(await agentOf(OTHER, 'Claude')).toMatch(/^sam-lee-app-example-[0-9a-f]{6}$/);
    expect(await agentOf('http://localhost:4000/back', 'Muse')).toMatch(/^sam-lee-local-muse-/);
  });

  it('and is the same agent when it connects again', async () => {
    const name = await agentOf(OTHER, 'Muse');
    expect(await agentOf(OTHER, 'Muse')).toBe(name);
    expect(db.now.of('agents')).toHaveLength(1);
  });

  it('and keeps an agent the owner renamed', async () => {
    const { client } = await connect();
    db.now.of('agents')[0].name = 'renamed';
    expect(await agentOf(CLAUDE, 'Claude', client)).toBe('renamed');
  });

  it('and another owner with the same name does not take it over', async () => {
    await agentOf(CLAUDE, 'Claude');
    db.now.of('admin_users').push({ user_id: 'owner-2' });
    person.now = { id: 'owner-2', email: 'sam.lee@another.example' };
    expect(await agentOf(CLAUDE, 'Claude')).toMatch(/^sam-lee-[0-9a-f]{8}-claude-ai$/);
  });
});

describe('the code becomes a key', () => {
  it('that works, and is stored only as a hash', async () => {
    const { access_token, refresh_token, scope, expires_in } = await connect();
    expect(scope).toBe('read read-write');
    expect(expires_in).toBe(30 * 24 * 3600);
    expect((await tryKey(access_token)).status).toBe(200);
    expect(JSON.stringify(db.now.rows)).not.toContain(access_token);
    expect(JSON.stringify(db.now.rows)).not.toContain(refresh_token);
  });

  it.each([
    ['another app', { client_id: 'acl_other' }], ['another address', { redirect_uri: OTHER }], ['the wrong proof', { code_verifier: 'w'.repeat(50) }],
  ])('not for %s, and the code is used up by trying', async (_name, change) => {
    const client = await signUp(), code = codeFrom(await allow(client));
    expect((await (await first(client, code, change)).json()).error).toBe('invalid_grant');
    expect((await first(client, code)).status).toBe(400);
    expect(db.now.of('connector_tokens')).toHaveLength(0);
  });

  it('once, even when two ask together', async () => {
    const client = await signUp(), code = codeFrom(await allow(client));
    const both = await Promise.all([first(client, code), first(client, code)]);
    expect(both.map((answer) => answer.status).sort()).toEqual([200, 400]);
  });

  it('within a minute', async () => {
    const client = await signUp(), code = codeFrom(await allow(client));
    vi.useFakeTimers({ now: Date.now() + 61_000 });
    expect((await first(client, code)).status).toBe(400);
  });

  it('and leaves no working key behind if it cannot be finished', async () => {
    const client = await signUp(), code = codeFrom(await allow(client));
    db.now.failing = ['insert oauth_refresh_tokens'];
    expect((await first(client, code)).status).toBe(503);
    expect(live('connector_tokens')).toHaveLength(0);
  });
});

describe('a key is swapped for the next', () => {
  it('and the one before stops working', async () => {
    const { client, access_token, refresh_token } = await connect();
    const next = await (await swap(client, refresh_token)).json();
    expect((await tryKey(access_token)).status).toBe(401);
    expect((await tryKey(next.access_token)).status).toBe(200);
    expect((await swap(client, next.refresh_token)).status).toBe(200);
    expect(live('connector_tokens')).toHaveLength(1);
  });

  it('and one used twice ends everything, because someone has a copy', async () => {
    const { client, refresh_token } = await connect();
    const next = await (await swap(client, refresh_token)).json();
    vi.useFakeTimers({ now: Date.now() + 2 * 60_000 });
    expect((await swap(client, refresh_token)).status).toBe(400);
    expect((await tryKey(next.access_token)).status).toBe(401);
    expect((await swap(client, next.refresh_token)).status).toBe(400);
  });

  it('also when the next pair was made with a secret that has since changed', async () => {
    const { client, refresh_token } = await connect();
    await swap(client, refresh_token);
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'changed';
    expect((await swap(client, refresh_token)).status).toBe(400);
    expect(live('connector_tokens')).toHaveLength(0);
    expect(live('oauth_refresh_tokens')).toHaveLength(0);
  });

  it('but a lost answer can be asked for once more, and is the same answer', async () => {
    const { client, refresh_token } = await connect();
    const next = await (await swap(client, refresh_token)).json();
    expect(await (await swap(client, refresh_token)).json()).toEqual(next);
    expect((await tryKey(next.access_token)).status).toBe(200);
    expect((await swap(client, refresh_token)).status).toBe(400);
    expect(live('connector_tokens')).toHaveLength(0);
  });

  it('and not once the next pair is in use', async () => {
    const { client, refresh_token } = await connect();
    const next = await (await swap(client, refresh_token)).json();
    await swap(client, next.refresh_token);
    expect((await swap(client, refresh_token)).status).toBe(400);
    expect(live('oauth_refresh_tokens')).toHaveLength(0);
  });

  it.each(['insert connector_tokens', 'insert oauth_refresh_tokens', 'select admin_users'])('and a stop halfway (%s) is finished by asking again', async (step) => {
    const { client, refresh_token } = await connect();
    db.now.failing = [step];
    const answer = await swap(client, refresh_token);
    expect(answer.status).toBe(503);
    expect(answer.headers.get('retry-after')).toBe('5');
    vi.useFakeTimers({ now: Date.now() + HOUR });
    const next = await (await swap(client, refresh_token)).json();
    expect((await tryKey(next.access_token)).status).toBe(200);
    expect(live('oauth_refresh_tokens')).toHaveLength(1);
  });

  it('and two at the same moment get the same pair', async () => {
    const { client, refresh_token } = await connect();
    const [a, b] = await Promise.all([swap(client, refresh_token), swap(client, refresh_token)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await a.json()).toEqual(await b.json());
    expect(live('connector_tokens')).toHaveLength(1);
  });

  it('but not by another app, after three months, or for an owner who left', async () => {
    const { client, refresh_token } = await connect();
    expect((await swap('acl_other', refresh_token)).status).toBe(400);
    expect(swaps()[0].consumed_at).toBeUndefined();
    vi.useFakeTimers({ now: Date.now() + 91 * 24 * HOUR });
    expect((await swap(client, refresh_token)).status).toBe(400);
    vi.useRealTimers();
    db.now.rows.admin_users = [];
    expect((await swap(client, refresh_token)).status).toBe(400);
    expect(live('connector_tokens')).toHaveLength(0);
  });

  it('and ending the key ends the swap with it', async () => {
    const { client, refresh_token } = await connect();
    db.now.of('connector_tokens')[0].revoked_at = new Date().toISOString();
    expect((await swap(client, refresh_token)).status).toBe(400);
    expect(live('oauth_refresh_tokens')).toHaveLength(0);
  });

  it('and nothing new is left if the owner ends it during a swap', async () => {
    const { client, refresh_token } = await connect();
    db.now.before['insert oauth_refresh_tokens'] = () => { for (const row of swaps()) row.revoked_at = 'now'; };
    expect((await swap(client, refresh_token)).status).toBe(400);
    expect(live('connector_tokens')).toHaveLength(0);
    expect(live('oauth_refresh_tokens')).toHaveLength(0);
  });
});

describe('a key at the door', () => {
  it('is needed, and the refusal says how to get one', async () => {
    const answer = await tryKey(null);
    expect(answer.status).toBe(401);
    expect(answer.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${SITE}/.well-known/oauth-protected-resource/mcp", error="invalid_request"`);
    expect(answer.headers.get('access-control-expose-headers')).toContain('WWW-Authenticate');
    expect((await tryKey('acx_made-up')).status).toBe(401);
  });

  const refusals: [string, () => void][] = [
    ['has expired', () => { db.now.of('connector_tokens')[0].expires_at = new Date(Date.now() - 1).toISOString(); }],
    ['was ended', () => { db.now.of('connector_tokens')[0].revoked_at = 'now'; }],
    ['is for another site', () => { db.now.of('connector_tokens')[0].audience = 'https://other.example/mcp'; }],
    ['belongs to an agent that was removed', () => { db.now.of('agents')[0].active = false; }],
    ['was allowed by someone who no longer owns the hub', () => { db.now.rows.admin_users = []; }],
  ];
  it.each(refusals)('is refused when it %s', async (_name, change) => {
    const { access_token } = await connect();
    change();
    expect((await tryKey(access_token)).status).toBe(401);
  });

  it('made by the owner is not tied to an address or a person', async () => {
    const agent: Row = { id: 'a1', name: 'muse', active: true };
    db.now.of('agents').push(agent);
    db.now.of('connector_tokens').push({ id: 't1', agent_id: 'a1', token_hash: sha('acx_own'), scope: 'read-write', audience: null, granted_by_user_id: null });
    expect((await tryKey('acx_own')).status).toBe(200);
  });

  it.each(['select connector_tokens', 'select admin_users'])('is not called bad when the database is away (%s)', async (step) => {
    const { access_token } = await connect();
    db.now.failing = [step];
    expect((await tryKey(access_token)).status).toBe(503);
  });

  it('that can only read is offered only reading', async () => {
    const names = async (scope: string) => {
      const client = await signUp();
      const { access_token } = await (await first(client, codeFrom(await allow(client, { scope })))).json();
      return ((await (await tryKey(access_token)).json()).result.tools as { name: string }[]).map((tool) => tool.name);
    };
    const read = await names('read'), write = await names('read-write');
    expect(read).toEqual(['find_items', 'find_jobs']);
    expect(write).toEqual(expect.arrayContaining([...read, 'check_in', 'post_message', 'check_out']));
  });

  it('can be used often, but not without end', async () => {
    const { access_token } = await connect();
    const answers = [];
    for (let i = 0; i < 121; i++) answers.push((await tryKey(access_token)).status);
    expect(answers.slice(0, 120).every((status) => status === 200)).toBe(true);
    expect(answers[120]).toBe(429);
  });

  it('and guessing from one address is cut off, whatever address it claims', async () => {
    let last = 0;
    for (let i = 0; i < 121; i++) last = (await tryKey(`acx_${i}`, 'tools/list', { 'x-forwarded-for': `1.2.3.${i}, 198.51.100.9` })).status;
    expect(last).toBe(429);
  });
});

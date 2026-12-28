import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = { rpc: vi.fn(), updates: [] as unknown[], team: [] as { agent_id: string; label: string }[] };
const post = vi.fn();
vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('@/lib/hub/outbound', () => ({ post: (...a: unknown[]) => post(...a) }));
vi.mock('@/lib/db', () => ({
  getSupabaseClient: () => ({
    rpc: db.rpc,
    from: () => ({
      select: () => ({ is: () => ({ eq: async (_c: string, space: string) => ({ data: space === 's1' ? db.team : [], error: null }) }) }),
      update: (u: unknown) => ({ eq: async () => { db.updates.push(u); return { error: null }; } }),
    }),
  }),
}));
process.env.HUB_SECRET_KEY = 'test-only';

const { mentioned, seal, unseal, wake, wakeForAgentMessage, wakeForOwnerMessage } = await import('@/lib/hub/wake');
const { spanFor } = await import('@/lib/hub/trace');

beforeEach(() => {
  vi.clearAllMocks();
  db.updates = [];
  db.team = [{ agent_id: 'm', label: 'Muse' }, { agent_id: 'i', label: 'Instinct' }, { agent_id: 'i2', label: 'Instinct agent' }];
  db.rpc.mockResolvedValue({ data: [], error: null });
});
const labels = (text: string) => mentioned(text, db.team).map((a) => a.label).sort();
const due = (url: string) => db.rpc.mockResolvedValue({ data: [{ agent_id: 'm', url, secret: seal('k-123') }], error: null });

describe('wake-up keys', () => {
  it('are encrypted, differently each time, and cannot be altered', () => {
    const a = seal('k-123');
    expect(Buffer.from(a, 'base64').toString('latin1')).not.toContain('k-123');
    expect(seal('k-123')).not.toBe(a);
    expect(unseal(a)).toBe('k-123');
    const bytes = Buffer.from(a, 'base64');
    bytes[bytes.length - 1] ^= 1;
    expect(() => unseal(bytes.toString('base64'))).toThrow();
  });
});

describe('who a message wakes', () => {
  it('matches whole names only, longest first', () => {
    expect(labels('hey @muse, look')).toEqual(['Muse']);
    expect(labels('@Instinct agent please')).toEqual(['Instinct agent']);
    expect(labels('@Instinct and @Instinct agent')).toEqual(['Instinct', 'Instinct agent']);
    expect(labels('@Museum or me@muse.ai')).toEqual([]);
  });
  it('is everyone for an owner message that names no one, and no one for an agent message', async () => {
    await wakeForOwnerMessage('hi', 's1');
    expect(db.rpc).toHaveBeenCalledWith('hub_take_wakes', { p_agents: ['m', 'i', 'i2'], p_by_owner: true });
    db.rpc.mockClear();
    await wakeForAgentMessage('done for today', 'm', 's1');
    await wakeForAgentMessage('note to @Muse', 'm', 's1');
    expect(db.rpc).not.toHaveBeenCalled();
    await wakeForAgentMessage('@Instinct your turn', 'm', 's1');
    expect(db.rpc).toHaveBeenCalledWith('hub_take_wakes', { p_agents: ['i'], p_by_owner: false });
    db.rpc.mockClear();
    await wakeForAgentMessage('@Instinct your turn', 'm', 'another space');
    expect(db.rpc).not.toHaveBeenCalled();
  });
});

describe('the wake-up request', () => {
  it('carries the key but nothing from the hub', async () => {
    due('https://hooks.example/abc');
    post.mockResolvedValue(200);
    await wakeForOwnerMessage('my private words', 's1');
    const [url, body, headers] = post.mock.calls[0];
    expect(url).toBe('https://hooks.example/abc');
    expect(headers.authorization).toBe('Bearer k-123');
    expect(headers).not.toHaveProperty('anthropic-version');
    expect(body).not.toContain('private');
    expect(db.updates).toEqual([{ last_error: '' }]);
  });
  it('adds the version Claude requires', async () => {
    due('https://api.anthropic.com/v1/claude_code/routines/trig_1/fire');
    post.mockResolvedValue(200);
    await wake(['m'], true);
    expect(post.mock.calls[0][2]['anthropic-version']).toBe('2023-06-01');
  });
  it('says why it failed without naming the address, and never throws', async () => {
    due('https://hooks.example/abc');
    post.mockResolvedValueOnce(401);
    await wake(['m'], true);
    post.mockRejectedValueOnce(new Error('timed out: https://hooks.example/abc'));
    await wake(['m'], true);
    expect(db.updates).toEqual([{ last_error: 'The key was refused (401).' }, { last_error: 'That address could not be reached.' }]);
  });
});

describe('tracing', () => {
  const agent = { label: 'Muse', last_check_in: '2026-01-01T10:00:00Z' };
  const step = (action: 'check_in' | 'submit_job', status = 200) => spanFor({ agentId: 'm', action, started: 1000, ended: 1200, status }, agent);
  it('puts every step of a run under its check-in', () => {
    const root = step('check_in'), child = step('submit_job');
    expect(root).not.toHaveProperty('parentSpanId');
    expect(root.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(child).toMatchObject({ traceId: root.traceId, parentSpanId: root.spanId });
    expect(spanFor({ agentId: 'm', action: 'check_in', started: 1, ended: 2, status: 200 }, { ...agent, last_check_in: 'later' }).traceId).not.toBe(root.traceId);
  });
  it('marks a refused action, which never starts a run', () => {
    const s = step('check_in', 403);
    expect(s).toHaveProperty('parentSpanId');
    expect(s.attributes).toContainEqual({ key: 'langfuse.observation.level', value: { stringValue: 'ERROR' } });
  });
});

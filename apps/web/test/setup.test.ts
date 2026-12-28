import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ owners: [] as object[], error: null as { code: string } | null, create: vi.fn(), remove: vi.fn(), rpc: vi.fn(), signIn: vi.fn() }));
vi.mock('@/lib/db', () => ({ getSupabaseClient: () => ({
  from: () => ({ select: () => ({ limit: async () => ({ data: db.error ? null : db.owners, error: db.error }) }) }),
  auth: { admin: { createUser: db.create, deleteUser: db.remove } }, rpc: db.rpc,
}) }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { signInWithPassword: db.signIn } }) }));
const { POST } = await import('@/app/api/setup/route');

const GOOD = { code: 'a long setup code', email: 'me@hub.test', password: 'ten letters or more' };
let caller = 0;
const send = (body: object, origin = 'https://hub.test', from = `10.1.0.${caller++}`) =>
  POST(new NextRequest('https://hub.test/api/setup', { method: 'POST', body: JSON.stringify(body), headers: { origin, 'x-forwarded-for': from } }));

beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv('SETUP_CODE', GOOD.code); db.owners = []; db.error = null;
  db.create.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  db.rpc.mockResolvedValue({ data: true, error: null });
  db.signIn.mockResolvedValue({ data: { user: null } });
});

describe('making the first owner', () => {
  it('works once, with the code', async () => {
    expect((await send(GOOD)).status).toBe(200);
    expect(db.rpc).toHaveBeenCalledWith('hub_first_owner', { p_user: 'u1' });
    db.owners = [{}];
    expect((await send(GOOD)).status).toBe(409);
    expect(db.create).toHaveBeenCalledTimes(1);
  });
  it('needs the right code, from this site, and a code worth having', async () => {
    expect((await send({ ...GOOD, code: 'guess' })).status).toBe(403);
    expect((await send(GOOD, 'https://evil.test')).status).toBe(403);
    for (const code of ['', 'short']) { vi.stubEnv('SETUP_CODE', code); expect((await send({ ...GOOD, code })).status).toBe(403); }
    expect(db.create).not.toHaveBeenCalled();
  });
  it('stops someone guessing', async () => {
    const tries = [];
    for (let i = 0; i < 11; i++) tries.push((await send({ ...GOOD, code: `guess ${i}` }, undefined, '10.2.0.1')).status);
    expect(tries.at(-1)).toBe(429);
  });
  it('takes back the account of someone who came second', async () => {
    db.rpc.mockResolvedValue({ data: false, error: null });
    expect((await send(GOOD)).status).toBe(400);
    expect(db.remove).toHaveBeenCalledWith('u1');
  });
  it('accepts an account made in Supabase only with its password, and never deletes it', async () => {
    db.create.mockResolvedValue({ data: { user: null }, error: { code: 'email_exists', message: 'taken' } });
    expect((await send(GOOD)).status).toBe(400);
    expect(db.rpc).not.toHaveBeenCalled();
    db.signIn.mockResolvedValue({ data: { user: { id: 'u2' } } });
    db.rpc.mockResolvedValue({ data: false, error: null });
    await send(GOOD);
    expect(db.rpc).toHaveBeenCalledWith('hub_first_owner', { p_user: 'u2' });
    expect(db.remove).not.toHaveBeenCalled();
  });
  it('says so when the database is not there', async () => {
    db.error = { code: 'PGRST205' };
    expect((await send(GOOD)).status).toBe(503);
  });
});

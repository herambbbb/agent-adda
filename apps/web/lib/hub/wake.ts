import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { after } from 'next/server';
import { getSupabaseClient } from '@/lib/db';
import { post } from '@/lib/hub/outbound';

/**
 * Starting an agent's run from outside. Works with any service that takes an
 * authenticated POST: a Grok Bot routine's webhook trigger, a Claude routine's
 * API trigger, or an automation tool.
 *
 * The request never carries what was written in the hub. The agent learns that
 * from check_in, where the owner's words and other agents' words are kept apart.
 */
const BODY = JSON.stringify({
  text: 'There is new activity in your agent hub. Start a run: call check_in, follow what it returns, and finish with check_out.',
});

/** Tied to the server's own secret, so a copy of the database alone is no use. */
function cipherKey(): Buffer {
  const base = process.env.HUB_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) throw new Error('no key to protect wake-up keys with');
  return Buffer.from(hkdfSync('sha256', base, 'agent-hub', 'wake-secret', 32));
}

export function seal(secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cipherKey(), iv);
  const body = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

export function unseal(sealed: string): string {
  const raw = Buffer.from(sealed, 'base64');
  const d = createDecipheriv('aes-256-gcm', cipherKey(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}

/** The agents a message mentions by name. Longest names first, so "@Instinct agent" is not also "@Instinct". */
export function mentioned<T extends { label: string }>(text: string, agents: T[]): T[] {
  let rest = text.toLowerCase();
  return [...agents].sort((a, b) => b.label.length - a.label.length).filter(({ label }) => {
    const tag = `@${label.toLowerCase()}`;
    let hit = false;
    for (let i = rest.indexOf(tag); i >= 0; i = rest.indexOf(tag, i + 1)) {
      if (/[\p{L}\p{N}]/u.test(rest[i - 1] ?? '') || /[\p{L}\p{N}]/u.test(rest[i + tag.length] ?? '')) continue;
      rest = rest.slice(0, i) + ' '.repeat(tag.length) + rest.slice(i + tag.length);
      hit = true;
    }
    return hit;
  });
}

/** Returns why it failed, or '' if the service accepted it. */
async function call(url: string, sealed: string): Promise<string> {
  let secret: string;
  try {
    secret = unseal(sealed);
  } catch {
    return 'The saved key can no longer be read. Save it again.';
  }
  try {
    const status = await post(url, BODY, {
      'content-type': 'application/json', authorization: `Bearer ${secret}`,
      ...(new URL(url).hostname === 'api.anthropic.com' ? { 'anthropic-version': '2023-06-01' } : {}),
    });
    if (status >= 200 && status < 300) return '';
    if (status === 401 || status === 403) return `The key was refused (${status}).`;
    if (status === 404) return 'Nothing was found at that address (404).';
    if (status === 429) return 'Too many wake-ups for this service right now (429).';
    return `The service answered ${status}.`;
  } catch {
    // The error names the address, which is partly secret for some services.
    return 'That address could not be reached.';
  }
}

async function record(agentId: string, last_error: string): Promise<void> {
  const { error } = await getSupabaseClient().from('hub_wakes').update({ last_error }).eq('agent_id', agentId);
  if (error) console.error(`[hub] wake result not saved: ${error.message}`);
}

/** Wake these agents, where they can be woken and it is not too soon. Never throws. */
export async function wake(agentIds: string[], byOwner: boolean): Promise<void> {
  if (!agentIds.length) return;
  try {
    const { data, error } = await getSupabaseClient().rpc('hub_take_wakes', { p_agents: agentIds, p_by_owner: byOwner });
    if (error) throw new Error(error.message);
    await Promise.all(((data ?? []) as { agent_id: string; url: string; secret: string }[])
      .map(async (w) => record(w.agent_id, await call(w.url, w.secret))));
  } catch (e) {
    console.error('[hub] wake-up failed:', e instanceof Error ? e.message : e);
  }
}

/** The owner's test button: ignores the waiting times and says what happened. */
export async function testWake(agentId: string): Promise<string | null> {
  const db = getSupabaseClient();
  const { data, error } = await db.from('hub_wakes').update({ last_wake_at: new Date().toISOString() })
    .eq('agent_id', agentId).select('url, secret').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const problem = await call(data.url, data.secret);
  await record(agentId, problem);
  return problem;
}

/** Everyone in a space. */
async function team(spaceId: string): Promise<{ agent_id: string; label: string }[]> {
  const { data, error } = await getSupabaseClient().from('hub_agents')
    .select('agent_id, label, hub_space_agents!inner(space_id)').is('removed_at', null).eq('hub_space_agents.space_id', spaceId);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** The owner's message wakes the agents it names, or everyone if it names none. */
export async function wakeForOwnerMessage(text: string, spaceId: string): Promise<void> {
  const all = await team(spaceId);
  const named = mentioned(text, all);
  await wake((named.length ? named : all).map((a) => a.agent_id), true);
}

export async function wakeForAgentMessage(text: string, from: string, spaceId: string): Promise<void> {
  if (!text.includes('@')) return;
  await wake(mentioned(text, await team(spaceId)).map((a) => a.agent_id).filter((id) => id !== from), false);
}

/** An approval wakes the agent that asked for it. */
export async function wakeForApproval(itemId: string, askStage: string): Promise<void> {
  const { data, error } = await getSupabaseClient().from('hub_job_events').select('agent_id')
    .eq('job_id', itemId).eq('kind', askStage).order('id', { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.agent_id) return wake([data.agent_id], true);
  // Nobody asked: the owner chose it straight from the new ones. Whoever found it can act on it.
  const item = await getSupabaseClient().from('hub_jobs').select('found_by').eq('id', itemId).maybeSingle();
  if (item.error) throw new Error(item.error.message);
  if (item.data?.found_by) await wake([item.data.found_by], true);
}

/** Run after the response is sent, so a slow or broken service never delays the hub. */
export function later(work: () => Promise<void>): void {
  after(async () => {
    try {
      await work();
    } catch (e) {
      console.error('[hub] background work failed:', e instanceof Error ? e.message : e);
    }
  });
}

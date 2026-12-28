import { createHmac } from 'node:crypto';
import type { ConnectorScope } from '@/lib/agent';
import { getSupabaseClient } from '@/lib/db';
import { ACCESS_DAYS, oauthError, randomToken, REFRESH_DAYS, REFRESH_PREFIX, sha256, tryLater } from '@/lib/oauth-server';

/**
 * What an app gets when the owner allows it: a key that works for a month, and
 * a second one it can swap, once, for the next pair. If a swapped one turns up
 * again, someone else has a copy, so everything from that "Allow" ends.
 *
 * One case looks the same and is not theft: the answer got lost and the app
 * asks again. The next pair is worked out from the old one, so for a minute
 * the same question can be given the same answer.
 */
export const ACCESS_PREFIX = 'acx_';
const ASK_AGAIN_MS = 60_000;
const DAY = 86_400_000;

export interface Grant { family: string; clientId: string; agentId: string; userId: string; scope: ConnectorScope; audience: string }
interface Pair { access: string; refresh: string }
interface Row {
  id: string; token_hash: string; family_id: string; client_id: string; agent_id: string; user_id: string; scope: string; audience: string;
  access_token_id: string | null; expires_at: string; consumed_at: string | null; revoked_at: string | null; retry_served_at: string | null; created_at: string;
}

/** Something on this side failed. The app is told to ask again. */
class Fault extends Error {}
/** The app's key is no good, and asking again will not help. */
class Refused extends Error {}

type Answer<T> = PromiseLike<{ data: T; error: { message: string } | null }>;
async function must<T>(query: Answer<T>, what: string): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Fault(`${what}: ${error.message}`);
  return data;
}

const table = {
  swaps: () => getSupabaseClient().from('oauth_refresh_tokens'),
  keys: () => getSupabaseClient().from('connector_tokens'),
};

/** The pair that follows this one. Without the server's secret it cannot be worked out. */
function pairAfter(row: Row): Pair {
  const secret = process.env.OAUTH_ROTATION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Fault('no secret to make keys with');
  const make = (which: string) => createHmac('sha256', secret).update(`agent-adda ${which} after ${row.id} ${row.token_hash}`).digest('base64url');
  return { access: ACCESS_PREFIX + make('access'), refresh: REFRESH_PREFIX + make('refresh') };
}

/** Ends everything that came from one "Allow". */
async function end(family: string): Promise<void> {
  const revoked_at = new Date().toISOString();
  // Swaps first: once none is left, no new key can appear behind this.
  await must(table.swaps().update({ revoked_at }).eq('family_id', family).is('revoked_at', null), 'end the swaps');
  const rows = await must<{ access_token_id: string | null }[] | null>(table.swaps().select('access_token_id').eq('family_id', family), 'find the keys');
  const keys = (rows ?? []).flatMap((row) => row.access_token_id ?? []);
  if (keys.length) await must(table.keys().update({ revoked_at }).in('id', keys).is('revoked_at', null), 'end the keys');
}

async function endAndRefuse(family: string, why: string): Promise<never> {
  await end(family);
  throw new Refused(why);
}

/** Saves a pair and words the answer. Saving the same pair twice changes nothing. */
async function give(grant: Grant, pair: Pair): Promise<Response> {
  const until = (days: number) => new Date(Date.now() + days * DAY).toISOString();
  const access = { token_hash: sha256(pair.access) }, refresh = { token_hash: sha256(pair.refresh) };
  const saved = await table.keys().insert({
    ...access, agent_id: grant.agentId, scope: grant.scope, name: `Signed in (${grant.clientId})`, client_id: grant.clientId,
    audience: grant.audience, granted_by_user_id: grant.userId, expires_at: until(ACCESS_DAYS),
  }).select('id, revoked_at').single();
  const key = saved.data ?? await must<{ id: string; revoked_at: string | null } | null>(
    table.keys().select('id, revoked_at').eq('token_hash', access.token_hash).maybeSingle(), 'find the key');
  if (!key || key.revoked_at) throw new Fault(`save the key: ${saved.error?.message ?? 'it has ended'}`);

  const swap = await table.swaps().insert({
    ...refresh, family_id: grant.family, client_id: grant.clientId, agent_id: grant.agentId, user_id: grant.userId,
    scope: grant.scope, audience: grant.audience, access_token_id: key.id, expires_at: until(REFRESH_DAYS),
  });
  if (swap.error) {
    const there = await must<{ consumed_at: string | null; revoked_at: string | null } | null>(
      table.swaps().select('consumed_at, revoked_at').eq('token_hash', refresh.token_hash).maybeSingle(), 'find the swap');
    if (!there || there.consumed_at || there.revoked_at) throw new Fault(`save the swap: ${swap.error.message}`);
  }
  return Response.json({
    access_token: pair.access, token_type: 'Bearer', expires_in: ACCESS_DAYS * DAY / 1000, refresh_token: pair.refresh,
    scope: grant.scope === 'read-write' ? 'read read-write' : 'read',
  }, { headers: { 'cache-control': 'no-store', pragma: 'no-cache' } });
}

/** Gives the next pair to whoever holds this row, if the person who allowed it still owns the hub. */
async function next(row: Row): Promise<Response> {
  const owner = await must<object | null>(getSupabaseClient().from('admin_users').select('user_id').eq('user_id', row.user_id).maybeSingle(), 'check the owner');
  if (!owner) await endAndRefuse(row.family_id, 'The person who allowed this no longer owns the hub');
  if (row.access_token_id) await must(table.keys().update({ revoked_at: new Date().toISOString() }).eq('id', row.access_token_id).is('revoked_at', null), 'end the last key');
  const answer = await give({
    family: row.family_id, clientId: row.client_id, agentId: row.agent_id, userId: row.user_id,
    scope: row.scope === 'read-write' ? 'read-write' : 'read', audience: row.audience,
  }, pairAfter(row));
  // The owner may have removed the agent while this was being saved.
  const ended = await must<object[] | null>(table.swaps().select('id').eq('family_id', row.family_id).not('revoked_at', 'is', null).limit(1), 'check for an end');
  if (ended?.length) await endAndRefuse(row.family_id, 'This access was ended');
  return answer;
}

/** A swap that was already used: a lost answer, or a copy in the wrong hands. */
async function usedBefore(row: Row, usedAt: string): Promise<Response> {
  const later = await must<Pick<Row, 'token_hash' | 'consumed_at' | 'revoked_at'>[] | null>(
    table.swaps().select('token_hash, consumed_at, revoked_at').eq('family_id', row.family_id).gt('created_at', row.created_at), 'find what followed');
  // Nothing followed, so the server stopped halfway. Finish it.
  if (!later?.length) return next(row);
  const [only] = later;
  const same = later.length === 1 && only.token_hash === sha256(pairAfter(row).refresh) && !only.consumed_at && !only.revoked_at;
  if (same && Date.now() - Date.parse(usedAt) <= ASK_AGAIN_MS) {
    // Marked in one step, so of two that ask at once only one is answered.
    const first = await must<object | null>(table.swaps().update({ retry_served_at: new Date().toISOString() })
      .eq('id', row.id).is('retry_served_at', null).select('id').maybeSingle(), 'mark the second answer');
    if (first) return next(row);
  }
  return endAndRefuse(row.family_id, 'This was used before, so the access was ended. Connect again');
}

async function swap(token: string, clientId: string): Promise<Response> {
  const find = () => must<Row | null>(table.swaps().select('*').eq('token_hash', sha256(token)).maybeSingle(), 'find the swap');
  let row = await find();
  if (!row) throw new Refused('Unknown refresh token');
  if (row.client_id !== clientId) throw new Refused('This refresh token belongs to another app');
  if (row.revoked_at) await endAndRefuse(row.family_id, 'This access was ended');
  if (row.consumed_at) return usedBefore(row, row.consumed_at);
  if (Date.parse(row.expires_at) <= Date.now()) throw new Refused('This refresh token has expired');
  if (row.access_token_id) {
    const key = await must<{ revoked_at: string | null } | null>(table.keys().select('revoked_at').eq('id', row.access_token_id).maybeSingle(), 'check the key');
    if (key?.revoked_at) {
      // Either the owner ended it, or the same request is being answered right now and got ahead.
      row = await find() ?? row;
      return row.consumed_at && !row.revoked_at ? usedBefore(row, row.consumed_at) : endAndRefuse(row.family_id, 'This access was ended');
    }
  }
  const consumed_at = new Date().toISOString();
  const mine = await must<object | null>(table.swaps().update({ consumed_at }).eq('id', row.id).is('consumed_at', null).select('id').maybeSingle(), 'use the swap');
  return mine ? next(row) : usedBefore(row, consumed_at);
}

async function answer(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof Refused) return oauthError('invalid_grant', e.message);
    if (e instanceof Fault) return tryLater('keys not given', e.message);
    throw e;
  }
}

/** The first pair, after the owner allowed the app. */
export function startGrant(grant: Grant): Promise<Response> {
  const pair = { access: ACCESS_PREFIX + randomToken(), refresh: REFRESH_PREFIX + randomToken() };
  return answer(async () => {
    try {
      return await give(grant, pair);
    } catch (e) {
      // The app never got this pair and cannot ask for it again, so no working key may stay behind.
      await table.keys().update({ revoked_at: new Date().toISOString() }).eq('token_hash', sha256(pair.access));
      throw e;
    }
  });
}
/** The next pair, for the one the app holds. */
export const swapGrant = (token: string, clientId: string) => answer(() => swap(token, clientId));

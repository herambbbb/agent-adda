import type { NextRequest } from 'next/server';
import type { AgentContext, ConnectorScope } from '@/lib/agent';
import { clientIp } from '@/lib/client-ip';
import { getSupabaseClient } from '@/lib/db';
import { canonicalResourceUri, wwwAuthenticateValue } from '@/lib/oauth-metadata';
import { sha256 } from '@/lib/oauth-server';
import { checkIpRateLimit, checkRateLimit, type RateLimitResult } from '@/lib/rate-limit';

export interface ConnectorAuth { ctx: AgentContext; tokenId: string; scope: ConnectorScope }

const PER_MINUTE = 120;

/** Finds out which agent is asking, from its key alone. Returns the refusal if there is no good answer. */
export async function authenticateConnector(request: NextRequest): Promise<ConnectorAuth | Response> {
  const refuse = (error: string, code = 'invalid_token') => Response.json({ error }, { status: 401, headers: { 'WWW-Authenticate': wwwAuthenticateValue(request, code) } });
  const slowDown = (limit: RateLimitResult) => Response.json({ error: 'Too many requests' }, { status: 429, headers: { 'Retry-After': String(Math.ceil((limit.retryAfterMs ?? 1000) / 1000)) } });
  // Not "invalid": an app would throw away a good key and sign in again.
  const unavailable = (what: string, why: string) => { console.error(`[mcp] ${what}: ${why}`); return Response.json({ error: 'Temporarily unavailable' }, { status: 503, headers: { 'Retry-After': '5' } }); };

  const address = checkIpRateLimit(clientIp(request));
  if (!address.allowed) return slowDown(address);
  const key = /^bearer\s+(\S+)$/i.exec(request.headers.get('authorization')?.trim() ?? '')?.[1];
  if (!key) return refuse('Send your key', 'invalid_request');
  const often = checkRateLimit(`key:${key}`, 60_000, PER_MINUTE);
  if (!often.allowed) return slowDown(often);

  const db = getSupabaseClient();
  const { data: token, error } = await db.from('connector_tokens')
    .select('id, scope, audience, expires_at, granted_by_user_id, last_used_at, agents!inner(id, name, active)')
    .eq('token_hash', sha256(key)).is('revoked_at', null).maybeSingle();
  if (error) return unavailable('key not checked', error.message);
  const agent = token?.agents as unknown as { id: string; name: string; active: boolean } | undefined;
  if (!token || !agent?.active) return refuse('This key does not work');
  if (token.expires_at && Date.parse(token.expires_at) <= Date.now()) return refuse('This key does not work');
  // A key from signing in is made out to one address. One made here has none.
  if (token.audience && token.audience !== canonicalResourceUri(request)) return refuse('This key does not work');

  // Whoever allowed the app must still own the hub.
  if (token.granted_by_user_id) {
    const owner = await db.from('admin_users').select('user_id').eq('user_id', token.granted_by_user_id).maybeSingle();
    if (owner.error) return unavailable('owner not checked', owner.error.message);
    if (!owner.data) return refuse('This key does not work');
  }

  noteUse(token.id, token.last_used_at);
  return { ctx: { agentId: agent.id, agentName: agent.name }, tokenId: token.id, scope: token.scope === 'read-write' ? 'read-write' : 'read' };
}

export const isConnectorAuthError = (result: ConnectorAuth | Response): result is Response => result instanceof Response;

/** Keeps when a key was last used, to within a few minutes. If it fails, nothing is lost but the note. */
function noteUse(id: string, last: string | null): void {
  if (last && Date.now() - Date.parse(last) < 5 * 60_000) return;
  void getSupabaseClient().from('connector_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', id).then(() => undefined, () => undefined);
}

import { NextResponse, type NextRequest } from 'next/server';
import { getSupabaseClient } from '@/lib/db';
import { validateAuthorizeRequest } from '@/lib/oauth-request';
import { publicOrigin } from '@/lib/oauth-metadata';
import { CODE_LIVES_MS, connectorAgentNameFor, connectorAppFor, oauthError, randomToken, sha256 } from '@/lib/oauth-server';
import { isOwner } from '@/lib/owner';
import { createSupabaseServer } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The owner pressed Allow. The app gets a code it can swap for a key. */
export async function POST(request: NextRequest) {
  // Only this site's own page may press the button.
  const from = request.headers.get('origin');
  if (from && from !== publicOrigin(request) && from !== request.nextUrl.origin) return oauthError('invalid_request', 'Not sent from this site', 403);
  const form = await request.formData().catch(() => null);
  if (!form) return oauthError('invalid_request', 'Send a form');
  const asked = await validateAuthorizeRequest(new URLSearchParams([...form].flatMap(([name, value]) => (typeof value === 'string' ? [[name, value]] : []))));
  if (!asked.ok) return asked.response;
  const { data: { user } } = await (await createSupabaseServer()).auth.getUser();
  if (!user) return oauthError('access_denied', 'Sign in first', 401);
  if (!(await isOwner(user.id))) return oauthError('access_denied', 'Only the owner can allow this', 403);

  const { clientId, clientName, redirectUri, scope, resource, state, codeChallenge } = asked.request;
  const agentId = await agentFor(user, clientId, connectorAppFor(redirectUri, clientName));
  const code = randomToken();
  const { error } = agentId
    ? await getSupabaseClient().from('oauth_authorization_codes').insert({
      code_hash: sha256(code), client_id: clientId, user_id: user.id, agent_id: agentId, redirect_uri: redirectUri, scope, resource,
      code_challenge: codeChallenge, code_challenge_method: 'S256', expires_at: new Date(Date.now() + CODE_LIVES_MS).toISOString(),
    })
    : { error: { message: 'no agent' } };
  if (error) {
    console.error(`[oauth] not allowed: ${error.message}`);
    return oauthError('server_error', 'Could not connect the app. Try again', 500);
  }
  const back = new URL(redirectUri);
  back.searchParams.set('code', code);
  if (state) back.searchParams.set('state', state);
  // 303, so the browser asks for the app's page and does not post the form to it.
  return NextResponse.redirect(back, 303);
}

/** The agent this app acts as: the one it had before, or its own new one. Null if that cannot be settled. */
async function agentFor(owner: { id: string; email?: string }, clientId: string, app: string): Promise<string | null> {
  const db = getSupabaseClient();
  const before = await db.from('connector_tokens').select('agent_id, agents(name)').eq('client_id', clientId).eq('granted_by_user_id', owner.id)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (before.error) return null;
  if (before.data) {
    const agent = before.data.agents as unknown as { name: string } | null;
    // Every app once acted as Claude's agent. One that did gets its own now.
    if (app === 'claude-ai' || !agent?.name.endsWith('-claude-ai')) return before.data.agent_id;
  }
  for (const name of [connectorAgentNameFor(owner.email ?? owner.id, undefined, app), connectorAgentNameFor(owner.email ?? owner.id, owner.id, app)]) {
    const { data: agent, error } = await db.from('agents').select('id').eq('name', name).maybeSingle();
    if (error) return null;
    if (!agent) return (await db.from('agents').insert({ name, active: true }).select('id').single()).data?.id ?? null;
    // Two owners can have the same name before the @. An agent stays with the one who allowed it first.
    const others = await db.from('oauth_authorization_codes').select('id').eq('agent_id', agent.id).neq('user_id', owner.id).limit(1);
    if (others.error) return null;
    if (!others.data.length) return agent.id;
  }
  return null;
}

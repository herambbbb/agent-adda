import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { clientIp } from '@/lib/client-ip';
import { getSupabaseClient } from '@/lib/db';
import { startGrant, swapGrant } from '@/lib/grants';
import { oauthPreflight, withOAuthCors } from '@/lib/mcp-cors';
import { canonicalResourceUri } from '@/lib/oauth-metadata';
import { oauthError, sha256, tooMany, tryLater, verifyPkce } from '@/lib/oauth-server';
import { checkIpRateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = oauthPreflight;

/** Where an app swaps what the owner allowed for a key, and later a key for the next. */
export async function POST(request: NextRequest) {
  return withOAuthCors(await answer(request));
}

async function answer(request: NextRequest): Promise<Response> {
  const may = checkIpRateLimit(clientIp(request));
  if (!may.allowed) return tooMany(may.retryAfterMs);
  const form = await request.formData().catch(() => null);
  if (!form) return oauthError('invalid_request', 'Send a form');
  const field = (name: string) => { const value = form.get(name); return typeof value === 'string' ? value : ''; };
  const client = field('client_id');
  switch (field('grant_type')) {
    case 'refresh_token':
      return field('refresh_token') && client ? swapGrant(field('refresh_token'), client) : oauthError('invalid_request', 'refresh_token and client_id are needed');
    case 'authorization_code':
      return firstKeys(request, { code: field('code'), client, redirect: field('redirect_uri'), verifier: field('code_verifier') });
    default:
      return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token');
  }
}

async function firstKeys(request: NextRequest, sent: { code: string; client: string; redirect: string; verifier: string }): Promise<Response> {
  if (Object.values(sent).some((value) => !value)) return oauthError('invalid_request', 'code, client_id, redirect_uri and code_verifier are needed');
  // Used up before anything is checked, in one step: a code gets one try, by one caller.
  const { data: allowed, error } = await getSupabaseClient().from('oauth_authorization_codes')
    .update({ consumed_at: new Date().toISOString() }).eq('code_hash', sha256(sent.code)).is('consumed_at', null).select('*').maybeSingle();
  if (error) return tryLater('code not checked', error.message);
  const wrong = !allowed ? 'This code is unknown or was already used'
    : Date.parse(allowed.expires_at) <= Date.now() ? 'This code has expired'
      : allowed.client_id !== sent.client ? 'This code belongs to another app'
        : allowed.redirect_uri !== sent.redirect ? 'redirect_uri is not the one the app started with'
          : !verifyPkce(sent.verifier, allowed.code_challenge) ? 'code_verifier does not match' : null;
  if (wrong) return oauthError('invalid_grant', wrong);
  return startGrant({
    family: randomUUID(), clientId: allowed.client_id, agentId: allowed.agent_id, userId: allowed.user_id,
    scope: allowed.scope === 'read-write' ? 'read-write' : 'read', audience: allowed.resource ?? canonicalResourceUri(request),
  });
}

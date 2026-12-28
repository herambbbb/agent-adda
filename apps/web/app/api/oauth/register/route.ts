import type { NextRequest } from 'next/server';
import { clientIp } from '@/lib/client-ip';
import { getSupabaseClient } from '@/lib/db';
import { oauthPreflight, withOAuthCors } from '@/lib/mcp-cors';
import { isSecureRedirectUri, oauthError, randomToken, tooMany } from '@/lib/oauth-server';
import { checkIpRateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = oauthPreflight;

const MOST_ADDRESSES = 5;

/** An app introduces itself (RFC 7591). That gives it nothing: the owner still has to allow it. */
export async function POST(request: NextRequest) {
  return withOAuthCors(await register(request));
}

async function register(request: NextRequest): Promise<Response> {
  const may = checkIpRateLimit(clientIp(request));
  if (!may.allowed) return tooMany(may.retryAfterMs);
  const about = await request.json().catch(() => null);
  if (!about || typeof about !== 'object') return oauthError('invalid_client_metadata', 'Send JSON');
  const { redirect_uris, client_name } = about as { redirect_uris?: unknown; client_name?: unknown };
  if (!Array.isArray(redirect_uris) || redirect_uris.length < 1 || redirect_uris.length > MOST_ADDRESSES) {
    return oauthError('invalid_redirect_uri', `redirect_uris must list 1 to ${MOST_ADDRESSES} addresses`);
  }
  if (!redirect_uris.every((address) => typeof address === 'string' && isSecureRedirectUri(address))) {
    return oauthError('invalid_redirect_uri', 'Each address must be https, or http on this computer, with no # part');
  }
  const app = { client_id: `acl_${randomToken(16)}`, client_name: typeof client_name === 'string' ? client_name.slice(0, 200) : null, redirect_uris };
  const { error } = await getSupabaseClient().from('oauth_clients').insert(app);
  if (error) {
    console.error(`[oauth] app not saved: ${error.message}`);
    return oauthError('server_error', 'Could not save the app', 500);
  }
  return Response.json({ ...app, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }, { status: 201 });
}

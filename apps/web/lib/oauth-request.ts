import { getSupabaseClient } from '@/lib/db';
import type { ConnectorScope } from '@/lib/agent';
import { oauthError, resolveScope, SCOPES } from '@/lib/oauth-server';

export interface AuthorizeRequest {
  clientId: string; clientName: string | null; redirectUri: string; scope: ConnectorScope;
  state: string | null; resource: string | null; codeChallenge: string;
}
type Checked = { ok: true; request: AuthorizeRequest } | { ok: false; response: Response };

/**
 * Reads what an app asks for. Checked at every step, because the browser
 * carries it from one to the next. A mistake is shown here and never sent on:
 * until the address is known to be the app's own, nothing may go there.
 */
export async function validateAuthorizeRequest(asked: URLSearchParams): Promise<Checked> {
  const no = (error: string, why: string): Checked => ({ ok: false, response: oauthError(error, why) });
  const clientId = asked.get('client_id'), redirectUri = asked.get('redirect_uri'), codeChallenge = asked.get('code_challenge');
  if (!clientId || !redirectUri) return no('invalid_request', 'client_id and redirect_uri are needed');
  const { data: app } = await getSupabaseClient().from('oauth_clients').select('client_name, redirect_uris').eq('client_id', clientId).maybeSingle();
  if (!app) return no('invalid_client', 'This app is not known here');
  // The whole address, exactly: a near match could send a key to someone else.
  if (!(app.redirect_uris as string[]).includes(redirectUri)) return no('invalid_request', 'redirect_uri is not one this app gave');
  if (asked.get('response_type') !== 'code') return no('unsupported_response_type', 'response_type must be code');
  if (!codeChallenge || asked.get('code_challenge_method') !== 'S256') return no('invalid_request', 'A code_challenge made with S256 is needed');
  const scope = resolveScope(asked.get('scope'));
  if (!scope) return no('invalid_scope', `scope can be: ${SCOPES.join(', ')}`);
  return { ok: true, request: { clientId, clientName: app.client_name, redirectUri, scope, state: asked.get('state'), resource: asked.get('resource'), codeChallenge } };
}

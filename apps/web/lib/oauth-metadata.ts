import type { NextRequest } from 'next/server';
import { SCOPES } from '@/lib/oauth-server';

/** Where agents connect. Claude's connector stops after signing in if the path is anything else. */
export const MCP_PATH = '/mcp';
const ABOUT = '/.well-known/oauth-protected-resource';

/**
 * This site's address. Keys are made out to it, so in public it must not come
 * from the request, where it is whatever the caller wrote. Vercel says what it
 * is; anywhere else, PUBLIC_URL does.
 */
export function publicOrigin(request: NextRequest): string {
  const { PUBLIC_URL, VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL } = process.env;
  const set = PUBLIC_URL?.trim().replace(/\/+$/, '');
  if (set) return set;
  return VERCEL_ENV === 'production' && VERCEL_PROJECT_PRODUCTION_URL ? `https://${VERCEL_PROJECT_PRODUCTION_URL}` : request.nextUrl.origin;
}

/** What a key is good for: this hub and no other. */
export const canonicalResourceUri = (request: NextRequest) => publicOrigin(request) + MCP_PATH;

/** Sent with every refusal. It tells an app where to find out how to sign in. */
export function wwwAuthenticateValue(request: NextRequest, error?: string): string {
  return `Bearer resource_metadata="${publicOrigin(request)}${ABOUT}${MCP_PATH}"${error ? `, error="${error}"` : ''}`;
}

/** RFC 9728: what is protected here, and who gives out keys for it. */
export const protectedResourceMetadata = (request: NextRequest) => ({
  resource: canonicalResourceUri(request),
  authorization_servers: [publicOrigin(request)],
  scopes_supported: [...SCOPES],
  bearer_methods_supported: ['header'],
});

/** RFC 8414: how an app signs in. */
export function authorizationServerMetadata(request: NextRequest) {
  const issuer = publicOrigin(request), at = (step: string) => `${issuer}/api/oauth/${step}`;
  return {
    issuer,
    registration_endpoint: at('register'),
    authorization_endpoint: at('authorize'),
    token_endpoint: at('token'),
    scopes_supported: [...SCOPES],
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    // Apps cannot keep a secret, so they prove themselves with PKCE instead.
    token_endpoint_auth_methods_supported: ['none'],
  };
}

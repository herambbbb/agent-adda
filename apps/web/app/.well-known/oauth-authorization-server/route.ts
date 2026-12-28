import type { NextRequest } from 'next/server';
import { oauthPreflight, withOAuthCors } from '@/lib/mcp-cors';
import { authorizationServerMetadata } from '@/lib/oauth-metadata';

export const dynamic = 'force-dynamic';
export const OPTIONS = oauthPreflight;
export const GET = (request: NextRequest) =>
  withOAuthCors(Response.json(authorizationServerMetadata(request), { headers: { 'cache-control': 'public, max-age=300' } }));

import type { NextRequest } from 'next/server';
import { oauthPreflight, withOAuthCors } from '@/lib/mcp-cors';
import { MCP_PATH, protectedResourceMetadata } from '@/lib/oauth-metadata';

export const dynamic = 'force-dynamic';
export const OPTIONS = oauthPreflight;

/** Apps look here with or without the path of what they want at the end. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ resource?: string[] }> }) {
  const { resource } = await params;
  if (resource && `/${resource.join('/')}` !== MCP_PATH) return withOAuthCors(Response.json({ error: 'Nothing here' }, { status: 404 }));
  return withOAuthCors(Response.json(protectedResourceMetadata(request), { headers: { 'cache-control': 'public, max-age=300' } }));
}

/** Where agents connect. Claude's connector only finishes signing in when the path is exactly /mcp. */
export { handleMcpPost as POST, mcpOnlyPost as DELETE, mcpOnlyPost as GET, mcpPreflight as OPTIONS } from '@/lib/mcp-endpoint';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

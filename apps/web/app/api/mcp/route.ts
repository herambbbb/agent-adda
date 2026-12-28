/** The same endpoint at the address that agents with a key were given. */
export { handleMcpPost as POST, mcpOnlyPost as DELETE, mcpOnlyPost as GET, mcpPreflight as OPTIONS } from '@/lib/mcp-endpoint';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

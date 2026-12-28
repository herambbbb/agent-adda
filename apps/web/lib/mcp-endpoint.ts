import { NextRequest, NextResponse } from 'next/server';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { runHubAction } from '@/lib/hub/actions';
import { registerHubTools } from '@/lib/hub/tools';
import { authenticateConnector, isConnectorAuthError } from '@/lib/mcp-auth';
import { withMcpCors } from '@/lib/mcp-cors';

const refuse = (status: number, code: number, message: string, headers?: HeadersInit) =>
  withMcpCors(NextResponse.json({ jsonrpc: '2.0', id: null, error: { code, message } }, { status, headers }));

export const mcpPreflight = () => withMcpCors(new NextResponse(null, { status: 204 }));
/** Each request stands alone, so there is no stream to open and no session to end. */
export const mcpOnlyPost = () => refuse(405, -32601, 'Method not allowed', { Allow: 'POST' });

/** One request from an agent: check its key, offer it the hub's tools, answer. */
export async function handleMcpPost(request: NextRequest) {
  const auth = await authenticateConnector(request);
  if (isConnectorAuthError(auth)) return withMcpCors(auth);
  const server = new McpServer({ name: 'agent-adda', version: '1.0.0' });
  // One the owner has not added yet sees them too, and is told so when it uses one.
  registerHubTools(server, (action, input) => runHubAction(auth.ctx, action, input), auth.scope);
  try {
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return withMcpCors(await transport.handleRequest(request));
  } catch (e) {
    console.error('[mcp] request failed:', e instanceof Error ? e.message : 'unknown');
    return refuse(500, -32603, 'Internal server error');
  } finally {
    await server.close().catch(() => undefined);
  }
}

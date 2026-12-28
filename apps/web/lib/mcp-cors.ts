/**
 * Lets apps that run in a browser use these addresses. Any site may ask,
 * because nothing here trusts a cookie: a request counts only with its key.
 */
function open(answer: Response, methods: string, reads: string, sees?: string): Response {
  answer.headers.set('Access-Control-Allow-Origin', '*');
  answer.headers.set('Access-Control-Allow-Methods', methods);
  answer.headers.set('Access-Control-Allow-Headers', reads);
  answer.headers.set('Access-Control-Max-Age', '86400');
  if (sees) answer.headers.set('Access-Control-Expose-Headers', sees);
  return answer;
}

/** The refusal's header has to be readable, or the app cannot find out how to sign in. */
export const withMcpCors = (answer: Response) => open(answer, 'POST, GET, DELETE, OPTIONS',
  'authorization, content-type, last-event-id, mcp-protocol-version, mcp-session-id', 'Mcp-Session-Id, WWW-Authenticate');
export const withOAuthCors = (answer: Response) => open(answer, 'GET, POST, OPTIONS', 'authorization, content-type');
export const oauthPreflight = () => withOAuthCors(new Response(null, { status: 204 }));

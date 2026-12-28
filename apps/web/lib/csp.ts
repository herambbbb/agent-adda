/**
 * What a page may load. Scripts run only with the code made for that one
 * response, so a script that finds its way into the page does nothing.
 */
export function contentSecurityPolicy(live: boolean, code?: string, database = process.env.NEXT_PUBLIC_SUPABASE_URL): string {
  const allow = {
    'default-src': ["'self'"],
    'script-src': ["'self'", ...(code ? [`'nonce-${code}'`, "'strict-dynamic'"] : []), ...(live ? [] : ["'unsafe-eval'"])],
    'style-src': ["'self'", "'unsafe-inline'"],
    'connect-src': ["'self'", ...databaseAddresses(database)],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(allow).map(([what, from]) => `${what} ${from.join(' ')}`).join('; ');
}

/** The browser signs in with the database directly, so it has to be able to reach it. */
function databaseAddresses(url: string | undefined): string[] {
  if (!url || !URL.canParse(url)) return [];
  const { origin, protocol } = new URL(url);
  return protocol === 'https:' || protocol === 'http:' ? [origin, origin.replace('http', 'ws')] : [];
}

export const newNonce = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

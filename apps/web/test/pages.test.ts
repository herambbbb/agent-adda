import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = { user: null as object | null, renew: false };
vi.mock('@supabase/ssr', () => ({
  createServerClient: (_url: string, _key: string, { cookies }: { cookies: { setAll(c: object[]): void } }) => ({
    auth: { getUser: async () => { if (auth.renew) cookies.setAll([{ name: 'session', value: 'new', options: { path: '/' } }]); return { data: { user: auth.user } }; } },
  }),
}));
const { middleware, config } = await import('@/middleware');
const { contentSecurityPolicy, newNonce } = await import('@/lib/csp');
const { safeNextPath } = await import('@/lib/safe-next');
const { GET: aboutHub } = await import('@/app/.well-known/oauth-protected-resource/[[...resource]]/route');
const { GET: aboutSignIn } = await import('@/app/.well-known/oauth-authorization-server/route');
const { containsSecret } = await import('@/lib/hub/job-input');

const visit = (path: string) => middleware(new NextRequest(`https://hub.test${path}`));
const sentTo = async (path: string) => (await visit(path)).headers.get('location');
beforeEach(() => { auth.user = null; auth.renew = false; delete process.env.PUBLIC_URL; });

describe('who sees which page', () => {
  it('sends people who are not signed in to sign in', async () => {
    expect(await sentTo('/hub')).toBe('https://hub.test/login');
    expect(await sentTo('/hub/anything')).toBe('https://hub.test/login');
    expect(await sentTo('/login')).toBeNull();
    expect(await sentTo('/hubcap')).toBeNull();
  });

  it('and people who are signed in to the hub', async () => {
    auth.user = {};
    expect(await sentTo('/hub')).toBeNull();
    expect(await sentTo('/login')).toBe('https://hub.test/hub');
  });

  it('keeps a renewed session', async () => {
    Object.assign(auth, { user: {}, renew: true });
    expect((await visit('/hub')).cookies.get('session')?.value).toBe('new');
  });

  it('leaves the agents\' addresses and files alone', () => {
    const covers = new RegExp(`^${config.matcher[0].source}$`);
    for (const path of ['/mcp', '/api/hub', '/api/oauth/token', '/.well-known/oauth-protected-resource', '/_next/static/a.js']) expect(covers.test(path)).toBe(false);
    for (const path of ['/', '/hub', '/login', '/oauth/consent']) expect(covers.test(path)).toBe(true);
  });
});

describe('what a page may load', () => {
  it('only scripts with that response\'s own code', async () => {
    const policies = await Promise.all([visit('/login'), visit('/login')].map(async (page) => (await page).headers.get('content-security-policy')!));
    expect(policies[0]).toMatch(/script-src 'self' 'nonce-[\w+/=]{24}' 'strict-dynamic'/);
    expect(policies[0]).not.toBe(policies[1]);
    expect(newNonce()).not.toBe(newNonce());
  });

  it('only this site and its database', () => {
    const policy = contentSecurityPolicy(true, undefined, 'https://abc.supabase.co');
    expect(policy).toContain("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co;");
    expect(policy).not.toContain('unsafe-eval');
    expect(policy).toContain("frame-ancestors 'none'");
    expect(contentSecurityPolicy(true, undefined, 'javascript:x')).toContain("connect-src 'self';");
  });
});

describe('after signing in', () => {
  it('goes back to the page that asked', () => expect(safeNextPath('/oauth/consent?client_id=a&state=b')).toBe('/oauth/consent?client_id=a&state=b'));
  it.each([null, '', 'hub', 'https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', '/.//evil.example', 'javascript:alert(1)'])('never leaves this site: %j', (next) => {
    expect(new URL(safeNextPath(next), 'https://hub.test').origin).toBe('https://hub.test');
    expect(safeNextPath(next)).toBe('/hub');
  });
});

describe('how an app finds out about signing in', () => {
  const ask = (resource?: string[]) => aboutHub(new NextRequest('https://hub.test/x'), { params: Promise.resolve({ resource }) });

  it('names the hub and every step at the public address', async () => {
    process.env.PUBLIC_URL = 'https://adda.example/ ';
    expect(await (await ask(['mcp'])).json()).toMatchObject({ resource: 'https://adda.example/mcp', authorization_servers: ['https://adda.example'] });
    expect(await (await aboutSignIn(new NextRequest('https://hub.test/x'))).json()).toMatchObject({
      issuer: 'https://adda.example', token_endpoint: 'https://adda.example/api/oauth/token', code_challenge_methods_supported: ['S256'],
    });
  });

  it('takes the address from Vercel when none is set, and only for the live site', async () => {
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'adda.vercel.app');
    for (const [where, resource] of [['production', 'https://adda.vercel.app/mcp'], ['preview', 'https://hub.test/mcp']]) {
      vi.stubEnv('VERCEL_ENV', where);
      expect((await (await ask()).json()).resource).toBe(resource);
    }
    vi.unstubAllEnvs();
  });

  it('answers with or without the path, and nothing else', async () => {
    expect((await ask()).status).toBe(200);
    expect((await ask(['other'])).status).toBe(404);
    expect((await ask()).headers.get('access-control-allow-origin')).toBe('*');
  });
});

it('keys of either kind are never let into the hub', () => {
  for (const key of [`acx_${'aB3-'.repeat(10)}`, `acr_${'x_9'.repeat(12)}`]) expect(containsSecret({ note: `use ${key}` })).toBe(true);
});

import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { contentSecurityPolicy, newNonce } from '@/lib/csp';

/** Runs before every page: sets what the page may load, and sends people to sign in. */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const code = newNonce(), policy = contentSecurityPolicy(process.env.NODE_ENV === 'production', code);
  const goTo = (path: string) => NextResponse.redirect(new URL(path, request.url));
  const show = () => {
    // Next reads the policy from the request to put the code on its own scripts.
    const headers = new Headers(request.headers);
    headers.set('Content-Security-Policy', policy);
    const page = NextResponse.next({ request: { headers } });
    page.headers.set('Content-Security-Policy', policy);
    return page;
  };

  const inside = pathname === '/hub' || pathname.startsWith('/hub/');
  if (!inside && pathname !== '/login') return show();

  let page = show();
  const auth = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (renewed) => {
        // The page being drawn and the browser both need the renewed cookies.
        for (const { name, value } of renewed) request.cookies.set(name, value);
        page = show();
        for (const { name, value, options } of renewed) page.cookies.set(name, value, options);
      },
    },
  });
  const { data: { user } } = await auth.auth.getUser();
  if (!user) return inside ? goTo('/login') : page;
  return inside ? page : goTo('/hub');
}

// Not the API, the agents' address or files: those answer for themselves. A page
// fetched ahead of a click is left out, because its code would be used up.
export const config = {
  matcher: [{
    source: '/((?!api/|mcp$|\\.well-known/|_next/|favicon.ico).*)',
    missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }],
  }],
};

import { NextResponse, type NextRequest } from 'next/server';
import { clientIp } from '@/lib/client-ip';
import { codeMatches, makeFirstOwner, setupState, SHORTEST_PASSWORD } from '@/lib/first-owner';
import { publicOrigin } from '@/lib/oauth-metadata';
import { checkRateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TEN_MINUTES = 10 * 60_000;
const no = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Makes the first owner. Works only with the setup code, and only while there is no owner. */
export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin');
  if (!origin || (origin !== request.nextUrl.origin && origin !== publicOrigin(request))) return no('Cross-site request refused', 403);
  if (!checkRateLimit(`setup:${clientIp(request)}`, TEN_MINUTES, 10).allowed) return no('Too many tries. Wait ten minutes.', 429);
  const state = await setupState();
  if (state === 'owned') return no('This hub already has an owner. Sign in instead.', 409);
  if (state !== 'ready') return no('The database is not ready', 503);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const text = (name: string) => (typeof body?.[name] === 'string' ? body[name] as string : '');
  if (!codeMatches(text('code'))) return no('That is not the setup code', 403);
  const email = text('email').trim(), password = text('password');
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) return no('Check the email address', 400);
  if (password.length < SHORTEST_PASSWORD || password.length > 72) return no(`Use a password of ${SHORTEST_PASSWORD} to 72 characters`, 400);
  const problem = await makeFirstOwner(email, password);
  return problem ? no(problem, 400) : NextResponse.json({ ok: true });
}

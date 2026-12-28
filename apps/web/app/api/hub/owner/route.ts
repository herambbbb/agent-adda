import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServer } from '@/lib/supabase-server';
import { isOwner } from '@/lib/owner';
import { publicOrigin } from '@/lib/oauth-metadata';
import { hubOwnerAction, hubRead } from '@/lib/hub/owner';
import { HubError } from '@/lib/hub/actions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The owner's side of the hub. A signed-in admin session is the only way in:
 * approving jobs, writing rules and making keys must stay out of reach of any
 * agent credential.
 */
async function owner(): Promise<{ email?: string } | NextResponse> {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  if (!(await isOwner(user.id))) {
    return NextResponse.json({ error: 'This account is not the owner' }, { status: 403 });
  }
  return { email: user.email };
}

function failed(e: unknown): NextResponse {
  if (e instanceof HubError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error('[hub] owner request failed:', e instanceof Error ? e.message : e);
  return NextResponse.json({ error: 'Something went wrong' }, { status: 500 });
}

export async function GET(request: NextRequest) {
  try {
    const me = await owner();
    if (me instanceof NextResponse) return me;
    return NextResponse.json(await hubRead(request.nextUrl.searchParams), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return failed(e);
  }
}

export async function POST(request: NextRequest) {
  // The session cookie alone must not let another site's page act as the owner.
  const origin = request.headers.get('origin');
  if (!origin || (origin !== request.nextUrl.origin && origin !== publicOrigin(request))) {
    return NextResponse.json({ error: 'Cross-site request refused' }, { status: 403 });
  }
  try {
    const me = await owner();
    if (me instanceof NextResponse) return me;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Send a JSON object' }, { status: 400 });
    }
    return NextResponse.json({ ok: true, ...(await hubOwnerAction(body, me.email)) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return failed(e);
  }
}

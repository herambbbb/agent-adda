import { NextResponse, type NextRequest } from 'next/server';
import { validateAuthorizeRequest } from '@/lib/oauth-request';
import { publicOrigin } from '@/lib/oauth-metadata';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Where an app sends the owner. The page it leads to asks them to sign in and to decide. */
export async function GET(request: NextRequest) {
  const asked = await validateAuthorizeRequest(request.nextUrl.searchParams);
  if (!asked.ok) return asked.response;
  return NextResponse.redirect(new URL(`/oauth/consent${request.nextUrl.search}`, publicOrigin(request)));
}

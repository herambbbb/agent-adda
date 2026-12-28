import { NextRequest, NextResponse } from 'next/server';
import { choices, named, picture } from '@/lib/hub/shapes';

export const runtime = 'nodejs';

/** Outlines to draw a picture from, for any words. Holds nothing private: it reads only the words it is given. */
export function GET(req: NextRequest) {
  const get = (k: string) => (req.nextUrl.searchParams.get(k) ?? '').slice(0, 200);
  const body = get('list') ? choices(get('list'), 9).map((n) => named(n)) : picture({ q: get('q'), or: get('or'), pick: get('pick'), vary: get('vary') === '1' });
  return NextResponse.json(body, { headers: { 'Cache-Control': 'private, max-age=86400, stale-while-revalidate=604800' } });
}

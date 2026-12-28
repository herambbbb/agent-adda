import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

/** Tells who is signed in, from the cookies of the request being answered. */
export async function createSupabaseServer() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY');
  const jar = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (changed) => {
        // A page cannot set cookies while it is drawn. The middleware already renewed them.
        try { for (const { name, value, options } of changed) jar.set(name, value, options); } catch { /* see above */ }
      },
    },
  });
}

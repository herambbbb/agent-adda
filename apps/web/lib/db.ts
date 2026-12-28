import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Every query is small, so one that takes this long is stuck. */
const LIMIT_MS = 10_000;
let client: SupabaseClient | null = null;

/** The database, with full access. For the server only: each route decides who may do what before it gets here. */
export function getSupabaseClient(): SupabaseClient {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const limit = AbortSignal.timeout(LIMIT_MS);
        return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
      },
    },
  });
  return client;
}

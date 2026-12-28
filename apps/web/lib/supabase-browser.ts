import { createBrowserClient } from '@supabase/ssr';

/** For signing in and out. Everything else goes through this site's own API. */
export const createSupabaseBrowser = () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

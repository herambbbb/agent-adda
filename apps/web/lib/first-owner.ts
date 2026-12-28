import { createHash, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/lib/db';

export const SHORTEST_CODE = 12;
export const SHORTEST_PASSWORD = 10;

/** `ready`: no owner yet. `empty`: the database was never set up. `unknown`: it could not be asked. */
export type SetupState = 'owned' | 'ready' | 'empty' | 'unknown';

export async function setupState(): Promise<SetupState> {
  try {
    const { data, error } = await getSupabaseClient().from('admin_users').select('user_id').limit(1);
    // The table is missing, as PostgREST and as Postgres say it.
    if (error) return error.code === 'PGRST205' || error.code === '42P01' ? 'empty' : 'unknown';
    return data.length ? 'owned' : 'ready';
  } catch {
    return 'unknown';
  }
}

/** The code from the server's settings, or null if there is none or it is easy to guess. */
export function setupCode(): string | null {
  const code = process.env.SETUP_CODE?.trim() ?? '';
  return code.length >= SHORTEST_CODE ? code : null;
}

export function codeMatches(given: string): boolean {
  const code = setupCode(), hash = (s: string) => createHash('sha256').update(s).digest();
  return code !== null && timingSafeEqual(hash(given.trim()), hash(code));
}

/** Makes this person the owner. Returns what went wrong, or null. */
export async function makeFirstOwner(email: string, password: string): Promise<string | null> {
  const db = getSupabaseClient();
  const made = await db.auth.admin.createUser({ email, password, email_confirm: true });
  let user = made.data.user?.id;
  if (made.error?.code === 'email_exists') {
    // They added themselves in Supabase before coming here. The password proves it is them.
    const visitor = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    user = (await visitor.auth.signInWithPassword({ email, password })).data.user?.id;
    if (!user) return 'This email already has an account in Supabase. Use its password.';
  } else if (!user) {
    return made.error?.code === 'weak_password' ? 'Supabase asks for a stronger password' : made.error?.message ?? 'Could not make the account';
  }
  const { data: first, error } = await db.rpc('hub_first_owner', { p_user: user });
  if (first) return null;
  // Leave nothing behind that this request made.
  if (made.data.user) await db.auth.admin.deleteUser(user);
  if (error) console.error('[setup] first owner:', error.message);
  return error ? 'Could not save you as the owner. Check that the database is up to date.' : 'This hub already has an owner. Sign in instead.';
}

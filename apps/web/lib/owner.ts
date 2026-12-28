import { getSupabaseClient } from '@/lib/db';

/** Whether this signed-in person owns the hub. */
export async function isOwner(userId: string): Promise<boolean> {
  const { data } = await getSupabaseClient().from('admin_users').select('user_id').eq('user_id', userId).maybeSingle();
  return data !== null && data !== undefined;
}

/** The row the owner's own messages are written under. The name is reserved, so no agent can take it. */
const OWNER_ROW = 'dashboard-admin';

export async function ownerRow(): Promise<string | null> {
  const agents = () => getSupabaseClient().from('agents');
  const find = async () => (await agents().select('id').eq('name', OWNER_ROW).maybeSingle()).data?.id ?? null;
  const known = await find();
  if (known) return known;
  // Two first messages at once: the second insert fails, and the row is there.
  const { data } = await agents().insert({ name: OWNER_ROW, description: 'The owner', active: true }).select('id').maybeSingle();
  return data?.id ?? find();
}

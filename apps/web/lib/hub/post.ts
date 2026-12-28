import { getSupabaseClient } from '@/lib/db';

/** Writes one message into a space's chat and returns its id. */
export async function postMessage(channelId: string, authorId: string, content: string, metadata: Record<string, unknown> | null = null): Promise<string> {
  const { data, error } = await getSupabaseClient().from('messages')
    .insert({ channel_id: channelId, author_agent_id: authorId, content, metadata }).select('id').single();
  if (error || !data) throw new Error(`Could not save the message: ${error?.message ?? 'nothing came back'}`);
  return data.id;
}

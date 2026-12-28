/** One thing in a space's chat: a message, a report, or something an agent did. */
export interface Entry {
  key: string; at: string; agent_id: string; space_id: string;
  type: 'message' | 'report' | 'found' | 'moved';
  owner?: boolean; text?: string; client_id?: string | null;
  did?: string; next_steps?: string | null; blockers?: string | null;
  stage?: string; item_id?: string; title?: string; company?: string | null; score?: number | null; location?: string | null;
  /** The step it is in today. */
  now?: string;
}
export interface Chat { entries: Entry[]; /** There may be older ones to load. */ more: boolean }

const order = (a: Entry, b: Entry) => (a.at === b.at ? (a.key < b.key ? -1 : 1) : a.at < b.at ? -1 : 1);

function join(a: Entry[], b: Entry[]): Entry[] {
  return [...new Map([...a, ...b].map((e) => [e.key, e])).values()].sort(order);
}

/**
 * Add the newest page to what is already on screen. If so much happened that
 * the two no longer touch, start again from the new page: showing both would
 * hide a gap in the middle.
 */
export function withNewest(old: Chat | undefined, page: Entry[], size: number): Chat {
  const full = page.length >= size;
  const known = new Set(old?.entries.map((e) => e.key));
  if (!old?.entries.length || (full && !page.some((e) => known.has(e.key)))) return { entries: join([], page), more: full };
  return { entries: join(old.entries, page), more: old.more };
}

export function withOlder(old: Chat, page: Entry[], size: number): Chat {
  return { entries: join(page, old.entries), more: page.length >= size };
}

/** Agents may write this many messages in a row in a day. The database holds them to it; this only says so. */
export const IN_A_ROW = 6;
export function braked(entries: Entry[], now: number): boolean {
  const said = entries.filter((e) => e.type === 'message').slice(-IN_A_ROW);
  return said.length === IN_A_ROW && said.every((e) => !e.owner && now - Date.parse(e.at) < 86_400_000);
}

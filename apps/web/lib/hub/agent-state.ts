/** A run that has not ended after this long has most likely stopped. */
const RUN_MS = 2 * 3600_000;

export interface AgentFacts {
  paused: boolean; connection: 'key' | 'signed_in' | 'none';
  last_check_in: string | null; last_check_out: string | null; next_run_at: string | null;
}
export interface AgentLoad { holding: { id: string; title: string; space_id: string }[]; asking: number; last_good_run: string | null }
export interface AgentState { text: string; tone: 'active' | 'idle' | 'attention' | 'problem' }

export function since(iso: string | null, now: number): string {
  if (!iso) return 'never';
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.floor(m / 60)} hr ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export const inRun = (a: AgentFacts, now: number) => !!a.last_check_in && now - Date.parse(a.last_check_in) < RUN_MS
  && (!a.last_check_out || Date.parse(a.last_check_out) < Date.parse(a.last_check_in));

/**
 * What an agent is doing, from what it reported. The hub only knows when an
 * agent last called it, so this never claims that one is "online".
 */
export function agentState(a: AgentFacts, load: AgentLoad | undefined, blocked: boolean, now: number): AgentState {
  if (a.paused) return { text: 'Paused by you', tone: 'attention' };
  if (a.connection === 'none') return { text: 'Not connected', tone: 'problem' };
  if (!a.last_check_in) return { text: 'Has not run yet', tone: 'idle' };
  if (inRun(a, now)) return { text: load?.holding.length ? `Working on ${load.holding[0].title}` : `In a run, started ${since(a.last_check_in, now)}`, tone: 'active' };
  if (blocked) return { text: 'Blocked, needs an answer', tone: 'problem' };
  if (load?.asking) return { text: `Waiting for ${load.asking} ${load.asking === 1 ? 'approval' : 'approvals'}`, tone: 'attention' };
  if (!a.last_check_out || Date.parse(a.last_check_out) < Date.parse(a.last_check_in)) return { text: `Last run did not finish, ${since(a.last_check_in, now)}`, tone: 'attention' };
  return { text: `Last run ${since(a.last_check_out, now)}`, tone: 'idle' };
}

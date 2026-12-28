/** A schedule the owner asked an agent for: when they copied the message, how often in minutes, and the first check-in after it. */
export interface Asked { since: number; every: number; first?: number }
export type Step = 'wait' | 'once' | 'steady' | 'late';

export const EVERY: Record<number, string> = { 15: '15 min', 30: '30 min', 60: 'Hourly', 180: '3 hours', 1440: 'Daily' };
const SAID: Record<number, string> = { 15: 'every 15 minutes', 30: 'every 30 minutes', 60: 'every hour', 180: 'every 3 hours', 1440: 'once a day' };
const MIN = 60_000;

/** One check-in only proves the connection. A second one, about on time, shows that the schedule was saved. */
export function stepOf(a: Asked, last: string | null, now: number): Step {
  const at = last ? Date.parse(last) : 0, slack = (a.every * 1.5 + 10) * MIN;
  if (!a.first || at <= a.since) return now - a.since > slack ? 'late' : 'wait';
  if (now - at > slack) return 'late';
  return at - a.first >= a.every * 0.6 * MIN ? 'steady' : 'once';
}

/** What the owner sends to their agent. It never holds a key. */
export function askFor(every: number, hub: string, hook = false): string {
  const what = hook ? 'routine' : 'scheduled task';
  return `Create a recurring ${what} called "Agent hub check-in" that runs ${SAID[every]}.
Each run: call check_in on my agent hub (${hub}), read new messages and approvals, do only the work the hub allows, then call check_out with the time of your next run. If nothing is new, check out and do not message me.
${hook ? 'Also add a webhook trigger to this routine, so the hub can start it. Do not show its key in this chat. Tell me where to find its address and key.\n' : ''}If you cannot run this often, tell me the shortest time you allow and ask me before using it. If you cannot repeat tasks, say so plainly.
Never put a password or key in any chat.
Do one check-in now, then tell me the schedule you saved.`;
}

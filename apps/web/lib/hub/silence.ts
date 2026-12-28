import { inRun, type AgentFacts } from './agent-state';

const HOUR = 3_600_000, DAY = 24 * HOUR;

/** `late`: it did not come when it was due. `unfinished`: it started a run and never ended it. */
export interface Silence { why: 'late' | 'unfinished'; at: number; /** Whole days since then. */ days: number }

/**
 * Whether an agent that should have been heard from was not. It is judged by
 * the run it announced, or else by its own rhythm. With neither, nothing is
 * known, so it is never called late.
 */
export function silenceOf(a: AgentFacts, reports: string[], now: number): Silence | null {
  if (a.paused || a.connection === 'none' || !a.last_check_in || inRun(a, now)) return null;
  const said = (why: Silence['why'], at: number): Silence => ({ why, at, days: Math.floor((now - at) / DAY) });
  const last = Date.parse(a.last_check_in);
  if (!a.last_check_out || Date.parse(a.last_check_out) < last) return said('unfinished', last);
  if (a.next_run_at) {
    const due = Date.parse(a.next_run_at);
    return now > due + HOUR ? said('late', due) : null;
  }
  // One run reports once per space, so what is close together is one run.
  const runs = reports.map((r) => Date.parse(r)).sort((x, y) => y - x).filter((t, i, all) => !i || all[i - 1] - t > 5 * 60_000);
  const gaps = runs.slice(1, 11).map((t, i) => runs[i] - t).sort((x, y) => x - y);
  if (gaps.length < 3) return null;
  const usual = gaps[Math.floor(gaps.length / 2)], longest = gaps[gaps.length - 1];
  return now > last + Math.max(longest * 1.5, usual + 2 * HOUR) ? said('late', last + usual) : null;
}

/** What the owner pastes into an agent's app when the hub cannot wake it. */
export const NUDGE = 'Start a run on my agent hub now: call check_in, follow what it returns, then call check_out and say when you will run next. If something stops you from running on your schedule, tell me what.';

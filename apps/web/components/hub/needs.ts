import { saysApplied, seedOf } from '@/lib/hub/deck';
import type { Silence } from '@/lib/hub/silence';
import { lastReport, liveAgents, silenceIn, type Agent, type Fresh, type Overview } from './types';

const KEY_SOON_MS = 14 * 86_400_000;

/** What stops an agent from working, with where to fix it. */
export interface Problem { agent_id: string; text: string; /** It asked something in its last report. */ blocked?: boolean; reply?: string }
export function problems(data: Overview, now: number): Problem[] {
  return liveAgents(data).flatMap((a) => {
    const out: Problem[] = [];
    const add = (text: string, more?: Partial<Problem>) => out.push({ agent_id: a.agent_id, text, ...more });
    if (a.connection === 'none') add('is not connected');
    else if (a.key_expires_at && Date.parse(a.key_expires_at) - now < KEY_SOON_MS) add('needs a new key soon');
    if (a.wake?.error) add(`could not be woken. ${a.wake.error}`);
    const last = lastReport(data, a);
    if (last?.blockers) add(`is blocked: ${last.blockers}`, { blocked: true, reply: last.space_id ?? undefined });
    return out;
  });
}
/** Agents that should have been heard from and were not. One that is already asking for help is not listed twice. */
export function silent(data: Overview, now: number): (Silence & { agent: Agent; id: string })[] {
  const known = new Set(problems(data, now).map((p) => p.agent_id));
  // The id changes every day, so putting it off lasts a day.
  return liveAgents(data).filter((a) => !known.has(a.agent_id)).flatMap((agent) => { const s = silenceIn(data, agent, now); return s ? [{ ...s, agent, id: `silent-${agent.agent_id}-${s.at}-${s.days}` }] : []; });
}
export const ideasIn = (data: Overview) => data.lessons.filter((l) => l.status === 'proposed').length;
export const stuckId = (p: Problem) => `stuck-${p.agent_id}-${seedOf(p.text)}`;
/** An agent says it already applied, but nobody has marked it. */
export const claimIn = (j: Fresh) => saysApplied(j.said?.note);
/** What waits for an answer. New finds are not counted: they can wait. */
export const needCount = (data: Overview, now: number, later: string[], pending: ReadonlySet<string> = new Set()) => data.counts.approvals + ideasIn(data)
  + data.unsure.filter((j) => !later.includes(j.id) && !pending.has(j.id)).length
  - [...data.approvals, ...data.lessons.filter((l) => l.status === 'proposed')].filter((x) => pending.has(x.id)).length
  + silent(data, now).filter((s) => !later.includes(s.id)).length
  + problems(data, now).filter((p) => !later.includes(stuckId(p))).length + data.fresh.filter((j) => claimIn(j) && !later.includes(j.id) && !pending.has(j.id)).length;

import { shortTitle } from './deck';

/** What happened while the owner was away, in up to three lines. */
export interface Away { found: number; done: number; best: { title: string; company: string | null; score: number | null } | null }
export interface BriefFacts extends Away {
  /** Agents that ran, and agents that are blocked now. */
  ran: string[]; blocked: string[]; waiting: number; one: string; many: string;
}

const NEW_DAY_HOUR = 5;
const LONGEST_MS = 7 * 86_400_000;

/** The day a moment belongs to. A night that runs past midnight is still the day before. */
export function dayOf(now: number): string {
  return new Date(now - NEW_DAY_HOUR * 3600_000).toDateString();
}

/** From the owner's last visit, or yesterday evening when that is not known. */
export function awaySince(last: number | null, now: number): number {
  const evening = new Date(now - 86_400_000);
  evening.setHours(18, 0, 0, 0);
  return Math.min(now, Math.max(last && last < now ? last : evening.getTime(), now - LONGEST_MS));
}

export function greeting(now: number): string {
  const h = new Date(now).getHours();
  return h >= NEW_DAY_HOUR && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening';
}

export function listed(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** Null when nothing happened, so an empty summary never gets in the way. */
export function briefLines(f: BriefFacts): string[] | null {
  if (!f.ran.length && !f.found && !f.done) return null;
  const count = (n: number) => `${n} ${n === 1 ? f.one : f.many}`;
  const results = [f.found > 0 && `found ${count(f.found)}`, f.done > 0 && `finished ${f.found ? f.done : count(f.done)}`].filter(Boolean).join(' and ');
  const lines = [`${f.ran.length ? listed(f.ran) : 'Your agents'} ${results || `ran and found nothing new`}.`];
  if (f.best) lines.push(`Best new one: ${shortTitle(f.best.title)}${f.best.company ? ` at ${f.best.company}` : ''}${f.best.score === null ? '' : `, fit ${Number(f.best.score).toFixed(1)} out of 5`}.`);
  if (f.blocked.length) lines.push(`${listed(f.blocked)} ${f.blocked.length === 1 ? 'is blocked and needs' : 'are blocked and need'} an answer.`);
  else lines.push(f.waiting ? `${f.waiting} ${f.waiting === 1 ? 'thing needs' : 'things need'} your answer.` : 'Nothing needs your answer.');
  return lines;
}

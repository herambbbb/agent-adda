import type { SpaceStage, StageKind } from '@/lib/hub/templates';
import { agentState, since, type AgentLoad, type AgentState } from '@/lib/hub/agent-state';
import { FIRST_SPACE, stepsLeft } from '@/lib/hub/first-run';
import { silenceOf } from '@/lib/hub/silence';
import type { Entry } from '@/lib/hub/timeline';

export type Brand = 'claude' | 'grok' | 'muse' | 'instinct' | 'chatgpt';

export interface Agent {
  agent_id: string; label: string; role: string; paused: boolean;
  last_check_in: string | null; last_check_out: string | null; next_run_at: string | null;
  brand: Brand | null; removed_at: string | null;
  /** How the hub can start its next run, if set up. */
  wake: { host: string; at: string | null; error: string | null } | null;
  connection: 'key' | 'signed_in' | 'none'; key_expires_at: string | null;
  /** The last request made with its current access, even one that failed. */
  last_request: string | null;
}
/** One saved version of the profile or of a space's rules. */
export interface Version { id: number; body: string; created_at: string }
export interface LessonVersion extends Version { lesson_id: string; title: string; status: 'approved' | 'rejected' }
export interface Space {
  id: string; name: string; icon: string; template: string; item_one: string; item_many: string;
  stages: SpaceStage[]; fields: string[]; prefs?: unknown; rules: Version | null; archived_at: string | null;
  agents: { agent_id: string; auto_act: boolean; read_through: string }[];
}
/** Something an agent reported that disagrees with what the item says. */
export interface Dispute { event_id: number; name: string; value: string; agent_id: string | null; at: string; source: string | null }
/** Something on a space's list. Jobs keep their details in columns of their own. */
export interface Item {
  id: string; space_id: string; url: string | null; title: string; fields: Record<string, string>;
  company: string | null; location: string | null; comp: string | null; experience: string | null; posted_on: string | null;
  score: number | null; notes: string | null; stage: string; found_by: string | null; claimed_by: string | null;
  claimed_at: string | null; applied_by: string | null; applied_at: string | null; created_at: string; updated_at: string;
  /** An agent says it is done, and nobody has said how they know. */
  unconfirmed: boolean;
  disputes: Dispute[]; ask: { agent_id: string | null; note: string | null; proposal: string | null; at: string } | null;
  duplicates: { id: string; title: string; stage: string }[];
  /** An agent may have done this and gone quiet. `said_so`: it said it was about to. */
  unsure: { agent_id: string; at: string; said_so: boolean } | null;
  /** Three runs took it and none finished it. The last word is from one of them. */
  stuck: { agent_id: string | null; note: string | null; at: string } | null;
  /** What is done so far, and who it is kept for if it was handed on. */
  progress: { agent_id: string | null; note: string; at: string; to: string | null } | null;
}
export interface ItemEvent {
  id: number; agent_id: string | null; by_owner: boolean; kind: string; note: string | null; created_at: string;
  data: { filled?: Record<string, string>; differs?: Record<string, string>; proposal?: string; to?: string } | null;
}
export interface Lesson { id: string; agent_id: string | null; space_id: string | null; title: string; body: string; status: 'proposed' | 'approved'; created_at: string; decided_at: string | null }
export interface Report { id: number; agent_id: string; space_id: string | null; did: string; next_steps: string | null; blockers: string | null; created_at: string }
export interface Quiet { id: string; space_id: string; title: string; company: string | null; agent_id: string | null; applied_at: string }
/** Something nobody has decided on yet, with the newest thing an agent noted about it. */
export interface Fresh extends Item { said: { agent_id: string | null; note: string } | null }
export interface Overview {
  token: string; spaces: Space[]; chats: Record<string, Entry[]>; chat_page: number;
  /** The oldest requests first. `counts.approvals` is how many there are in all. */
  approvals: Item[];
  counts: {
    approvals: number; found_today: number; done_today: number;
    /** How many items are in each step of each space. */
    spaces: Record<string, Record<string, number>>; agents: Record<string, AgentLoad & { found: number; done: number }>;
  };
  /** What an agent may have done without saying so, and what three runs gave up on. The longest wait first. */
  unsure: Item[];
  /** Applications with no news for a week, the longest wait first. */
  quiet: Quiet[];
  /** Not decided on yet, the best first. */
  fresh: Fresh[];
  lessons: Lesson[]; reports: Report[];
  profile: Version | null;
  /** Setup steps and tips the owner is done with. */
  seen: string[];
  agents: Agent[]; waiting: { agent_id: string; name: string }[];
}

/** The space every new hub starts with, while nothing is in it. */
const untouched = (data: Overview, s: Space) => s.id === FIRST_SPACE && !s.agents.length && !Object.values(data.counts.spaces[s.id] ?? {}).some(Boolean);
export const setupLeft = (data: Overview) => stepsLeft({
  seen: data.seen, spaces: openSpaces(data).filter((s) => !untouched(data, s)).length, running: liveAgents(data).filter((a) => a.last_check_in).length, profile: !!data.profile,
});
/** Names a new space cannot have. */
export const takenNames = (data: Overview) => openSpaces(data).filter((s) => data.seen.includes('setup') || !untouched(data, s)).map((s) => s.name.toLowerCase());
export const openSpaces = (data: Overview) => data.spaces.filter((s) => !s.archived_at);
export const liveAgents = (data: Overview) => data.agents.filter((a) => !a.removed_at);
export const stageOf = (space: Space, id: string) => space.stages.find((s) => s.id === id);
export const kindOf = (space: Space | undefined, item: Item): StageKind | undefined => space && stageOf(space, item.stage)?.kind;
export const spaceOf = (data: Overview, item: { space_id: string | null }) => data.spaces.find((s) => s.id === item.space_id);
/** "a job", "an option". */
export const aOne = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`;
export const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Agents are told to write "not shown" rather than guess. */
const UNKNOWN = /^\s*(|-|not (shown|listed|specified|disclosed)|unknown|n\/?a)\s*$/i;

/** An item's details in the order its space lists them, then any others. */
export function detailsOf(space: Space, item: Item): [string, string][] {
  const all: Record<string, string | null> = {
    Company: item.company, Location: item.location, Pay: item.comp, Experience: item.experience, Posted: item.posted_on, ...item.fields,
  };
  const names = [...space.fields, ...Object.keys(all).filter((k) => !space.fields.some((f) => f.toLowerCase() === k.toLowerCase()))];
  return names.flatMap((name): [string, string][] => {
    const key = Object.keys(all).find((k) => k.toLowerCase() === name.toLowerCase());
    const value = key && all[key];
    return value && !UNKNOWN.test(String(value)) ? [[name, String(value)]] : [];
  });
}

export function nameOf(agents: Agent[], id: string | null): string {
  return agents.find((a) => a.agent_id === id)?.label ?? 'Former agent';
}
export const ago = since;
export function time(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
export function day(iso: string): string {
  const d = new Date(iso), t = new Date();
  if (d.toDateString() === t.toDateString()) return 'Today';
  t.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}
export const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** An agent's newest report. A question it still has open in one space comes before a later report from another. */
export function lastReport(data: Overview, agent: Agent): Report | undefined {
  const open = new Set(openSpaces(data).map((s) => s.id)), seen = new Set<string | null>(), mine = data.reports.filter((r) => r.agent_id === agent.agent_id);
  return mine.find((r) => { const newest = !seen.has(r.space_id); seen.add(r.space_id); return newest && r.blockers && (!r.space_id || open.has(r.space_id)); }) ?? mine[0];
}
export const silenceIn = (data: Overview, agent: Agent, now: number) =>
  silenceOf(agent, data.reports.filter((r) => r.agent_id === agent.agent_id).map((r) => r.created_at), now);
export function stateOf(data: Overview, agent: Agent, now: number): AgentState {
  const state = agentState(agent, data.counts.agents[agent.agent_id], !!lastReport(data, agent)?.blockers, now);
  const quiet = state.tone === 'idle' ? silenceIn(data, agent, now) : null;
  return quiet?.why === 'late' ? { text: `Late, was due ${since(new Date(quiet.at).toISOString(), now)}`, tone: 'attention' } : state;
}
/** Agents in the order they joined a space. */
export const teamOf = (data: Overview, space: Space) => liveAgents(data).filter((a) => space.agents.some((x) => x.agent_id === a.agent_id));

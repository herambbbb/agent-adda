/** The space every new hub starts with. It is put away when the owner chooses their first one, if nothing is in it. */
export const FIRST_SPACE = '00000000-0000-4000-8000-000000000001';

export type SetupStep = 'space' | 'agent' | 'profile' | 'practice';
export interface SetupFacts {
  seen: string[];
  /** Open spaces, except the untouched one a new hub starts with. */
  spaces: number;
  /** Agents that have checked in at least once. */
  running: number;
  profile: boolean;
}

/**
 * What is left of the first setup, in order. A step is finished when the real
 * thing exists or the owner skipped it, so leaving halfway loses nothing.
 */
export function stepsLeft(f: SetupFacts): SetupStep[] {
  if (f.seen.includes('setup')) return [];
  const done: Record<SetupStep, boolean> = { space: f.spaces > 0, agent: f.running > 0, profile: f.profile, practice: false };
  return (Object.keys(done) as SetupStep[]).filter((s) => !done[s] && !f.seen.includes(`setup-${s}`));
}

export const TIPS = {
  'tip-edit': 'Open Details to change what it will do before you say yes.',
  'tip-chat': 'Every agent in this space reads this. Use @ to ask just one.',
  'tip-wait': 'Agents run on their own schedule, so a reply can take a while.',
  'tip-rules': 'Rules apply to every agent in the space you choose here.',
} as const;
export type TipId = keyof typeof TIPS;
/** Everything `seen` may hold, so nothing else can be saved. */
export const SEEN_IDS: string[] = ['setup', 'setup-space', 'setup-agent', 'setup-profile', 'setup-practice', ...Object.keys(TIPS)];

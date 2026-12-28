import { seedOf } from '@/lib/hub/deck';
import { PLACES, TONES, type Place } from './Art';
import type { Brand } from './types';

/** A tone from `TONES` and a place that suit each known agent's own logo. */
const LOOK: Record<Brand, [number, Place]> = { claude: [5, 'dunes'], grok: [10, 'planet'], muse: [8, 'sea'], instinct: [7, 'pines'], chatgpt: [1, 'peaks'] };
type Known = { agent_id: string; brand: Brand | null };

/** An agent's own picture: always the same, and in its own colours. */
export const agentSeed = (a: Known) => (a.brand ? LOOK[a.brand][0] + TONES.length * (seedOf(a.agent_id) % 900) : seedOf(a.agent_id));
export const agentPlace = (a: Known): Place => (a.brand ? LOOK[a.brand][1] : PLACES[seedOf(a.agent_id) % PLACES.length]);

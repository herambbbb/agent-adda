/**
 * How one space looks and behaves for the owner. Agents never see these; what
 * they must follow is in the rules. Read by the server and the page.
 */
export interface Prefs {
  /** A place in the list of colours, or null to give each item its own. */
  tone: number | null;
  place: string | null;
  /** The shape the owner picked for the space's drawing. Null picks one from its name. */
  picture: string | null;
  /** What the owner's two answers are called, everywhere they are asked. */
  yes: string; no: string;
  /** The details shown on a card. Null picks the most useful ones. */
  facts: string[] | null;
  /** New finds that fit worse than this stay in the list and off Home. */
  min_fit: number;
  /** Days without news before Home asks about something finished. 0 is never. */
  remind: number;
  /** Messages the owner sends often. */
  asks: string[];
}
export const PLACE_IDS = ['peaks', 'sea', 'dunes', 'city', 'planet', 'pines'];
export const TONE_COUNT = 11;
export const REMIND = [0, 3, 7, 14];
export const FITS = [0, 3, 3.5, 4, 4.5];
export const MAX_FACTS = 4;
export const MAX_ASKS = 6;
const LABEL = 14, ASK = 300;

const words = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** What is saved, with a sensible answer for everything that is not. Never throws. */
export function readPrefs(space: { template: string; prefs?: unknown }): Prefs {
  const p = (space.prefs && typeof space.prefs === 'object' ? space.prefs : {}) as Record<string, unknown>;
  const jobs = space.template === 'jobs';
  return {
    tone: Number.isInteger(p.tone) && (p.tone as number) >= 0 && (p.tone as number) < TONE_COUNT ? (p.tone as number) : null,
    place: PLACE_IDS.includes(p.place as string) ? (p.place as string) : null,
    picture: typeof p.picture === 'string' && /^[a-z0-9-]{1,40}$/.test(p.picture) ? p.picture : null,
    yes: words(p.yes, LABEL) || 'Approve', no: words(p.no, LABEL) || 'Skip',
    facts: Array.isArray(p.facts) ? p.facts.map((f) => words(f, 40)).filter(Boolean).slice(0, MAX_FACTS) : null,
    min_fit: FITS.includes(p.min_fit as number) ? (p.min_fit as number) : 0,
    remind: REMIND.includes(p.remind as number) ? (p.remind as number) : jobs ? 7 : 0,
    asks: Array.isArray(p.asks) ? p.asks.map((a) => words(a, ASK)).filter(Boolean).slice(0, MAX_ASKS) : [],
  };
}

/** What to save after a change: only known settings, only good values. */
export function changedPrefs(space: { template: string; prefs?: unknown }, change: unknown): Record<string, unknown> {
  const now = (space.prefs && typeof space.prefs === 'object' ? space.prefs : {}) as Record<string, unknown>;
  if (!change || typeof change !== 'object' || Array.isArray(change)) throw new Error('Settings must be a set of names and values');
  const wanted = change as Record<string, unknown>, checked = readPrefs({ template: space.template, prefs: wanted });
  const next: Record<string, unknown> = {};
  for (const key of Object.keys(checked) as (keyof Prefs)[]) {
    if (key in wanted) { if (wanted[key] !== null && wanted[key] !== '') next[key] = checked[key]; } else if (key in now) next[key] = now[key];
  }
  return next;
}

/** A number and a scene for a picture in this space. The same words always give the same picture. */
export function lookIn(prefs: Prefs, seed: number): { seed: number; place?: string } {
  return { seed: prefs.tone === null ? seed : seed - (seed % TONE_COUNT) + prefs.tone, ...(prefs.place ? { place: prefs.place } : {}) };
}

/** A readable name for a link: its last words, or its site. */
export function nameOfLink(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { return url.slice(0, 200); }
  const site = u.hostname.replace(/^www\./, '');
  let last = u.pathname.split('/').filter(Boolean).at(-1) ?? '';
  try { last = decodeURIComponent(last); } catch { /* Keep it as it is. */ }
  const name = last.replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_+]+/g, ' ').replace(/\b[0-9a-f]{8,}\b|\b\d{4,}\b/gi, ' ').replace(/\s+/g, ' ').trim();
  return /[a-z]{3}/i.test(name) ? `${name.charAt(0).toUpperCase()}${name.slice(1)}`.slice(0, 200) : site;
}
/** The link in what was typed, when that is all there is. */
export function linkIn(text: string): string | null {
  const t = text.trim();
  return /^https?:\/\/\S+$/i.test(t) ? t : /^(www\.)?[\w-]+(\.[\w-]+)*\.[a-z]{2,}\/\S*$/i.test(t) ? `https://${t}` : null;
}

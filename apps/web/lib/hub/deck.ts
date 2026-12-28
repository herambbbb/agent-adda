/** Short, tidy words for a poster, and what an agent's note claims. */

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
/** The same thing always gets the same colours and the same place. */
export const seedOf = (text: string) => hash(text.trim().toLowerCase());

/** "[IN] Prompt Engineer JR-02733400" is "Prompt Engineer" to a person. */
export function shortTitle(title: string): string {
  const s = title.replace(/^\s*\[[^\]]{1,8}\]\s*/, '').replace(/[\s,(-]+(?:JR|REQ|R)[-_ ]?\d{4,}\)?\s*$/i, '').trim();
  return s || title;
}

/** Pay in a few words, or null when the text holds no figure. Says "About" for anything but the employer's own number. */
export function shortPay(pay: string | null | undefined): string | null {
  const s = (pay ?? '').trim();
  const lpa = /(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s*LPA/i.exec(s);
  if (lpa) return `${/^not |\best|~|averag|levels|glassdoor/i.test(s) ? 'About ' : ''}${lpa[1]}${lpa[2] ? `–${lpa[2]}` : ''} LPA`;
  return s && !/^(not |unknown|n\/?a\b|-+$)/i.test(s) && s.length <= 28 ? s : null;
}

/** Whether a note says the application has already gone out, so nobody sends it twice. */
export function saysApplied(note: string | null | undefined): boolean {
  const s = note ?? '';
  if (/\b(not|never|isn't|wasn't|hasn't|to be|could not be|will be)\s+(yet\s+)?(been\s+)?(applied|submitted|sent)\b/i.test(s)) return false;
  return /\bappli(ed|cation)\b[^.]{0,30}\b(confirmed|submitted|sent|received)\b/i.test(s) || /\bsubmitted (successfully|and confirmed)\b/i.test(s);
}

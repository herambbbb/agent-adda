/** A document as separate lines, when every line starts with its number. Lines that do not are part of the one before. */
export function numbered(text: string): string[] | null {
  const out: string[] = [];
  for (const line of text.trim().split('\n')) {
    const m = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (m && Number(m[1]) === out.length + 1) out.push(m[2].trim());
    else if (!out.length) return null;
    else if (line.trim()) out[out.length - 1] += `\n${line.trim()}`;
  }
  return out.length ? out : null;
}
export const joined = (lines: string[]) => lines.map((l, i) => `${i + 1}. ${l}`).join('\n');

const SAID: [RegExp, string][] = [
  [/\bunless check_in says you may_(?:act|apply)_without_approval\b/g, 'unless you allowed it to act alone'], [/\bmay_(?:act|apply)_without_approval\b/g, 'it may act alone'],
  [/\bcheck_in\b/g, 'a check-in'], [/\bcheck_out\b/g, 'a report'], [/\bwith submit_job\b/g, 'to the hub'], [/\buse propose_lesson\b/g, 'suggest a lesson'], [/\bpropose_lesson\b/g, 'a suggested lesson'], [/\bawaiting_approval\b/g, 'your approval'],
];
/** A rule as the owner reads it, without the names agents use for their tools. The saved text is not changed. */
export const plain = (rule: string) => SAID.reduce((t, [from, to]) => t.replace(from, to), rule).replace(/\b([a-z]+)_([a-z]+)(?:_([a-z]+))?\b/g, (_, a, b, c) => [a, b, c].filter(Boolean).join(' '));

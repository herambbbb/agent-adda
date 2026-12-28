export interface Line { kind: 'same' | 'added' | 'removed'; text: string }

/** What changed between two texts, line by line. */
export function lineDiff(before: string, after: string): Line[] {
  const a = before ? before.split('\n') : [], b = after ? after.split('\n') : [];
  // Length of the longest shared run of lines from each pair of positions on.
  const shared = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) shared[i][j] = a[i] === b[j] ? shared[i + 1][j + 1] + 1 : Math.max(shared[i + 1][j], shared[i][j + 1]);
  }
  const out: Line[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push({ kind: 'same', text: a[i++] }); j++; }
    else if (i < a.length && (j >= b.length || shared[i + 1][j] >= shared[i][j + 1])) out.push({ kind: 'removed', text: a[i++] });
    else out.push({ kind: 'added', text: b[j++] });
  }
  return out;
}

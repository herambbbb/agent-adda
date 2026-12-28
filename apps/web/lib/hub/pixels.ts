import { seedOf } from './deck';

/** Left half of a creature, outside to inside. 0 empty, 1 maybe, 2 always, 3 an eye. The right half mirrors it. */
const BODY = [
  [0, 1, 1, 0],
  [1, 0, 2, 2],
  [0, 2, 2, 2],
  [1, 2, 3, 2],
  [1, 2, 2, 2],
  [0, 2, 2, 1],
  [1, 1, 2, 2],
  [1, 2, 0, 1],
];
export interface Pixel { x: number; y: number; eye: boolean }

/** A small creature on an 8 by 8 grid, always the same for the same name. */
export function creature(name: string): Pixel[] {
  let bits = seedOf(`${name.trim()} the agent`);
  const next = () => { bits = (Math.imul(bits, 1103515245) + 12345) >>> 0; return (bits >>> 16) % 100; };
  return BODY.flatMap((row, y) => row.flatMap((v, x): Pixel[] => {
    const on = v >= 2 || (v === 1 && next() < 52);
    return on ? [{ x, y, eye: v === 3 }, { x: 7 - x, y, eye: v === 3 }] : [];
  }));
}

/** The hub's own mark: a low sun over water. */
const MARK = ['................', '................', '......oooo......', '....oooooooo....', '...oooooooooo...', '...oooooooooo...', '..oooooooooooo..', '..oooooooooooo..', '..oooooooooooo..', '~~~~~~~~~~~~~~~~', '...oooooooooo...', '~~~~........~~~~', '.....oooooo.....', '..~~~......~~~..', '......oooo......', '................'];
/** Runs of one colour, so the drawing stays small: x, y, width, and whether it is light. */
export const MARK_RUNS = MARK.flatMap((row, y) => [...row.matchAll(/o+|~+/g)].map((m) => ({ x: m.index, y, w: m[0].length, sun: m[0][0] === 'o' })));

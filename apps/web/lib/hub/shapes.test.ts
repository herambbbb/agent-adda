import { expect, it } from 'vitest';
import { TEMPLATES } from './templates';
import { choices, find, named } from './shapes';

it('knows what people mean', () => {
  const main = (t: string) => find(t).main.name;
  expect(find('wedding in Goa')).toMatchObject({ main: { name: 'rings' }, back: { name: 'tree-palm' }, setting: 'sea' });
  expect(main('learn tabla')).toBe('tabla');
  expect(main('fix my credit score')).toBe('speedometer');
  expect(main('papa ka knee operation')).not.toMatch(/house|confetti|heart$/);
  expect(main('sell my old Activa')).toBe('moped');
  expect(main('visa for Canada')).toBe('passport');
  expect(main('ghar ka interior')).toBe('armchair');
  expect(main('stop smoking')).toBe('plant');
  expect(main('PF withdrawal')).toBe('piggy-bank');
  expect(main('adopt a dog')).toBe('paw-print');
});
it('always has a picture, and always the same one', () => {
  for (const t of ['asdf', '🎉', '', 'constructor __proto__', 'x'.repeat(200), 'शादी', 'a '.repeat(500)]) { const f = find(t); expect(f.main.body).toMatch(/^M/); expect(find(t)).toEqual(f); }
  expect(find('asdf').sure).toBe(false);
  expect(find('trip', 1).main.name).not.toBe(find('trip').main.name);
});
it('gives each template its own picture', () => { const all = TEMPLATES.filter((t) => t.id !== 'blank').map((t) => find(t.name).main.name); expect(new Set(all).size).toBe(all.length); });
it('only names shapes it has', () => { expect(named('constructor')).toBeNull(); expect(named('../x')).toBeNull(); expect(named('dog')?.name).toBe('dog'); expect(choices('dog', 5)).toContain('dog'); });
it('names only shapes that exist in its word list', async () => {
  const { MEANS } = await import('./shapes');
  expect(MEANS.flatMap(([, shapes]) => shapes.filter((n) => !named(n)))).toEqual([]);
});

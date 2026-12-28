import { describe, expect, it } from 'vitest';
import { readPlace, writePlace, type Place } from './route';

describe('addresses', () => {
  it('come back the same', () => {
    const places: Place[] = [{ page: 'home', space: 'a' }, { page: 'inbox', space: 'a' }, { page: 'items', space: 'a', pick: { type: 'item', id: 'b' } }, { page: 'approvals', space: 'a', pick: { type: 'agent', id: 'c' } }, { page: 'agents', space: 'a', pick: { type: 'agent', id: 'c', part: 'wake' } }, { page: 'more' }, { page: 'settings', space: 'a', part: 'look' }];
    for (const p of places) expect(readPlace(`#${writePlace(p)}`)).toEqual(p);
  });
  it('from the earlier layout still work', () => {
    expect(readPlace('#s/a')).toEqual({ space: 'a', page: 'home' });
    expect(readPlace('#s/a/items/b')).toEqual({ space: 'a', page: 'items', pick: { type: 'item', id: 'b' } });
    expect(readPlace('#agents/c')).toEqual({ space: undefined, page: 'agents', pick: { type: 'agent', id: 'c' } });
    expect(readPlace('#today').page).toBe('home');
    expect(readPlace('').page).toBe('home');
  });
});

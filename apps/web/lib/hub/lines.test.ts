import { describe, expect, it } from 'vitest';
import { joined, numbered, plain } from './lines';
import { TEMPLATES } from './templates';

describe('numbered lines', () => {
  it('split and join without changing a word', () => {
    const text = '1. One\n2. Two\n3. Three';
    expect(numbered(text)).toEqual(['One', 'Two', 'Three']);
    expect(joined(numbered(text)!)).toBe(text);
    for (const t of TEMPLATES) expect(joined(numbered(t.rules)!)).toBe(t.rules);
  });
  it('keep a line without a number with the one above', () => expect(numbered('1. One\nmore\n2. Two')).toEqual(['One\nmore', 'Two']));
  it('leave other text alone', () => { expect(numbered('Be kind.\n1. One')).toBeNull(); expect(numbered('')).toBeNull(); });
});
describe('a rule in plain words', () => {
  it('has no tool names in any template', () => { for (const t of TEMPLATES) for (const l of numbered(t.rules)!) expect(plain(l)).not.toMatch(/_/); });
  it('leaves links and normal words alone', () => expect(plain('See https://a.co/x for the well-known list.')).toBe('See https://a.co/x for the well-known list.'));
});

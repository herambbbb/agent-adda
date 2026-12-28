import { describe, expect, it } from 'vitest';
import { PLACES, TONES } from '@/components/hub/tones';
import { changedPrefs, linkIn, lookIn, nameOfLink, PLACE_IDS, readPrefs, TONE_COUNT } from './prefs';

const jobs = { template: 'jobs' }, trip = { template: 'trip' };
describe('space preferences', () => {
  it('match the pictures that exist', () => { expect(PLACE_IDS).toEqual([...PLACES]); expect(TONE_COUNT).toBe(TONES.length); });
  it('have a default for everything', () => {
    expect(readPrefs(jobs)).toMatchObject({ tone: null, yes: 'Approve', no: 'Skip', remind: 7, min_fit: 0 });
    expect(readPrefs(trip)).toMatchObject({ yes: 'Approve', remind: 0, asks: [] });
  });
  it('ignore bad values however they got there', () => {
    expect(readPrefs({ ...trip, prefs: { tone: 99, place: 'mars', remind: 5, asks: 'hi', facts: [1, ' Price '], yes: 4 } })).toMatchObject({ tone: null, place: null, remind: 0, asks: [], facts: ['Price'], yes: 'Approve' });
    expect(readPrefs({ ...trip, prefs: 'x' }).yes).toBe('Approve');
  });
  it('change one thing and keep the rest', () => {
    const prefs = changedPrefs({ ...trip, prefs: { tone: 3, yes: 'Book' } }, { place: 'sea', junk: true });
    expect(prefs).toEqual({ tone: 3, yes: 'Book', place: 'sea' });
    expect(changedPrefs({ ...trip, prefs }, { tone: null, yes: '' })).toEqual({ place: 'sea' });
    expect(changedPrefs(jobs, { remind: 0 })).toEqual({ remind: 0 });
    expect(() => changedPrefs(jobs, [])).toThrow();
  });
  it('colour a picture without moving its scene', () => {
    const p = { ...readPrefs(trip), tone: 4 };
    for (const s of [0, 10, 11, 4294967295, 123456]) { const l = lookIn(p, s); expect(l.seed % TONE_COUNT).toBe(4); expect(Math.abs(l.seed - s)).toBeLessThan(TONE_COUNT); }
  });
});
describe('links', () => {
  it('get a readable name', () => {
    expect(nameOfLink('https://www.example.com/jobs/senior-engineer-1234567')).toBe('Senior engineer');
    expect(nameOfLink('https://www.example.com/p/8839201')).toBe('example.com');
    expect(nameOfLink('https://example.com/%E0%A4%A')).toBeTruthy();
  });
  it('are only links when nothing else was typed', () => {
    expect(linkIn(' https://a.co/x ')).toBe('https://a.co/x');
    expect(linkIn('example.com/room')).toBe('https://example.com/room');
    expect(linkIn('see https://a.co')).toBeNull();
    expect(linkIn('Fix the tap.')).toBeNull();
  });
});

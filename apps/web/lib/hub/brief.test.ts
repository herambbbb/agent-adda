import { describe, expect, it } from 'vitest';
import { awaySince, briefLines, dayOf } from './brief';

const none = { ran: [], blocked: [], waiting: 0, one: 'job', many: 'jobs', found: 0, done: 0, best: null };
const at = (s: string) => new Date(s).getTime();

describe('the summary of what happened', () => {
  it('is left out when nothing did', () => expect(briefLines({ ...none, waiting: 3, blocked: ['Muse'] })).toBeNull());
  it('never has more than three lines', () => {
    expect(briefLines({ ...none, ran: ['Muse', 'Claude'], found: 5, done: 1, best: { title: 'SDET', company: 'Acme', score: 4.5 }, waiting: 2 })).toEqual([
      'Muse and Claude found 5 jobs and finished 1.', 'Best new one: SDET at Acme, fit 4.5 out of 5.', '2 things need your answer.']);
    expect(briefLines({ ...none, ran: ['A', 'B', 'C'], done: 1, blocked: ['B'] })).toEqual(['A, B and C finished 1 job.', 'B is blocked and needs an answer.']);
    expect(briefLines({ ...none, ran: ['A'] })).toEqual(['A ran and found nothing new.', 'Nothing needs your answer.']);
  });
});

describe('the time away', () => {
  it('starts at the last visit, but no more than a week ago', () => {
    const now = at('2026-12-22T08:00:00');
    expect(awaySince(at('2026-12-21T23:10:00'), now)).toBe(at('2026-12-21T23:10:00'));
    expect(awaySince(null, now)).toBe(at('2026-12-21T18:00:00'));
    expect(awaySince(at('2026-11-01T08:00:00'), now)).toBe(at('2026-12-15T08:00:00'));
  });
  it('counts a late night as the same day', () => {
    expect(dayOf(at('2026-12-22T01:00:00'))).toBe(dayOf(at('2026-12-21T20:00:00')));
    expect(dayOf(at('2026-12-22T06:00:00'))).not.toBe(dayOf(at('2026-12-22T01:00:00')));
  });
});

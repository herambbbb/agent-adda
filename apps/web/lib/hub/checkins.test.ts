import { expect, it } from 'vitest';
import { askFor, EVERY, stepOf } from './checkins';

const MIN = 60_000, t0 = Date.parse('2026-01-05T10:00:00Z'), iso = (m: number) => new Date(t0 + m * MIN).toISOString();
const asked = { since: t0, every: 60 }, seen = { ...asked, first: t0 + 2 * MIN };

it('waits, then calls one check-in a connection and not a schedule', () => {
  expect(stepOf(asked, null, t0 + MIN)).toBe('wait'); expect(stepOf(asked, iso(-30), t0 + MIN)).toBe('wait');
  expect(stepOf(seen, iso(2), t0 + 3 * MIN)).toBe('once'); expect(stepOf(seen, iso(9), t0 + 10 * MIN)).toBe('once');
});
it('says steady only after a second one about on time, and late when it stops', () => {
  expect(stepOf(seen, iso(61), t0 + 62 * MIN)).toBe('steady'); expect(stepOf(seen, iso(2), t0 + 130 * MIN)).toBe('late');
  expect(stepOf(asked, null, t0 + 130 * MIN)).toBe('late'); expect(stepOf(seen, iso(61), t0 + 300 * MIN)).toBe('late');
});
it('writes a message for every choice, and asks for a webhook only when wanted', () => {
  for (const every of Object.keys(EVERY).map(Number)) expect(askFor(every, 'hub.example')).not.toContain('undefined');
  expect(askFor(60, 'hub.example')).not.toContain('webhook'); expect(askFor(60, 'hub.example', true)).toContain('webhook');
});

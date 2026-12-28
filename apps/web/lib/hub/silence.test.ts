import { describe, expect, it } from 'vitest';
import type { AgentFacts } from './agent-state';
import { silenceOf } from './silence';

const now = Date.parse('2026-01-10T12:00:00Z'), H = 3_600_000;
const ago = (h: number) => new Date(now - h * H).toISOString();
const agent = (over: Partial<AgentFacts>): AgentFacts => ({ paused: false, connection: 'key', last_check_in: ago(30), last_check_out: ago(29.9), next_run_at: null, ...over });

describe('silenceOf', () => {
  it('trusts the run an agent announced, with an hour of slack', () => {
    expect(silenceOf(agent({ next_run_at: ago(0.5) }), [], now)).toBeNull();
    expect(silenceOf(agent({ next_run_at: ago(-5) }), [ago(30), ago(31), ago(32), ago(33)], now)).toBeNull();
    expect(silenceOf(agent({ next_run_at: ago(26) }), [], now)).toEqual({ why: 'late', at: now - 26 * H, days: 1 });
  });
  it('never judges an agent whose rhythm is unknown', () => {
    expect(silenceOf(agent({}), [ago(30), ago(31), ago(32)], now)).toBeNull();
    expect(silenceOf(agent({ last_check_in: null }), [], now)).toBeNull();
  });
  it('judges by its own rhythm', () => {
    expect(silenceOf(agent({}), [ago(30), ago(31), ago(32), ago(33)], now)?.why).toBe('late');
    // Once a day, with a weekend off, is not late after 30 hours.
    expect(silenceOf(agent({}), [ago(30), ago(54), ago(126), ago(150)], now)).toBeNull();
  });
  it('counts one run that reported in several spaces once', () => {
    expect(silenceOf(agent({}), [ago(30), ago(30), ago(30), ago(30), ago(31)], now)).toBeNull();
  });
  it('notices a run that never ended, but not one still going', () => {
    expect(silenceOf(agent({ last_check_in: ago(5) }), [], now)?.why).toBe('unfinished');
    expect(silenceOf(agent({ last_check_in: ago(1) }), [], now)).toBeNull();
  });
  it('leaves paused and disconnected agents alone', () => {
    expect(silenceOf(agent({ paused: true, next_run_at: ago(26) }), [], now)).toBeNull();
    expect(silenceOf(agent({ connection: 'none', next_run_at: ago(26) }), [], now)).toBeNull();
  });
});

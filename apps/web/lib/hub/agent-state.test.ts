import { describe, expect, it } from 'vitest';
import { agentState, type AgentFacts } from './agent-state';

const now = Date.parse('2026-01-02T12:00:00Z');
const agent = (over: Partial<AgentFacts>): AgentFacts => ({ paused: false, connection: 'key', last_check_in: null, last_check_out: null, next_run_at: null, ...over });
const load = { holding: [], asking: 0, last_good_run: null };

describe('agentState', () => {
  it('does not call yesterday\'s agent active', () => {
    expect(agentState(agent({ last_check_in: '2026-01-01T12:00:00Z', last_check_out: '2026-01-01T12:10:00Z' }), load, false, now).tone).toBe('idle');
  });
  it('says what it is working on during a run', () => {
    const a = agent({ last_check_in: '2026-01-02T11:50:00Z', last_check_out: '2026-01-01T12:10:00Z' });
    expect(agentState(a, { ...load, holding: [{ id: '1', title: 'SDET', space_id: 's' }] }, false, now)).toEqual({ text: 'Working on SDET', tone: 'active' });
  });
  it('notices a run that never ended', () => {
    expect(agentState(agent({ last_check_in: '2026-01-02T08:00:00Z' }), load, false, now).text).toContain('did not finish');
  });
  it('puts being paused or disconnected first', () => {
    expect(agentState(agent({ paused: true, connection: 'none' }), load, true, now).text).toBe('Paused by you');
    expect(agentState(agent({ connection: 'none', last_check_in: '2026-01-02T11:59:00Z' }), load, false, now).tone).toBe('problem');
  });
});

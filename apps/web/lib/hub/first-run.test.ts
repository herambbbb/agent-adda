import { describe, expect, it } from 'vitest';
import { stepsLeft, type SetupFacts } from './first-run';

const facts = (over: Partial<SetupFacts>): SetupFacts => ({ seen: [], spaces: 0, running: 0, profile: false, ...over });

describe('stepsLeft', () => {
  it('starts a new hub with every step, in order', () => {
    expect(stepsLeft(facts({}))).toEqual(['space', 'agent', 'profile', 'practice']);
  });
  it('finishes a step when the real thing exists or it was skipped', () => {
    expect(stepsLeft(facts({ spaces: 1, seen: ['setup-agent'] }))).toEqual(['profile', 'practice']);
  });
  it('never returns once setup is over', () => {
    expect(stepsLeft(facts({ seen: ['setup'] }))).toEqual([]);
  });
});

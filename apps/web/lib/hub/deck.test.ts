import { describe, expect, it } from 'vitest';
import { saysApplied, seedOf, shortPay, shortTitle } from './deck';

describe('posters', () => {
  it('drops codes from titles, but never the whole title', () => {
    expect(shortTitle('Software Engineer JR-02733400')).toBe('Software Engineer');
    expect(shortTitle('[IN] Prompt Engineer')).toBe('Prompt Engineer');
    expect(shortTitle('Software Engineer I/II')).toBe('Software Engineer I/II');
    expect(shortTitle('JR-02733400')).toBe('JR-02733400');
  });
  it('finds the figure in a long note about pay, and marks estimates', () => {
    expect(shortPay('not shown - Acme posts no band; Levels.fyi averages ~29.9 LPA total')).toBe('About 29.9 LPA');
    expect(shortPay('INR 17-32 LPA (employer range)')).toBe('17–32 LPA');
    expect(shortPay('est 18.6 LPA')).toBe('About 18.6 LPA');
    expect(shortPay('not shown')).toBeNull();
    expect(shortPay('€90 a night')).toBe('€90 a night');
    expect(shortPay(null)).toBeNull();
  });
  it('knows a sent application from one that was not', () => {
    expect(saysApplied('APPLIED CONFIRMED 23 Dec via Lever, Application submitted, do not duplicate.')).toBe(true);
    expect(saysApplied('Applied confirmed in Workday, Application Received.')).toBe(true);
    expect(saysApplied('Role closed, not submitted.')).toBe(false);
    expect(saysApplied('Application has not been submitted; the form needs a login.')).toBe(false);
    expect(saysApplied('Strong match for backend work.')).toBe(false);
    expect(saysApplied(null)).toBe(false);
  });
  it('gives the same seed for the same name', () => { expect(seedOf('Acme ')).toBe(seedOf('acme')); });
});

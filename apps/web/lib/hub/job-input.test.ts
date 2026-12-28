import { describe, expect, it } from 'vitest';
import { redact, containsSecret, jobKey, normalizeJobUrl } from './job-input';

describe('normalizeJobUrl', () => {
  it('gives one address for the same posting reached different ways', () => {
    const plain = normalizeJobUrl('https://Boards.example.com/acme/jobs/123');
    expect(normalizeJobUrl('http://boards.example.com/acme/jobs/123/?utm_source=x&gh_src=abc#apply')).toBe(plain);
  });
  it('keeps parameters that identify the job', () => {
    expect(normalizeJobUrl('https://acme.example/careers?gh_jid=1')).not.toBe(normalizeJobUrl('https://acme.example/careers?gh_jid=2'));
  });
  it('keeps the part after # when it chooses the job, and drops it when it does not', () => {
    expect(normalizeJobUrl('https://acme.example/careers#/jobs/12')).not.toBe(normalizeJobUrl('https://acme.example/careers#/jobs/13'));
    expect(normalizeJobUrl('https://acme.example/careers#job=12')).not.toBe(normalizeJobUrl('https://acme.example/careers#job=13'));
    expect(normalizeJobUrl('https://acme.example/jobs/1#overview')).toBe(normalizeJobUrl('https://acme.example/jobs/1'));
  });
  it('knows the different addresses of common job sites', () => {
    const same = (...urls: string[]) => expect(new Set(urls.map(normalizeJobUrl)).size).toBe(1);
    same('https://boards.greenhouse.io/Acme/jobs/123', 'https://job-boards.greenhouse.io/acme/jobs/123?gh_src=x', 'https://boards.greenhouse.io/embed/job_app?for=acme&token=123');
    same('https://jobs.lever.co/acme/0a1b2c3d-0000-4000-8000-000000000000', 'https://jobs.lever.co/acme/0a1b2c3d-0000-4000-8000-000000000000/apply');
    same('https://www.linkedin.com/jobs/view/sdet-at-acme-4012', 'https://in.linkedin.com/jobs/view/4012/', 'https://www.linkedin.com/jobs/search/?currentJobId=4012');
    same('https://acme.wd1.myworkdayjobs.com/en-US/careers/job/Pune/SDET_R1', 'https://acme.wd1.myworkdayjobs.com/careers/job/Pune/SDET_R1/apply');
  });
  it('refuses anything that is not a plain web link', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'acme.example/job', 'https://user:pw@acme.example/']) {
      expect(normalizeJobUrl(bad)).toBeNull();
    }
  });
});

describe('jobKey', () => {
  it('ignores how the company and id are written', () => {
    expect(jobKey('Pay Pal', 'R 0139513', 'https://a.test/')).toBe(jobKey('paypal', 'r0139513', 'https://b.test/'));
  });
  it('falls back to the address without an id', () => {
    expect(jobKey('Acme', undefined, 'https://a.test/1')).toBe('url:https://a.test/1');
  });
});

describe('containsSecret', () => {
  it('spots keys anywhere in the input and leaves normal text alone', () => {
    expect(containsSecret({ note: `use acx_${'a1'.repeat(32)}` })).toBe(true);
    expect(containsSecret({ note: 'Found 3 SDET roles, req sk-1234' })).toBe(false);
  });
  it('spots passwords and private keys, and hides only them', () => {
    for (const bad of ['password: hunter22x', 'postgres://me:pw12@db.test/x', '-----BEGIN PRIVATE KEY-----\nabc', 'OTP is 493021']) expect(containsSecret(bad)).toBe(true);
    for (const fine of ['Reset the password flow in Selenium', 'https://acme.wd1.myworkdayjobs.com/en-US/careers/job/Pune/SDET_R1', 'Pay 1200000 to 1800000']) expect(containsSecret(fine)).toBe(false);
    expect(redact({ a: 'ok', b: ['password: hunter22x'] })).toEqual({ a: 'ok', b: ['[hidden: looked like a key or password]'] });
  });
});

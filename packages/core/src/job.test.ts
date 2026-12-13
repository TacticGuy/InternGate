import { expect, test } from 'vitest';
import { jobDetails, keepProven, rawJob, type JobDetails } from './job.ts';

const raw = {
  externalId: '42',
  title: 'Backend Intern',
  locations: ['Pune'],
  countryCode: null,
  commitment: null,
  workMode: null,
  applyUrl: 'https://example.com/jobs/42',
  description: 'Build APIs.',
  postedAt: null,
};

const details: JobDetails = {
  summary: 'Build APIs.',
  duties: [],
  skills: ['Node.js'],
  pay: { value: { currency: 'INR', min: 30000, max: null, period: 'month' }, quote: '₹30,000 per month' },
  experienceYears: null,
  graduationYears: { value: [2027], quote: '2027 batch only' },
  degrees: null,
  minCgpa: null,
  deadline: null,
};

test('accepts a web apply link and rejects any other kind', () => {
  expect(rawJob.safeParse(raw).success).toBe(true);
  for (const applyUrl of ['javascript:alert(1)', 'data:text/html,x', '/jobs/42']) {
    expect(rawJob.safeParse({ ...raw, applyUrl }).success).toBe(false);
  }
});

test('rejects a pay range that runs backwards', () => {
  const pay = { value: { currency: 'INR', min: 500, max: 100, period: 'month' }, quote: 'x' };
  expect(jobDetails.safeParse({ ...details, pay }).success).toBe(false);
});

test('keeps a value whose quote is in the posting and drops one that is not', () => {
  const result = keepProven(details, 'Stipend:  ₹30,000\n per Month. Open to all students.');
  expect(result.pay).toEqual(details.pay);
  expect(result.graduationYears).toBeNull();
  expect(result.skills).toEqual([]);
  expect(keepProven(details, 'You know node.js well.').skills).toEqual(['Node.js']);
});

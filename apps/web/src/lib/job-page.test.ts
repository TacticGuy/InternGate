import type { SiteListing } from '@interngate/core';
import { expect, test } from 'vitest';
import { pay } from './format.ts';
import { jobPosting } from './job-posting.ts';

const job: SiteListing = {
  slug: 'acme-intern-abcdef12',
  company: 'Acme',
  title: 'Intern',
  type: 'internship',
  minYears: null,
  cities: ['Pune'],
  place: 'Pune',
  remote: false,
  postedAt: '2026-12-01T00:00:00Z',
  url: 'https://example.com/1',
  source: 'lever',
  details: {
    summary: 'Builds </script><script>alert(1)</script>',
    duties: [],
    skills: [],
    pay: { value: { currency: 'INR', min: 600000, max: 800000, period: 'year' }, quote: '6-8 LPA' },
    experienceYears: null,
    graduationYears: null,
    degrees: null,
    minCgpa: null,
    deadline: null,
  },
};

test.each([
  [{ currency: 'INR', min: 600000, max: 800000, period: 'year' }, '₹6,00,000 to ₹8,00,000 a year'],
  [{ currency: 'INR', min: 15000, max: null, period: 'month' }, '₹15,000 a month'],
  [{ currency: 'INR', min: 0, max: 350000, period: 'year' }, 'Up to ₹3,50,000 a year'],
  [{ currency: 'INR', min: 0, max: 0, period: 'month' }, 'Unpaid'],
] as const)('writes pay as %s', (value, text) => {
  expect(pay(value)).toBe(text);
});

test('the search record cannot end its own script element', () => {
  const text = jobPosting(job)!;
  expect(text).not.toContain('<');
  expect(JSON.parse(text)).toMatchObject({
    '@type': 'JobPosting',
    employmentType: 'INTERN',
    baseSalary: { value: { minValue: 600000, maxValue: 800000, unitText: 'YEAR' } },
  });
});

test('there is no search record when a required field is unknown', () => {
  expect(jobPosting({ ...job, details: null })).toBeNull();
  expect(jobPosting({ ...job, postedAt: null })).toBeNull();
  expect(jobPosting({ ...job, cities: [] })).toBeNull();
});

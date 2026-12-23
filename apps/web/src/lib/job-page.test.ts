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

test('ages are short and badges are stable', async () => {
  const { age, initials, tone } = await import('./format.ts');
  const now = Date.parse('2026-12-23T12:00:00Z');
  expect(age('2026-12-23T11:30:00Z', now)).toBe('Just now');
  expect(age('2026-12-23T07:00:00Z', now)).toBe('5h');
  expect(age('2026-12-20T12:00:00Z', now)).toBe('3d');
  expect(age('2026-12-02T12:00:00Z', now)).toBe('3w');
  expect(age('2026-08-23T12:00:00Z', now)).toBe('4mo');
  expect(initials('GE Vernova')).toBe('GV');
  expect(initials('Arm')).toBe('AR');
  expect(initials('A2MAC1')).toBe('A2');
  expect(tone('Synopsys')).toBe(tone('Synopsys'));
  expect(tone('Synopsys')).toBeLessThan(6);
});

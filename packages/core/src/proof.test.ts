import { expect, test } from 'vitest';
import type { JobDetails } from './job.ts';
import { keepProven } from './proof.ts';

const empty: JobDetails = {
  summary: 'x', duties: [], skills: [], pay: null, experienceYears: null,
  graduationYears: null, degrees: null, minCgpa: null, deadline: null,
};
/** The field after checking, when the quote is the whole posting. */
const kept = <K extends keyof JobDetails>(field: K, value: unknown, quote: string) =>
  (keepProven({ ...empty, [field]: { value, quote } }, quote)[field] as { value: unknown } | null)?.value ?? null;

const inr = (min: number, max: number | null, period = 'year') => ({ currency: 'INR', min, max, period });

test('drops a value whose quote is not in the posting, and skills it does not name', () => {
  const pay = { value: inr(30000, null, 'month'), quote: '₹30,000 per month' } as JobDetails['pay'];
  const details = { ...empty, pay, skills: ['Node.js', 'Rust'] };
  expect(keepProven(details, 'Stipend:  ₹30,000\n per Month. Use node.js.')).toMatchObject({ pay, skills: ['Node.js'] });
  expect(keepProven(details, 'Good stipend.')).toMatchObject({ pay: null, skills: [] });
});

// The quotes below are in real postings. A model attached them to values it had made up.
test.each([
  ['pay', inr(1200000, 1800000), '1-3 years of professional programming experience with strong proficiency in Java'],
  ['pay', { ...inr(0, 0), currency: 'USD' }, 'A BE/BTech/MCA degree holder with a minimum of 1-2 years of experience'],
  ['graduationYears', [2024, 2025], 'Degree in Computer Science or a related technical field'],
  ['minCgpa', 8, 'Excellent academic performance'],
  ['deadline', '2025-03-31', 'This a full time, unlimited position in our Bangalore office.'],
  ['degrees', ['B.Tech', 'MCA'], 'Degree in Computer Science or a related technical field'],
] as const)('drops an invented %s', (field, value, quote) => {
  expect(kept(field, value, quote)).toBeNull();
});

test.each([
  ['pay', inr(600000, 800000), 'CTC: 6-8 LPA'],
  ['pay', inr(350000, null), '3.5 lakhs per annum'],
  ['pay', inr(15000, 20000, 'month'), 'Stipend 15k-20k'],
  ['pay', inr(15000, null, 'month'), 'Stipend: Rs. 15,000/month'],
  ['pay', inr(0, 350000), 'CTC - Upto 3.5 LPA'],
  ['pay', inr(23000, 25000, 'month'), '23k-25k per month'],
  ['pay', inr(0, 0, 'total'), 'This is an unpaid internship'],
  ['experienceYears', { min: 1, max: 3 }, '1-3 years of professional programming experience'],
  ['experienceYears', { min: 0, max: null }, 'Freshers can apply'],
  ['experienceYears', { min: 0.5, max: 2 }, '6 months to 2 years of experience'],
  ['graduationYears', [2025, 2026, 2027], '2025 to 2027 batches'],
  ['graduationYears', [2026, 2027], 'Batch of 2026/27'],
  ['minCgpa', 7.5, 'Minimum C.G.P.A. of 7.5'],
  ['deadline', '2026-12-31', 'Apply by 31st December 2026'],
  ['degrees', ['B.E. Computer Science', 'B.Tech'], 'BE/B.Tech in Computer Science'],
] as const)('keeps a proven %s of %j', (field, value, quote) => {
  expect(kept(field, value, quote)).toEqual(value);
});

test('accepts a full stop the model added, and reads "up to" as a limit', () => {
  const cgpa = { ...empty, minCgpa: { value: 8, quote: 'CGPA 8 and above.' } };
  expect(keepProven(cgpa, 'CGPA 8 and above * 2027 graduates').minCgpa).toEqual({ value: 8, quote: 'CGPA 8 and above' });
  expect(kept('pay', inr(350000, 350000), 'CTC - Upto 3.5 LPA')).toEqual(inr(0, 350000));
  expect(kept('pay', inr(350000, null, 'total'), 'CTC 3.5 LPA')).toEqual(inr(350000, null));
  expect(kept('pay', inr(0, 0), 'Upto 3.5 LPA')).toBeNull();
});

test('drops a wrong amount, currency or scale, and keeps only the degrees that are named', () => {
  expect(kept('pay', inr(60000, 80000), 'CTC: 6-8 LPA')).toBeNull();
  expect(kept('pay', inr(100000, null), 'Salary: $100,000')).toBeNull();
  expect(kept('minCgpa', 3.5, 'GPA of 3.5 out of 4')).toBeNull();
  expect(kept('degrees', ['MCA', 'M.Tech'], 'BCA or MCA')).toEqual(['MCA']);
});

test('turns a yearly amount the model worked out back into the monthly one stated', () => {
  expect(kept('pay', inr(72000, null), '₹6,000 per month')).toEqual(inr(6000, null, 'month'));
  expect(kept('pay', inr(180000, 240000), 'Stipend: 15k-20k per month')).toEqual(inr(15000, 20000, 'month'));
  expect(kept('pay', inr(100000, null), '₹6,000 per month')).toBeNull();
});

test('reads "B. Tech" as "B.Tech"', () => {
  expect(kept('degrees', ['B.E.', 'B.Tech', 'MCA'], "Bachelor's degree (B.E. or B. Tech.)")).toEqual(['B.E.', 'B.Tech']);
});

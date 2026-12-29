import type { RawJob } from '@interngate/core';
import { expect, test } from 'vitest';
import { judge, requiredYears } from './filter.ts';

const job = (over: Partial<RawJob>): RawJob => ({
  externalId: '1',
  title: 'Software Engineer',
  locations: ['Pune, India'],
  countryCode: null,
  commitment: null,
  workMode: null,
  applyUrl: 'https://example.com/1',
  description: '',
  postedAt: null,
  ...over,
});

test.each([
  ['2+ years of experience in testing', 2],
  ['1-3 years in security engineering', 1],
  ['At least two years building web apps', 2],
  ['3 to 6 yrs as a backend engineer', 3],
  ['8+ years of experience in C++, preferably in storage.', 8],
  ['Minimum of 2 years of software experience preferably in C++', 2],
  ['4 years of experience, or 2 years with a master’s degree', 2],
  ['Bachelor’s with 4+ years of experience or Master’s with 2+ years', 2],
  ['BS and 5+ years of experience, MS and 3+ years', 3],
  ['5+ years in ML systems, with 2+ years on inference', 5],
  ['3–6 years in data science, research, or applied AI; at least 2 years with LLMs', 3],
  ['5+ years of experience.\n2+ years of experience with Go.', 5],
  ['2+ years of experience\nPreferred qualifications\n * 6+ years of experience', 2],
  ['Nice to have\n * 6+ years of experience\nRequirements\n * 1+ years of experience', 1],
  ['Desired Experience\n * 1 - 3 years of relevant experience', 1],
  ['5+ years of ML experience with a track record of owning systems', 5],
  ['3-5 years of experience in NLP, working with our clients', 3],
  ['5+ years of experience preferred', null],
  ['Ideally 5+ years of experience', null],
  ['We have a 25+ year track record and 10 years of experience', null],
  ['Our base grew 20X over the last two years', null],
  ['For everyone above 11 years old', null],
  ['Work experience: 6 months to 2 years', 0],
  ['Graduates or candidates with up to 2 years of experience', 0],
  ['Typically, 5 or more years in product security', 5],
  ['Minimum of eight (8) years of engineering experience', 8],
  ['BE with 3 Years in Validating or testing substations', 3],
  ['A designer having experience of 3-5 years to join our team', 3],
  ['Required\n * Degree in engineering.\n   (Master’s degree is a plus.)\n * 5+ years of experience in design', 5],
  ['A company with 10 years in the business', null],
  ['No number here', null],
  [`MS preferred with 8+ years experience ${'and more text '.repeat(70)}`, 8],
])('requiredYears(%j) is %j', (text, years) => {
  expect(requiredYears(text)).toBe(years);
});

test.each([
  [{ locations: ['Hyderabad, Pakistan'] }, 'not-india'],
  [{ locations: ['Indianapolis, Indiana'] }, 'not-india'],
  [{ title: 'Technical Recruiter - Engineering' }, 'not-engineering'],
  [{ title: 'Product Manager, AI' }, 'not-engineering'],
  [{ title: 'Intern - Talent Acquisition' }, 'not-engineering'],
  [{ title: 'Electronics Supply Chain Management Intern' }, 'not-engineering'],
  [{ title: 'Senior Software Engineer' }, 'too-senior'],
  [{ title: 'Software Engineer III' }, 'too-senior'],
  [{ title: 'Consulting Engineer - HVDC Controls' }, 'too-senior'],
  [{ title: 'Software Engineer 3 - Platform' }, 'too-senior'],
  [{ description: '3+ years of experience' }, 'too-much-experience'],
  [{ title: 'Network Engineer (3+ years)' }, 'too-much-experience'],
  [{ commitment: 'Contract' }, 'not-fulltime'],
  [{ description: 'Experience level: Mid-Senior level\n\nBuild.' }, 'too-senior'],
] as [Partial<RawJob>, string][])('rejects %j as %s', (over, reason) => {
  expect(judge(job(over))).toEqual({ keep: false, reason });
});

test.each([
  [{ countryCode: 'IN', locations: ['somewhere'] }, 'fulltime', null],
  [{ title: 'Member of Technical Staff' }, 'fulltime', null],
  [{ title: 'Software Engineer, Financial Insights' }, 'fulltime', null],
  [{ title: 'Data  Scientist', description: '2 years of experience' }, 'fulltime', 2],
  [{ title: 'Software Engineer Intern' }, 'internship', null],
  [{ commitment: 'Internship' }, 'internship', null],
  [{ commitment: 'Full-time contract' }, 'fulltime', null],
  [{ title: 'Backend Intern', commitment: 'Temporary' }, 'internship', null],
  [{ description: 'Experience level: Mid-Senior level\n\n1+ years of experience' }, 'fulltime', 1],
  [{ title: 'Electronics Design Intern' }, 'internship', null],
  [{ title: 'V&V Intern' }, 'internship', null],
  [{ title: 'Intern-BMS' }, 'internship', null],
  [{ title: 'PHP - Intern' }, 'internship', null],
] as [Partial<RawJob>, string, number | null][])('keeps %j', (over, employmentType, minYears) => {
  expect(judge(job(over))).toEqual({ keep: true, employmentType, minYears });
});

test('hides postings more than a year old, but not undated ones', () => {
  const now = Date.parse('2026-12-13T00:00:00Z');
  expect(judge(job({ postedAt: '2025-12-12T00:00:00Z' }), now)).toEqual({ keep: false, reason: 'too-old' });
  expect(judge(job({ postedAt: '2025-12-14T00:00:00Z' }), now).keep).toBe(true);
  expect(judge(job({ postedAt: null }), now).keep).toBe(true);
});

const forEngineers = 'Pursuing a B.Tech or a degree in Mechanical Engineering.';
test.each([
  ['Intern', forEngineers],
  ['Apprentice', forEngineers],
  ['Intern, India R&D', 'Open to students of computer science.'],
  ['Interim Engineering Intern_2027_SW', ''],
  ['Apprentice - Electrical Engineering', ''],
  ['Intern - SQA', ''],
  ['Intern - IC Design', ''],
  ['Intern - Design Validation', ''],
])('lists "%s" as an internship', (title, description) => {
  expect(judge(job({ title, description }))).toMatchObject({ keep: true, employmentType: 'internship' });
});

test.each([
  ['Intern', 'You will plan events and write posts. Any degree.'],
  ['HR Intern', forEngineers],
  ['Graphic Design Intern', forEngineers],
  ['Management Trainee', forEngineers],
  ['Field Executive', forEngineers],
])('leaves out "%s" when it is not engineering work', (title, description) => {
  expect(judge(job({ title, description }))).toEqual({ keep: false, reason: 'not-engineering' });
});

test('counts a graduate trainee as full-time', () => {
  expect(judge(job({ title: 'Graduate Engineer Trainee' }))).toMatchObject({ employmentType: 'fulltime' });
});

test.each([
  ['IT Associate', '', true],
  ['Engineer - Payments', 'Experience: 1+ years\n5+ years: of building software', true],
  ['Software Engineer', 'Experience: 4+ years', false],
  ['Digital Marketing Intern', '', false],
  ['Lead Analyst', '', false],
])('a role from the job file, %s, is trusted to be technical but not to be junior', (title, description, keep) => {
  expect(judge(job({ title, description }), undefined, true).keep).toBe(keep);
});

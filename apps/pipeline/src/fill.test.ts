import type { RawJob } from '@interngate/core';
import { expect, test } from 'vitest';
import { fillGaps } from './fill.ts';
import type { BoardResult } from './site.ts';

const own = (over: Partial<RawJob> = {}): RawJob => ({
  externalId: '1', title: 'Software Engineer', locations: ['Pune, India'], countryCode: 'IN', commitment: null, workMode: null,
  applyUrl: 'https://jobs.acme.com/job/555001', description: '', postedAt: null, ...over,
});
const board = (jobs: RawJob[], over: Partial<BoardResult> = {}): BoardResult => ({ name: 'Acme', ats: 'lever', token: 'acme', jobs, unreadable: 0, complete: true, ...over });
const listed = (over: object = {}) => ({ id: 'x', title: 'Data Engineer', company: 'Acme India', location: 'Pune', region: 'IN', url: 'https://jobs.acme.com/job/555002', ...over });
const fill = (jobs: object[], boards = [board([own()])]) => fillGaps({ jobs }, 'feed.example', boards, '2026-12-29T00:00:00Z');
const titles = (...args: Parameters<typeof fill>) => fill(...args).flatMap((b) => b.jobs.map((j) => `${b.name}: ${j.title}`));

test("adds a role the employer's own board lacks, under the name we use", () => {
  expect(titles([listed()])).toEqual(['Acme: Data Engineer']);
  expect(fill([listed()])[0]).toMatchObject({ ats: 'feed', token: 'Acme India', filled: true });
});

test.each([
  ['the same job number', { url: 'https://acme.example.com/careers?job=555001', title: 'SWE' }],
  ['the same title and city', { title: 'Software Engineer', url: 'https://www.linkedin.com/jobs/view/99999/' }],
])('leaves out %s', (_, over) => {
  expect(titles([listed(over)])).toEqual([]);
});

test('the same title in another city is another role', () => {
  expect(titles([listed({ title: 'Software Engineer', location: 'Chennai' })])).toEqual(['Acme: Software Engineer']);
});

test('a posting that asks for more years is added back only when the file states fewer', () => {
  const senior = own({ description: 'Minimum 6 years of experience' });
  expect(titles([listed({ url: senior.applyUrl })], [board([senior])])).toEqual([]);
  expect(titles([listed({ url: senior.applyUrl, experience: '0–2 years' })], [board([senior])])).toEqual(['Acme: Data Engineer']);
});

test('adds one only our title rule turned down', () => {
  const vague = own({ title: 'IT Associate' });
  expect(titles([listed({ title: 'IT Associate', url: vague.applyUrl })], [board([vague])])).toEqual(['Acme: IT Associate']);
});

test('a new company is taken only when the postings are on its own careers site', () => {
  const from = (company: string, url: string) => titles([listed({ company, url })]);
  expect(from('Newco Private Limited', 'https://newco.wd5.myworkdayjobs.com/Careers/job/Pune/Engineer_R1')).toHaveLength(1);
  expect(from('Newco', 'https://www.linkedin.com/jobs/view/99999/')).toEqual([]);
  expect(from('Newco Staffing', 'https://jobs.newco.com/job/123456')).toEqual([]);
  expect(from('Archer', 'https://jobs.archer.com/job/123456')).toEqual([]);
});

test('does not repeat what was read from the file already', () => {
  const feed = board([own({ applyUrl: 'https://jobs.acme.com/job/555002', title: 'IT Associate' })], { ats: 'feed', token: 'Acme India' });
  expect(titles([listed({ title: 'IT Associate' })], [feed])).toEqual([]);
});

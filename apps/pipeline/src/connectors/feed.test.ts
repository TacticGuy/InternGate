import { expect, test } from 'vitest';
import { parseFeed, unlisted } from './feed.ts';

// Field names match the live file; the values are invented.
const listed = {
  id: 'ats:acme:QE05',
  title: 'QA Intern',
  slugTitle: 'Quality Engineer Intern',
  company: 'Acme',
  employmentType: 'intern',
  location: 'Bangalore',
  region: 'IN',
  experience: null,
  degreeText: 'B.Tech',
  requirements: { required: [['Python', 'Writes test scripts in Python']] },
  keySkills: ['python', 'git'],
  summary: 'Written by the other site.',
  postedAt: Date.parse('2026-12-01T00:00:00Z'),
  url: 'https://jobs.acme.com/?jobId=QE05',
};
const parse = (...jobs: unknown[]) => parseFeed({ jobs }, 'Acme', 'feed.example', Date.parse('2026-12-10T00:00:00Z'));

test("takes one employer's facts, and none of the other site's writing", () => {
  const { jobs } = parse(listed, { ...listed, company: 'Other' });
  expect(jobs).toEqual([
    {
      externalId: 'ats:acme:QE05',
      title: 'Quality Engineer Intern',
      locations: ['Bangalore'],
      countryCode: 'IN',
      commitment: null,
      workMode: null,
      applyUrl: 'https://jobs.acme.com/?jobId=QE05',
      description: 'Degree: B.Tech\nPython: Writes test scripts in Python\nSkills: python, git',
      postedAt: '2026-12-01T00:00:00.000Z',
    },
  ]);
});

const link = (over: object) => parse({ ...listed, ...over }).jobs.map((job) => job.applyUrl);

test.each([
  ['https://jobs.acme.com/?jobId=QE05&AdCode=feed', 'https://jobs.acme.com/?jobId=QE05'],
  ['https://jobs.acme.com/?jobId=QE05&ref=x&utm_source=x', 'https://jobs.acme.com/?jobId=QE05'],
  ['https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/Pune/Intern_R1/apply/autofillWithResume?source=feed', 'https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/Pune/Intern_R1'],
])("cleans the employer's link %s", (applyUrl, clean) => {
  expect(link({ applyUrl })).toEqual([clean]);
});

test("links to LinkedIn only when there is no link to the employer", () => {
  const board = 'https://www.linkedin.com/jobs/view/1/';
  expect(link({ applyUrl: 'https://tnl2.jometer.com/v2/job?jz=1', url: 'https://in.linkedin.com/jobs/view/qa-intern-at-acme-1?trk=x' })).toEqual([board]);
  expect(link({ applyUrl: 'https://acme.wd5.myworkdayjobs.com/Careers?q=R1', url: board })).toEqual([board]);
  expect(link({ applyUrl: board })).toEqual([listed.url]);
});

test('leaves out roles that are probably closed', () => {
  const url = 'https://www.linkedin.com/jobs/view/1/';
  const old = Date.parse('2026-11-20T00:00:00Z');
  expect(link({ url, postedAt: old })).toEqual([]);
  expect(link({ url, postedAt: old, checkedAt: Date.parse('2026-12-05T00:00:00Z') })).toEqual([url]);
  // The employer's own site can be asked instead (closed.ts).
  expect(link({ postedAt: old })).toEqual([listed.url]);
  expect(link({ status: 'possibly_closed' })).toEqual([]);
});

test('skips roles that lead to neither', () => {
  expect(link({ applyUrl: 'https://internshala.com/job/1', url: 'https://www.feed.example/apply' })).toEqual([]);
  expect(link({ applyUrl: 'https://forms.gle/x', url: 'https://www.linkedin.com/company/acme' })).toEqual([]);
});

test('reports companies that are not listed yet', () => {
  const jobs = ['Acme', 'acme two', 'Beta | Partner', 'Archer', 'New Co', 'New Co'].map((company) => ({ ...listed, company }));
  const employers = [
    { name: 'Acme', ats: 'lever', token: 'acme' },
    { name: 'Acme Two', ats: 'feed', token: 'Acme Two India' },
    { name: 'Beta', ats: 'feed', token: 'Beta \\| Partner' },
  ];
  expect(unlisted({ jobs }, employers)).toEqual(['New Co']);
  expect(parseFeed({ jobs }, 'Beta \\| Partner', 'feed.example').jobs).toHaveLength(1);
});

test('an employer with nothing listed has no roles, but an empty file is an error', () => {
  expect(parse({ ...listed, company: 'Other' })).toEqual({ jobs: [], unreadable: 0, complete: true });
  expect(() => parse()).toThrow();
});

test('takes every spelling of a name', () => {
  const data = { jobs: [listed, { ...listed, id: '2', company: 'Acme India' }] };
  expect(parseFeed(data, 'Acme|Acme India', 'feed.example').jobs).toHaveLength(2);
});

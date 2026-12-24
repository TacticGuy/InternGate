import { expect, test } from 'vitest';
import { parseFeed } from './feed.ts';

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
  requirements: { required: [['Python', 'Writes test scripts in Python']] },
  keySkills: ['python', 'git'],
  summary: 'Written by the other site.',
  postedAt: Date.parse('2026-12-01T00:00:00Z'),
  url: 'https://jobs.acme.com/?jobId=QE05',
};
const parse = (...jobs: unknown[]) => parseFeed({ jobs }, 'Acme', 'feed.example');

test("takes one employer's facts, and none of the other site's writing", () => {
  const { jobs } = parse(listed, { ...listed, company: 'Other' });
  expect(jobs).toEqual([
    {
      externalId: 'ats:acme:QE05',
      title: 'Quality Engineer Intern',
      locations: ['Bangalore'],
      countryCode: 'IN',
      commitment: 'Intern',
      workMode: null,
      applyUrl: 'https://jobs.acme.com/?jobId=QE05',
      description: 'Python: Writes test scripts in Python\nSkills: python, git',
      postedAt: '2026-12-01T00:00:00.000Z',
    },
  ]);
});

test("does not use a link that is not the employer's", () => {
  expect(parse(listed, { ...listed, url: 'https://www.feed.example/apply' })).toMatchObject({ unreadable: 1, complete: false });
});

test('fails when the employer is missing, so its last copy is kept', () => {
  expect(() => parse({ ...listed, company: 'Other' })).toThrow('lists nothing for Acme');
});

import type { JobDetails, RawJob } from '@interngate/core';
import { expect, test } from 'vitest';
import { detailsKey, readers } from './details.ts';
import { toSiteData, type BoardResult } from './site.ts';

const CHECKED = '2026-12-13T00:00:00.000Z';
const job = (over: Partial<RawJob> = {}): RawJob => ({
  externalId: '1',
  title: 'Software Engineer',
  locations: ['Pune, India'],
  countryCode: null,
  commitment: null,
  workMode: null,
  applyUrl: 'https://example.com/1',
  description: 'Build things.',
  postedAt: '2026-12-01T00:00:00Z',
  ...over,
});
const board = (...jobs: RawJob[]): BoardResult => ({ name: 'Acme', ats: 'lever', token: 'acme', jobs, unreadable: 0, complete: true });
const empty: JobDetails = {
  summary: 'Builds things.', duties: [], skills: [], pay: null, experienceYears: null,
  graduationYears: null, degrees: null, minCgpa: null, deadline: null,
};
const list = (jobs: RawJob[], details?: Partial<JobDetails>) =>
  toSiteData([board(...jobs)], CHECKED, details ? { [detailsKey(readers.local, jobs[0]!)]: { ...empty, ...details } } : {}).listings;

test('a role keeps its ID when its title changes, and differs from every other role', () => {
  const id = (over: Partial<RawJob>) => list([job(over)])[0]!.slug.split('-').at(-1);
  expect(list([job()])[0]!.slug).toMatch(/^acme-software-engineer-[0-9a-f]{8}$/);
  expect(id({ title: 'Backend Engineer' })).toBe(id({}));
  expect(id({ externalId: '2' })).not.toBe(id({}));
});

test('a role posted twice in one place is shown once, with the newest posting', () => {
  const listings = list([job(), job({ externalId: '2', applyUrl: 'https://example.com/2', postedAt: '2026-12-05T00:00:00Z' })]);
  expect(listings.map((l) => l.url)).toEqual(['https://example.com/2']);
});

test('details are attached once read, and fill in experience the filter missed', () => {
  expect(list([job()])[0]!.details).toBeNull();
  const [listing] = list([job()], { experienceYears: { value: { min: 1, max: 2 }, quote: 'x' } });
  expect(listing).toMatchObject({ minYears: 1, details: { summary: 'Builds things.' } });
});

test('a role is dropped when its details show 3 or more years, or a deadline that has passed', () => {
  expect(list([job()], { experienceYears: { value: { min: 3, max: null }, quote: 'x' } })).toEqual([]);
  expect(list([job()], { deadline: { value: '2026-12-12', quote: 'x' } })).toEqual([]);
  expect(list([job()], { deadline: { value: '2026-12-13', quote: 'x' } })).toHaveLength(1);
});

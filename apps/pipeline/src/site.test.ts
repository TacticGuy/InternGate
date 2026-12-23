import type { JobDetails, RawJob } from '@interngate/core';
import { expect, test } from 'vitest';
import { detailsKey, readers } from './details.ts';
import { keepLastGood, publishProblem, toSiteData, type BoardResult } from './site.ts';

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

test('a board that fails keeps its last good copy for three days, then is taken down', () => {
  const last: BoardResult = { ...board(job()), fetchedAt: '2026-12-10T00:00:00.000Z' };
  const failed: BoardResult = { ...board(), complete: false, error: 'HTTP 503' };
  const kept = keepLastGood([failed], [last], CHECKED, new Date('2026-12-12T23:00:00Z'));
  expect(kept[0]).toMatchObject({ jobs: last.jobs, complete: false, error: 'HTTP 503', fetchedAt: last.fetchedAt });
  expect(keepLastGood([failed], [last], CHECKED, new Date('2026-12-13T01:00:00Z'))[0]!.jobs).toEqual([]);
  // Copies saved before boards had a date use the date of the whole file.
  const undated = keepLastGood([failed], [board(job())], '2026-12-12T00:00:00.000Z', new Date('2026-12-13T00:00:00Z'));
  expect(undated[0]!.jobs).toHaveLength(1);
});

test('a board that loads, or never loaded before, is left as it is', () => {
  const fresh = { ...board(job({ externalId: '2' })), fetchedAt: CHECKED };
  const failed: BoardResult = { ...board(), token: 'other', complete: false, error: 'HTTP 503' };
  expect(keepLastGood([fresh, failed], [board(job())], CHECKED, new Date(CHECKED))).toEqual([fresh, failed]);
});

test('a site that lost too many roles at once is held back', () => {
  const site = (n: number) => ({ checkedAt: CHECKED, listings: Array.from({ length: n }, () => list([job()])[0]!) });
  expect(publishProblem(site(300), null)).toBeNull();
  expect(publishProblem(site(220), 300)).toBeNull();
  expect(publishProblem(site(200), 300)).toMatch(/drop from 300 roles to 200/);
  expect(publishProblem(site(0), null)).toMatch(/no roles/);
});

import { expect, test } from 'vitest';
import { parseKeka } from './keka.ts';

// Field names and formats match the live list; the text is invented.
const posting = (over: Record<string, unknown> = {}) => ({
  id: 151030,
  title: 'Software Engineer',
  description: '<div>Build services &amp; tests.</div>',
  jobLocations: [{ id: 1, name: 'HQ', city: 'Bengaluru', state: 'Karnataka', countryCode: 'IN', countryName: 'India' }],
  jobType: 2,
  experience: '0 - 1',
  publishedOn: '2026-12-24T07:09:17.62Z',
  ...over,
});

test('reads a posting, with its experience as part of the description', () => {
  const board = parseKeka('acme', [posting()]);
  expect(board).toMatchObject({ unreadable: 0, complete: true });
  expect(board.jobs[0]).toEqual({
    externalId: '151030',
    title: 'Software Engineer',
    locations: ['Bengaluru, Karnataka'],
    countryCode: 'IN',
    commitment: null,
    workMode: null,
    applyUrl: 'https://acme.keka.com/careers/jobdetails/151030',
    description: 'Experience: 0 - 1 years\n\nBuild services & tests.',
    postedAt: '2026-12-24T07:09:17.620Z',
  });
});

test('keeps the unit an employer wrote, and allows a posting without place or experience', () => {
  const board = parseKeka('acme', [posting({ experience: '6 to 8 Years' }), posting({ experience: '', jobLocations: [] })]);
  expect(board.jobs[0]!.description).toMatch(/^Experience: 6 to 8 Years\n/);
  expect(board.jobs[1]).toMatchObject({ locations: [], countryCode: null, description: 'Build services & tests.' });
});

test('is Indian when any of its places is', () => {
  const abroad = { city: 'Austin', state: 'Texas', countryCode: 'US' };
  const board = parseKeka('acme', [posting({ jobLocations: [abroad, { city: 'Pune', countryCode: 'IN' }] }), posting({ jobLocations: [abroad] })]);
  expect(board.jobs.map((job) => job.countryCode)).toEqual(['IN', 'US']);
});

test('counts a broken posting and keeps the rest', () => {
  expect(parseKeka('acme', [posting(), { id: 'x' }])).toMatchObject({ jobs: [{}], unreadable: 1, complete: false });
});

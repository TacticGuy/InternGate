import { expect, test } from 'vitest';
import { parseAshby } from './ashby.ts';
import { parseGreenhouse } from './greenhouse.ts';
import { parseLever } from './lever.ts';
import { parseWorkable } from './workable.ts';

// Field names and formats match live responses; the text is invented.
const greenhouseJob = {
  id: 8138044,
  title: 'Software Engineer Intern ',
  absolute_url: 'https://example.com/jobs?gh_jid=8138044',
  location: { name: 'Bengaluru, India; Pune, India' },
  first_published: '2026-09-18T13:27:51-04:00',
  content: '&lt;h3&gt;About&lt;/h3&gt;&lt;p&gt;Research &amp;amp; build.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;C++ &amp;lt;20&amp;gt;&lt;/li&gt;&lt;/ul&gt;',
};

const leverJob = {
  id: 'af4cc539-ea8b-4405-8067-2d7d729c9759',
  text: 'Backend Intern',
  hostedUrl: 'https://jobs.lever.co/acme/af4cc539',
  createdAt: 1787308401605,
  country: 'IN',
  workplaceType: 'on-site',
  categories: { commitment: 'Intern', location: 'tamil nadu', allLocations: ['tamil nadu'] },
  descriptionPlain: 'Join us.',
  additionalPlain: 'Apply soon.',
  lists: [{ text: 'You have', content: '<li>1+ years of experience</li>' }],
};

const ashbyJob = {
  id: '8fb1615c-34bf-47c4-a1d1-b7b2f836bbd3',
  title: 'Platform Intern',
  employmentType: 'Intern',
  location: 'HSR Layout',
  secondaryLocations: [{ location: 'Singapore', address: {} }],
  publishedAt: '2026-11-05T02:20:02.702+00:00',
  isListed: true,
  workplaceType: 'OnSite',
  address: { postalAddress: { addressLocality: 'Bengaluru', addressCountry: 'India' } },
  jobUrl: 'https://jobs.ashbyhq.com/acme/8fb1615c',
  descriptionPlain: 'ABOUT\n\nBuild the platform.',
};

test('ashby: keeps the stated country, type, mode and every location', () => {
  const { jobs, complete } = parseAshby({ jobs: [ashbyJob] });
  expect(complete).toBe(true);
  expect(jobs[0]).toMatchObject({
    countryCode: 'IN',
    commitment: 'Intern',
    workMode: 'onsite',
    locations: ['HSR Layout', 'Singapore'],
    applyUrl: 'https://jobs.ashbyhq.com/acme/8fb1615c',
    postedAt: '2026-11-05T02:20:02.702+00:00',
  });
});

test('ashby: leaves out unlisted jobs without calling them unreadable', () => {
  const board = parseAshby({ jobs: [{ ...ashbyJob, isListed: false }, ashbyJob] });
  expect(board).toMatchObject({ unreadable: 0, complete: true });
  expect(board.jobs).toHaveLength(1);
});

const workableJob = {
  shortcode: '81B46579FE',
  title: 'Machine Learning Intern',
  employment_type: 'Internship',
  telecommuting: false,
  url: 'https://apply.workable.com/j/81B46579FE',
  application_url: 'https://apply.workable.com/j/81B46579FE/apply',
  published_on: '2026-11-20',
  locations: [
    { country: 'India', countryCode: 'IN', city: 'Pune', region: 'Maharashtra', hidden: false },
    { country: 'France', countryCode: 'FR', city: 'Paris', region: '', hidden: true },
  ],
  description: '<p>Train models &amp; ship them.</p>',
};

test('workable: links the job page and leaves out hidden locations', () => {
  const { jobs } = parseWorkable({ name: 'Acme', jobs: [workableJob] });
  expect(jobs[0]).toMatchObject({
    externalId: '81B46579FE',
    locations: ['Pune, Maharashtra, India'],
    countryCode: 'IN',
    commitment: 'Internship',
    workMode: null,
    applyUrl: 'https://apply.workable.com/j/81B46579FE',
    description: 'Train models & ship them.',
    postedAt: '2026-11-20T00:00:00Z',
  });
});

test('workable: rows with the same ID become one job with every location', () => {
  const paris = { ...workableJob, locations: [{ country: 'France', countryCode: 'FR', city: 'Paris' }] };
  const { jobs } = parseWorkable({ jobs: [paris, workableJob, workableJob] });
  expect(jobs).toHaveLength(1);
  expect(jobs[0]).toMatchObject({ locations: ['Paris, France', 'Pune, Maharashtra, India'], countryCode: 'IN' });
});

test('greenhouse: splits locations and turns doubly escaped HTML into text', () => {
  const { jobs, unreadable } = parseGreenhouse({ jobs: [greenhouseJob] });
  expect(unreadable).toBe(0);
  expect(jobs[0]).toMatchObject({
    externalId: '8138044',
    title: 'Software Engineer Intern',
    locations: ['Bengaluru, India', 'Pune, India'],
    postedAt: '2026-09-18T13:27:51-04:00',
  });
  expect(jobs[0]!.description).toContain('Research & build.');
  expect(jobs[0]!.description).toContain('C++ <20>');
  expect(jobs[0]!.description).not.toMatch(/<\/?(p|li|h3)>|&lt;/);
});

test('lever: joins every section and keeps the stated country, label and mode', () => {
  const { jobs } = parseLever([leverJob]);
  expect(jobs[0]).toMatchObject({
    countryCode: 'IN',
    commitment: 'Intern',
    workMode: 'onsite',
    locations: ['tamil nadu'],
    postedAt: new Date(1787308401605).toISOString(),
  });
  expect(jobs[0]!.description).toMatch(/Join us\.[^]*You have[^]*1\+ years of experience[^]*Apply soon\./);
});

test('one broken posting is counted and the rest survive', () => {
  const board = parseGreenhouse({ jobs: [{ id: 1 }, greenhouseJob] });
  expect(board.unreadable).toBe(1);
  expect(board.jobs).toHaveLength(1);
});

test('an unexpected response is an error, not an empty board', () => {
  expect(() => parseGreenhouse({ error: 'x' })).toThrow();
  expect(() => parseLever({ ok: false })).toThrow();
  expect(() => parseAshby({ error: 'x' })).toThrow();
  expect(() => parseWorkable('Not Found')).toThrow();
});

import { expect, test } from 'vitest';
import { parseGreenhouse } from './greenhouse.ts';
import { parseLever } from './lever.ts';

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
});

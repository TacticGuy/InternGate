import { expect, test } from 'vitest';
import { readPhenomSite } from './phenom.ts';

// Field names and formats match the live search; the text is invented.
const TOKEN = 'careers.acme.com/global/en';
const NOW = Date.parse('2026-12-24T00:00:00Z');
const job = (n: number, title = 'Software Engineer') => ({ title, jobSeqNo: `ACME${n}`, location: 'Pune, India', multi_location: ['Pune, India'] });
const answer = (totalHits: number, jobs: unknown[]) => ({ refineSearch: { status: 200, totalHits, data: { jobs } } });
const page = `<script type="application/ld+json">${JSON.stringify({
  '@type': 'JobPosting',
  title: 'Software Engineer',
  description: '<p>Build services.</p>',
  datePosted: '2026-12-20',
  jobLocation: [{ address: { addressLocality: 'Pune', addressCountry: 'India' } }],
})}</script>`;

const read = (answers: unknown[], saved = {}) => {
  const queries: { from: number }[] = [];
  const pages: string[] = [];
  const board = readPhenomSite(
    TOKEN,
    (listing) => listing.title.includes('Engineer'),
    async (_url, query) => answers[queries.push(query as { from: number }) - 1],
    async (url) => (pages.push(url), page),
    saved,
    NOW,
  );
  return { queries, pages, board };
};

test('asks for Indian jobs and opens the pages of those that are wanted', async () => {
  const { queries, pages, board } = read([answer(2, [job(1), job(2, 'Accountant')])]);
  expect((await board).jobs).toMatchObject([
    { title: 'Software Engineer', locations: ['Pune, India'], countryCode: 'IN', applyUrl: 'https://careers.acme.com/global/en/job/ACME1' },
  ]);
  expect((await board).complete).toBe(true);
  expect(queries).toMatchObject([{ lang: 'en_global', country: 'global', selected_fields: { country: ['India'] }, from: 0 }]);
  expect(pages).toEqual(['https://careers.acme.com/global/en/job/ACME1']);
});

test('reads every page of the search, and says so when jobs are missing from it', async () => {
  const { queries, board } = read([answer(150, [job(1)]), answer(150, [job(2)])]);
  expect((await board).jobs).toHaveLength(2);
  expect(queries.map((query) => query.from)).toEqual([0, 100]);
  expect((await board).complete).toBe(false);
});

test('forgets saved pages of closed jobs', async () => {
  const saved = { 'https://careers.acme.com/global/en/job/OLD': { openedAt: '2026-12-23T00:00:00Z', posting: {} } };
  await read([answer(1, [job(1)])], saved).board;
  expect(Object.keys(saved)).toEqual(['https://careers.acme.com/global/en/job/ACME1']);
});

test('no Indian jobs at all is an error', async () => {
  await expect(read([answer(0, [])]).board).rejects.toThrow('lists no Indian jobs');
});

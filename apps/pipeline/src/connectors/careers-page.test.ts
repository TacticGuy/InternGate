import { expect, test } from 'vitest';
import { HttpError } from '../http.ts';
import { readCareersSite, type SavedPages } from './careers-page.ts';

// Field names and formats match live pages; the text is invented.
const SITE = 'https://careers.acme.com';
const SITEMAP = `${SITE}/sitemap.xml`;
const NOW = Date.parse('2026-12-13T00:00:00Z');
const PUNE = `${SITE}/job/pune/firmware-engineer/33099/1`;

const posting = {
  '@context': 'http://schema.org',
  '@type': 'JobPosting',
  title: 'Firmware Engineer &amp; Tester',
  description: '<p>Write firmware.</p><ul><li>0-1 years of experience</li></ul>',
  datePosted: '2026-12-11T14:47:32.778784+00:00',
  validThrough: '2126-12-11T10:12:23+00:00',
  employmentType: ['FULL_TIME'],
  jobLocation: [{ address: { addressLocality: 'Pune', addressRegion: '', addressCountry: 'India' } }],
};
const page = (data: unknown) =>
  `<html><script type="application/ld+json">{"@type":"Organization"}</script><script type="application/ld+json">${JSON.stringify(data)}</script></html>`;
const sitemap = (...urls: string[]) =>
  `<?xml version="1.0"?><urlset>${urls.map((u) => `<url><loc>${u.replaceAll('&', '&amp;')}</loc></url>`).join('')}</urlset>`;

/** A site made of the given pages. A number is an HTTP error. */
function site(pages: Record<string, string | number>) {
  const requests: string[] = [];
  const getPage = async (url: string) => {
    requests.push(url);
    const answer = pages[url] ?? 404;
    if (typeof answer === 'number') throw new HttpError(answer, url, null);
    return answer;
  };
  return { requests, getPage };
}
const isWanted = (l: { title: string; locations: string[]; countryCode: string | null }) =>
  l.title.includes('engineer') && (l.countryCode === 'IN' || l.locations.some((p) => p.includes('pune')));
const read = (pages: Record<string, string | number>, saved: SavedPages = {}, url = SITEMAP, maxPages?: number) => {
  const { requests, getPage } = site(pages);
  return { requests, board: readCareersSite(new URL(url), isWanted, getPage, saved, NOW, maxPages) };
};

test('reads a job from the data on its page', async () => {
  const board = await read({ [SITEMAP]: sitemap(PUNE), [PUNE]: page(posting) }).board;
  expect(board).toMatchObject({ unreadable: 0, complete: true });
  expect(board.jobs[0]).toEqual({
    externalId: PUNE,
    title: 'Firmware Engineer & Tester',
    locations: ['Pune, India'],
    countryCode: 'IN',
    commitment: 'FULL TIME',
    workMode: null,
    applyUrl: PUNE,
    description: expect.stringMatching(/^Write firmware\.\n+ \* 0-1 years of experience$/),
    postedAt: '2026-12-11T00:00:00Z',
  });
});

test.each([
  ['a single place and a country code', { jobLocation: { address: { addressLocality: 'Pune', addressCountry: 'IN' } } }],
  ['a country object', { jobLocation: { address: { addressLocality: 'Pune', addressCountry: { name: 'IND' } } } }],
])('understands %s', async (_, change) => {
  const board = await read({ [SITEMAP]: sitemap(PUNE), [PUNE]: page({ ...posting, ...change }) }).board;
  expect(board.jobs[0]).toMatchObject({ locations: ['Pune, India'], countryCode: 'IN' });
});

test('reads data in a graph, with raw line breaks, or with its HTML encoded twice', async () => {
  const twice = { ...posting, description: '&lt;p&gt;Write firmware.&lt;/p&gt;&lt;p&gt;Test it.&lt;/p&gt;' };
  const html = page({ '@graph': [{ '@type': 'WebPage' }, twice] }).replace('Write firmware.', 'Write\nfirmware.');
  const board = await read({ [SITEMAP]: sitemap(PUNE), [PUNE]: html }).board;
  expect(board.jobs[0]!.description).toBe('Write firmware.\n\nTest it.');
});

test('opens only job pages whose link has a suitable title and place', async () => {
  const links = [
    PUNE,
    `${SITE}/job/austin/firmware-engineer/33099/2`,
    `${SITE}/job/pune/accountant/33099/3`,
    `${SITE}/employment/pune-engineering-jobs/33099`,
    'https://elsewhere.com/job/pune/engineer/4',
  ];
  const { requests, board } = read({ [SITEMAP]: sitemap(...links), [PUNE]: page(posting) });
  await board;
  expect(requests).toEqual([`${SITE}/robots.txt`, SITEMAP, PUNE]);
});

test('reads the "/o/" links that Recruitee sites use', async () => {
  const url = `${SITE}/o/firmware-engineer-intern`;
  const { board } = read({ [SITEMAP]: sitemap(url), [url]: page(posting) }, {}, `${SITEMAP}#any-place`);
  expect((await board).jobs).toHaveLength(1);
});

test('opens every suitable title when the links name no place', async () => {
  const url = `${SITE}/firmware-engineer/job/R1`;
  const { requests, board } = read({ [SITEMAP]: sitemap(url), [url]: page(posting) }, {}, `${SITEMAP}#any-place`);
  expect((await board).jobs).toHaveLength(1);
  expect(requests).toContain(SITEMAP);
});

test('reads past robots.txt Disallow lines, and past a robots.txt that fails to load', async () => {
  const robots = `${SITE}/robots.txt`;
  const closed = read({ [robots]: 'User-agent: *\nDisallow: /', [SITEMAP]: sitemap(PUNE), [PUNE]: page(posting) });
  expect((await closed.board).jobs).toHaveLength(1);

  const failing = read({ [robots]: 503, [SITEMAP]: sitemap(PUNE), [PUNE]: page(posting) });
  expect((await failing.board).jobs).toHaveLength(1);
});

test('reads a SuccessFactors page, whose job data is in attributes', async () => {
  const marked = (place: string) => `<div itemscope itemtype="http://schema.org/JobPosting">${place}
    <meta itemprop="datePosted" content="Wed Dec 09 00:00:00 UTC 2026"><meta itemprop="validThrough" content="Sun Jan 31 18:30:00 UTC 2027">
    <span itemprop="title">Test &amp; Firmware Engineer</span>
    <span itemprop="description"><p>Write firmware.</p></span><span itemprop="description"><p>Know C.</p></span></div>`;
  const read1 = async (place: string) => (await read({ [SITEMAP]: sitemap(PUNE), [PUNE]: page1(marked(place)) }).board).jobs[0];
  const page1 = (body: string) => `<html><body>${body}</body></html>`;

  expect(await read1('<meta itemprop="streetAddress" content="Pune, IN, 411001">')).toMatchObject({
    title: 'Test & Firmware Engineer',
    locations: ['Pune, India'],
    countryCode: 'IN',
    description: expect.stringMatching(/Write firmware\.\s+Know C\./),
    postedAt: '2026-12-09T00:00:00Z',
  });
  const parts = '<meta itemprop="addressLocality" content="Pune"><meta itemprop="addressRegion" content="MH"><meta itemprop="addressCountry" content="IN">';
  expect((await read1(parts))?.locations).toEqual(['Pune, MH, India']);
  // No place on the page: the link names it.
  expect(await read1('')).toMatchObject({ locations: ['Pune'], countryCode: 'IN' });
  // Some sites put the title above the job's own block.
  const above = `<h1 itemprop="title">Firmware Engineer</h1>${marked('').replace(/<span itemprop="title">.*<\/span>/, '')}`;
  const board = await read({ [SITEMAP]: sitemap(PUNE), [PUNE]: page1(above) }).board;
  expect(board.jobs[0]?.title).toBe('Firmware Engineer');
});

test('reads a Phenom page without a JobPosting from its own data', async () => {
  const job = { title: 'Graduate Engineer Trainee', description: '<p>Learn; build.</p>', postedDate: '2026-12-16T00:00:00.000+0000', type: 'Co-op/Intern', city: 'Bengaluru', state: 'Karnataka', country: 'India' };
  const html = `<script>var phApp = phApp || {}; phApp.ddo = ${JSON.stringify({ jobDetail: { status: 200, data: { job } } })}; phApp.sessionParams = {};</script>`;
  const board = await read({ [SITEMAP]: sitemap(PUNE), [PUNE]: html }).board;
  expect(board.jobs[0]).toMatchObject({
    title: 'Graduate Engineer Trainee',
    locations: ['Bengaluru, Karnataka, India'],
    countryCode: 'IN',
    commitment: 'Co-op/Intern',
    description: 'Learn; build.',
    postedAt: '2026-12-16T00:00:00Z',
  });
});

test('drops the country code Eightfold sites add to the region', async () => {
  const eightfold = { ...posting, jobLocation: { address: { addressLocality: 'Bengaluru', addressRegion: 'KA,IN', addressCountry: 'IN' } } };
  const board = await read({ [SITEMAP]: sitemap(PUNE), [PUNE]: page(eightfold) }).board;
  expect(board.jobs[0]?.locations).toEqual(['Bengaluru, KA, India']);
});

test('reads every sitemap that a sitemap index lists', async () => {
  const [first, second, broken] = [1, 2, 3].map((n) => `${SITE}/sitemap-${n}.xml`) as [string, string, string];
  const other = `${SITE}/job/pune/test-engineer/33099/2`;
  const index = `<?xml version="1.0"?><sitemapindex>${[first, second, broken]
    .map((url) => `<sitemap><loc>${url}</loc></sitemap>`)
    .join('')}</sitemapindex>`;
  const { board } = read({
    [SITEMAP]: index,
    [first]: sitemap(PUNE),
    [second]: sitemap(other),
    [broken]: 500,
    [PUNE]: page(posting),
    [other]: page(posting),
  });
  expect((await board).jobs.map((job) => job.externalId)).toEqual([PUNE, other]);
});

test.each([401, 403, 429])('stops at the first page refused with HTTP %i', async (status) => {
  const second = `${SITE}/job/pune/test-engineer/33099/2`;
  const { requests, board } = read({ [SITEMAP]: sitemap(PUNE, second), [PUNE]: status, [second]: page(posting) });
  await expect(board).rejects.toThrow(`HTTP ${status}`);
  expect(requests).not.toContain(second);
});

test('leaves out ended jobs and removed pages, and counts unreadable ones', async () => {
  const [ended, removed, broken, empty] = [2, 3, 4, 5].map((n) => `${SITE}/job/pune/test-engineer/33099/${n}`) as [
    string, string, string, string,
  ];
  const pages = { [SITEMAP]: sitemap(ended, removed), [ended]: page({ ...posting, validThrough: '2026-11-30' }) };
  expect(await read(pages).board).toEqual({ jobs: [], unreadable: 0, complete: true });

  const saved: SavedPages = {};
  const bad = { [SITEMAP]: sitemap(broken, empty), [broken]: 500, [empty]: '<html>Please wait</html>' };
  expect(await read(bad, saved).board).toEqual({ jobs: [], unreadable: 2, complete: false });
  expect(saved).toEqual({});
});

test('opens a page again only after two weeks, and forgets pages that left the sitemap', async () => {
  const saved: SavedPages = {
    [PUNE]: { openedAt: '2026-12-01T00:00:00Z', posting },
    [`${SITE}/job/pune/old-engineer/33099/9`]: { openedAt: '2026-12-01T00:00:00Z', posting },
  };
  const pages = { [SITEMAP]: sitemap(PUNE), [PUNE]: page({ ...posting, title: 'Edited' }) };
  const first = read(pages, saved);
  expect((await first.board).jobs).toHaveLength(1);
  expect(first.requests).not.toContain(PUNE);
  expect(Object.keys(saved)).toEqual([PUNE]);

  saved[PUNE]!.openedAt = '2026-11-01T00:00:00Z';
  expect((await read(pages, saved).board).jobs[0]!.title).toBe('Edited');
});

test('opens a limited number of pages per run and says the board is incomplete', async () => {
  const second = `${SITE}/job/pune/test-engineer/33099/2`;
  const pages = { [SITEMAP]: sitemap(PUNE, second), [PUNE]: page(posting), [second]: page(posting) };
  const saved: SavedPages = {};
  expect(await read(pages, saved, SITEMAP, 1).board).toMatchObject({ jobs: [{}], complete: false });
  expect(await read(pages, saved, SITEMAP, 1).board).toMatchObject({ jobs: [{}, {}], complete: true });
});

test('treats a sitemap without job links as a failure, not as an empty board', async () => {
  await expect(read({ [SITEMAP]: '<html>Moved</html>' }).board).rejects.toThrow('No job links');
});

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { rejectListing } from '../filter.ts';
import { pause, resetPlatforms } from '../http.ts';
import { parseSitemap, workday } from './workday.ts';

// The formats match live responses; the employer and the text are invented.
const ORIGIN = 'https://acme.wd5.myworkdayjobs.com';
const INTERN = `${ORIGIN}/Careers/job/India-Bengaluru/Software-Engineer-Intern---Cloud_JR101`;
const SENIOR = `${ORIGIN}/Careers/job/India-Pune/Senior-Software-Engineer_JR102`;
const ABROAD = `${ORIGIN}/Careers/job/US-Texas-Austin/Software-Engineer_JR103-1`;

const sitemap = (...urls: string[]) =>
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls
    .map((u) => `<url><loc>${u}</loc><xhtml:link rel="alternate" hreflang="en-US" href="${u}"/></url>`)
    .join('')}</urlset>`;

const jobPage = `<html><head><script type="application/ld+json">
${JSON.stringify({
  '@context': 'http://schema.org',
  '@type': 'JobPosting',
  title: 'Software Engineer Intern - Cloud',
  description: 'Build cloud tools. 2027 graduates.',
  datePosted: '2026-12-12',
  employmentType: 'FULL_TIME',
  identifier: { '@type': 'PropertyValue', name: 'Software Engineer Intern', value: 'JR101' },
  jobLocation: {
    '@type': 'Place',
    address: { '@type': 'PostalAddress', addressCountry: 'India', addressLocality: 'India, Bengaluru' },
  },
})}
</script></head></html>`;

beforeEach(() => {
  resetPlatforms();
  Object.assign(pause, { defaultMs: 0, retryMs: 1, byPlatform: {} });
});
afterEach(() => vi.unstubAllGlobals());

function serve(pages: Record<string, string | number>) {
  const requested: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    requested.push(url);
    const page = pages[url] ?? 404;
    return typeof page === 'number' ? new Response('', { status: page }) : new Response(page);
  });
  return requested;
}

const read = (token = 'acme.wd5/Careers') => workday(token, (listing) => !rejectListing(listing));

test('reads the role and place from a job address', () => {
  expect(parseSitemap(sitemap(INTERN, ABROAD)).map((e) => e.listing)).toEqual([
    { title: 'Software Engineer Intern - Cloud', locations: ['India Bengaluru'], countryCode: null },
    { title: 'Software Engineer', locations: ['US Texas Austin'], countryCode: null },
  ]);
});

test('opens only the pages that could qualify', async () => {
  const requested = serve({
    [`${ORIGIN}/robots.txt`]: 'User-agent: *\nAllow: /Careers/\nDisallow: /refreshFacet/',
    [`${ORIGIN}/Careers/siteMap.xml`]: sitemap(INTERN, SENIOR, ABROAD),
    [INTERN]: jobPage,
  });
  const board = await read();
  expect(requested).toEqual([`${ORIGIN}/robots.txt`, `${ORIGIN}/Careers/siteMap.xml`, INTERN]);
  expect(board).toMatchObject({ unreadable: 0, complete: false });
  expect(board.jobs).toEqual([
    {
      externalId: 'JR101',
      title: 'Software Engineer Intern - Cloud',
      locations: ['India, Bengaluru'],
      countryCode: 'IN',
      commitment: 'FULL_TIME',
      workMode: null,
      applyUrl: INTERN,
      description: 'Build cloud tools. 2027 graduates.',
      postedAt: '2026-12-12T00:00:00Z',
    },
  ]);
});

test('obeys robots.txt', async () => {
  const requested = serve({ [`${ORIGIN}/robots.txt`]: 'User-agent: *\nDisallow: /Careers/' });
  await expect(read()).rejects.toThrow('robots.txt does not allow');
  expect(requested).toHaveLength(1);
});

test('reads nothing when robots.txt cannot be fetched', async () => {
  const requested = serve({ [`${ORIGIN}/robots.txt`]: 429 });
  await expect(read()).rejects.toThrow('HTTP 429');
  expect(requested).toHaveLength(1);
});

test('a failed page is counted and the others are kept', async () => {
  const gone = INTERN.replace('JR101', 'JR999');
  serve({
    [`${ORIGIN}/robots.txt`]: 'User-agent: *\nAllow: /Careers/',
    [`${ORIGIN}/Careers/siteMap.xml`]: sitemap(gone, INTERN),
    [INTERN]: jobPage,
  });
  const board = await read();
  expect(board.unreadable).toBe(1);
  expect(board.jobs).toHaveLength(1);
});

test('rejects a sitemap it does not recognise and a malformed token', async () => {
  expect(() => parseSitemap('<html>Maintenance</html>')).toThrow('unexpected format');
  await expect(read('acme.wd5')).rejects.toThrow('must look like');
});

import { citiesIn } from '@interngate/core';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { DomUtils, parseDocument } from 'htmlparser2';
import robotsParser from 'robots-parser';
import { z } from 'zod';
import { getText, HttpError, slowDown, USER_AGENT } from '../http.ts';
import { htmlToText, readPostings, type Board, type Connector, type Listing } from './connector.ts';

// For employers that run their own careers site. Nothing here is specific to one employer: the site's sitemap
// lists its job pages, and each page carries the job as schema.org JobPosting data, put there for search engines:
// as a JSON block, or on SAP SuccessFactors sites as attributes on the page's own text.
//
// robots.txt is read for the pause between requests it asks for. Since the sourcing policy of 24 December 2026
// its Disallow lines no longer stop the reader.

/** A job page is opened again after this long, in case the employer has edited it. */
const REOPEN_AFTER_DAYS = 14;
/** Pages opened per site in one run. The rest are opened by later runs. */
const MAX_PAGES = 400;
/** Sitemaps read from one sitemap index. */
const MAX_SITEMAPS = 40;
const DAY = 24 * 60 * 60 * 1000;
/**
 * These sites answer 403 when a request says it accepts HTML, and answer normally when it accepts anything.
 * The project owner approved reading them this way on 24 December 2026. The crawler's name stays the same.
 */
const ACCEPT_ANYTHING = new Set(['jobs.danfoss.com', 'jobs.standardchartered.com', 'jobs.volvogroup.com']);

/** The job data on each page opened so far, by address. */
export type SavedPages = Record<string, { openedAt: string; posting: unknown }>;

const text = z.string().nullish().catch(null);
const country = z.union([z.string(), z.object({ name: z.string() }).transform((c) => c.name)]).nullish().catch(null);
const place = z.object({
  address: z.object({ addressLocality: text, addressRegion: text, addressCountry: country }),
});
const oneOrMore = <T extends z.ZodType>(item: T) => z.union([z.array(item), item.transform((one) => [one])]);

const jobPosting = z.object({
  title: z.string(),
  description: z.string().min(1),
  datePosted: text,
  validThrough: text,
  employmentType: oneOrMore(z.string()).nullish().catch(null),
  jobLocation: oneOrMore(place).nullish(),
  jobLocationType: text,
});

/**
 * `token` is the address of the sitemap that lists the job pages, without "https://".
 * Most sites name the place in each link, and only links to Indian places are opened. For a site that does not,
 * "#any-place" at the end opens every link with a suitable title.
 */
export const careersPage: Connector = async (token, isWanted) => {
  const sitemap = new URL(`https://${token}`);
  const accept = ACCEPT_ANYTHING.has(sitemap.hostname) ? '*/*' : undefined;
  return withSavedPages(sitemap.hostname, (saved) =>
    readCareersSite(sitemap, isWanted, (url) => getText(url, accept), saved),
  );
};

/** Whether a saved page is old enough to be opened again. */
export const isStale = (page: SavedPages[string], now: number) => now - Date.parse(page.openedAt) > REOPEN_AFTER_DAYS * DAY;

/** Lends `read` the job pages saved from this site, and saves them again afterwards, even when it fails halfway. */
export async function withSavedPages(name: string, read: (saved: SavedPages) => Promise<Board>): Promise<Board> {
  const file = new URL(`../../out/pages/${name}.json`, import.meta.url);
  const saved: SavedPages = await readFile(file, 'utf8').then(JSON.parse, () => ({}));
  try {
    return await read(saved);
  } finally {
    await mkdir(new URL('.', file), { recursive: true });
    await writeFile(file, JSON.stringify(saved));
  }
}

/** Adds the pages it opens to `saved`, and removes those the sitemap no longer lists. */
export async function readCareersSite(
  sitemap: URL,
  isWanted: (listing: Listing) => boolean,
  getPage: (url: string) => Promise<string>,
  saved: SavedPages = {},
  now = Date.now(),
  maxPages = MAX_PAGES,
): Promise<Board> {
  const anyPlace = sitemap.hash === '#any-place';
  const sitemapUrl = sitemap.href.replace(sitemap.hash, '');
  await readCrawlDelay(sitemap.origin, getPage);

  const links = await readSitemap(sitemapUrl, sitemap.hostname, getPage);
  // An empty list is far more likely to be a changed site than an employer with no jobs at all.
  if (!links.length) throw new Error(`No job links in ${sitemapUrl}`);
  for (const url of Object.keys(saved)) if (!links.includes(url)) delete saved[url];

  const wanted = links.filter((url) => {
    const words = linkWords(url);
    return isWanted({ title: words, locations: [words], countryCode: anyPlace ? 'IN' : null });
  });
  return openJobPages(wanted, getPage, saved, now, maxPages);
}

/** Reads the job on each page, from `saved` where it was opened lately. Adds the pages it opens to `saved`. */
export async function openJobPages(
  wanted: string[],
  getPage: (url: string) => Promise<string>,
  saved: SavedPages,
  now = Date.now(),
  maxPages = MAX_PAGES,
): Promise<Board> {
  const found: { url: string; posting: unknown }[] = [];
  let opened = 0;
  let failed = 0;
  let skipped = 0;
  for (const url of wanted) {
    let page = saved[url];
    if (!page || isStale(page, now)) {
      if (opened === maxPages) {
        skipped++;
        continue;
      }
      opened++;
      try {
        page = { openedAt: new Date(now).toISOString(), posting: findJobPosting(await getPage(url)) };
        // Without job data this may only be a passing error page, so the next run looks again.
        if (page.posting) saved[url] = page;
        else delete saved[url];
      } catch (error) {
        const status = error instanceof HttpError ? error.status : null;
        // The site does not want these requests. Asking for the next page would be ignoring that.
        if (status === 401 || status === 403 || status === 429) throw error;
        if (status === 404 || status === 410) delete saved[url];
        else failed++;
        continue;
      }
    }
    if (!hasEnded(page.posting, now)) found.push({ url, posting: page.posting });
  }

  const board = readPostings(found, (item) => {
    const { url, posting } = item as (typeof found)[number];
    const job = jobPosting.parse(posting);
    const places = (job.jobLocation ?? []).map(({ address }) => {
      const inIndia = /^(in|ind|india)$/i.test(address.addressCountry?.trim() ?? '');
      // Eightfold sites write the region as "KA,IN".
      const region = inIndia ? address.addressRegion?.replace(/,\s*IN$/i, '') : address.addressRegion;
      const parts = [address.addressLocality, region, inIndia ? 'India' : address.addressCountry];
      return { inIndia, name: parts.map((part) => part?.trim()).filter(Boolean).join(', ') };
    });
    // Some sites name the place only in the link, as in "/job/Chennai-Software-Engineer/123".
    const linkCities = places.length ? [] : citiesIn([linkWords(url)]);
    return {
      externalId: url,
      title: htmlToText(job.title),
      locations: places.length ? places.map(({ name }) => name).filter(Boolean) : linkCities,
      countryCode: places.some(({ inIndia }) => inIndia) || linkCities.length ? 'IN' : null,
      // "FULL_TIME" and "PART_TIME" are schema.org's spellings.
      commitment: job.employmentType?.join(', ').replaceAll('_', ' ') || null,
      workMode: job.jobLocationType === 'TELECOMMUTE' ? 'remote' : null,
      applyUrl: url,
      description: describe(job.description),
      // Sites disagree on the time and its zone, so only the day is used.
      postedAt: dayOf(job.datePosted) && `${dayOf(job.datePosted)}T00:00:00Z`,
    };
  });
  board.unreadable += failed;
  board.complete &&= !failed && !skipped;
  return board;
}

/** Takes on the pause between requests that the site's robots.txt asks for, if it has one. */
async function readCrawlDelay(origin: string, getPage: (url: string) => Promise<string>): Promise<void> {
  const url = `${origin}/robots.txt`;
  const rules = await getPage(url).catch(() => '');
  const delay = robotsParser(url, rules).getCrawlDelay(USER_AGENT);
  if (delay) slowDown(url, delay * 1000);
}

/** The job links in a sitemap, or in every sitemap a sitemap index lists. */
async function readSitemap(url: string, hostname: string, getPage: (url: string) => Promise<string>): Promise<string[]> {
  const document = parseDocument(await getPage(url), { xmlMode: true });
  if (!DomUtils.getElementsByTagName('sitemapindex', document).length) return jobLinks(document, hostname);

  const children = locations(document).slice(0, MAX_SITEMAPS);
  const links = new Set<string>();
  for (const child of children) {
    // One unreadable part should not hide the jobs in the others, but an index whose parts all fail is broken.
    const part = await getPage(child).catch(() => null);
    if (part !== null) for (const link of jobLinks(parseDocument(part, { xmlMode: true }), hostname)) links.add(link);
  }
  return [...links];
}

function locations(document: ReturnType<typeof parseDocument>): string[] {
  return DomUtils.getElementsByTagName('loc', document)
    .map((loc) => DomUtils.textContent(loc).trim())
    .filter((link) => URL.canParse(link));
}

/**
 * Links with a "job" or "jobs" folder that leads to something, or "/o/", which Recruitee sites use. Other links are
 * category and company pages.
 */
function jobLinks(document: ReturnType<typeof parseDocument>, hostname: string): string[] {
  const links = locations(document)
    .map((link) => new URL(link))
    .filter((link) => link.hostname === hostname && /\/(jobs?|o)\/[^/]/i.test(link.pathname));
  return [...new Set(links.map((link) => link.href))];
}

/** "/job/pune/software-engineer/4408/917" becomes "job pune software engineer 4408 917". */
function linkWords(url: string): string {
  const { pathname } = new URL(url);
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // A stray "%" in the address: use it as it is.
  }
  return path.replace(/[-_/+]+/g, ' ').trim();
}

function findJobPosting(html: string): unknown {
  const document = parseDocument(html);
  const scripts = DomUtils.getElementsByTagName('script', document);
  for (const script of scripts) {
    if (script.attribs.type?.toLowerCase() !== 'application/ld+json') continue;
    let data: unknown;
    try {
      // Some sites leave raw line breaks inside the text, which JSON does not allow.
      data = JSON.parse(DomUtils.textContent(script).replace(/[\u0000-\u001f]+/g, ' '));
    } catch {
      continue;
    }
    const graph = (data as { '@graph'?: unknown } | null)?.['@graph'];
    for (const item of [graph ?? data].flat()) {
      const type = (item as { '@type'?: unknown } | null)?.['@type'];
      if ([type].flat().includes('JobPosting')) return item;
    }
  }
  return findMarkedUpJob(document) ?? findPhenomJob(html);
}

const phenomJob = z.object({
  jobDetail: z.object({
    data: z.object({
      job: z.object({
        title: z.string(),
        description: z.string(),
        postedDate: text,
        type: text,
        city: text,
        state: text,
        country: text,
      }),
    }),
  }),
});

/** Some Phenom pages, often those of trainee roles, have no JobPosting. The job is then in the page's own data. */
function findPhenomJob(html: string): unknown {
  const data = html.match(/phApp\.ddo\s*=\s*(\{[\s\S]*?\});\s*phApp\./)?.[1];
  if (!data) return null;
  let page: unknown;
  try {
    page = JSON.parse(data);
  } catch {
    return null;
  }
  const found = phenomJob.safeParse(page);
  if (!found.success) return null;
  const { title, description, postedDate, type, city, state, country } = found.data.jobDetail.data.job;
  return {
    '@type': 'JobPosting',
    title,
    description,
    datePosted: postedDate,
    employmentType: type,
    jobLocation: { address: { addressLocality: city, addressRegion: state, addressCountry: country } },
  };
}

/** The job on a SuccessFactors page, whose parts are marked with `itemprop`, in the shape of a JSON block. */
function findMarkedUpJob(document: ReturnType<typeof parseDocument>): unknown {
  const job = DomUtils.findOne((el) => /schema\.org\/JobPosting$/i.test(el.attribs.itemtype ?? ''), document.children);
  if (!job) return null;
  const marked = (name: string, within = job.children) => DomUtils.findAll((el) => el.attribs.itemprop === name, within);
  // Some sites put the title above the block that holds the rest.
  const title = marked('title')[0] ?? marked('title', document.children)[0];
  const value = (name: string) => marked(name)[0]?.attribs.content?.trim() || null;
  // Dates look like "Wed Dec 09 00:00:00 UTC 2026".
  const day = (name: string) => {
    const date = new Date(value(name) ?? NaN);
    return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
  };
  // Some sites give only "Pune, IN" or "Bangalore, IN, 562122".
  const street = value('streetAddress')?.match(/^(.+?),\s*([A-Z]{2})\b/);
  const address = {
    addressLocality: value('addressLocality') ?? street?.[1] ?? null,
    addressRegion: value('addressRegion'),
    addressCountry: value('addressCountry') ?? street?.[2] ?? null,
  };
  return {
    '@type': 'JobPosting',
    title: title && DomUtils.textContent(title).trim(),
    description: marked('description').map((el) => DomUtils.getInnerHTML(el)).join('<br>'),
    datePosted: day('datePosted'),
    validThrough: day('validThrough'),
    ...(address.addressLocality && { jobLocation: { address } }),
  };
}

function hasEnded(posting: unknown, now: number): boolean {
  const lastDay = dayOf(jobPosting.safeParse(posting).data?.validThrough);
  return lastDay !== null && lastDay < new Date(now).toISOString().slice(0, 10);
}

function dayOf(date: string | null | undefined): string | null {
  const day = date?.trim().match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  return day && z.iso.date().safeParse(day).success ? day : null;
}

/** Some sites encode the HTML twice, so the first pass only uncovers the tags. */
function describe(html: string): string {
  const once = htmlToText(html);
  return /<\/?(p|br|li|ul|div|span|b|strong)\b/i.test(once) ? htmlToText(once) : once;
}

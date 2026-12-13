import robotsParser from 'robots-parser';
import { z } from 'zod';
import { getText, HttpError, USER_AGENT } from '../http.ts';
import { htmlToText, readPostings, type Board, type Connector, type Listing } from './connector.ts';

// Workday has no documented job API. This reads only what each employer offers to crawlers: the sitemap
// named in its robots.txt, and the JobPosting data that each public job page carries for search engines.
//
// On hold: on 13 December 2026 Workday sites began answering HTTP 429, so no employer in employers.ts uses
// this yet. PLAN.md section 3 has the details. Do not work around it with browser headers or other addresses.

const place = z.object({
  address: z.object({ addressLocality: z.string().nullish(), addressCountry: z.string().nullish() }),
});
const jobPosting = z.object({
  '@type': z.literal('JobPosting'),
  title: z.string(),
  description: z.string(),
  datePosted: z.iso.date().nullish(),
  employmentType: z.union([z.string(), z.array(z.string())]).nullish(),
  identifier: z.object({ value: z.string() }),
  jobLocation: z.union([place, z.array(place)]),
});

/** `token` is "<tenant>.<data centre>/<career site>", as in the address: "acme.wd5/Careers". */
export const workday: Connector = async (token, isWanted) => {
  const [host, site, ...rest] = token.split('/');
  if (!host || !site || rest.length) throw new Error(`Workday token must look like "acme.wd5/Careers": ${token}`);
  const origin = `https://${host}.myworkdayjobs.com`;
  const mayRead = await readRobots(`${origin}/robots.txt`);

  const sitemap = `${origin}/${site}/siteMap.xml`;
  if (!mayRead(sitemap)) throw new Error(`robots.txt does not allow ${sitemap}`);

  const wanted = parseSitemap(await getText(sitemap, 'application/xml')).filter(
    ({ url, listing }) => isWanted(listing) && new URL(url).origin === origin && mayRead(url),
  );
  const pages: { url: string; html: string | null }[] = [];
  for (const { url } of wanted) {
    // A page that fails is counted as unreadable, so the others are still used.
    pages.push({ url, html: await getText(url).catch(() => null) });
  }
  return parsePages(pages);
};

async function readRobots(url: string): Promise<(page: string) => boolean> {
  try {
    const robots = robotsParser(url, await getText(url, 'text/plain'));
    return (page) => robots.isAllowed(page, USER_AGENT) !== false;
  } catch (error) {
    // No robots.txt means no rules. Any other failure means the rules are unknown, so nothing is read.
    if (error instanceof HttpError && (error.status === 404 || error.status === 410)) return () => true;
    throw error;
  }
}

/** Job addresses look like /Careers/job/India-Pune/Software-Engineer---Cloud_JR123, so they name the role and place. */
export function parseSitemap(xml: string): { url: string; listing: Listing }[] {
  if (!/<urlset[\s>]/.test(xml)) throw new Error('Workday sitemap has an unexpected format');
  const words = (part: string) =>
    decodeURIComponent(part).replace(/-{3,}/g, ' - ').replace(/(?<! )-+(?! )/g, ' ').trim();

  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].flatMap(([, loc]) => {
    const url = loc!.trim().replaceAll('&amp;', '&');
    const match = new URL(url).pathname.match(/\/job\/([^/]+)\/([^/]+)_[^_/]+$/);
    if (!match) return [];
    return [{ url, listing: { title: words(match[2]!), locations: [words(match[1]!)], countryCode: null } }];
  });
}

export function parsePages(pages: { url: string; html: string | null }[]): Board {
  const board = readPostings(pages, (page) => {
    const { url, html } = page as (typeof pages)[number];
    const data = html?.match(/<script[^>]*application\/ld\+json[^>]*>([^]*?)<\/script>/)?.[1];
    const job = jobPosting.parse(JSON.parse(data ?? 'null'));
    const addresses = [job.jobLocation].flat().map((l) => l.address);
    return {
      externalId: job.identifier.value,
      title: job.title,
      locations: addresses.map((a) => a.addressLocality || a.addressCountry).filter(Boolean),
      countryCode: addresses.some((a) => a.addressCountry === 'India') ? 'IN' : null,
      commitment: [job.employmentType ?? []].flat().join(', ') || null,
      workMode: null,
      applyUrl: url,
      description: htmlToText(job.description),
      postedAt: job.datePosted ? `${job.datePosted}T00:00:00Z` : null,
    };
  });
  // Large employers' sitemaps hold only about 100 jobs, so a missing job may still be open.
  return { ...board, complete: false };
}

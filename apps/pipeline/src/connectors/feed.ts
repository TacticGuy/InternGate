import { z } from 'zod';
import { getJson } from '../http.ts';
import { readPostings, type Connector } from './connector.ts';

// For employers whose own careers site cannot be read. A job site that let us use its public job file lists them
// there; the file's address is the setting JOB_FEED_URL. `token` is the employer's name in the file, or several
// names joined by "|" where the file spells it in more than one way.
//
// Only facts are taken: title, place, date, requirements and the employer's own link. The file's summaries are
// that site's writing, so they are left out. A role with no link to the employer itself is skipped.

const file = z.object({ jobs: z.array(z.unknown()).min(1) });
const job = z.object({
  id: z.string(),
  title: z.string(),
  /** The employer's own title, where the file shows a shortened one. */
  slugTitle: z.string().nullish(),
  location: z.string().nullish(),
  region: z.string().nullish(),
  experience: z.string().nullish(),
  degreeText: z.string().nullish(),
  requirements: z.object({ required: z.array(z.array(z.string())).nullish() }).nullish().catch(null),
  keySkills: z.array(z.string()).nullish().catch(null),
  postedAt: z.number().nullish(),
});

/** Job boards. A link to one of these does not lead to the employer. */
const JOB_BOARD = /(^|\.)(linkedin\.com|internshala\.com|hirist\.com|indeed\.com|naukri\.com|instahyre\.com|appcast\.io)$/i;
const TRACKING = /^(ref|reference|src|source|utm_.*)$/i;

/** Every employer here is in the same file, so one run downloads it once. */
let download: Promise<unknown> | undefined;

export const feed: Connector = async (token) => {
  const address = process.env.JOB_FEED_URL;
  if (!address) throw new Error('JOB_FEED_URL is not set (see README.md)');
  download ??= getJson(address);
  return parseFeed(await download, token, new URL(address).hostname);
};

export function parseFeed(data: unknown, token: string, feedHost: string) {
  const names = token.split('|');
  const own = file.parse(data).jobs.flatMap((item) => {
    const { company, applyUrl, url } = (item ?? {}) as Record<string, unknown>;
    if (!names.includes(company as string)) return [];
    const link = [applyUrl, url].map((address) => employerLink(address, feedHost)).find(Boolean);
    return link ? [{ item, link }] : [];
  });

  return readPostings(own, (entry) => {
    const { item, link } = entry as (typeof own)[number];
    const posting = job.parse(item);
    return {
      externalId: posting.id,
      title: posting.slugTitle || posting.title,
      locations: posting.location ? [posting.location] : [],
      countryCode: posting.region || null,
      // The file counts graduate trainees as interns. Our own filter decides from the title.
      commitment: null,
      workMode: null,
      applyUrl: link,
      description: [
        posting.experience && `Experience: ${posting.experience}`,
        posting.degreeText && `Degree: ${posting.degreeText}`,
        ...(posting.requirements?.required ?? []).map((parts) => parts.join(': ')),
        posting.keySkills?.length && `Skills: ${posting.keySkills.join(', ')}`,
      ]
        .filter(Boolean)
        .join('\n'),
      postedAt: posting.postedAt ? new Date(posting.postedAt).toISOString() : null,
    };
  });
}

/** The link to the posting on the employer's own site, without tracking, or null when it leads elsewhere. */
function employerLink(address: unknown, feedHost: string): string | null {
  if (typeof address !== 'string' || !URL.canParse(address)) return null;
  const link = new URL(address);
  if (link.protocol !== 'https:' || link.hostname.endsWith(feedHost) || JOB_BOARD.test(link.hostname)) return null;
  // The site's name also turns up under other keys, such as "trid" and "iis".
  const site = feedHost.split('.').at(-2)!;
  for (const [key, value] of [...link.searchParams]) if (TRACKING.test(key) || value.includes(site)) link.searchParams.delete(key);
  if (/\.myworkday(jobs|site)\.com$/.test(link.hostname)) {
    // Show the posting, not the first step of its application form.
    if (!link.pathname.includes('/job/')) return null;
    link.pathname = link.pathname.replace(/\/apply(\/.*)?$/, '');
  }
  return link.href;
}

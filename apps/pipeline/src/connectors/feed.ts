import { z } from 'zod';
import { getJson } from '../http.ts';
import { readPostings, type Connector } from './connector.ts';

// For employers whose own careers site cannot be read. A job site that let us use its public job file lists them
// there; the file's address is the setting JOB_FEED_URL. `token` is the employer's name in the file, or several
// names joined by "|" where the file spells it in more than one way. A "|" inside a name is written "\\|".
//
// Only facts are taken: title, place, date, requirements and the employer's own link. The file's summaries are
// that site's writing, so they are left out. A role with no link to the employer itself links to the employer's
// posting on LinkedIn, and is skipped when it has neither.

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

/** Job boards, advertising trackers and general form builders. A link to one of these does not lead to the employer. */
const JOB_BOARD =
  /(^|\.)(linkedin\.com|internshala\.com|hirist\.(com|tech)|indeed\.com|naukri\.com|instahyre\.com|appcast\.io|jometer\.com|joveo\.com|prng\.co|gohiring\.com|hackajob\.com|sourcingxpress\.com|easyapply\.jobs|ycombinator\.com|webbtree\.com|binary\.so|forms\.gle|docs\.google\.com|emailmeform\.com)$/i;
const LINKEDIN = /^https:\/\/([a-z]+\.)?linkedin\.com\/jobs\/view\/(?:[^/?#]*-)?(\d+)/i;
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
  const names = namesIn(token);
  const own = file.parse(data).jobs.flatMap((item) => {
    const { company, applyUrl, url } = (item ?? {}) as Record<string, unknown>;
    if (!names.includes(company as string)) return [];
    const links = [applyUrl, url];
    const link = links.map((address) => employerLink(address, feedHost)).find(Boolean) ?? links.map(linkedIn).find(Boolean);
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

const namesIn = (token: string) => token.split(/(?<!\\)\|/).map((name) => name.replaceAll('\\|', '|'));

/**
 * Companies in the file that are left out on purpose: recruiters, names that do not say who is hiring, and pages that
 * are not the company's own. The rest are read from their own careers site under another name.
 */
const LEFT_OUT = new Set([
  'Adani seven steps private limited', 'Apple Tree Arts', 'Archer', 'BlackRock IT Solutions', 'Clerk-Tech',
  'cognizant technology solutions private limited', 'Havells India limited Alwar Rajasthan',
  'HBeonLabs Technologies Private Limited', 'Icon Infoline Pvt. Ltd.', 'Isourse', 'Kran Consulting Pvt. Ltd',
  'Krutrim Insights', 'Maven', 'ORG LINKED INDIA PRIVATE LIMITED', 'Pharmaceutical', 'Reliance jio infocomm limited',
  'Subspace', 'Urban Naps - Wellness Pod',
  'Abnormal Security', 'Akamai Technologies', 'Amazon Lab126', 'Amazon Music', 'Amazon Science', 'Amazon Web Services (AWS)',
  'Applied Materials India', 'AQR Capital Management', 'ASSA ABLOY Group', 'Boeing India', 'Continental Industry',
  'Cummins India', "Dr. Reddy's Laboratories", 'Eaton Corporation', 'EXL Solutions', 'EY Technology Solutions', 'Festo India',
  'Fluke Corporation', 'Hexaware Technologies', 'HPE', 'Hitachi Solutions India Pvt Ltd', 'Honeywell Technologies', 'ICON plc',
  'ICON Strategic Solutions', 'Infineon Technologies', 'KPMG India', 'Leucine - AI for Pharma',
  'LPL Financial Global Capability Center', 'Merck Healthcare', 'Merck Life Science', 'Micron Technology', 'MSCI Inc.',
  'NewSpace Research and Technologies', 'NTT DATA, Inc.', 'R360 Group', 'Renesas Electronics', 'SambaNova Systems',
  'Southwest Airlines India Global Innovation Center', 'Standard Chartered India', 'Sumo India', 'Texas Instruments India',
  'Toro Technology Center - India', 'United Airlines India Knowledge Center', 'Vecmocon Technologies', 'Wabtec Corporation',
  'WSP in India', 'Zensar Technologies', 'ZF Group',
]);

/** The whole file, when this run has read it. */
export const feedFile = async (): Promise<unknown> => download;

/** Companies in the file that employers.ts does not have yet, so that someone can look at them. */
export async function newInFeed(employers: { name: string; ats: string; token: string }[]): Promise<string[]> {
  return download ? unlisted(await download, employers) : [];
}

export function unlisted(data: unknown, employers: { name: string; ats: string; token: string }[]): string[] {
  const known = new Set(employers.flatMap(({ name, ats, token }) => (ats === 'feed' ? [name, ...namesIn(token)] : [name])).map((name) => name.toLowerCase()));
  const companies = file.parse(data).jobs.map((item) => (item as { company?: unknown } | null)?.company);
  return [...new Set(companies)]
    .filter((name): name is string => typeof name === 'string' && !LEFT_OUT.has(name) && !known.has(name.toLowerCase()))
    .sort();
}

/** The posting on LinkedIn, without tracking. */
function linkedIn(address: unknown): string | null {
  const id = typeof address === 'string' && LINKEDIN.exec(address)?.[2];
  return id ? `https://www.linkedin.com/jobs/view/${id}/` : null;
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

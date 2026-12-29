import { z } from 'zod';
import { plain, plainCompany } from '../explanations.ts';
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

/**
 * Whether a site can be asked if a posting is still open (closed.ts). LinkedIn does not let programs read its postings,
 * and Workday allows too few requests.
 */
export const canAsk = (url: string) => !/(^|\.)(linkedin|myworkdayjobs)\.com$/i.test(new URL(url).hostname);
/** Where it cannot, a posting with no sign of life for this long is left out. */
const SILENT_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

/** When the file last saw a posting open, posted or posted again. */
const lastSign = (item: Record<string, unknown>) =>
  Math.max(...['postedAt', 'repostedAt', 'reopenedAt', 'lastSeenAt', 'checkedAt'].map((key) => Number(item[key]) || 0));

export function parseFeed(data: unknown, token: string, feedHost: string, now = Date.now()) {
  const names = namesIn(token);
  const own = file.parse(data).jobs.flatMap((item) => {
    const facts = (item ?? {}) as Record<string, unknown>;
    const { company, applyUrl, url, status } = facts;
    if (!names.includes(company as string) || status === 'possibly_closed') return [];
    const links = [applyUrl, url];
    const link = links.map((address) => employerLink(address, feedHost)).find(Boolean) ?? links.map(linkedIn).find(Boolean);
    const recent = lastSign(facts) === 0 || now - lastSign(facts) <= SILENT_DAYS * DAY;
    return link && (recent || canAsk(link)) ? [{ item, link }] : [];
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

/** Companies in the file that are left out on purpose: recruiters, and names that do not say who is hiring. */
const LEFT_OUT = new Set([
  'Adani seven steps private limited', 'Apple Tree Arts', 'Archer', 'BlackRock IT Solutions', 'Clerk-Tech',
  'cognizant technology solutions private limited', 'Havells India limited Alwar Rajasthan',
  'HBeonLabs Technologies Private Limited', 'Icon Infoline Pvt. Ltd.', 'Isourse', 'Kran Consulting Pvt. Ltd',
  'Krutrim Insights', 'Maven', 'ORG LINKED INDIA PRIVATE LIMITED', 'Pharmaceutical', 'Reliance jio infocomm limited',
  'Subspace', 'Urban Naps - Wellness Pod', 'WNS Global services Pvt Ltd(Pay roll: Insiza technologies Pvt Ltd)',
]);

/** Employers we read from their own careers site, under the name the file gives them. */
const OTHER_NAMES: Record<string, string> = {
  'Abnormal Security': 'Abnormal AI', 'Akamai Technologies': 'Akamai', 'Amazon Lab126': 'Amazon', 'Amazon Music': 'Amazon',
  'Amazon Science': 'Amazon', 'Amazon Web Services (AWS)': 'Amazon', 'Applied Materials India': 'Applied Materials',
  'AQR Capital Management': 'AQR', 'ASSA ABLOY Group': 'ASSA ABLOY', 'Boeing India': 'Boeing',
  'Continental Industry': 'Continental', 'Cummins India': 'Cummins', "Dr. Reddy's Laboratories": "Dr. Reddy's",
  'Eaton Corporation': 'Eaton', 'EXL Solutions': 'EXL', 'EY Technology Solutions': 'EY', 'Festo India': 'Festo',
  'Fluke Corporation': 'Fluke', 'Hexaware Technologies': 'Hexaware', HPE: 'Hewlett Packard Enterprise',
  'Hitachi Solutions India Pvt Ltd': 'Hitachi Solutions', 'Honeywell Technologies': 'Honeywell', 'ICON plc': 'ICON',
  'ICON Strategic Solutions': 'ICON', 'Infineon Technologies': 'Infineon', 'KPMG India': 'KPMG',
  'Leucine - AI for Pharma': 'Leucine', 'LPL Financial Global Capability Center': 'LPL Financial',
  'Merck Healthcare': 'Merck Group', 'Merck Life Science': 'Merck Group', 'Micron Technology': 'Micron', "Moody's Corporation": "Moody's",
  'MSCI Inc.': 'MSCI', 'NewSpace Research and Technologies': 'NewSpace Research', 'NTT DATA, Inc.': 'NTT DATA',
  'R360 Group': 'R360', 'Renesas Electronics': 'Renesas', 'SambaNova Systems': 'SambaNova',
  'Southwest Airlines India Global Innovation Center': 'Southwest Airlines', 'Standard Chartered India': 'Standard Chartered',
  'Sumo India': 'Sumo Logic', 'Texas Instruments India': 'Texas Instruments', 'Toro Technology Center - India': 'Toro',
  'United Airlines India Knowledge Center': 'United Airlines', 'Vecmocon Technologies': 'Vecmocon',
  'Wabtec Corporation': 'Wabtec', 'WSP in India': 'WSP', 'Zensar Technologies': 'Zensar', 'ZF Group': 'ZF',
};

type Listed = { name: string; ats: string; token: string };
/** Words in the name of a firm that hires for others. */
const RECRUITER = /\b(staffing|recruit\w*|consult\w*|talent|hiring|placements?|manpower|pay ?roll|careers?|jobs?|hr)\b/i;

/** Every company in the file with the name we list it under: null when we cannot tell that it is the employer itself. */
export function companiesIn(data: unknown, employers: Listed[], feedHost: string): { company: string; token: string; name: string | null }[] {
  const known = new Map(employers.map(({ name }) => [plainCompany(name), name]));
  const listed = new Map(employers.flatMap((e) => (e.ats === 'feed' ? namesIn(e.token).map((name) => [name, e.name] as const) : [])));
  return companyNames(data).map((company) => {
    const token = company.replaceAll('|', '\\|');
    const name = OTHER_NAMES[company] ?? listed.get(company) ?? known.get(plainCompany(company));
    if (name || LEFT_OUT.has(company) || RECRUITER.test(company)) return { company, token, name: name ?? null };
    // A company nobody has looked at yet is taken when its postings are on a careers site in its own name.
    const word = plain(company).split(' ').find((part) => part.length > 2);
    const own = parseFeed(data, token, feedHost).jobs.some(({ applyUrl }) => {
      const { hostname } = new URL(applyUrl);
      return word && !LINKEDIN.test(applyUrl) && hostname.includes(word);
    });
    return { company, token, name: own ? company : null };
  });
}

function companyNames(data: unknown): string[] {
  const names = file.parse(data).jobs.map((item) => (item as { company?: unknown } | null)?.company);
  return [...new Set(names)].filter((name): name is string => typeof name === 'string');
}

/** The whole file, when this run has read it. */
export const feedFile = async (): Promise<unknown> => download;

/** Companies in the file that employers.ts does not have yet, so that someone can look at them. */
export async function newInFeed(employers: Listed[]): Promise<string[]> {
  return download ? unlisted(await download, employers) : [];
}

export function unlisted(data: unknown, employers: Listed[]): string[] {
  const known = new Set(employers.flatMap(({ name, ats, token }) => (ats === 'feed' ? [name, ...namesIn(token)] : [name])).map((name) => name.toLowerCase()));
  return companyNames(data)
    .filter((name) => !LEFT_OUT.has(name) && !OTHER_NAMES[name] && !known.has(name.toLowerCase()))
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

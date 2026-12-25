import { z } from 'zod';
import { getJson } from '../http.ts';
import { isStale, withSavedPages, type SavedPages } from './careers-page.ts';
import { htmlToText, readPostings, type Board, type Connector, type Listing } from './connector.ts';

// Oracle Recruiting: the public feed behind an employer's careers pages. `token` is the host and site in their
// address, as in <host>/hcmUI/CandidateExperience/en/sites/<site>: "ebcs.fa.em2.oraclecloud.com/CX_1".
// The list gives titles and places. The description needs one more request per posting, so only postings the
// filter could keep are opened, and what was opened is saved for a while.

const PAGE = 100;

const summary = z.object({
  Id: z.string(),
  Title: z.string(),
  PrimaryLocation: z.string().nullish(),
  PrimaryLocationCountry: z.string().nullish(),
  secondaryLocations: z.array(z.object({ Name: z.string().nullish(), CountryCode: z.string().nullish() })).nullish(),
});
type Summary = z.infer<typeof summary>;

const search = z.object({
  items: z
    .array(
      z.object({
        TotalJobsCount: z.number(),
        requisitionList: z.array(z.unknown()).nullish(),
        locationsFacet: z.array(z.object({ Id: z.number(), Name: z.string() })).nullish(),
      }),
    )
    .min(1),
});

const html = z.string().nullish();
const posting = summary.extend({
  ExternalPostedStartDate: z.string().nullish(),
  JobSchedule: z.string().nullish(),
  WorkplaceType: z.string().nullish(),
  ExternalDescriptionStr: html,
  ExternalResponsibilitiesStr: html,
  ExternalQualificationsStr: html,
  ShortDescriptionStr: html,
});

const textOf = (...parts: (string | null | undefined)[]) =>
  parts
    .map((part) => (part ? htmlToText(part) : ''))
    .filter(Boolean)
    .join('\n\n');

export const toListing = (job: Summary): Listing => {
  const others = job.secondaryLocations ?? [];
  const countries = [job.PrimaryLocationCountry, ...others.map((place) => place.CountryCode)].filter(Boolean);
  return {
    title: job.Title,
    locations: [job.PrimaryLocation, ...others.map((place) => place.Name)].filter((name): name is string => !!name?.trim()),
    countryCode: countries.includes('IN') ? 'IN' : (countries[0] ?? null),
  };
};

export const oracle: Connector = async (token, isWanted) =>
  withSavedPages(token.replace('/', '-'), (saved) => readOracleSite(token, isWanted, saved));

/** Adds the postings it opens to `saved`, by their ID, and removes those that are no longer listed. */
export async function readOracleSite(
  token: string,
  isWanted: (listing: Listing) => boolean,
  saved: SavedPages = {},
  now = Date.now(),
): Promise<Board> {
  const [host, site] = token.split('/') as [string, string];
  const api = `https://${host}/hcmRestApi/resources/latest`;
  const find = async (finder: string) => {
    const query = `onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber=${site},${finder},sortBy=POSTING_DATES_DESC`;
    return search.parse(await getJson(`${api}/recruitingCEJobRequisitions?${query}`)).items[0]!;
  };

  // Places are numbered differently at each employer, so India's number is read first.
  const first = await find('facetsList=LOCATIONS,limit=1');
  if (first.TotalJobsCount === 0) throw new Error(`Oracle site "${token}" lists no jobs at all; check the address`);
  const india = first.locationsFacet?.find((place) => place.Name === 'India');
  if (!india) return { jobs: [], unreadable: 0, complete: true };

  const details: unknown[] = [];
  const listed = new Set<string>();
  let unreadable = 0;
  for (let offset = 0; ; offset += PAGE) {
    const { TotalJobsCount, requisitionList } = await find(`selectedLocationsFacet=${india.Id},limit=${PAGE},offset=${offset}`);
    for (const item of requisitionList ?? []) {
      const job = summary.safeParse(item);
      if (!job.success) unreadable++;
      if (!job.success || !isWanted(toListing(job.data)) || listed.has(job.data.Id)) continue;
      listed.add(job.data.Id);
      const known = saved[job.data.Id];
      if (known && !isStale(known, now)) {
        details.push(known.posting);
        continue;
      }
      const finder = `ById;Id=%22${encodeURIComponent(job.data.Id)}%22,siteNumber=${site}`;
      const detail = await getJson(`${api}/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=${finder}`).catch(() => null);
      const found = z.object({ items: z.array(z.unknown()).min(1) }).safeParse(detail);
      // A posting that fails is counted as unreadable, so the others are still used.
      if (found.success) {
        details.push(found.data.items[0]);
        saved[job.data.Id] = { openedAt: new Date(now).toISOString(), posting: found.data.items[0] };
      } else unreadable++;
    }
    if (offset + PAGE >= TotalJobsCount || !requisitionList?.length) break;
  }
  for (const id of Object.keys(saved)) if (!listed.has(id)) delete saved[id];
  const board = parseOracle(token, details);
  board.unreadable += unreadable;
  board.complete &&= unreadable === 0;
  return board;
}

export function parseOracle(token: string, postings: unknown[]): Board {
  const [host, site] = token.split('/');
  return readPostings(postings, (item) => {
    const job = posting.parse(item);
    const mode = job.WorkplaceType?.toLowerCase() ?? '';
    return {
      externalId: job.Id,
      ...toListing(job),
      commitment: job.JobSchedule || null,
      workMode: mode.includes('hybrid') ? 'hybrid' : mode.includes('remote') ? 'remote' : mode.includes('on-site') ? 'onsite' : null,
      applyUrl: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${encodeURIComponent(job.Id)}`,
      // Some employers, such as Honeywell, fill in only the short text that introduces the job in lists.
      description:
        textOf(job.ExternalDescriptionStr, job.ExternalResponsibilitiesStr, job.ExternalQualificationsStr) ||
        textOf(job.ShortDescriptionStr),
      postedAt: job.ExternalPostedStartDate ? new Date(job.ExternalPostedStartDate).toISOString() : null,
    };
  });
}

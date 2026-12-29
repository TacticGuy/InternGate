import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { citiesIn, jobSlug, type RawJob, type SiteData, type SiteListing } from '@interngate/core';
import type { Board } from './connectors/connector.ts';
import { savedReading, type SavedDetails } from './details.ts';
import type { Employer } from './employers.ts';
import type { explainer } from './explanations.ts';
import { judge, TOO_MANY_YEARS } from './filter.ts';

export const OUT = new URL('../out/', import.meta.url);
export const BOARDS = new URL('boards.json', OUT);
const DETAILS = new URL('details.json', OUT);
export const SITE_DATA = new URL('../../web/src/data/jobs.json', import.meta.url);

/** `fetchedAt` is when the board was last read in full; older copies lack it. */
export type BoardResult = Employer & Board & {
  error?: string;
  fetchedAt?: string;
  /** Roles from the job file that the employer's own board lacks (see fill.ts). */
  filled?: boolean;
};

/** How long a board that cannot be read keeps showing its last good copy. After that its roles are taken down. */
export const KEEP_FAILED_DAYS = 3;

/**
 * A board that fails to load keeps its last good copy for a few days, so one bad day does not empty it.
 * `previousAt` stands in for `fetchedAt` on copies saved before it existed.
 */
export function keepLastGood(fresh: BoardResult[], previous: BoardResult[], previousAt: string, now: Date): BoardResult[] {
  const oldest = now.getTime() - KEEP_FAILED_DAYS * 24 * 60 * 60 * 1000;
  return fresh.map((board) => {
    if (!board.error) return board;
    const last = previous.find((b) => b.ats === board.ats && b.token === board.token);
    const lastAt = last?.fetchedAt ?? previousAt;
    if (!last?.jobs.length || Date.parse(lastAt) < oldest) return board;
    return { ...board, jobs: last.jobs, unreadable: last.unreadable, complete: false, fetchedAt: lastAt };
  });
}

export const readBoards = async (): Promise<BoardResult[]> => JSON.parse(await readFile(BOARDS, 'utf8'));

export async function readDetails(): Promise<SavedDetails> {
  try {
    return JSON.parse(await readFile(DETAILS, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

export const writeDetails = (details: SavedDetails) => writeFile(DETAILS, JSON.stringify(details));

/** Postings the AI could not read, by `detailsKey`, with the number of runs that failed on each. */
export type Failures = Record<string, number>;
const FAILURES = new URL('failures.json', OUT);
/** A posting that failed on this many runs is skipped until it changes, so it cannot use up every run. */
export const GIVE_UP_AFTER = 6;

export const readFailures = (): Promise<Failures> =>
  readFile(FAILURES, 'utf8').then(JSON.parse, (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return {};
    throw error;
  });
export const writeFailures = (failures: Failures) => writeFile(FAILURES, JSON.stringify(failures));

export async function writeSiteData(data: SiteData): Promise<void> {
  await mkdir(new URL('.', SITE_DATA), { recursive: true });
  await writeFile(SITE_DATA, JSON.stringify(data));
}

/** The same posting always gets the same ID, whatever its title becomes. */
const shortId = ({ ats, token }: Employer, { externalId }: RawJob) =>
  createHash('sha256').update([ats, token, externalId].join('\n')).digest('hex').slice(0, 8);

/** Every role the site shows, with the posting it came from. */
export function pickListings(
  boards: BoardResult[],
  checkedAt: string,
  details: SavedDetails,
  explain?: ReturnType<typeof explainer>,
): { job: RawJob; listing: SiteListing }[] {
  const picked = new Map<string, { job: RawJob; listing: SiteListing }>();
  for (const board of boards) {
    for (const job of board.jobs) {
      const verdict = judge(job, undefined, board.ats === 'feed');
      if (!verdict.keep) continue;

      const read = savedReading(details, job);
      const type = verdict.employmentType;
      const minYears = verdict.minYears ?? read?.experienceYears?.value.min ?? null;
      if (type === 'fulltime' && minYears !== null && minYears >= TOO_MANY_YEARS) continue;
      if (read?.deadline && read.deadline.value < checkedAt.slice(0, 10)) continue;

      const borrowed = read ? null : (explain?.(board.name, board.ats === 'feed', job) ?? null);
      const cities = citiesIn(job.locations);
      // A few employers enter a date that has not come yet. It says nothing about when the job was posted.
      const postedAt = job.postedAt && job.postedAt <= checkedAt ? job.postedAt : null;
      // An employer that posts the same role twice in the same place shows it once, with its newest posting.
      const key = [board.name, job.title, ...(cities.length ? cities : job.locations)].join('|').toLowerCase();
      const previous = picked.get(key);
      if (previous && (previous.listing.postedAt ?? '') >= (postedAt ?? '')) continue;
      picked.set(key, {
        job,
        listing: {
          slug: jobSlug({ company: board.name, title: job.title, shortId: shortId(board, job) }),
          company: board.name,
          title: job.title,
          type,
          minYears,
          cities,
          place: job.locations[0] ?? null,
          remote: job.workMode === 'remote',
          postedAt,
          url: job.applyUrl,
          source: board.ats,
          details: read ?? borrowed,
          ...(borrowed && { borrowed: true }),
        },
      });
    }
  }
  return [...picked.values()];
}

export const toSiteData = (
  boards: BoardResult[],
  checkedAt: string,
  details: SavedDetails,
  explain?: ReturnType<typeof explainer>,
): SiteData => ({
  checkedAt,
  listings: pickListings(boards, checkedAt, details, explain).map(({ listing }) => listing),
});

/** How much smaller the site may get in one run before it is held back. Sites rarely lose this many roles in a day. */
export const MOST_LOST = 0.3;

/** Why the site should not be published, or null when it looks sound. `last` is the count last published. */
export function publishProblem(site: SiteData, last: number | null): string | null {
  const now = site.listings.length;
  if (!now) return 'The site has no roles.';
  if (last !== null && now < last * (1 - MOST_LOST))
    return `The site would drop from ${last} roles to ${now}. Check the survey's failures before publishing.`;
  return null;
}

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { citiesIn, jobSlug, type JobDetails, type RawJob, type SiteData, type SiteListing } from '@interngate/core';
import type { Board } from './connectors/connector.ts';
import { detailsKey } from './details.ts';
import type { Employer } from './employers.ts';
import { judge, TOO_MANY_YEARS } from './filter.ts';

export const OUT = new URL('../out/', import.meta.url);
export const BOARDS = new URL('boards.json', OUT);
const DETAILS = new URL('details.json', OUT);
const SITE_DATA = new URL('../../web/src/data/jobs.json', import.meta.url);

export type BoardResult = Employer & Board & { error?: string };
/** What the AI read, by `detailsKey`. */
export type SavedDetails = Record<string, JobDetails>;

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
): { job: RawJob; listing: SiteListing }[] {
  const picked = new Map<string, { job: RawJob; listing: SiteListing }>();
  for (const board of boards) {
    for (const job of board.jobs) {
      const verdict = judge(job);
      if (!verdict.keep) continue;

      const read = details[detailsKey(job)] ?? null;
      const type = verdict.employmentType;
      const minYears = verdict.minYears ?? read?.experienceYears?.value.min ?? null;
      if (type === 'fulltime' && minYears !== null && minYears >= TOO_MANY_YEARS) continue;
      if (read?.deadline && read.deadline.value < checkedAt.slice(0, 10)) continue;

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
          details: read,
        },
      });
    }
  }
  return [...picked.values()];
}

export const toSiteData = (boards: BoardResult[], checkedAt: string, details: SavedDetails): SiteData => ({
  checkedAt,
  listings: pickListings(boards, checkedAt, details).map(({ listing }) => listing),
});

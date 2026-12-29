// Adds the roles that are in the job file (see connectors/feed.ts) and nowhere on the employers' own boards, so that
// a posting we failed to find ourselves is still listed. The employer's own copy always comes first.
import { citiesIn, type RawJob } from '@interngate/core';
import { companiesIn, parseFeed } from './connectors/feed.ts';
import { address, plain } from './explanations.ts';
import { judge, statedYears, TOO_MANY_YEARS, type Rejection } from './filter.ts';
import type { BoardResult } from './site.ts';

export function fillGaps(data: unknown, feedHost: string, boards: BoardResult[], fetchedAt: string): BoardResult[] {
  const read = boards.filter((board) => !board.filled);
  const byName = Map.groupBy(read, (board) => board.name);
  return companiesIn(data, read, feedHost).flatMap(({ token, name }) => {
    if (!name) return [];
    const own = byName.get(name) ?? [];
    const isListed = finder(own, ['not-engineering']);
    // Where the file states few enough years, our reading of a long posting's text was wrong.
    const isListedAsJunior = finder(own, ['not-engineering', 'too-much-experience']);
    const { jobs, unreadable } = parseFeed(data, token, feedHost);
    const missing = jobs.filter((job) => ((statedYears(job) ?? TOO_MANY_YEARS) < TOO_MANY_YEARS ? !isListedAsJunior(job) : !isListed(job)));
    return missing.length ? [{ name, ats: 'feed' as const, token, jobs: missing, unreadable, complete: false, filled: true, fetchedAt }] : [];
  });
}

/** Tells whether an employer's boards already have a posting: the same address, job number, or title and city. */
function finder(own: BoardResult[], overruled: Rejection[]) {
  // One that our own rules turned down is not on the site, so the file's copy may still be added.
  const seen = own.flatMap((board) =>
    board.jobs.filter((job) => {
      const verdict = judge(job, undefined, board.ats === 'feed');
      return verdict.keep || !overruled.includes(verdict.reason);
    }),
  );
  const links = new Set(seen.flatMap(({ applyUrl }) => linkKeys(applyUrl)));
  const places = Map.groupBy(seen, (job) => plain(job.title));
  return (job: RawJob): boolean => {
    if (linkKeys(job.applyUrl).some((key) => links.has(key))) return true;
    const cities = citiesIn(job.locations);
    return (places.get(plain(job.title)) ?? []).some((other) => {
      const others = citiesIn(other.locations);
      return !cities.length || !others.length || cities.some((city) => others.includes(city));
    });
  };
}

/** The address, and any long number in it: one posting's address often differs between lists, its job number does not. */
const linkKeys = (url: string) => [address(url), ...(url.match(/\d{5,}/g) ?? [])].filter((key) => key !== null);

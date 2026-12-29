// Reads every employer's board, reports how many roles pass the filter and gives them to the local site.
// Stores nothing in the database.
//   npm run survey              fetch, then report
//   npm run survey -- --cached  report again on the last fetch, after changing a filter rule
//   npm run survey -- --ats workday  fetch one ATS again and keep the last fetch of the others
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { dropClosed } from './closed.ts';
import { connectors } from './connectors/index.ts';
import { feedFile, newInFeed } from './connectors/feed.ts';
import { employers } from './employers.ts';
import { explainer, explanationsIn, readExplanations, writeExplanations } from './explanations.ts';
import { fillGaps } from './fill.ts';
import { judge, rejectListing } from './filter.ts';
import { tooManyFailed, warn } from './alarm.ts';
import { BOARDS, keepLastGood, KEEP_FAILED_DAYS, OUT, readBoards, readDetails, toSiteData, writeSiteData, type BoardResult } from './site.ts';


const { values: options } = parseArgs({ options: { cached: { type: 'boolean' }, ats: { type: 'string' } } });
if (options.ats && !(options.ats in connectors)) throw new Error(`Unknown ATS: ${options.ats}`);

/** These employers each have a site or server of their own, so several can be read at once without hurrying any of them. */
const OWN_SITES = new Set(['careers-page', 'oracle', 'phenom']);
const SITES_AT_ONCE = 8;

async function fetchBoards(): Promise<BoardResult[]> {
  const now = new Date();
  const chosen = employers.filter((e) => !options.ats || e.ats === options.ats);
  const previous = await readBoards().catch(() => []);
  const previousAt = await stat(BOARDS).then((s) => s.mtime.toISOString(), () => now.toISOString());
  const unchanged = options.ats ? previous.filter((b) => b.ats !== options.ats) : [];
  // One request at a time per ATS; different ATSs run side by side.
  const groups = Object.values(
    Object.groupBy(chosen, (e, i) => (OWN_SITES.has(e.ats) ? `own-site-${i % SITES_AT_ONCE}` : e.ats)),
  );
  const results = await Promise.all(
    groups.map(async (group) => {
      const done: BoardResult[] = [];
      for (const employer of group ?? []) {
        try {
          const board = await connectors[employer.ats](employer.token, (l) => !rejectListing(l));
          done.push({ ...employer, ...board, fetchedAt: now.toISOString() });
        } catch (error) {
          done.push({ ...employer, jobs: [], unreadable: 0, complete: false, error: (error as Error).message });
        }
      }
      return done;
    }),
  );
  await mkdir(OUT, { recursive: true });
  let boards = [...unchanged, ...keepLastGood(results.flat(), previous, previousAt, now)];
  if (!options.ats || options.ats === 'feed') {
    const jobFile = await feedFile().catch(() => undefined);
    const oldest = now.getTime() - KEEP_FAILED_DAYS * 24 * 60 * 60 * 1000;
    boards.push(
      ...(jobFile
        ? fillGaps(jobFile, new URL(process.env.JOB_FEED_URL!).hostname, boards, now.toISOString())
        : previous.filter((b) => b.filled && Date.parse(b.fetchedAt!) >= oldest)),
    );
    boards = await dropClosed(boards);
  }
  await writeFile(BOARDS, JSON.stringify(boards));
  return boards;
}

const boards = options.cached ? await readBoards() : await fetchBoards();

const reasons: Record<string, number> = {};
const kept = boards.flatMap((board) =>
  board.jobs.flatMap((job) => {
    const verdict = judge(job, undefined, board.ats === 'feed');
    if (!verdict.keep) {
      reasons[verdict.reason] = (reasons[verdict.reason] ?? 0) + 1;
      return [];
    }
    const { keep: _, ...facts } = verdict;
    return [{ company: board.name, title: job.title, ...facts, locations: job.locations, url: job.applyUrl }];
  }),
);
await writeFile(new URL('kept.json', OUT), JSON.stringify(kept, null, 1));

// A failed download leaves the last explanations in place.
const jobFile = await feedFile().catch(() => undefined);
if (jobFile) await writeExplanations(explanationsIn(jobFile));
const site = toSiteData(boards, (await stat(BOARDS)).mtime.toISOString(), await readDetails(), explainer(await readExplanations()));
await writeSiteData(site);

const internships = kept.filter((j) => j.employmentType === 'internship').length;
const unstated = kept.filter((j) => j.employmentType === 'fulltime' && j.minYears === null).length;
const failed = boards.filter((b) => b.error);
const filled = new Set(boards.filter((b) => b.filled).flatMap((b) => b.jobs.map((j) => j.applyUrl)));

console.table(
  Object.entries(Object.groupBy(kept, (j) => j.company))
    .map(([company, jobs]) => ({ company, kept: jobs!.length }))
    .sort((a, b) => b.kept - a.kept),
);
console.log(`Boards read: ${boards.filter((b) => !b.filled && !b.error).length} of ${boards.filter((b) => !b.filled).length}`);
console.log(`Postings read: ${boards.reduce((n, b) => n + b.jobs.length, 0)}`);
console.log(`Unreadable postings: ${boards.reduce((n, b) => n + b.unreadable, 0)}`);
console.log('Rejected:', reasons);
console.log(`Kept: ${kept.length} at ${new Set(kept.map((j) => j.company)).size} employers`);
console.log(`  Internships: ${internships}`);
console.log(`  Full-time, under 3 years stated: ${kept.length - internships - unstated}`);
console.log(`  Full-time, experience not stated: ${unstated}`);
console.log(`Given to the site: ${site.listings.length}, after merging repeated postings`);
console.log(`  From the job file, missing on the employers' own boards: ${site.listings.filter((l) => filled.has(l.url)).length}`);
console.log(`  With another site's explanation until ours is ready: ${site.listings.filter((l) => l.borrowed).length}`);
console.log(`  With no explanation: ${site.listings.filter((l) => !l.details).length}`);
const unknown = jobFile ? await newInFeed(employers) : [];
if (unknown.length) console.log(`In the job file but not in employers.ts, ${unknown.length}: ${unknown.join('; ')}`);
// The run fails only when many boards do. Each failure is listed either way.
for (const board of failed) {
  const shown = board.jobs.length ? `showing its copy from ${board.fetchedAt}` : 'its roles are not shown';
  console.error(`FAILED ${board.name} (${board.ats}/${board.token}), ${shown}: ${board.error}`);
}
if (failed.length) {
  console.error(`Boards that keep failing are taken down after ${KEEP_FAILED_DAYS} days.`);
  const gone = failed.filter((b) => !b.jobs.length).map((b) => `${b.name} (${b.error!.split('\n')[0]!.slice(0, 80)})`);
  warn(`${failed.length} of ${boards.length} boards could not be read. Not shown on the site: ${gone.join('; ') || 'none'}`);
}
if (tooManyFailed(failed.length, boards.length)) process.exitCode = 1;

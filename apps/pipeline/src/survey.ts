// Reads every employer's board, reports how many roles pass the filter and gives them to the local site.
// Stores nothing in the database.
//   npm run survey              fetch, then report
//   npm run survey -- --cached  report again on the last fetch, after changing a filter rule
//   npm run survey -- --ats workday  fetch one ATS again and keep the last fetch of the others
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { connectors } from './connectors/index.ts';
import { employers } from './employers.ts';
import { judge, rejectListing } from './filter.ts';
import { BOARDS, OUT, readBoards, readDetails, toSiteData, writeSiteData, type BoardResult } from './site.ts';


const { values: options } = parseArgs({ options: { cached: { type: 'boolean' }, ats: { type: 'string' } } });
if (options.ats && !(options.ats in connectors)) throw new Error(`Unknown ATS: ${options.ats}`);

async function fetchBoards(): Promise<BoardResult[]> {
  const chosen = employers.filter((e) => !options.ats || e.ats === options.ats);
  const unchanged = options.ats ? (await readBoards()).filter((b) => b.ats !== options.ats) : [];
  // One request at a time per ATS; different ATSs run side by side.
  const groups = Object.values(Object.groupBy(chosen, (e) => e.ats));
  const results = await Promise.all(
    groups.map(async (group) => {
      const done: BoardResult[] = [];
      for (const employer of group ?? []) {
        try {
          done.push({ ...employer, ...(await connectors[employer.ats](employer.token, (l) => !rejectListing(l))) });
        } catch (error) {
          done.push({ ...employer, jobs: [], unreadable: 0, complete: false, error: (error as Error).message });
        }
      }
      return done;
    }),
  );
  await mkdir(OUT, { recursive: true });
  const boards = [...unchanged, ...results.flat()];
  await writeFile(BOARDS, JSON.stringify(boards));
  return boards;
}

const boards = options.cached ? await readBoards() : await fetchBoards();

const reasons: Record<string, number> = {};
const kept = boards.flatMap((board) =>
  board.jobs.flatMap((job) => {
    const verdict = judge(job);
    if (!verdict.keep) {
      reasons[verdict.reason] = (reasons[verdict.reason] ?? 0) + 1;
      return [];
    }
    const { keep: _, ...facts } = verdict;
    return [{ company: board.name, title: job.title, ...facts, locations: job.locations, url: job.applyUrl }];
  }),
);
await writeFile(new URL('kept.json', OUT), JSON.stringify(kept, null, 1));

const site = toSiteData(boards, (await stat(BOARDS)).mtime.toISOString(), await readDetails());
await writeSiteData(site);

const internships = kept.filter((j) => j.employmentType === 'internship').length;
const unstated = kept.filter((j) => j.employmentType === 'fulltime' && j.minYears === null).length;
const failed = boards.filter((b) => b.error);

console.table(
  Object.entries(Object.groupBy(kept, (j) => j.company))
    .map(([company, jobs]) => ({ company, kept: jobs!.length }))
    .sort((a, b) => b.kept - a.kept),
);
console.log(`Boards read: ${boards.length - failed.length} of ${boards.length}`);
console.log(`Postings read: ${boards.reduce((n, b) => n + b.jobs.length, 0)}`);
console.log(`Unreadable postings: ${boards.reduce((n, b) => n + b.unreadable, 0)}`);
console.log('Rejected:', reasons);
console.log(`Kept: ${kept.length} at ${new Set(kept.map((j) => j.company)).size} employers`);
console.log(`  Internships: ${internships}`);
console.log(`  Full-time, under 3 years stated: ${kept.length - internships - unstated}`);
console.log(`  Full-time, experience not stated: ${unstated}`);
console.log(`Given to the site: ${site.listings.length}, after merging repeated postings`);
for (const board of failed) console.error(`FAILED ${board.name} (${board.ats}/${board.token}): ${board.error}`);
if (failed.length) process.exitCode = 1;

// Reads every employer's board and reports how many roles pass the filter. Stores nothing in the database.
//   npm run survey              fetch, then report
//   npm run survey -- --cached  report again on the last fetch, after changing a filter rule
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import type { RawJob } from '@interngate/core';
import { connectors } from './connectors/index.ts';
import { employers, type Employer } from './employers.ts';
import { judge } from './filter.ts';

const OUT = new URL('../out/', import.meta.url);
const CACHE = new URL('boards.json', OUT);
const PAUSE_MS = 1_000; // Lever's robots.txt asks for one second between requests.

type Result = Employer & { jobs: RawJob[]; unreadable: number; error?: string };

async function fetchBoards(): Promise<Result[]> {
  // One request at a time per ATS; different ATSs run side by side.
  const groups = Object.values(Object.groupBy(employers, (e) => e.ats));
  const results = await Promise.all(
    groups.map(async (group) => {
      const done: Result[] = [];
      for (const employer of group ?? []) {
        try {
          done.push({ ...employer, ...(await connectors[employer.ats](employer.token)) });
        } catch (error) {
          done.push({ ...employer, jobs: [], unreadable: 0, error: (error as Error).message });
        }
        await sleep(PAUSE_MS);
      }
      return done;
    }),
  );
  await mkdir(OUT, { recursive: true });
  await writeFile(CACHE, JSON.stringify(results.flat()));
  return results.flat();
}

const boards: Result[] = process.argv.includes('--cached')
  ? JSON.parse(await readFile(CACHE, 'utf8'))
  : await fetchBoards();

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
for (const board of failed) console.error(`FAILED ${board.name} (${board.ats}/${board.token}): ${board.error}`);
if (failed.length) process.exitCode = 1;

// Run before publishing: refuses a site that lost too many roles at once, as when several boards failed.
// Remembers the count it approved, for the next run to compare against.
//   npm run check-site
import { readFile, writeFile } from 'node:fs/promises';
import type { SiteData } from '@interngate/core';
import { OUT, publishProblem, SITE_DATA } from './site.ts';

const APPROVED = new URL('approved.json', OUT);

const site: SiteData = JSON.parse(await readFile(SITE_DATA, 'utf8'));
const last: number | null = await readFile(APPROVED, 'utf8').then((text) => JSON.parse(text).listings, () => null);
const problem = publishProblem(site, last);
const unread = site.listings.filter((l) => !l.details).length;

console.log(`${site.listings.length} roles, ${unread} not read by the AI yet. Last approved: ${last ?? 'none'}.`);
if (problem) {
  console.error(problem);
  process.exitCode = 1;
} else {
  await writeFile(APPROVED, JSON.stringify({ listings: site.listings.length, checkedAt: site.checkedAt }));
}

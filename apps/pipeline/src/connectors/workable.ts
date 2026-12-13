import type { RawJob } from '@interngate/core';
import { z } from 'zod';
import { getJson } from '../http.ts';
import { htmlToText, readPostings, type Board, type Connector } from './connector.ts';

// https://workable.readme.io/reference/jobs-1
//
// On hold: on 13 December 2026 Workable answered HTTP 429 after about 40 requests, and again 30 minutes later, so
// no employer in employers.ts uses this yet. PLAN.md section 3 has the details. Do not work around the refusal.
const boardResponse = z.object({ jobs: z.array(z.unknown()) });

const posting = z.object({
  shortcode: z.string(),
  title: z.string(),
  // The documentation describes `url` and `application_url` the wrong way round. `url` is the job page.
  url: z.string(),
  employment_type: z.string().nullish(),
  telecommuting: z.boolean().nullish(),
  published_on: z.iso.date().nullish(),
  description: z.string(),
  locations: z.array(
    z.object({
      city: z.string().nullish(),
      region: z.string().nullish(),
      country: z.string().nullish(),
      countryCode: z.string().nullish(),
      hidden: z.boolean().nullish(),
    }),
  ),
});

export const workable: Connector = async (token) =>
  parseWorkable(await getJson(`https://www.workable.com/api/accounts/${encodeURIComponent(token)}?details=true`));

export function parseWorkable(response: unknown): Board {
  const board = readPostings(boardResponse.parse(response).jobs, (item) => {
    const job = posting.parse(item);
    // A hidden location is one the employer chose not to show on the job page.
    const places = job.locations.filter((l) => !l.hidden);
    return {
      externalId: job.shortcode,
      title: job.title,
      locations: places.map((l) => [l.city, l.region, l.country].filter(Boolean).join(', ')).filter(Boolean),
      countryCode: places.some((l) => l.countryCode === 'IN') ? 'IN' : null,
      commitment: job.employment_type || null,
      // False only means "not fully remote": the job could be on site or hybrid.
      workMode: job.telecommuting ? 'remote' : null,
      applyUrl: job.url,
      description: htmlToText(job.description),
      postedAt: job.published_on ? `${job.published_on}T00:00:00Z` : null,
    };
  });

  // One real board repeated 63 of its 230 job IDs. Rows with the same ID become one job with all their locations.
  const byId = new Map<string, RawJob>();
  for (const job of board.jobs) {
    const first = byId.get(job.externalId);
    if (!first) {
      byId.set(job.externalId, job);
      continue;
    }
    first.locations = [...new Set([...first.locations, ...job.locations])];
    first.countryCode ??= job.countryCode;
  }
  return { ...board, jobs: [...byId.values()] };
}

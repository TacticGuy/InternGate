import { z } from 'zod';
import { getJson } from '../http.ts';
import { htmlToText, readPostings, type Board, type Connector } from './connector.ts';

// Amazon's own careers site. Its search returns every job in full, so no job page is opened.
// `token` is the three-letter country the search is limited to: "IND".

const PAGE = 100;
const SITE = 'https://www.amazon.jobs';

const page = z.object({ hits: z.number(), jobs: z.array(z.unknown()) });
const posting = z.object({
  id_icims: z.string(),
  title: z.string(),
  city: z.string().nullish(),
  state: z.string().nullish(),
  country_code: z.string(),
  job_path: z.string().startsWith('/'),
  job_schedule_type: z.string().nullish(),
  posted_date: z.string().nullish(),
  description: z.string(),
  basic_qualifications: z.string().nullish(),
  preferred_qualifications: z.string().nullish(),
});

export const amazon: Connector = async (token) => {
  const found = new Map<unknown, unknown>();
  let hits = 0;
  for (let offset = 0; ; offset += PAGE) {
    const query = `normalized_country_code%5B%5D=${token}&sort=recent&result_limit=${PAGE}&offset=${offset}`;
    const answer = page.parse(await getJson(`${SITE}/en/search.json?${query}`));
    hits = answer.hits;
    // A job added during the read moves the others down a place, so one can be listed twice.
    for (const job of answer.jobs) found.set((job as { id_icims?: unknown } | null)?.id_icims ?? job, job);
    if (offset + PAGE >= hits || !answer.jobs.length) break;
  }
  if (!hits) throw new Error(`Amazon lists no jobs for "${token}"`);
  const board = parseAmazon([...found.values()]);
  board.complete &&= found.size >= hits;
  return board;
};

export function parseAmazon(postings: unknown[]): Board {
  return readPostings(postings, (item) => {
    const job = posting.parse(item);
    const posted = job.posted_date ? new Date(`${job.posted_date} UTC`) : null;
    const part = (title: string, html: string | null | undefined) => (html ? `${title}\n${htmlToText(html)}` : '');
    return {
      externalId: job.id_icims,
      title: job.title,
      locations: [[job.city, job.state].filter(Boolean).join(', ')].filter(Boolean),
      countryCode: job.country_code === 'IND' ? 'IN' : null,
      commitment: job.job_schedule_type || null,
      workMode: null,
      applyUrl: `${SITE}${job.job_path}`,
      description: [
        htmlToText(job.description),
        part('Basic qualifications', job.basic_qualifications),
        part('Preferred qualifications', job.preferred_qualifications),
      ]
        .filter(Boolean)
        .join('\n\n'),
      postedAt: posted && !Number.isNaN(posted.getTime()) ? posted.toISOString() : null,
    };
  });
}

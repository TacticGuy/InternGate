import { z } from 'zod';
import { getJson } from '../http.ts';
import { readPostings, type Board, type Connector } from './connector.ts';

// https://developers.ashbyhq.com/docs/public-job-posting-api
const boardResponse = z.object({ jobs: z.array(z.unknown()) });

const address = z.object({ addressCountry: z.string().nullish() }).nullish();
const posting = z.object({
  id: z.string(),
  title: z.string(),
  location: z.string().nullish(),
  address: z.object({ postalAddress: address }).nullish(),
  secondaryLocations: z.array(z.object({ location: z.string(), address: z.unknown() })).nullish(),
  employmentType: z.string().nullish(),
  workplaceType: z.string().nullish(),
  publishedAt: z.string().nullish(),
  jobUrl: z.string(),
  descriptionPlain: z.string(),
});

const WORK_MODES: Record<string, string> = { OnSite: 'onsite', Hybrid: 'hybrid', Remote: 'remote' };

export const ashby: Connector = async (token) =>
  parseAshby(await getJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}`));

export function parseAshby(response: unknown): Board {
  // An unlisted job is meant to be reached only by its direct link, so it is not ours to show.
  const listed = boardResponse
    .parse(response)
    .jobs.filter((job) => (job as { isListed?: unknown } | null)?.isListed !== false);

  return readPostings(listed, (item) => {
    const job = posting.parse(item);
    const country = job.address?.postalAddress?.addressCountry;
    return {
      externalId: job.id,
      title: job.title,
      locations: [job.location, ...(job.secondaryLocations ?? []).map((l) => l.location)]
        .map((l) => l?.trim())
        .filter(Boolean),
      countryCode: country && /^(india|in)$/i.test(country.trim()) ? 'IN' : null,
      commitment: job.employmentType || null,
      workMode: WORK_MODES[job.workplaceType ?? ''] ?? null,
      applyUrl: job.jobUrl,
      description: job.descriptionPlain,
      postedAt: job.publishedAt ?? null,
    };
  });
}

import { z } from 'zod';
import { getJson } from '../http.ts';
import { readPostings, type Connector } from './connector.ts';

// For employers whose own page offers no list we can read. A job site that let us use its public job file lists
// them there; the file's address is the setting JOB_FEED_URL. `token` is the employer's name in the file.
//
// Only facts are taken: title, place, date, requirements and the employer's own link. The file's summaries are
// that site's writing, so they are left out.

const file = z.object({ jobs: z.array(z.unknown()) });
const job = z.object({
  id: z.string(),
  title: z.string(),
  /** The employer's own title, where the file shows a shortened one. */
  slugTitle: z.string().nullish(),
  employmentType: z.string().nullish(),
  location: z.string().nullish(),
  region: z.string().nullish(),
  experience: z.string().nullish(),
  requirements: z.object({ required: z.array(z.array(z.string())).nullish() }).nullish().catch(null),
  keySkills: z.array(z.string()).nullish().catch(null),
  postedAt: z.number().nullish(),
  url: z.string(),
});

export const feed: Connector = async (token) => {
  const address = process.env.JOB_FEED_URL;
  if (!address) throw new Error('JOB_FEED_URL is not set (see README.md)');
  return parseFeed(await getJson(address), token, new URL(address).hostname);
};

/** `feedHost` is the site the file came from. A link back to it is not the employer's own, so that job is unreadable. */
export function parseFeed(data: unknown, company: string, feedHost: string) {
  const own = file.parse(data).jobs.filter((item) => (item as { company?: unknown } | null)?.company === company);
  // Far more likely a changed file than an employer that closed every role at once.
  if (!own.length) throw new Error(`The job file lists nothing for ${company}`);

  return readPostings(own, (item) => {
    const { requirements, ...posting } = job.parse(item);
    const link = new URL(posting.url);
    if (link.protocol !== 'https:' || link.hostname.endsWith(feedHost)) throw new Error(`Not the employer's link: ${link}`);
    return {
      externalId: posting.id,
      title: posting.slugTitle || posting.title,
      locations: posting.location ? [posting.location] : [],
      countryCode: posting.region || null,
      commitment: posting.employmentType === 'intern' ? 'Intern' : null,
      workMode: null,
      applyUrl: link.href,
      description: [
        posting.experience && `Experience: ${posting.experience}`,
        ...(requirements?.required ?? []).map((parts) => parts.join(': ')),
        posting.keySkills?.length && `Skills: ${posting.keySkills.join(', ')}`,
      ]
        .filter(Boolean)
        .join('\n'),
      postedAt: posting.postedAt ? new Date(posting.postedAt).toISOString() : null,
    };
  });
}

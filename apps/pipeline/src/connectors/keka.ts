import { z } from 'zod';
import { getJson } from '../http.ts';
import { htmlToText, readPostings, type Board, type Connector } from './connector.ts';

// Keka is an Indian HR system. Each customer's careers page loads one public list with every open job in full.
// `token` is the name in the page's address, as in <token>.keka.com/careers.

const posting = z.object({
  id: z.number(),
  title: z.string(),
  description: z.string(),
  experience: z.string().nullish(),
  jobLocations: z
    .array(z.object({ name: z.string().nullish(), city: z.string().nullish(), state: z.string().nullish(), countryCode: z.string().nullish() }))
    .nullish(),
  publishedOn: z.string().nullish(),
});

export const keka: Connector = async (token) =>
  parseKeka(token, z.array(z.unknown()).parse(await getJson(`https://${token}.keka.com/careers/api/jobs/default/active`)));

export function parseKeka(token: string, postings: unknown[]): Board {
  return readPostings(postings, (item) => {
    const job = posting.parse(item);
    const places = job.jobLocations ?? [];
    const countries = places.map((place) => place.countryCode?.toUpperCase()).filter(Boolean);
    const experience = job.experience?.trim();
    return {
      externalId: String(job.id),
      title: job.title,
      locations: places.map((p) => [p.city || p.name, p.state].filter(Boolean).join(', ')).filter(Boolean),
      countryCode: countries.includes('IN') ? 'IN' : (countries[0] ?? null),
      commitment: null,
      workMode: null,
      applyUrl: `https://${token}.keka.com/careers/jobdetails/${job.id}`,
      // The experience is a field of its own, often without its unit, and the filter only reads the description.
      description: [experience && `Experience: ${experience}${/year|yr|month|fresher/i.test(experience) ? '' : ' years'}`, htmlToText(job.description)]
        .filter(Boolean)
        .join('\n\n'),
      postedAt: job.publishedOn ? new Date(job.publishedOn).toISOString() : null,
    };
  });
}

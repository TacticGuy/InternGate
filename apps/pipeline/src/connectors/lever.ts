import { z } from 'zod';
import { getJson } from '../http.ts';
import { htmlToText, readPostings, type Board, type Connector } from './connector.ts';

// https://github.com/lever/postings-api
const posting = z.object({
  id: z.string(),
  text: z.string(),
  hostedUrl: z.string(),
  createdAt: z.number().nullish(),
  country: z.string().nullish(),
  workplaceType: z.string().nullish(),
  categories: z.object({
    commitment: z.string().nullish(),
    location: z.string().nullish(),
    allLocations: z.array(z.string()).nullish(),
  }),
  descriptionPlain: z.string().nullish(),
  additionalPlain: z.string().nullish(),
  lists: z.array(z.object({ text: z.string(), content: z.string() })).nullish(),
});

const WORK_MODES: Record<string, string> = {
  'on-site': 'onsite',
  onsite: 'onsite',
  hybrid: 'hybrid',
  remote: 'remote',
};

export const lever: Connector = async (token) =>
  parseLever(await getJson(`https://api.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`));

export function parseLever(response: unknown): Board {
  return readPostings(z.array(z.unknown()).parse(response), (item) => {
    const job = posting.parse(item);
    const { allLocations, location, commitment } = job.categories;
    const places = allLocations?.length ? allLocations : location ? [location] : [];
    return {
      externalId: job.id,
      title: job.text,
      locations: places.map((s) => s.trim()).filter(Boolean),
      countryCode: job.country || null,
      commitment: commitment || null,
      workMode: WORK_MODES[job.workplaceType?.toLowerCase() ?? ''] ?? null,
      applyUrl: job.hostedUrl,
      description: [
        job.descriptionPlain,
        ...(job.lists ?? []).map((list) => `${list.text}\n${htmlToText(list.content)}`),
        job.additionalPlain,
      ]
        .filter(Boolean)
        .join('\n\n'),
      postedAt: job.createdAt ? new Date(job.createdAt).toISOString() : null,
    };
  });
}

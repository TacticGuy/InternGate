import { z } from 'zod';
import { getJson } from '../http.ts';
import { htmlToText, readPostings, type Board, type Connector } from './connector.ts';

// https://developers.greenhouse.io/job-board.html
const boardResponse = z.object({ jobs: z.array(z.unknown()) });

const posting = z.object({
  id: z.number(),
  title: z.string(),
  absolute_url: z.string(),
  location: z.object({ name: z.string().nullable() }).nullable(),
  first_published: z.string().nullish(),
  content: z.string(),
});

export const greenhouse: Connector = async (token) =>
  parseGreenhouse(
    await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`),
  );

export function parseGreenhouse(response: unknown): Board {
  return readPostings(boardResponse.parse(response).jobs, (item) => {
    const job = posting.parse(item);
    return {
      externalId: String(job.id),
      title: job.title,
      locations: (job.location?.name ?? '').split(/[;|]/).map((s) => s.trim()).filter(Boolean),
      countryCode: null,
      commitment: null,
      workMode: null,
      applyUrl: job.absolute_url,
      // The API escapes its HTML once more, so the first pass only uncovers the tags.
      description: htmlToText(htmlToText(job.content)),
      postedAt: job.first_published ?? null,
    };
  });
}

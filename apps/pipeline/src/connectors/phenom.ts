import { z } from 'zod';
import { getText, searchJson } from '../http.ts';
import { openJobPages, withSavedPages, type SavedPages } from './careers-page.ts';
import type { Board, Connector, Listing } from './connector.ts';

// Phenom builds careers sites for large employers. Their links do not name the place, so instead of the sitemap
// this asks the site's own search for its Indian jobs. Each job page is then read as on any other careers site.
// `token` is the site's address up to its language, as in "careers.cisco.com/global/en".

const PAGE = 100;

const found = z.object({
  refineSearch: z.object({
    totalHits: z.number(),
    data: z.object({
      jobs: z.array(
        z.object({
          title: z.string(),
          jobSeqNo: z.string(),
          location: z.string().nullish(),
          multi_location: z.array(z.string()).nullish().catch(null),
        }),
      ),
    }),
  }),
});

export const phenom: Connector = async (token, isWanted) =>
  withSavedPages(token.split('/')[0]!, (saved) => readPhenomSite(token, isWanted, searchJson, getText, saved));

export async function readPhenomSite(
  token: string,
  isWanted: (listing: Listing) => boolean,
  search: (url: string, query: unknown) => Promise<unknown>,
  getPage: (url: string) => Promise<string>,
  saved: SavedPages = {},
  now = Date.now(),
): Promise<Board> {
  const [host, country, language] = token.split('/') as [string, string, string];
  const listed = new Set<string>();
  const wanted = new Set<string>();
  let total = 0;
  for (let from = 0; ; from += PAGE) {
    const answer = await search(`https://${host}/widgets`, {
      ddoKey: 'refineSearch',
      lang: `${language}_${country}`,
      country,
      deviceType: 'desktop',
      pageName: 'search-results',
      siteType: 'external',
      sortBy: 'Most recent',
      keywords: '',
      global: true,
      jobs: true,
      counts: true,
      all_fields: ['country'],
      selected_fields: { country: ['India'] },
      from,
      size: PAGE,
    });
    const { totalHits, data } = found.parse(answer).refineSearch;
    total = totalHits;
    for (const job of data.jobs) {
      const url = `https://${token}/job/${encodeURIComponent(job.jobSeqNo)}`;
      listed.add(url);
      const locations = job.multi_location?.length ? job.multi_location : [job.location ?? ''].filter(Boolean);
      if (isWanted({ title: job.title, locations, countryCode: 'IN' })) wanted.add(url);
    }
    if (from + PAGE >= total || !data.jobs.length) break;
  }
  // Only employers with Indian jobs are listed here, so none at all most likely means that the site has changed.
  if (!total) throw new Error(`Phenom site "${token}" lists no Indian jobs`);
  for (const url of Object.keys(saved)) if (!listed.has(url)) delete saved[url];

  const board = await openJobPages([...wanted], getPage, saved, now);
  board.complete &&= listed.size >= total;
  return board;
}

import { z } from 'zod';
import { getJson } from '../http.ts';
import { isStale, withSavedPages, type SavedPages } from './careers-page.ts';
import { htmlToText, readPostings, type Board, type Connector, type Listing } from './connector.ts';

// SmartRecruiters' public Posting API: https://developers.smartrecruiters.com/docs/posting-api
// The list gives each posting's title and place; the description needs one more request per posting,
// so only postings the filter could keep are opened. `token` is the company identifier in the
// job addresses, as in jobs.smartrecruiters.com/Freshworks/....

const PAGE = 100;
const API = 'https://api.smartrecruiters.com/v1/companies';

const location = z.object({
  city: z.string().nullish(),
  region: z.string().nullish(),
  country: z.string().nullish(),
  remote: z.boolean().nullish(),
  hybrid: z.boolean().nullish(),
  fullLocation: z.string().nullish(),
});

const summary = z.object({
  id: z.string(),
  name: z.string(),
  releasedDate: z.string().nullish(),
  location,
  typeOfEmployment: z.object({ label: z.string().nullish() }).nullish(),
});

const page = z.object({ totalFound: z.number(), content: z.array(z.unknown()) });

const section = z.object({ title: z.string().nullish(), text: z.string().nullish() }).nullish();
const posting = summary.extend({
  postingUrl: z.string().nullish(),
  applyUrl: z.string().nullish(),
  jobAd: z
    .object({
      sections: z
        .object({ jobDescription: section, qualifications: section, additionalInformation: section })
        .partial()
        .nullish(),
    })
    .nullish(),
});

type Place = z.infer<typeof location>;

/** "Bengaluru, Karnataka, India" from the parts SmartRecruiters gives, skipping empty ones. */
export const placeName = (place: Place) =>
  [place.city, place.region].map((part) => part?.trim()).filter(Boolean).join(', ') ||
  place.fullLocation?.replace(/(,\s*)+/g, ', ').trim() ||
  '';

export const toListing = (item: z.infer<typeof summary>): Listing => ({
  title: item.name,
  locations: [placeName(item.location)].filter(Boolean),
  countryCode: item.location.country ? item.location.country.toUpperCase() : null,
});

export const smartrecruiters: Connector = async (token, isWanted) =>
  withSavedPages(`smartrecruiters-${encodeURIComponent(token)}`, (saved) => readSmartRecruiters(token, isWanted, getJson, saved));

/** Adds the postings it opens to `saved`, by their ID, and removes those that are no longer listed. */
export async function readSmartRecruiters(
  token: string,
  isWanted: (listing: Listing) => boolean,
  getJson: (url: string) => Promise<unknown>,
  saved: SavedPages = {},
  now = Date.now(),
): Promise<Board> {
  const base = `${API}/${encodeURIComponent(token)}/postings`;
  const listed: z.infer<typeof summary>[] = [];
  // Only Indian postings are asked for; every page is read, so a missing posting means it closed.
  for (let offset = 0; ; offset += PAGE) {
    const { totalFound, content } = page.parse(await getJson(`${base}?country=in&limit=${PAGE}&offset=${offset}`));
    for (const item of content) {
      const parsed = summary.safeParse(item);
      if (parsed.success) listed.push(parsed.data);
    }
    if (offset + PAGE >= totalFound || content.length === 0) break;
  }
  if (listed.length === 0) {
    // An unknown company answers with an empty list, just like one with no Indian roles.
    const any = page.parse(await getJson(`${base}?limit=1`));
    if (any.totalFound === 0) throw new Error(`SmartRecruiters company "${token}" has no postings at all; check the identifier`);
  }

  const details: unknown[] = [];
  let unreadable = 0;
  const wanted = listed.filter((item) => isWanted(toListing(item)));
  const ids = new Set(wanted.map((item) => item.id));
  for (const id of Object.keys(saved)) if (!ids.has(id)) delete saved[id];
  for (const item of wanted) {
    const known = saved[item.id];
    const before = summary.safeParse(known?.posting).data;
    // One that was renamed or released again is opened again at once.
    if (known && !isStale(known, now) && before?.name === item.name && before.releasedDate === item.releasedDate) {
      details.push({ ...(known.posting as object), location: item.location });
      continue;
    }
    // A posting that fails is counted as unreadable, so the others are still used.
    const detail = await getJson(`${base}/${encodeURIComponent(item.id)}`).catch(() => null);
    if (detail) {
      details.push(detail);
      saved[item.id] = { openedAt: new Date(now).toISOString(), posting: detail };
    } else unreadable++;
  }
  const board = parseSmartRecruiters(details);
  board.unreadable += unreadable;
  board.complete &&= unreadable === 0;
  return board;
}

export function parseSmartRecruiters(postings: unknown[]): Board {
  return readPostings(postings, (item) => {
    const job = posting.parse(item);
    const sections = job.jobAd?.sections ?? {};
    const { remote, hybrid } = job.location;
    return {
      externalId: job.id,
      title: job.name,
      locations: [placeName(job.location)].filter(Boolean),
      countryCode: job.location.country ? job.location.country.toUpperCase() : null,
      commitment: job.typeOfEmployment?.label || null,
      workMode: remote ? 'remote' : hybrid ? 'hybrid' : null,
      applyUrl: job.postingUrl || job.applyUrl,
      description: [sections.jobDescription, sections.qualifications, sections.additionalInformation]
        .filter((part) => part?.text)
        .map((part) => [part!.title, htmlToText(part!.text!)].filter(Boolean).join('\n'))
        .join('\n\n'),
      postedAt: job.releasedDate ? new Date(job.releasedDate).toISOString() : null,
    };
  });
}

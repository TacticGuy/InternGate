import { DomUtils, parseDocument } from 'htmlparser2';
import { z } from 'zod';
import { getText } from '../http.ts';
import { isStale, withSavedPages, type SavedPages } from './careers-page.ts';
import { htmlToText, readPostings, type Board, type Connector, type Listing } from './connector.ts';

// Zoho Recruit has no documented public job API. This reads what its robots.txt allows on an employer's
// career site: the career page, which carries its job list as JSON, the RSS feed it links to, and job pages.
//
// No single one is enough. The feed keeps closed jobs for days and some employers turn it off. The career page
// is current, but depending on its layout the description is complete, cut to 150 characters, or missing.
//
// Zoho is read slowly, so a job's text is saved: the feed and job pages are asked for only when there is a new job.

const posting = z.object({
  id: z.string(),
  Posting_Title: z.string(),
  City: z.string().nullish(),
  State: z.string().nullish(),
  Country: z.string().nullish(),
  Remote_Job: z.boolean().nullish(),
  Job_Type: z.string().nullish(),
  Work_Experience: z.string().nullish(),
  Date_Opened: z.iso.date().nullish().catch(null),
  Job_Description: z.string().nullish(),
  Is_Locked: z.boolean().nullish(),
  Publish: z.boolean().nullish(),
});
type Posting = z.infer<typeof posting>;

/** What the feed or the job page adds to the career page's own record, saved by job ID. */
const details = z.object({ description: z.string().min(1), date: z.string().nullable(), experience: z.string().nullable() });
type Details = z.infer<typeof details>;

/** `token` is "<host>/<career site>", as in the address: "acme.zohorecruit.in/Careers". */
export const zoho: Connector = async (token, isWanted) => {
  if (!/^[\w-]+\.zohorecruit\.[a-z.]+\/[\w-]+$/.test(token)) {
    throw new Error(`Zoho token must look like "acme.zohorecruit.in/Careers": ${token}`);
  }
  const site = `https://${token.replace('/', '/jobs/')}`;
  return withSavedPages(token.replace('/', '-'), async (saved) =>
    readZoho(
      site,
      await getText(site),
      // Without the feed, descriptions can still come from the career page or the job pages.
      () => getText(`${site}/rss`, 'application/rss+xml').catch(() => ''),
      isWanted,
      (id) => getText(`${site}/${id}`),
      saved,
    ),
  );
};

/** Adds the text of new jobs to `saved`, and removes jobs that are no longer listed. */
export async function readZoho(
  site: string,
  careerPage: string,
  getFeed: () => Promise<string>,
  isWanted: (listing: Listing) => boolean,
  getJobPage: (id: string) => Promise<string>,
  saved: SavedPages = {},
  now = Date.now(),
): Promise<Board> {
  let fromFeed: ReturnType<typeof parseFeed> | undefined;
  const items: unknown[] = [];
  const listed = new Set<string>();
  const found = new Map<string, Details>();
  for (const item of parseCareerPage(careerPage)) {
    const job = posting.safeParse(item).data;
    // A filled job can stay on the page, locked and unpublished, with a "position filled" label.
    if (job && (job.Is_Locked || job.Publish === false)) continue;

    if (!job || !isWanted({ title: job.Posting_Title, ...place(job) })) {
      items.push(item);
      continue;
    }
    listed.add(job.id);
    const known = saved[job.id];
    let text = known && !isStale(known, now) ? details.safeParse(known.posting).data : undefined;
    if (!text) {
      fromFeed ??= parseFeed(await getFeed());
      const inFeed = fromFeed.get(job.id);
      // The career page's copy has lost its line breaks, so the feed's is better when there is one.
      const description = inFeed?.description || fullText(job);
      if (description) text = { description, date: inFeed?.date ?? null, experience: null };
      else {
        const page = await getJobPage(job.id).then(parseJobPage).catch(() => null);
        if (page) text = { description: fullText(page), date: inFeed?.date ?? page.Date_Opened ?? null, experience: page.Work_Experience ?? null };
      }
      if (text) saved[job.id] = { openedAt: new Date(now).toISOString(), posting: text };
    }
    if (text) found.set(job.id, text);
    // Null is counted as unreadable.
    items.push(text ? item : null);
  }
  for (const id of Object.keys(saved)) if (!listed.has(id)) delete saved[id];

  return readPostings(items, (item) => {
    const job = posting.parse(item);
    const extra = found.get(job.id);
    // Only jobs rejected by title or location can end up without a description.
    const description = extra?.description ?? fullText(job);
    // Employers type this themselves, sometimes as a bare "4+" or "2-5".
    const experience = (job.Work_Experience || extra?.experience)?.trim().replace(/^\d[\d\s+–-]*$/, '$& years');
    const date = job.Date_Opened ?? extra?.date;
    return {
      externalId: job.id,
      // Some titles arrive with HTML codes in them, such as "Hardware &amp; Software".
      title: htmlToText(job.Posting_Title),
      ...place(job),
      commitment: job.Job_Type || null,
      // False only means "not fully remote": the job could be on site or hybrid.
      workMode: job.Remote_Job ? 'remote' : null,
      applyUrl: `${site}/${job.id}`,
      description: experience ? `Work experience: ${experience}\n\n${description}` : description,
      postedAt: date ? `${date}T00:00:00Z` : null,
    };
  });
}

const place = (job: Posting) => ({
  locations: [[job.City, job.State, job.Country].filter(Boolean).join(', ')].filter(Boolean),
  countryCode: job.Country === 'India' ? 'IN' : null,
});

/** The description, or nothing when the career page cut it short. */
function fullText(job: Posting): string {
  const text = htmlToText(job.Job_Description ?? '');
  return text.endsWith('...') ? '' : text;
}

function parseCareerPage(html: string): unknown[] {
  const list = DomUtils.getElementById('jobs', parseDocument(html))?.attribs.value;
  if (list === undefined) throw new Error('Zoho career page has an unexpected format');
  return z.array(z.unknown()).parse(JSON.parse(list));
}

/** A job page holds the same record in a script, as a JavaScript string: JSON.parse('[{\x22id\x22:...}]'). */
function parseJobPage(html: string): Posting {
  const literal = html.match(/var jobs = JSON\.parse\('((?:[^'\\]|\\.)*)'\)/)?.[1];
  const json = literal?.replace(/\\(?:x([\da-f]{2})|u([\da-f]{4})|(.))/gi, (_, hex, unicode, char) =>
    char ?? String.fromCharCode(parseInt(hex ?? unicode, 16)),
  );
  const job = posting.parse(z.array(z.unknown()).parse(JSON.parse(json ?? 'null'))[0]);
  // Without a description the experience needed is unknown, and the role could be a senior one.
  if (!fullText(job)) throw new Error(`No description for ${job.id}`);
  return job;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Descriptions and dates by job ID. Empty when the employer has turned the feed off, which is a plain text reply. */
function parseFeed(xml: string): Map<string, { description: string; date: string | null }> {
  const items = DomUtils.getElementsByTagName('item', parseDocument(xml, { xmlMode: true }));
  return new Map(
    items.map((item) => {
      const text = (tag: string) => DomUtils.textContent(DomUtils.getElementsByTagName(tag, item.children)).trim();
      // "Tue, 21 Oct 2025 12:00:00 IST": the time is the same on every job, so only the day is used.
      const [, day, month, year] = text('pubDate').match(/(\d{2}) (\w{3}) (\d{4})/) ?? [];
      const monthNumber = MONTHS.indexOf(month ?? '') + 1;
      const date = monthNumber ? `${year}-${String(monthNumber).padStart(2, '0')}-${day}` : null;
      return [text('guid'), { description: htmlToText(text('description')), date }];
    }),
  );
}

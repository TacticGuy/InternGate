import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { DomUtils, parseDocument } from 'htmlparser2';
import { z } from 'zod';
import { getStream } from '../http.ts';
import { htmlToText, readPostings, type Board, type Connector } from './connector.ts';

// Workable publishes one feed of every customer's jobs for job boards it has no integration with:
// https://help.workable.com/hc/en-us/articles/4420464031767
// It allows one request per hour, says not to alter the job links, and has no per-employer filter. So the feed is
// downloaded once, its India jobs are kept on disk, and every employer is read from that copy.
const FEED = 'https://www.workable.com/boards/workable.xml';
const COPY = new URL('../../out/workable-feed.json', import.meta.url);
const ONE_HOUR = 60 * 60 * 1000;
const ONE_WEEK = 7 * 24 * ONE_HOUR;

const feedJob = z.object({
  title: z.string(),
  date: z.string(),
  referencenumber: z.string().min(1),
  url: z.string(),
  company: z.string(),
  city: z.string(),
  state: z.string(),
  country: z.string(),
  remote: z.string(),
  description: z.string(),
  jobtype: z.string(),
  experience: z.string(),
});
/** `seenAt` is when a download last contained the job. */
type FeedJob = z.infer<typeof feedJob> & { seenAt?: number };
interface Feed {
  jobs: FeedJob[];
  /** False when the download stopped early. The jobs that arrived are still good. */
  complete: boolean;
}

let feed: Promise<Feed> | undefined;

/** `token` is the employer's name exactly as the feed writes it. */
export const workable: Connector = async (token) => parseWorkable(token, await (feed ??= loadFeed()));

async function loadFeed(): Promise<Feed> {
  const saved = await readFile(COPY, 'utf8').then(JSON.parse, () => null);
  if (saved && Date.now() - saved.requestedAt < ONE_HOUR) return saved;

  const requestedAt = Date.now();
  const download = await readFeed(await getStream(FEED, 'application/xml', 15 * 60_000));
  for (const job of download.jobs) job.seenAt = requestedAt;
  const fresh = keepUnreached(download, saved?.jobs ?? [], requestedAt);
  await mkdir(new URL('.', COPY), { recursive: true });
  await writeFile(COPY, JSON.stringify({ requestedAt, ...fresh }));
  return fresh;
}

/**
 * The feed runs from oldest to newest, and Workable cuts a download off after about a minute. So a download that
 * stops early says nothing about newer jobs, and those from the last copy are kept for up to a week. Older jobs
 * that are gone from it have closed.
 */
export function keepUnreached(download: Feed, saved: FeedJob[], now: number): Feed {
  if (download.complete) return download;
  // A few rows are out of order, so the middle of the last dates is used, not the latest one.
  const lastDates = download.jobs.slice(-21).map((job) => Date.parse(job.date)).sort((a, b) => a - b);
  const reached = lastDates[Math.floor(lastDates.length / 2)] ?? 0;
  const unreached = saved.filter((job) => Date.parse(job.date) > reached && now - (job.seenAt ?? 0) < ONE_WEEK);
  return { ...download, jobs: [...download.jobs, ...unreached] };
}

/** Keeps only India jobs. The whole feed is over 500 MB of text, so it is never held in memory at once. */
export async function readFeed(chunks: AsyncIterable<string>): Promise<Feed> {
  const jobs: FeedJob[] = [];
  let seen = 0;
  let rest = '';
  try {
    for await (const chunk of chunks) {
      rest += chunk;
      const parts = rest.split('</job>');
      rest = parts.pop()!;
      for (const part of parts) {
        seen++;
        if (/<country>\s*(<!\[CDATA\[)?\s*IN\b/.test(part)) jobs.push(readJob(part));
      }
    }
  } catch (error) {
    if (!seen) throw error;
  }
  if (!seen) throw new Error('Workable feed has an unexpected format');
  return { jobs, complete: rest.includes('</source>') };
}

function readJob(xml: string): FeedJob {
  const job = DomUtils.getElementsByTagName('job', parseDocument(`${xml}</job>`, { xmlMode: true }))[0];
  const text = (tag: string) => DomUtils.textContent(DomUtils.getElementsByTagName(tag, job?.children ?? [])).trim();
  return feedJob.parse(Object.fromEntries(Object.keys(feedJob.shape).map((tag) => [tag, text(tag)])));
}

export function parseWorkable(company: string, { jobs, complete }: Feed): Board {
  // The feed repeats a job once for each of its cities.
  const rows = Map.groupBy(jobs.filter((job) => job.company === company), (job) => job.referencenumber);
  const board = readPostings([...rows.values()], (item) => {
    const cities = item as FeedJob[];
    const job = cities[0]!;
    const description = htmlToText(job.description);
    const posted = new Date(job.date);
    return {
      externalId: job.referencenumber,
      title: job.title,
      locations: [...new Set(cities.map((row) => [row.city, row.state, 'India'].filter(Boolean).join(', ')))],
      countryCode: 'IN',
      commitment: job.jobtype || null,
      // False only means "not fully remote": the job could be on site or hybrid.
      workMode: job.remote === 'true' ? 'remote' : null,
      applyUrl: job.url,
      description: job.experience ? `Experience level: ${job.experience}\n\n${description}` : description,
      postedAt: Number.isNaN(posted.getTime()) ? null : posted.toISOString(),
    };
  });
  return { ...board, complete: board.complete && complete };
}

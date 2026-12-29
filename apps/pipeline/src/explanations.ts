// The job file (see connectors/feed.ts) explains almost every role it lists. Where our own AI has not read a posting,
// or found nothing in it to read, the site shows that explanation, marked as another site's. Ours replaces it once made.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { citiesIn, type JobDetails, type RawJob } from '@interngate/core';
import { z } from 'zod';

const EXPLANATIONS = new URL('../out/explanations.json', import.meta.url);

const explanation = z.object({
  id: z.string(),
  company: z.string(),
  title: z.string(),
  cities: z.array(z.string()),
  urls: z.array(z.string()),
  summary: z.string(),
  duties: z.array(z.string()),
  skills: z.array(z.string()),
});
export type Explanation = z.infer<typeof explanation>;

const texts = z.array(z.string().trim().min(1)).nullish().catch(null);
const entry = z.object({
  id: z.string(),
  company: z.string(),
  title: z.string(),
  slugTitle: z.string().nullish(),
  location: z.string().nullish(),
  url: z.string().nullish(),
  applyUrl: z.string().nullish(),
  summary: z.string().trim().min(1),
  bullets: texts,
  keySkills: texts,
});

/** Every usable explanation in the job file. An entry without one is skipped. */
export function explanationsIn(data: unknown): Explanation[] {
  return z.object({ jobs: z.array(z.unknown()) }).parse(data).jobs.flatMap((item) => {
    const { success, data: job } = entry.safeParse(item);
    if (!success) return [];
    return {
      id: job.id,
      company: job.company,
      title: job.slugTitle || job.title,
      cities: citiesIn(job.location ? [job.location] : []),
      urls: [job.applyUrl, job.url].flatMap((url) => (url ? (address(url) ?? []) : [])),
      summary: job.summary,
      duties: job.bullets ?? [],
      skills: job.keySkills ?? [],
    };
  });
}

/** Finds the explanation of a role: the same entry, the same posting, or the same title at the same company and city. */
export function explainer(explanations: Explanation[]) {
  const byId = new Map(explanations.map((e) => [e.id, e]));
  const byUrl = new Map(explanations.flatMap((e) => e.urls.map((url) => [url, e] as const)));
  // Two entries under one title in one city: no telling which is which, so neither is used.
  const byTitle = new Map<string, Explanation | null>();
  for (const e of explanations)
    for (const city of e.cities) {
      const key = titleKey(e.company, e.title, city);
      byTitle.set(key, byTitle.has(key) ? null : e);
    }
  return (company: string, fromFile: boolean, job: RawJob): JobDetails | null => {
    const url = address(job.applyUrl);
    const found =
      (fromFile ? byId.get(job.externalId) : undefined) ??
      (url ? byUrl.get(url) : undefined) ??
      citiesIn(job.locations).map((city) => byTitle.get(titleKey(company, job.title, city))).find(Boolean);
    if (!found) return null;
    const { summary, duties, skills } = found;
    return {
      summary, duties, skills, pay: null, experienceYears: null, graduationYears: null, degrees: null, minCgpa: null, deadline: null,
    };
  };
}

const COMPANY_FORM = /\b(india|private|pvt|limited|ltd|inc|llc|corporation|technologies|laboratories)\b/g;
export const plain = (text: string) => text.toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();
/** A company's name without "India", "Pvt Ltd" and the like, so that two spellings of it match. */
export const plainCompany = (company: string) => plain(company).replace(COMPANY_FORM, '').replace(/\s+/g, '');
const titleKey = (company: string, title: string, city: string) => [plainCompany(company), plain(title), city].join('|');

/** Only parameters that name the job are kept. Null when the address names no job, such as a careers home page. */
export function address(text: string): string | null {
  if (!URL.canParse(text)) return null;
  const { hostname, pathname, searchParams } = new URL(text);
  const id = [...searchParams].filter(([key]) => /^(gh_jid|jobid|job_?id|jid|req_?id|id|jk)$/i.test(key)).map(([, value]) => value);
  const path = pathname.replace(/\/apply(\/.*)?$/, '').replace(/\/+$/, '');
  return /\d{3,}/.test(path) || id.length ? [hostname.replace(/^www\./, '') + path, ...id].join('?').toLowerCase() : null;
}

export async function readExplanations(): Promise<Explanation[]> {
  try {
    return z.array(explanation).parse(JSON.parse(await readFile(EXPLANATIONS, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export async function writeExplanations(explanations: Explanation[]): Promise<void> {
  await mkdir(new URL('.', EXPLANATIONS), { recursive: true });
  await writeFile(EXPLANATIONS, JSON.stringify(explanations));
}

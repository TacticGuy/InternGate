// Finds the roles taken from the job file (see connectors/feed.ts) that the employer has closed since. An employer's
// own list drops a role when it closes, but the file goes on showing it for days, and its link then leads nowhere.
import { readFile, writeFile } from 'node:fs/promises';
import { canAsk } from './connectors/feed.ts';
import { htmlToText } from './connectors/connector.ts';
import { getJson, getPage, HttpError, platformOf } from './http.ts';
import { OUT, type BoardResult } from './site.ts';

/** What each link last answered, so that a run asks again only about those not asked for a while. */
export type Checked = Record<string, { at: string; closed: boolean }>;
const LINKS = new URL('links.json', OUT);
const HOUR = 60 * 60 * 1000;
const ASK_AGAIN_AFTER = 8 * HOUR;
/** Links not reached in this time wait for the next run, which starts with them. */
const TIME_LIMIT_MS = 60_000;
const SITES_AT_ONCE = 24;
/** A site that says "not found" to this many roles, and has no open one, more likely refuses programs. */
const SUSPICIOUS = 4;

const PATIENCE = { timeoutMs: 15_000, attempts: 1 };
const isGone = (error: unknown) => error instanceof HttpError && (error.status === 404 || error.status === 410);
const SAYS_CLOSED =
  /posting has (now )?(closed|expired)|(job|post|posting|position|vacancy|role)[^.<]{0,40}\b(is|are) no longer (available|open|active|accepting)|no longer available for application|no longer accepting applications|(job|position|posting|vacancy) (you are looking for )?has (expired|been (closed|filled|removed))|page not found/i;

/** Many sites keep the words for a closed posting out of sight in open ones too, so its title must be gone as well. */
function readsClosed(html: string, title: string): boolean {
  if (!title || !SAYS_CLOSED.test(html)) return false;
  const text = htmlToText(html.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')).replace(/\s+/g, ' ');
  return SAYS_CLOSED.test(text) && !text.toLowerCase().includes(title.toLowerCase().slice(0, 14).trim());
}

/** True only when the employer's site says so. Throws when it gives no answer. */
export async function isClosed(address: string, title = ''): Promise<boolean> {
  const url = new URL(address);
  try {
    if (url.hostname.endsWith('.oraclecloud.com')) {
      // The page itself looks the same for every posting, open or not.
      const id = /\/job\/([^/]+)/.exec(url.pathname)?.[1];
      if (!id) return false;
      const site = /\/sites\/([^/]+)/.exec(url.pathname)?.[1];
      for (const number of new Set([site ?? 'CX', 'CX_1'])) {
        const finder = `ById;Id=%22${id}%22,siteNumber=${number}`;
        const answer = await getJson(`${url.origin}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?onlyData=true&finder=${finder}`, PATIENCE);
        const items = (answer as { items?: unknown }).items;
        if (!Array.isArray(items) || items.length) return false;
      }
      return true;
    }
    const amazon = url.hostname === 'www.amazon.jobs' && /\/jobs\/(\d+)/.exec(url.pathname)?.[1];
    if (amazon) {
      // Amazon's pages open for any number. This address is "not found" for a closed posting, and "not acceptable"
      // for an open one.
      await getPage(`${url.origin}/en/jobs/${amazon}.json`, PATIENCE).catch((error) => {
        if (!(error instanceof HttpError && error.status === 406)) throw error;
      });
      return false;
    }
    const page = await getPage(address, PATIENCE);
    // Greenhouse sends a closed posting to the employer's list; Phenom's sites answer with an empty posting.
    if (/[?&]error=true\b/.test(page.url) || /"jobDetail":\{"status":\d+,"hits":0\b/.test(page.text)) return true;
    return !page.text.includes('"jobDetail":{') && readsClosed(page.text, title);
  } catch (error) {
    if (isGone(error)) return true;
    throw error;
  }
}

/** Asks about the links that were not asked lately, the longest ago first, and returns every answer known. */
export async function checkLinks(links: string[], known: Checked, ask: (url: string) => Promise<boolean> = isClosed, now = Date.now(), limitMs = TIME_LIMIT_MS): Promise<Checked> {
  const checked: Checked = Object.fromEntries(links.flatMap((url) => (known[url] ? [[url, known[url]]] : [])));
  const age = (url: string) => (checked[url] ? now - Date.parse(checked[url].at) : Infinity);
  const due = [...new Set(links)].filter((url) => canAsk(url) && age(url) >= ASK_AGAIN_AFTER).sort((a, b) => (age(a) === age(b) ? 0 : age(b) - age(a)));
  // One request at a time to each platform, so that nobody is still waiting for a turn when the time is up.
  const sites = [...Map.groupBy(due, platformOf).values()].sort((a, b) => b.length - a.length);
  const end = Date.now() + limitMs;
  await Promise.all(
    Array.from({ length: SITES_AT_ONCE }, async () => {
      for (let site = sites.shift(); site; site = sites.shift()) {
        for (const url of site) {
          if (Date.now() >= end) return;
          // No answer proves nothing, so the last one stands.
          const closed = await ask(url).catch(() => null);
          if (closed !== null) checked[url] = { at: new Date(now).toISOString(), closed };
        }
      }
    }),
  );
  return checked;
}

/** The closed links, without those of sites that seem to say "not found" to every program. */
export function closedLinks(checked: Checked): Set<string> {
  const sites = Map.groupBy(Object.keys(checked), (url) => new URL(url).hostname);
  return new Set(
    [...sites.values()].flatMap((urls) => {
      const closed = urls.filter((url) => checked[url]!.closed);
      return closed.length >= SUSPICIOUS && closed.length === urls.length ? [] : closed;
    }),
  );
}

/** The boards without the roles from the job file that are closed. */
export async function dropClosed(boards: BoardResult[]): Promise<BoardResult[]> {
  const titles = new Map(boards.filter((b) => b.ats === 'feed').flatMap((b) => b.jobs.map((job) => [job.applyUrl, job.title])));
  const links = [...titles.keys()];
  const known: Checked = await readFile(LINKS, 'utf8').then(JSON.parse, () => ({}));
  const checked = await checkLinks(links, known, (url) => isClosed(url, titles.get(url)));
  await writeFile(LINKS, JSON.stringify(checked));
  const closed = closedLinks(checked);
  const waiting = new Set(links.filter((url) => canAsk(url) && !checked[url])).size;
  console.log(`Links from the job file: ${Object.keys(checked).length} checked, ${closed.size} closed and left out, ${waiting} without an answer yet`);
  return boards.map((board) => (board.ats === 'feed' ? { ...board, jobs: board.jobs.filter((job) => !closed.has(job.applyUrl)) } : board));
}

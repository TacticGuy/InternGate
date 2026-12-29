import { setTimeout as sleep } from 'node:timers/promises';

// Set CRAWLER_USER_AGENT to the site name and a contact address before running on a schedule.
export const USER_AGENT = process.env.CRAWLER_USER_AGENT || 'job-board-reader/0.1';
const ATTEMPTS = 3;
const MAX_WAIT_MS = 60_000;

/**
 * Time between requests to one platform. Employers on the same ATS may share servers and limits,
 * so the pause applies to the whole platform, not to each employer's address.
 */
export const pause = {
  defaultMs: 1_000, // Lever's robots.txt asks for one second.
  byPlatform: { 'myworkdayjobs.com': 6_000, 'zohorecruit.in': 5_000, 'zohorecruit.com': 5_000 } as Record<string, number>,
  retryMs: 2_000,
};

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, url: string, retryAfter: string | null) {
    super(`HTTP ${status} from ${url}${retryAfter ? ` (asked us to wait: ${retryAfter})` : ''}`);
    this.status = status;
  }
}

const nextSlot = new Map<string, number>();
const refusedBy = new Set<string>();

/** Forgets pacing and refusals. Only tests need this: a normal run is one process. */
export function resetPlatforms() {
  nextSlot.clear();
  refusedBy.clear();
}

/** The servers an address belongs to, which are asked one thing at a time. */
export function platformOf(url: string) {
  const { hostname } = new URL(url);
  // Oracle runs separate servers for each employer.
  return hostname.endsWith('.oraclecloud.com') ? hostname : hostname.split('.').slice(-2).join('.');
}

/** Waits longer between requests to this address's platform, when its robots.txt asks for that. */
export function slowDown(url: string, ms: number) {
  const platform = platformOf(url);
  pause.byPlatform[platform] = Math.max(ms, pause.byPlatform[platform] ?? pause.defaultMs);
}

async function waitForTurn(platform: string) {
  const now = Date.now();
  const slot = Math.max(now, nextSlot.get(platform) ?? 0);
  nextSlot.set(platform, slot + (pause.byPlatform[platform] ?? pause.defaultMs));
  if (slot > now) await sleep(slot - now);
  if (refusedBy.has(platform)) throw new Error(`${platform} asked us to stop, so it is left alone for this run`);
}

/**
 * GETs a page. A failing server is retried twice. When a platform says "too many requests" without a
 * short waiting time, nothing more is sent to it for the rest of the run.
 */
export async function getText(url: string, accept = 'text/html'): Promise<string> {
  return (await get(url, accept)).text();
}

/** GETs a small file, such as an image, as bytes. Refuses anything over `maxBytes`. Retried as getText is. */
export async function getBytes(url: string, accept: string, maxBytes = 2_000_000): Promise<Uint8Array> {
  const res = await get(url, accept);
  if (Number(res.headers.get('content-length')) > maxBytes) {
    await res.body?.cancel();
    throw new Error(`${url} is larger than ${maxBytes} bytes`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error(`${url} is larger than ${maxBytes} bytes`);
  return bytes;
}

/** How long to wait for an answer, and how often to ask. */
type Patience = { timeoutMs?: number; attempts?: number };

/** `json` is sent as the body of a POST. Without it this is a GET. */
async function get(url: string, accept: string, json?: unknown, { timeoutMs = 60_000, attempts = ATTEMPTS }: Patience = {}): Promise<Response> {
  const platform = platformOf(url);
  for (let attempt = 1; ; attempt++) {
    await waitForTurn(platform);
    let failure: unknown;
    let wait = pause.retryMs * attempt;
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, accept, ...(json !== undefined && { 'content-type': 'application/json' }) },
        ...(json !== undefined && { method: 'POST', body: JSON.stringify(json) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return res;
      await res.body?.cancel();
      const retryAfter = res.headers.get('retry-after');
      failure = new HttpError(res.status, url, retryAfter);

      const retryAfterMs = Number(retryAfter) * 1000;
      if (res.status === 429) {
        if (!(retryAfterMs > 0 && retryAfterMs <= MAX_WAIT_MS) || attempt === attempts) {
          refusedBy.add(platform);
          throw failure;
        }
        wait = retryAfterMs;
      } else if (res.status < 500) {
        throw failure;
      }
    } catch (error) {
      if (error === failure) throw error;
      failure = error;
    }
    if (attempt === attempts) throw failure;
    await sleep(wait);
  }
}

export async function getJson(url: string, patience?: Patience): Promise<unknown> {
  return JSON.parse(await (await get(url, 'application/json', undefined, patience)).text());
}

/** GETs a web page, with the address it was sent on to. */
export async function getPage(url: string, patience?: Patience): Promise<{ url: string; text: string }> {
  const res = await get(url, 'text/html', undefined, patience);
  return { url: res.url, text: await res.text() };
}

/** For searches that are asked with a POST. It is retried as a GET is, so use it only to read. */
export async function searchJson(url: string, query: unknown): Promise<unknown> {
  return (await get(url, 'application/json', query)).json();
}

/**
 * GETs a file too large to hold in memory, as text pieces. It is never retried: the one source that needs this
 * allows a single request per hour.
 */
export async function getStream(url: string, accept: string, timeoutMs: number): Promise<AsyncIterable<string>> {
  const platform = platformOf(url);
  await waitForTurn(platform);
  const res = await fetch(url, {
    // Node asks for gzip alone by default. Brotli is smaller, so more arrives before a slow download is cut off.
    headers: { 'user-agent': USER_AGENT, accept, 'accept-encoding': 'br, gzip' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.ok && res.body) return res.body.pipeThrough(new TextDecoderStream());
  await res.body?.cancel();
  if (res.status === 429) refusedBy.add(platform);
  throw new HttpError(res.status, url, res.headers.get('retry-after'));
}

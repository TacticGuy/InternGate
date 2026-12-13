import { setTimeout as sleep } from 'node:timers/promises';

// Set CRAWLER_USER_AGENT to the site name and a contact address before running on a schedule.
const USER_AGENT = process.env.CRAWLER_USER_AGENT || 'job-board-reader/0.1';
const ATTEMPTS = 3;
const MAX_WAIT_MS = 60_000;

/** GETs JSON. Retries a busy or failing server twice; any other refusal is final. */
export async function getJson(url: string, retryMs = 2_000): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    let failure: Error;
    let wait = retryMs * attempt;
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) return await res.json();
      await res.body?.cancel();
      failure = new Error(`HTTP ${res.status} from ${url}`);
      if (res.status !== 429 && res.status < 500) throw new FinalError(failure.message);
      const retryAfter = Number(res.headers.get('retry-after'));
      if (retryAfter > 0) wait = retryAfter * 1000;
    } catch (error) {
      if (error instanceof FinalError) throw error;
      failure = error as Error;
    }
    // A server asking for a long pause is left alone until the next run.
    if (attempt === ATTEMPTS || wait > MAX_WAIT_MS) throw failure;
    await sleep(wait);
  }
}

class FinalError extends Error {}

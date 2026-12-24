import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { getJson, getStream, getText, pause, resetPlatforms } from './http.ts';

beforeEach(() => {
  resetPlatforms();
  Object.assign(pause, { defaultMs: 0, retryMs: 1 });
});
afterEach(() => vi.unstubAllGlobals());

function answers(...responses: Response[]) {
  const fetch = vi.fn(async () => responses.shift()!);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

test('retries a server error, then returns the answer', async () => {
  const fetch = answers(new Response('', { status: 503 }), Response.json({ ok: 1 }));
  expect(await getJson('https://x.test')).toEqual({ ok: 1 });
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('does not retry a missing page', async () => {
  const fetch = answers(new Response('', { status: 404 }));
  await expect(getJson('https://x.test')).rejects.toThrow('HTTP 404');
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('gives up after three failures', async () => {
  const fetch = answers(...[500, 500, 500, 500].map((status) => new Response('', { status })));
  await expect(getJson('https://x.test')).rejects.toThrow('HTTP 500');
  expect(fetch).toHaveBeenCalledTimes(3);
});

test.each([{}, { 'retry-after': '3600' }])('after a 429 with %j, the whole platform is left alone', async (headers) => {
  const fetch = answers(new Response('', { status: 429, headers: headers as HeadersInit }));
  await expect(getText('https://one.platform.test')).rejects.toThrow('HTTP 429');
  await expect(getText('https://two.platform.test')).rejects.toThrow('left alone');
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('a 429 does not affect other platforms', async () => {
  answers(new Response('', { status: 429 }), new Response('fine'));
  await expect(getText('https://one.test')).rejects.toThrow();
  expect(await getText('https://other.example')).toBe('fine');
});

test('requests to one platform are spaced out, even across employers', async () => {
  pause.defaultMs = 40;
  const times: number[] = [];
  vi.stubGlobal('fetch', async () => (times.push(performance.now()), new Response('ok')));
  await Promise.all(['a', 'b', 'c'].map((name) => getText(`https://${name}.platform.test`)));
  expect(times[2]! - times[0]!).toBeGreaterThanOrEqual(75);
});

test('a refused download is not retried, and the platform is left alone', async () => {
  const fetch = answers(new Response('', { status: 429 }));
  await expect(getStream('https://one.platform.test', 'application/xml', 1000)).rejects.toThrow('HTTP 429');
  await expect(getText('https://two.platform.test')).rejects.toThrow('left alone');
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('each Oracle employer has servers of its own, so they are paced and refused apart', async () => {
  answers(new Response('', { status: 429 }), new Response('fine'));
  await expect(getText('https://one.fa.em2.oraclecloud.com')).rejects.toThrow('HTTP 429');
  expect(await getText('https://two.fa.em2.oraclecloud.com')).toBe('fine');
});

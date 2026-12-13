import { afterEach, expect, test, vi } from 'vitest';
import { getJson } from './http.ts';

afterEach(() => vi.unstubAllGlobals());

function answers(...responses: Response[]) {
  const fetch = vi.fn(async () => responses.shift()!);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

test('retries a server error, then returns the answer', async () => {
  const fetch = answers(new Response('', { status: 503 }), Response.json({ ok: 1 }));
  expect(await getJson('https://x.test', 1)).toEqual({ ok: 1 });
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('does not retry a missing board', async () => {
  const fetch = answers(new Response('', { status: 404 }));
  await expect(getJson('https://x.test', 1)).rejects.toThrow('HTTP 404');
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('gives up after three failures', async () => {
  const busy = () => new Response('', { status: 500 });
  const fetch = answers(busy(), busy(), busy(), busy());
  await expect(getJson('https://x.test', 1)).rejects.toThrow('HTTP 500');
  expect(fetch).toHaveBeenCalledTimes(3);
});

test('does not wait out a long Retry-After', async () => {
  const fetch = answers(new Response('', { status: 429, headers: { 'retry-after': '3600' } }));
  await expect(getJson('https://x.test', 1)).rejects.toThrow('HTTP 429');
  expect(fetch).toHaveBeenCalledTimes(1);
});

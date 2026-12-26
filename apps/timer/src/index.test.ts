import { afterEach, expect, test, vi } from 'vitest';
import { startUpdate } from './index.ts';

afterEach(() => vi.unstubAllGlobals());
const answers = (...statuses: number[]) => {
  const ask = vi.fn<typeof fetch>(async () => new Response(null, { status: statuses.shift()! }));
  vi.stubGlobal('fetch', ask);
  return ask;
};

test('asks GitHub to run the workflow on main', async () => {
  const ask = answers(204);
  await startUpdate('secret', 0);
  const [url, init] = ask.mock.calls[0]!;
  expect(url).toMatch(/\/workflows\/nightly\.yml\/dispatches$/);
  expect(init).toMatchObject({ method: 'POST', body: '{"ref":"main"}', headers: { authorization: 'Bearer secret' } });
});

test('tries again when GitHub is failing, up to three times', async () => {
  const ask = answers(502, 204);
  await startUpdate('secret', 0);
  expect(ask).toHaveBeenCalledTimes(2);
  answers(502, 503, 500);
  await expect(startUpdate('secret', 0)).rejects.toThrow('GitHub answered 500');
});

test('a refused token fails at once, without showing the token', async () => {
  const ask = answers(401);
  await expect(startUpdate('secret', 0)).rejects.toThrow(/^The job update was not started: GitHub answered 401$/);
  expect(ask).toHaveBeenCalledTimes(1);
});

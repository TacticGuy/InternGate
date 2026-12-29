import { afterEach, expect, test, vi } from 'vitest';
import { checkLinks, closedLinks, isClosed, type Checked } from './closed.ts';
import { pause, resetPlatforms } from './http.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();

pause.defaultMs = 0;
pause.byPlatform = {};
afterEach(() => {
  vi.unstubAllGlobals();
  resetPlatforms();
});
const answer = (status: number, body = '', url = '') =>
  vi.stubGlobal('fetch', vi.fn(async () => Object.defineProperty(new Response(body, { status }), 'url', { value: url })));

test.each([
  ['a page that is gone', 404, '', '', true],
  ['a page that opens', 200, '<h1>Engineer</h1>', '', false],
  ["the employer's list instead of the posting", 200, '', 'https://job-boards.greenhouse.io/acme?error=true', true],
  ['an empty posting', 200, '{"jobDetail":{"status":200,"hits":0,"totalHits":0}}', '', true],
  // Such sites carry this sentence in every page.
  ['an open posting with the words for a closed one', 200, 'the job you are trying to apply for has been filled {"jobDetail":{"status":200,"hits":1}}', '', false],
])('reads %s', async (_, status, body, url, closed) => {
  answer(status, body, url);
  expect(await isClosed('https://jobs.acme.com/job/1')).toBe(closed);
});

test.each([
  ['<h1>Sorry</h1><p>This posting has now closed.</p>', true],
  ['<h1>Data Engineer</h1><div hidden>This posting has now closed.</div>', false],
  ['<h1>Careers</h1><script>"This posting has now closed"</script>', false],
])('believes the words for a closed posting only when its title is gone: %s', async (body, closed) => {
  answer(200, body);
  expect(await isClosed('https://jobs.acme.com/job/1', 'Data Engineer')).toBe(closed);
});

test("asks Oracle's list, whose pages look the same open or closed", async () => {
  const url = 'https://acme.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/26016127';
  answer(200, '{"items":[]}');
  expect(await isClosed(url)).toBe(true);
  answer(200, '{"items":[{}]}');
  expect(await isClosed(url)).toBe(false);
});

test("asks Amazon at the address that knows closed postings", async () => {
  answer(404);
  expect(await isClosed('https://www.amazon.jobs/jobs/10622856/quality-engineer?ss=paid')).toBe(true);
  expect(vi.mocked(fetch).mock.calls[0]![0]).toBe('https://www.amazon.jobs/en/jobs/10622856.json');
  answer(406);
  expect(await isClosed('https://www.amazon.jobs/jobs/10637851/engineer')).toBe(false);
});

test('a refusal is no answer', async () => {
  answer(403);
  await expect(isClosed('https://jobs.acme.com/job/1')).rejects.toThrow('403');
});

test('asks only about links that are due, never LinkedIn, and keeps the last answer when there is none', async () => {
  const [fresh, old, silent, linkedin] = ['https://a.com/1', 'https://a.com/2', 'https://b.com/3', 'https://www.linkedin.com/jobs/view/4/'] as const;
  const known: Checked = {
    [fresh]: { at: hoursAgo(1), closed: false },
    [old]: { at: hoursAgo(9), closed: false },
    [silent]: { at: hoursAgo(9), closed: true },
    'https://a.com/unlisted': { at: hoursAgo(1), closed: true },
  };
  const ask = vi.fn(async (url: string) => {
    if (url === silent) throw new Error('no answer');
    return true;
  });
  const checked = await checkLinks([fresh, old, silent, linkedin], known, ask, NOW);
  expect(ask.mock.calls.map(([url]) => url).sort()).toEqual([old, silent]);
  expect(checked).toEqual({ [fresh]: known[fresh], [old]: { at: hoursAgo(0), closed: true }, [silent]: known[silent] });
});

test('stops asking when the time is up', async () => {
  const ask = vi.fn(async () => true);
  expect(await checkLinks(['https://a.com/1'], {}, ask, NOW, 0)).toEqual({});
  expect(ask).not.toHaveBeenCalled();
});

test('does not believe a site that says every one of its roles is gone', () => {
  const at = hoursAgo(0);
  const site = (host: string, ...closed: boolean[]) => Object.fromEntries(closed.map((c, i) => [`https://${host}/${i}`, { at, closed: c }]));
  expect([...closedLinks({ ...site('refuses.com', true, true, true, true), ...site('one.com', true), ...site('mixed.com', true, true, true, true, false) })]).toEqual([
    'https://one.com/0', 'https://mixed.com/0', 'https://mixed.com/1', 'https://mixed.com/2', 'https://mixed.com/3',
  ]);
});

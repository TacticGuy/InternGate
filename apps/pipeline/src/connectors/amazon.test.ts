import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pause, resetPlatforms } from '../http.ts';
import { amazon, parseAmazon } from './amazon.ts';

// Field names and formats match the live search; the text is invented.
const job = (over: Record<string, unknown> = {}) => ({
  id_icims: '10636423',
  title: 'Software Dev Engineer I',
  city: 'Bengaluru',
  state: 'KA',
  country_code: 'IND',
  job_path: '/en/jobs/10636423/software-dev-engineer-i',
  job_schedule_type: 'full-time',
  posted_date: 'December 23, 2026',
  description: 'Build services.<br/>Test them.',
  basic_qualifications: '- Any degree',
  preferred_qualifications: '- 1 year of Java',
  ...over,
});

beforeEach(() => {
  resetPlatforms();
  pause.defaultMs = 0;
});
afterEach(() => vi.unstubAllGlobals());

test('reads a posting into a raw job', () => {
  expect(parseAmazon([job()]).jobs[0]).toEqual({
    externalId: '10636423',
    title: 'Software Dev Engineer I',
    locations: ['Bengaluru, KA'],
    countryCode: 'IN',
    commitment: 'full-time',
    workMode: null,
    applyUrl: 'https://www.amazon.jobs/en/jobs/10636423/software-dev-engineer-i',
    description: 'Build services.\nTest them.\n\nBasic qualifications\n- Any degree\n\nPreferred qualifications\n- 1 year of Java',
    postedAt: '2026-12-23T00:00:00.000Z',
  });
});

const serve = (pages: { hits: number; jobs: unknown[] }[]) => {
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => Response.json(pages[requests.push(url) - 1]));
  return requests;
};

test('reads every page and drops a job listed twice', async () => {
  const requests = serve([
    { hits: 101, jobs: [job({ id_icims: '1' }), job({ id_icims: '2' })] },
    { hits: 101, jobs: [job({ id_icims: '2' }), job({ id_icims: '3' })] },
  ]);
  const board = await amazon('IND', () => true);
  expect(requests[1]).toContain('offset=100');
  expect(board.jobs.map((j) => j.externalId)).toEqual(['1', '2', '3']);
  // Fewer jobs arrived than the search promised, so a missing one is not proof that it closed.
  expect(board.complete).toBe(false);
});

test('an empty search is an error, not an employer without jobs', async () => {
  serve([{ hits: 0, jobs: [] }]);
  await expect(amazon('IND', () => true)).rejects.toThrow('lists no jobs');
});

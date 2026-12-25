import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pause, resetPlatforms } from '../http.ts';
import { parseOracle, readOracleSite, toListing } from './oracle.ts';

// Field names and formats match the live feed; the text is invented.
const TOKEN = 'acme.fa.em2.oraclecloud.com/CX_1';
const job = (over: Record<string, unknown> = {}) => ({
  Id: '22329',
  Title: 'Software Engineer',
  PrimaryLocation: 'Pune, India',
  PrimaryLocationCountry: 'IN',
  secondaryLocations: [],
  ExternalPostedStartDate: '2026-12-24T04:16:59+00:00',
  JobSchedule: 'Full time',
  WorkplaceType: 'Hybrid',
  ExternalDescriptionStr: '<p>Build services &amp; tests.</p>',
  ExternalResponsibilitiesStr: '',
  ExternalQualificationsStr: '<ul><li>Python</li></ul>',
  ...over,
});

beforeEach(() => {
  resetPlatforms();
  pause.defaultMs = 0;
});
afterEach(() => vi.unstubAllGlobals());

test('reads a posting into a raw job', () => {
  const board = parseOracle(TOKEN, [job()]);
  expect(board).toMatchObject({ unreadable: 0, complete: true });
  expect(board.jobs[0]).toMatchObject({
    externalId: '22329',
    locations: ['Pune, India'],
    countryCode: 'IN',
    commitment: 'Full time',
    workMode: 'hybrid',
    applyUrl: 'https://acme.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/22329',
    postedAt: '2026-12-24T04:16:59.000Z',
  });
  expect(board.jobs[0]!.description).toMatch(/^Build services & tests\.\n\n[\s*]*Python$/);
});

test('uses the short text only when an employer gives nothing else', () => {
  const ShortDescriptionStr = 'As a Software Engr I, you will maintain software.';
  const read = (over: object) => parseOracle(TOKEN, [job({ ShortDescriptionStr, ...over })]).jobs[0]!.description;
  expect(read({ ExternalDescriptionStr: '', ExternalQualificationsStr: null })).toBe(ShortDescriptionStr);
  expect(read({})).not.toContain('Software Engr I');
});

test('is Indian when a secondary place is', () => {
  const places = { PrimaryLocation: 'Austin, TX', PrimaryLocationCountry: 'US', secondaryLocations: [{ Name: 'Pune, India', CountryCode: 'IN' }] };
  expect(toListing(job(places) as never)).toEqual({ title: 'Software Engineer', locations: ['Austin, TX', 'Pune, India'], countryCode: 'IN' });
});

const serve = (answer: (url: string) => unknown) => {
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url);
    const body = answer(url);
    return body === null ? new Response('', { status: 404 }) : Response.json(body);
  });
  return requests;
};

test('asks for Indian postings only, and opens only those that are wanted', async () => {
  const requests = serve((url) => {
    if (url.includes('Details')) return url.includes('%222%22') ? null : { items: [job({ Id: '1' })] };
    if (url.includes('facetsList')) return { items: [{ TotalJobsCount: 90, locationsFacet: [{ Id: 7, Name: 'India' }] }] };
    return { items: [{ TotalJobsCount: 3, requisitionList: [job({ Id: '1' }), job({ Id: '2' }), job({ Id: '3', Title: 'Accountant' })] }] };
  });
  const board = await readOracleSite(TOKEN, (listing) => listing.title.includes('Engineer'));
  expect(requests[1]).toContain('selectedLocationsFacet=7,');
  expect(requests).toHaveLength(4);
  // The second posting could not be opened.
  expect(board).toMatchObject({ jobs: [{ externalId: '1' }], unreadable: 1, complete: false });
});

test('opens a posting once, and forgets it when it is gone', async () => {
  const requests = serve((url) => {
    if (url.includes('Details')) return { items: [job({ Id: '1' })] };
    if (url.includes('facetsList')) return { items: [{ TotalJobsCount: 1, locationsFacet: [{ Id: 7, Name: 'India' }] }] };
    return { items: [{ TotalJobsCount: 1, requisitionList: [job({ Id: '1' })] }] };
  });
  const saved = { gone: { openedAt: '2026-12-24T00:00:00Z', posting: {} } };
  await readOracleSite(TOKEN, () => true, saved);
  const board = await readOracleSite(TOKEN, () => true, saved);
  expect(board.jobs).toHaveLength(1);
  expect(requests.filter((url) => url.includes('Details'))).toHaveLength(1);
  expect(Object.keys(saved)).toEqual(['1']);
});

test('tells an employer with no Indian jobs from a wrong address', async () => {
  serve(() => ({ items: [{ TotalJobsCount: 5, locationsFacet: [{ Id: 1, Name: 'Australia' }] }] }));
  expect(await readOracleSite(TOKEN, () => true)).toEqual({ jobs: [], unreadable: 0, complete: true });
  serve(() => ({ items: [{ TotalJobsCount: 0, locationsFacet: [] }] }));
  await expect(readOracleSite(TOKEN, () => true)).rejects.toThrow('lists no jobs at all');
});

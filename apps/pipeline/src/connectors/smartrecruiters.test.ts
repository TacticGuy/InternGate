import { expect, test } from 'vitest';
import { parseSmartRecruiters, placeName, readSmartRecruiters, toListing } from './smartrecruiters.ts';

// Field names and formats match the live Posting API; the text is invented.
const posting = (over: Record<string, unknown> = {}) => ({
  id: '744000168700409',
  name: 'Software Engineer Intern',
  releasedDate: '2026-12-23T09:02:34.025Z',
  location: { city: 'Bengaluru', region: 'Karnataka', country: 'in', remote: false, hybrid: true, fullLocation: 'Bengaluru, Karnataka, India' },
  typeOfEmployment: { id: 'intern', label: 'Internship' },
  postingUrl: 'https://jobs.smartrecruiters.com/Acme/744000168700409-software-engineer-intern',
  applyUrl: 'https://jobs.smartrecruiters.com/Acme/744000168700409-software-engineer-intern?oga=true',
  jobAd: {
    sections: {
      companyDescription: { title: 'Company Description', text: '<p>We make things.</p>' },
      jobDescription: { title: 'Job Description', text: '<p>Build services &amp; tests.</p>' },
      qualifications: { title: 'Qualifications', text: '<ul><li>Python</li></ul>' },
      additionalInformation: { title: 'Additional Information', text: '' },
    },
  },
  ...over,
});

test('reads a posting into a raw job, leaving out the company blurb', () => {
  const board = parseSmartRecruiters([posting()]);
  expect(board).toMatchObject({ unreadable: 0, complete: true });
  expect(board.jobs[0]).toMatchObject({
    externalId: '744000168700409',
    title: 'Software Engineer Intern',
    locations: ['Bengaluru, Karnataka'],
    countryCode: 'IN',
    commitment: 'Internship',
    workMode: 'hybrid',
    applyUrl: 'https://jobs.smartrecruiters.com/Acme/744000168700409-software-engineer-intern',
    postedAt: '2026-12-23T09:02:34.025Z',
  });
  expect(board.jobs[0]!.description).toContain('Build services & tests.');
  expect(board.jobs[0]!.description).toContain('Python');
  expect(board.jobs[0]!.description).not.toContain('We make things');
});

test('opens a posting once, and again when it changed or is two weeks old', async () => {
  const saved = {};
  const opened: string[] = [];
  const DAY = 86_400_000;
  const run = (postings: ReturnType<typeof posting>[], now: number) =>
    readSmartRecruiters('Acme', (l) => l.title.includes('Intern'), async (url) => {
      const id = url.match(/postings\/(\w+)$/)?.[1];
      if (!id) return { totalFound: postings.length, content: postings.map(({ jobAd: _, ...listed }) => listed) };
      opened.push(id);
      return postings.find((item) => item.id === id);
    }, saved, now);
  const a = posting({ id: 'a' });
  const b = posting({ id: 'b' });
  const first = await run([a, b, posting({ id: 'c', name: 'Finance Manager' })], 0);
  expect(opened).toEqual(['a', 'b']);
  expect(await run([a, b], DAY)).toEqual(first);
  expect(opened).toHaveLength(2);
  await run([a, { ...b, releasedDate: '2026-12-25T00:00:00.000Z' }], 2 * DAY);
  expect(opened).toEqual(['a', 'b', 'b']);
  await run([a], 15 * DAY);
  expect(opened).toEqual(['a', 'b', 'b', 'a']);
  expect(Object.keys(saved)).toEqual(['a']);
});

test('counts a broken posting as unreadable and keeps the rest', () => {
  const board = parseSmartRecruiters([posting(), { id: 'x' }]);
  expect(board.jobs).toHaveLength(1);
  expect(board).toMatchObject({ unreadable: 1, complete: false });
});

test('names the place from its parts, or from the full location', () => {
  expect(placeName({ city: 'Pune', region: null, country: 'in' })).toBe('Pune');
  expect(placeName({ city: null, region: null, fullLocation: 'Bengaluru, , India' })).toBe('Bengaluru, India');
  expect(toListing({ id: '1', name: 'Intern', location: { city: 'Pune', country: 'in' } })).toEqual({
    title: 'Intern',
    locations: ['Pune'],
    countryCode: 'IN',
  });
});

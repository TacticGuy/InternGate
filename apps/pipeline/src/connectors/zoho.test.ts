import { expect, test } from 'vitest';
import { readZoho, zoho } from './zoho.ts';

// Field names and formats match live responses; the text is invented.
const SITE = 'https://acme.zohorecruit.in/jobs/Careers';
const job = {
  id: '24263000008988704',
  Posting_Title: 'Firmware Intern',
  City: 'Chennai',
  State: 'Tamil Nadu',
  Country: 'India',
  Remote_Job: false,
  Job_Type: 'Intern',
  Is_Locked: false,
  Publish: true,
  Keep_on_Career_Site: false,
};

const page = (jobs: unknown[]) => {
  const value = JSON.stringify(jobs).replaceAll('&', '&amp;').replaceAll('"', '&#34;');
  return `<html><body><input type="hidden" value="{}" id="pageJson"><input type="hidden" value="${value}" id="jobs"></body></html>`;
};
const feed = (...ids: string[]) =>
  `<?xml version='1.0' encoding='utf-8'?><rss version='2.0'><channel><title>Acme</title>${ids
    .map(
      (id) => `<item><title><![CDATA[Firmware Intern]]></title><link>${SITE}/${id}/Firmware-Intern?source=RSS</link>
        <description><![CDATA[Location: Chennai <br><br><ul><li>Write C &amp; C++</li><li>Test boards</li></ul>]]></description>
        <guid isPermaLink='false'>${id}</guid><pubDate>Tue, 21 Oct 2025 12:00:00 IST</pubDate></item>`,
    )
    .join('')}</channel></rss>`;
const jobPage = (item: unknown) => {
  const literal = JSON.stringify([item]).replace(/[\\/]/g, '\\$&').replaceAll('"', '\\x22').replaceAll("'", '\\x27');
  return `<script>var CVRCust = {};\nvar jobs = JSON.parse('${literal}');</script>`;
};
const noJobPage = async () => {
  throw new Error('not expected');
};
const read = (careerPage: string, rss: string, getJobPage: (id: string) => Promise<string> = noJobPage) =>
  readZoho(SITE, careerPage, async () => rss, (l) => l.title.includes('Intern'), getJobPage);
const FEED_OFF = 'Oops! It seems that the joblist has been removed.';

test('joins the page with the description and date from the feed', async () => {
  const board = await read(page([job]), feed(job.id));
  expect(board).toMatchObject({ unreadable: 0, complete: true });
  expect(board.jobs[0]).toMatchObject({
    externalId: job.id,
    title: 'Firmware Intern',
    locations: ['Chennai, Tamil Nadu, India'],
    countryCode: 'IN',
    commitment: 'Intern',
    workMode: null,
    applyUrl: `${SITE}/${job.id}`,
    postedAt: '2025-10-21T00:00:00Z',
  });
  expect(board.jobs[0]!.description).toMatch(/Write C & C\+\+\n.*Test boards/);
});

test('leaves out closed jobs the feed still has and filled jobs the page still has', async () => {
  const filled = { ...job, id: '2', Is_Locked: true, Publish: false, Keep_on_Career_Site: true };
  const board = await read(page([job, filled]), feed(job.id, '2', '3'));
  expect(board.jobs.map((j) => j.externalId)).toEqual([job.id]);
  expect(board.unreadable).toBe(0);
});

test('uses the page alone when the employer has turned the feed off', async () => {
  const full = { ...job, Job_Description: 'Build boards <b>> 5 V</b>', Work_Experience: '0 to 1 year', Date_Opened: '2026-11-25' };
  const { jobs } = await read(page([full]), FEED_OFF);
  expect(jobs[0]).toMatchObject({ postedAt: '2026-11-25T00:00:00Z' });
  expect(jobs[0]!.description).toMatch(/^Work experience: 0 to 1 year\n\nBuild boards/);
});

test.each([undefined, 'Acme is hiring for a Firmware Intern. About Acme: we make...'])(
  'opens the job page when the career page has only %j',
  async (Job_Description) => {
    const full = { ...job, Job_Description: '<p class="x">It\'s C &amp; C++</p><ul><li>1+ years</li></ul>', Work_Experience: 'Fresher' };
    const opened: string[] = [];
    const board = await read(page([{ ...job, Job_Description }]), FEED_OFF, async (id) => {
      opened.push(id);
      return jobPage(full);
    });
    expect(opened).toEqual([job.id]);
    expect(board).toMatchObject({ unreadable: 0, complete: true });
    expect(board.jobs[0]!.description).toMatch(/^Work experience: Fresher\n\nIt's C & C\+\+\n[^]*1\+ years/);
  },
);

test('asks for the feed and job pages only when there is a new job', async () => {
  const saved = {};
  const asked: string[] = [];
  const run = (jobs: unknown[], now: number) =>
    readZoho(SITE, page(jobs), async () => (asked.push('feed'), feed(job.id)), (l) => l.title.includes('Intern'), async (id) => {
      asked.push(id);
      return jobPage({ ...job, id, Job_Description: 'From its page.', Work_Experience: 'Fresher' });
    }, saved, now);
  const second = { ...job, id: '2' };
  const DAY = 86_400_000;
  const first = await run([job, second], 0);
  expect(asked).toEqual(['feed', '2']);
  // The career page is still what says which jobs are open, and under which title.
  const again = await run([job, { ...second, Posting_Title: 'Hardware Intern' }], DAY);
  expect(asked).toHaveLength(2);
  expect(again.jobs.map((j) => j.description)).toEqual(first.jobs.map((j) => j.description));
  expect(again.jobs[1]).toMatchObject({ title: 'Hardware Intern', description: 'Work experience: Fresher\n\nFrom its page.' });
  await run([job], 2 * DAY);
  expect(Object.keys(saved)).toEqual([job.id]);
  await run([job], 15 * DAY);
  expect(asked).toEqual(['feed', '2', 'feed']);
});

test('adds the unit to an experience written as a bare number', async () => {
  const { jobs } = await read(page([{ ...job, Job_Description: 'Build.', Work_Experience: '4+' }]), FEED_OFF);
  expect(jobs[0]!.description).toBe('Work experience: 4+ years\n\nBuild.');
});

test('does not open the page of a job its title rules out', async () => {
  const board = await read(page([{ ...job, Posting_Title: 'Finance Manager' }]), FEED_OFF);
  expect(board).toMatchObject({ unreadable: 0, complete: true, jobs: [{ title: 'Finance Manager', description: '' }] });
});

test('a wanted job without a description is counted, not listed', async () => {
  const nothing = { jobs: [], unreadable: 1, complete: false };
  expect(await read(page([job]), FEED_OFF, async () => jobPage(job))).toEqual(nothing);
  expect(await read(page([job]), FEED_OFF, async () => 'This job posting is no longer available.')).toEqual(nothing);
});

test('an employer with no openings is an empty board, but a changed page is an error', async () => {
  expect(await read(page([]), FEED_OFF)).toEqual({ jobs: [], unreadable: 0, complete: true });
  await expect(read('<html><body>Not found</body></html>', '')).rejects.toThrow('unexpected format');
});

test('rejects a token that does not point at Zoho', async () => {
  await expect(zoho('example.com/Careers', () => true)).rejects.toThrow('must look like');
});

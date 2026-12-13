import { expect, test } from 'vitest';
import { parseWorkable, readFeed } from './workable.ts';

// Field names and formats match the live feed; the text is invented.
const job = (over: Record<string, string> = {}) =>
  `<job>${Object.entries({
    title: 'Machine Learning Intern',
    date: 'Wed, 28 Oct 2026 10:24:17 UTC',
    referencenumber: 'F44ED9E40A',
    url: 'https://apply.workable.com/j/F44ED9E40A',
    company: 'Acme',
    city: 'Pune',
    state: 'MH',
    country: 'IN',
    remote: 'false',
    description: '<p>Train models &amp; ship them.</p>',
    jobtype: 'Full-time',
    experience: 'Internship',
    ...over,
  })
    .map(([tag, value]) => `\n    <${tag}>\n      <![CDATA[${value}]]>\n    </${tag}>`)
    .join('')}\n  </job>`;
const START = '<?xml version="1.0" encoding="utf-8"?>\n<source>\n  <publisher>Workable</publisher>';

async function* inPieces(text: string, size = 100) {
  for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
}

test('keeps India jobs and joins the rows of a job listed in several cities', async () => {
  const feed = await readFeed(
    inPieces(`${START}${job()}${job({ country: 'FR', city: 'Paris' })}${job({ city: 'Chennai', state: 'TN' })}${job({ company: 'Other' })}</source>`),
  );
  expect(feed.complete).toBe(true);
  expect(feed.jobs).toHaveLength(3);

  const board = parseWorkable('Acme', feed);
  expect(board).toMatchObject({ unreadable: 0, complete: true });
  expect(board.jobs).toEqual([
    {
      externalId: 'F44ED9E40A',
      title: 'Machine Learning Intern',
      locations: ['Pune, MH, India', 'Chennai, TN, India'],
      countryCode: 'IN',
      commitment: 'Full-time',
      workMode: null,
      applyUrl: 'https://apply.workable.com/j/F44ED9E40A',
      description: 'Experience level: Internship\n\nTrain models & ship them.',
      postedAt: '2026-10-28T10:24:17.000Z',
    },
  ]);
});

test('a download that stops early keeps its jobs but is not complete', async () => {
  async function* dropped() {
    yield `${START}${job()}<job><title>Half a j`;
    throw new Error('terminated');
  }
  const feed = await readFeed(dropped());
  expect(feed.jobs).toHaveLength(1);
  expect(parseWorkable('Acme', feed).complete).toBe(false);
});

test('a page that is not the feed is an error, not an empty feed', async () => {
  await expect(readFeed(inPieces('<html>Maintenance</html>'))).rejects.toThrow('unexpected format');
});

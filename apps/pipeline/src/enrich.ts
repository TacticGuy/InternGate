// Has an AI model read every listed posting that it has not read yet, then updates the local site.
// Uses a free model on this computer through Ollama, which it starts itself. Run the survey first.
//   npm run enrich                   read every new or changed posting
//   npm run enrich -- --limit 5      read five, to check the results first
//   npm run enrich -- --dry-run      only count what would be read
//   npm run enrich -- --with claude  use Claude instead. Costs money and needs ANTHROPIC_API_KEY, in .env or the environment
import { stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { CannotRead, detailsKey, readers, readPosting, savedReading } from './details.ts';
import { startOllama } from './ollama.ts';
import { BOARDS, pickListings, readBoards, readDetails, toSiteData, writeDetails, writeSiteData } from './site.ts';

const { values: options } = parseArgs({
  options: {
    limit: { type: 'string' },
    'dry-run': { type: 'boolean' },
    with: { type: 'string', default: 'local' },
  },
});
const limit = options.limit === undefined ? Infinity : Number(options.limit);
if (!(limit > 0)) throw new Error(`--limit must be a number above 0, not ${options.limit}`);
if (!Object.hasOwn(readers, options.with)) throw new Error(`--with must be one of: ${Object.keys(readers).join(', ')}`);
const reader = readers[options.with as keyof typeof readers];

const boards = await readBoards();
const checkedAt = (await stat(BOARDS)).mtime.toISOString();
const details = await readDetails();
const unread = pickListings(boards, checkedAt, details).filter(({ job }) => !savedReading(details, job, reader));
const queue = options['dry-run'] ? [] : unread.slice(0, limit);
console.log(`${unread.length} postings not read yet. Reading ${queue.length} with ${reader.model}.`);

if (!options['dry-run']) {
  const total = queue.length;
  const started = Date.now();
  const used = { input: 0, output: 0 };
  let read = 0;
  let failed = 0;
  let stopped: Error | undefined;

  // One write at a time, so two of them cannot mix. The site is updated too, so each reading shows as soon as it is done.
  let saving = Promise.resolve();
  const save = () =>
    (saving = saving.then(async () => {
      await writeDetails(details);
      await writeSiteData(toSiteData(boards, checkedAt, details));
    }));

  const work = async () => {
    for (let next = queue.shift(); next && !stopped; next = queue.shift()) {
      const { job, listing } = next;
      try {
        const { details: found, tokens } = await readPosting(reader, job);
        details[detailsKey(reader, job)] = found;
        used.input += tokens.input;
        used.output += tokens.output;
        read++;
        await save();
        console.log(`${read} of ${total}: ${listing.company}, ${listing.title}`);
      } catch (error) {
        if (error instanceof CannotRead) stopped = error;
        else {
          failed++;
          // The Claude SDK reports a malformed answer twice, once in full. Its closing list is enough.
          const reason = (error as Error).message.split('Validation issues:').at(-1)!.trim();
          console.error(`FAILED ${listing.company}, ${listing.title}: ${reason}`);
        }
      }
    }
  };
  let stop = () => {};
  try {
    if (total && reader === readers.local) stop = await startOllama();
    await Promise.all(Array.from({ length: reader.atOnce }, work));
  } catch (error) {
    if (!(error instanceof CannotRead)) throw error;
    stopped = error;
  } finally {
    stop();
  }
  await writeSiteData(toSiteData(boards, checkedAt, details));

  const minutes = ((Date.now() - started) / 60_000).toFixed(1);
  const cost = reader.price && (used.input * reader.price.input + used.output * reader.price.output) / 1_000_000;
  console.log(`Read ${read}, failed ${failed}, in ${minutes} minutes. ${cost === null ? 'Free.' : `Cost: at most $${cost.toFixed(3)}.`}`);
  if (stopped) console.error(`Stopped early: ${stopped.message}\nPostings already read are saved. Run this again to continue.`);
  if (failed || stopped) process.exitCode = 1;
}

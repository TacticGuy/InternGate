// Has Claude read every listed posting that it has not read yet, then updates the local site.
// Costs money. Needs ANTHROPIC_API_KEY, in .env or the environment. Run the survey first.
//   npm run enrich                 read every new or changed posting
//   npm run enrich -- --limit 5    read five, to check the results first
//   npm run enrich -- --dry-run    only count what would be read
import { stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import { detailsKey, readPosting } from './details.ts';
import { BOARDS, pickListings, readBoards, readDetails, toSiteData, writeDetails, writeSiteData } from './site.ts';

const AT_ONCE = 4;
/** US dollars for a million tokens, from Claude Haiku 5.5's price list. */
const PRICE = { input: 0.1, output: 0.5 };

const { values: options } = parseArgs({ options: { limit: { type: 'string' }, 'dry-run': { type: 'boolean' } } });
const limit = options.limit === undefined ? Infinity : Number(options.limit);
if (!(limit > 0)) throw new Error(`--limit must be a number above 0, not ${options.limit}`);

const boards = await readBoards();
const checkedAt = (await stat(BOARDS)).mtime.toISOString();
const details = await readDetails();
const unread = pickListings(boards, checkedAt, details).filter(({ listing }) => !listing.details);
const queue = unread.slice(0, limit);
console.log(`${unread.length} postings not read yet. Reading ${options['dry-run'] ? 0 : queue.length}.`);

if (!options['dry-run'] && queue.length) {
  const client = new Anthropic({ maxRetries: 5 });
  const total = queue.length;
  const spent = { input: 0, output: 0 };
  let read = 0;
  let failed = 0;
  let stopped: unknown;

  const work = async () => {
    for (let next = queue.shift(); next && !stopped; next = queue.shift()) {
      const { job, listing } = next;
      try {
        const answer = await readPosting(client, job);
        details[detailsKey(job)] = answer.details;
        // Caching only lowers the input price, so this is the most the run can have cost.
        const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } = answer.usage;
        spent.input += input_tokens + (cache_creation_input_tokens ?? 0) * 1.25 + (cache_read_input_tokens ?? 0);
        spent.output += output_tokens;
        if (++read % 25 === 0) {
          await save();
          console.log(`${read} of ${total}`);
        }
      } catch (error) {
        // A bad key, no credit or a malformed request would fail every posting the same way.
        if (error instanceof Anthropic.CredentialsError) stopped = error;
        else if (error instanceof Anthropic.APIError && [400, 401, 402, 403, 404].includes(error.status)) stopped = error;
        else {
          failed++;
          // The SDK reports a malformed answer twice, once in full. Its closing list is enough.
          const reason = (error as Error).message.split('Validation issues:').at(-1)!.trim();
          console.error(`FAILED ${listing.company}, ${listing.title}: ${reason}`);
        }
      }
    }
  };
  // One write at a time, so two of them cannot mix.
  let saving = Promise.resolve();
  const save = () => (saving = saving.then(() => writeDetails(details)));

  await Promise.all(Array.from({ length: AT_ONCE }, work));
  await save();
  await writeSiteData(toSiteData(boards, checkedAt, details));

  const cost = (spent.input * PRICE.input + spent.output * PRICE.output) / 1_000_000;
  console.log(`Read ${read}, failed ${failed}. Cost: at most $${cost.toFixed(3)}.`);
  if (stopped) {
    console.error(`Stopped early: ${(stopped as Error).message}`);
    console.error('Postings already read are saved. Check ANTHROPIC_API_KEY and the credit balance, then run this again.');
  }
  if (failed || stopped) process.exitCode = 1;
}

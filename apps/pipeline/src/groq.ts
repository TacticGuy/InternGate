import { setTimeout as sleep } from 'node:timers/promises';
import { Busy, CannotRead, NothingToRead, UsedUp } from './cannot-read.ts';
import { answerIn } from './google.ts';

// Groq hosts open models free of charge. It is the backup for when Google cannot answer: its free limits, from
// https://console.groq.com/docs/rate-limits on 25 December 2026, are 100 requests and 200,000 tokens a day for each
// model, and only 8,000 tokens a minute, which is about 1 posting.

const URL = 'https://api.groq.com/openai/v1/chat/completions';
const TOKENS_A_MINUTE = 8000;
const GAP = 61_000;
const TRIES = 3;
const WAIT_SECONDS = 90;

const newModels = () =>
  ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'].map((name) => ({ name, next: 0, spent: false }));
let models = newModels();
/** For tests. */
export const resetGroq = () => void (models = newModels());

async function takeTurn(): Promise<(typeof models)[number]> {
  const usable = models.filter((m) => !m.spent);
  if (!usable.length) throw new UsedUp("Groq's free limits for today are used up.");
  const chosen = usable.reduce((a, b) => (b.next < a.next ? b : a));
  const start = Math.max(chosen.next, Date.now());
  chosen.next = start + GAP;
  await sleep(start - Date.now());
  return chosen.spent ? takeTurn() : chosen;
}

/** Needs GROQ_API_KEY, which is free from https://console.groq.com/keys. */
export async function askGroq(system: string, text: string) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new CannotRead('GROQ_API_KEY is not set.');
  // Groq counts the room kept for the answer towards the limit. English takes about 4 characters a token.
  const room = Math.min(3500, TOKENS_A_MINUTE - 300 - Math.ceil((system.length + text.length) / 3.6));
  if (room < 1500) throw new Error("the posting is too long for Groq's free limit");

  let problem = new Error();
  for (let tried = 0; tried < TRIES; tried++) {
    const chosen = await takeTurn();
    let response: Response;
    let body;
    try {
      response = await fetch(URL, {
        method: 'POST',
        signal: AbortSignal.timeout(WAIT_SECONDS * 1000),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: chosen.name,
          temperature: 0,
          max_completion_tokens: room,
          reasoning_effort: 'low',
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: text },
          ],
        }),
      });
      body = await response.json();
    } catch (error) {
      problem = new Busy(`${chosen.name}: ${(error as Error).message}`);
      continue;
    }

    if (response.ok) {
      const [choice] = body.choices ?? [];
      try {
        if (choice?.finish_reason !== 'stop') throw new Error(`no full answer (${choice?.finish_reason})`);
        const answer = answerIn(choice.message?.content ?? '');
        if (answer.summary === null || answer.summary === '') throw new NothingToRead('the posting does not describe the job');
        const { prompt_tokens = 0, completion_tokens = 0 } = body.usage ?? {};
        return { answer, tokens: { input: prompt_tokens, output: completion_tokens } };
      } catch (error) {
        if (error instanceof NothingToRead) throw error;
        problem = new Error(`${chosen.name}: ${(error as Error).message}`);
        continue;
      }
    }

    const message = String(body.error?.message ?? '');
    problem = new Busy(`${chosen.name} answered ${response.status}: ${message}`);
    if (response.status === 401 || response.status === 403) throw new CannotRead(`${problem.message}\nCheck GROQ_API_KEY.`);
    if (response.status === 404 || (response.status === 429 && /per day/i.test(message))) chosen.spent = true;
    else if (response.status === 429) {
      const asked = Number(response.headers.get('retry-after')) || 60;
      chosen.next = Math.max(chosen.next, Date.now() + asked * 1000);
    }
    // Any other refusal may be about this model or this answer, so the next model is tried.
    else problem = new Error(problem.message);
  }
  throw problem;
}

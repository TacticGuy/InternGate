import { setTimeout as sleep } from 'node:timers/promises';
import { Busy, CannotRead, NothingToRead, UsedUp } from './cannot-read.ts';

// Google lets some models be used free of charge, each with its own limit per minute and per day.
// Google may use what is sent to them, which is acceptable here: these are postings that employers have published.

interface Model {
  name: string;
  /** Milliseconds between requests, a little more than its free limit per minute needs. */
  gap: number;
  /** When the next request may start. */
  next: number;
  /** No longer usable in this run: its daily limit is used up, or Google has withdrawn it. */
  spent: boolean;
}

const model = (name: string, perMinute: number): Model => ({ name, gap: 60_000 / perMinute, next: 0, spent: false });

/**
 * The free limits, from the project's page in AI Studio on 25 December 2026: each Flash-Lite 15 requests a minute and
 * 500 a day; each Gemma 14,400 a day but only 16,000 tokens a minute, which is about 6 postings. Gemma is also slow
 * and often too busy to answer, so it only reads what the others leave.
 */
const newModels = () => [
  [model('gemini-3.5-flash-lite', 13), model('gemini-3.1-flash-lite', 13)],
  [model('gemma-4-26b-a4b-it', 5), model('gemma-4-31b-it', 5)],
];
let groups = newModels();
/** For tests. */
export const resetModels = () => void (groups = newModels());

const TRIES = 7;
/** How many broken or unfinished answers to accept before giving up on a posting. */
const BAD_ANSWERS = 3;
const WAIT_SECONDS = 120;

/** Waits for the first free turn among the best models left. */
async function takeTurn(): Promise<Model> {
  const usable = groups.map((group) => group.filter((m) => !m.spent)).find((group) => group.length);
  if (!usable) throw new UsedUp("Google's free limits for today are used up. They start again at midnight Pacific time.");
  const chosen = usable.reduce((a, b) => (b.next < a.next ? b : a));
  const start = Math.max(chosen.next, Date.now());
  chosen.next = start + chosen.gap;
  await sleep(start - Date.now());
  // Its daily limit may have run out during the wait.
  return chosen.spent ? takeTurn() : chosen;
}

interface Refusal {
  message?: string;
  details?: { retryDelay?: string; violations?: { quotaId?: string }[] }[];
}

/** Where the object that opens at `start` closes, ignoring braces inside its strings. -1 when it never does. */
function closing(text: string, start: number): number {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < text.length; i++) {
    if (quoted) {
      if (text[i] === '\\') i++;
      else if (text[i] === '"') quoted = false;
    } else if (text[i] === '"') quoted = true;
    else if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

/**
 * The answer in what the model wrote. It may sit in a code block or a sentence, or after a draft or a copy of the
 * schema, so this takes the last whole object that has a summary.
 */
export function answerIn(text: string): Record<string, unknown> {
  let answer: Record<string, unknown> | undefined;
  for (let start = text.indexOf('{'); start >= 0; ) {
    const end = closing(text, start);
    let found;
    try {
      if (end > 0) found = JSON.parse(text.slice(start, end + 1));
    } catch {
      // Not JSON. The answer may still start further on.
    }
    if (found && 'summary' in found) answer = found;
    start = text.indexOf('{', found ? end : start + 1);
  }
  if (!answer) throw new Error(`the answer is not usable: ${JSON.stringify(text.slice(0, 160))}`);
  return answer;
}

/** Needs GEMINI_API_KEY, which is free from https://aistudio.google.com/apikey. */
export async function askGoogle(system: string, text: string) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new CannotRead('GEMINI_API_KEY is not set. Get a free one at https://aistudio.google.com/apikey');
  let problem = new Error();
  let badAnswers = 0;
  for (let tried = 0; tried < TRIES; tried++) {
    const chosen = await takeTurn();
    let response: Response;
    let body;
    try {
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${chosen.name}:generateContent`, {
        method: 'POST',
        signal: AbortSignal.timeout(WAIT_SECONDS * 1000),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 8192, thinkingConfig: { thinkingLevel: 'high' } },
        }),
      });
      body = await response.json();
    } catch (error) {
      // A dropped connection, or no answer in time.
      problem = new Busy(`${chosen.name}: ${(error as Error).message}`);
      continue;
    }

    if (response.ok) {
      const [candidate] = body.candidates ?? [];
      const parts: { text?: string; thought?: boolean }[] = candidate?.content?.parts ?? [];
      const answer = parts.filter((part) => !part.thought).map((part) => part.text ?? '').join('');
      const { promptTokenCount = 0, candidatesTokenCount = 0, thoughtsTokenCount = 0 } = body.usageMetadata ?? {};
      try {
        if (candidate?.finishReason !== 'STOP') throw new Error(`no full answer (${candidate?.finishReason ?? 'blocked'})`);
        const found = answerIn(answer);
        if (found.summary === null || found.summary === '') throw new NothingToRead('the posting does not describe the job');
        return { answer: found, tokens: { input: promptTokenCount, output: candidatesTokenCount + thoughtsTokenCount } };
      } catch (error) {
        if (error instanceof NothingToRead) throw error;
        // Models slip up now and then. The next try may go to another one.
        problem = new Error(`${chosen.name}: ${(error as Error).message}`);
        if (++badAnswers >= BAD_ANSWERS) throw problem;
        continue;
      }
    }

    const { message, details = [] }: Refusal = body.error ?? {};
    const said = `${chosen.name} answered ${response.status}: ${message}`;
    if (response.status === 404) {
      console.warn(said);
      chosen.spent = true;
    } else if (response.status === 429) {
      if (details.some(({ violations }) => violations?.some(({ quotaId }) => quotaId?.includes('PerDay')))) {
        if (!chosen.spent) console.log(`${chosen.name}: today's free limit is used up.`);
        chosen.spent = true;
      } else {
        const asked = parseFloat(details.find(({ retryDelay }) => retryDelay)?.retryDelay ?? '') || 30;
        chosen.next = Math.max(chosen.next, Date.now() + asked * 1000);
      }
    } else if (response.status < 500) throw new CannotRead(`${said}\nCheck GEMINI_API_KEY.`);
    // Busy: give that model a rest, so the next try goes to another.
    else chosen.next = Math.max(chosen.next, Date.now() + 5000);
    problem = new Busy(said);
  }
  throw problem;
}

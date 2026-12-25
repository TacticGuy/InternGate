import { setTimeout as sleep } from 'node:timers/promises';
import { Busy, CannotRead, UsedUp } from './cannot-read.ts';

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

/** The model may put its JSON in a code block or a sentence. */
export function jsonIn(text: string): unknown {
  const found = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  if (!found) throw new Error('the answer has no JSON');
  return JSON.parse(found);
}

/** Needs GEMINI_API_KEY, which is free from https://aistudio.google.com/apikey. */
export async function askGoogle(system: string, text: string) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new CannotRead('GEMINI_API_KEY is not set. Get a free one at https://aistudio.google.com/apikey');
  let problem = new Error();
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
      if (candidate?.finishReason !== 'STOP') throw new Error(`no full answer (${candidate?.finishReason ?? 'blocked'})`);
      const parts: { text?: string; thought?: boolean }[] = candidate.content?.parts ?? [];
      const answer = parts.filter((part) => !part.thought).map((part) => part.text ?? '').join('');
      const { promptTokenCount = 0, candidatesTokenCount = 0, thoughtsTokenCount = 0 } = body.usageMetadata ?? {};
      return { answer: jsonIn(answer), tokens: { input: promptTokenCount, output: candidatesTokenCount + thoughtsTokenCount } };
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

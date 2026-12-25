import type { RawJob } from '@interngate/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Busy, CannotRead, UsedUp } from './cannot-read.ts';
import { readers, readPosting } from './details.ts';
import { resetModels } from './google.ts';
import { askGroq, resetGroq } from './groq.ts';

const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const reading = {
  summary: 'x', duties: [], skills: [], pay: null, experienceYears: null, graduationYears: null,
  degrees: null, minCgpa: null, deadline: null,
};
const answer = (content = JSON.stringify(reading), finish_reason = 'stop') =>
  reply({ choices: [{ finish_reason, message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
const usedUp = () => reply({ error: { message: 'Rate limit reached on requests per day (RPD): Limit 100' } }, 429);
const googleUsedUp = () => reply({ error: { details: [{ violations: [{ quotaId: 'RequestsPerDay' }] }] } }, 429);
const job = { title: 'Intern', description: 'Build APIs in Go with the platform team in Pune.' } as RawJob;

const google = vi.fn<() => Response>();
const groq = vi.fn<(body: any) => Response>();
beforeEach(() => {
  resetModels();
  resetGroq();
  google.mockReset();
  groq.mockReset();
  vi.stubEnv('GEMINI_API_KEY', 'google-key');
  vi.stubEnv('GROQ_API_KEY', 'groq-key');
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) =>
    url.includes('groq.com') ? groq(JSON.parse(init.body as string)) : google(),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test('Groq reads a posting only when Google cannot', async () => {
  google.mockImplementation(googleUsedUp);
  groq.mockImplementation(() => answer());
  expect((await readPosting(readers.google, job)).details.summary).toBe('x');
  expect(groq).toHaveBeenCalledTimes(1);

  resetModels();
  const parts = [{ text: JSON.stringify({ ...reading, summary: 'from Google' }) }];
  google.mockImplementation(() => reply({ candidates: [{ finishReason: 'STOP', content: { parts } }] }));
  expect((await readPosting(readers.google, job)).details.summary).toBe('from Google');
  expect(groq).toHaveBeenCalledTimes(1);
});

test('without a Groq key, or with nothing left there, the reason is still Google\'s', async () => {
  google.mockImplementation(googleUsedUp);
  groq.mockImplementation(usedUp);
  await expect(readPosting(readers.google, job)).rejects.toThrow("Google's free limits");
  expect(groq).toHaveBeenCalledTimes(3);
  vi.stubEnv('GROQ_API_KEY', '');
  await expect(readPosting(readers.google, job)).rejects.toThrow(UsedUp);
  expect(groq).toHaveBeenCalledTimes(3);
});

test('a broken answer goes to the next model', async () => {
  groq.mockReturnValueOnce(answer('{"summary":', 'length')).mockReturnValueOnce(answer());
  expect((await askGroq('system', 'text')).answer).toEqual(reading);
  expect(groq.mock.calls.map(([body]) => body.model)).toEqual(['openai/gpt-oss-120b', 'qwen/qwen3.8-27b']);
});

test('stays within the tokens Groq allows in a minute', async () => {
  groq.mockImplementation(() => answer());
  await askGroq('s'.repeat(6000), 't'.repeat(10_000));
  const { max_completion_tokens: room } = groq.mock.calls[0]![0];
  expect(room + 16_000 / 3.6).toBeLessThan(8000);
  await expect(askGroq('s'.repeat(6000), 't'.repeat(17_000))).rejects.toThrow('too long');
  expect(groq).toHaveBeenCalledTimes(1);
});

test('tells a wrong key from a busy service', async () => {
  groq.mockImplementation(() => reply({ error: { message: 'Invalid API Key' } }, 401));
  await expect(askGroq('system', 'text')).rejects.toThrow(CannotRead);
  resetGroq();
  groq.mockImplementation(() => reply({ error: { message: 'Rate limit reached on tokens per minute (TPM)' } }, 429));
  await expect(askGroq('system', 'text')).rejects.toThrow(Busy);
});

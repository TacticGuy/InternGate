import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Busy, CannotRead, UsedUp } from './cannot-read.ts';
import { askGoogle, jsonIn, resetModels } from './google.ts';

const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const answer = (text: string, finishReason = 'STOP') =>
  reply({
    candidates: [{ finishReason, content: { parts: [{ text: 'Let me {think}', thought: true }, { text }] } }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 7 },
  });
const limit = (quotaId: string, retryDelay = '3s') =>
  reply({ error: { message: 'Quota exceeded', details: [{ violations: [{ quotaId }] }, { retryDelay }] } }, 429);

const fetched = vi.fn<typeof fetch>();
beforeEach(() => {
  resetModels();
  vi.stubGlobal('fetch', fetched);
  vi.stubEnv('GEMINI_API_KEY', 'test-key');
});
afterEach(() => {
  fetched.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test('finds the JSON in an answer', () => {
  expect(jsonIn('```json\n{"a":{"b":1}}\n```')).toEqual({ a: { b: 1 } });
  expect(() => jsonIn('Sorry.')).toThrow('no JSON');
});

test('returns the answer without the thinking, and keeps the key out of the address', async () => {
  fetched.mockResolvedValueOnce(answer('{"summary":"x"}'));
  expect(await askGoogle('system', 'text')).toEqual({ answer: { summary: 'x' }, tokens: { input: 10, output: 12 } });
  const [url, init] = fetched.mock.calls[0]!;
  expect(String(url)).not.toContain('test-key');
  expect(new Headers(init!.headers).get('x-goog-api-key')).toBe('test-key');
});

const asked = () => fetched.mock.calls.map(([url]) => /models\/(.+):/.exec(String(url))![1]);

test('goes to another model when one is busy', async () => {
  fetched.mockResolvedValueOnce(reply({ error: { message: 'high demand' } }, 503)).mockResolvedValueOnce(answer('{}'));
  expect((await askGoogle('system', 'text')).answer).toEqual({});
  expect(asked()).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
});

test('leaves a model for the day at its limit, and ends when none is left', async () => {
  fetched.mockImplementation(async () => limit('GenerateRequestsPerDayPerProjectPerModel-FreeTier'));
  await expect(askGoogle('system', 'text')).rejects.toThrow(UsedUp);
  expect(asked()).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemma-4-26b-a4b-it', 'gemma-4-31b-it']);
});

test('reports a busy service, which is not the fault of the posting', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubGlobal('fetch', fetched.mockImplementation(async () => {
    vi.advanceTimersByTime(60_000);
    return reply({ error: { message: 'high demand' } }, 503);
  }));
  await expect(askGoogle('system', 'text')).rejects.toThrow(Busy);
  vi.useRealTimers();
});

test('ends the run when the key is wrong or missing', async () => {
  fetched.mockResolvedValueOnce(reply({ error: { message: 'API key not valid' } }, 400));
  await expect(askGoogle('system', 'text')).rejects.toThrow('Check GEMINI_API_KEY');
  vi.stubEnv('GEMINI_API_KEY', '');
  await expect(askGoogle('system', 'text')).rejects.toThrow(CannotRead);
  expect(fetched).toHaveBeenCalledTimes(1);
});

test('does not repeat an answer that was cut short', async () => {
  fetched.mockResolvedValueOnce(answer('{"summary":', 'MAX_TOKENS'));
  await expect(askGoogle('system', 'text')).rejects.toThrow('MAX_TOKENS');
  expect(fetched).toHaveBeenCalledTimes(1);
});

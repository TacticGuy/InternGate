import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { JobDetails, RawJob } from '@interngate/core';
import { afterEach, expect, test, vi } from 'vitest';
import { CannotRead, detailsKey, readers, readPosting, savedReading } from './details.ts';

const job: RawJob = {
  externalId: '1',
  title: 'Backend Intern',
  locations: ['Pune'],
  countryCode: null,
  commitment: null,
  workMode: null,
  applyUrl: 'https://example.com/1',
  description: 'Build APIs in Go. Stipend: ₹30,000 per month.',
  postedAt: null,
};
const details: JobDetails = {
  summary: 'You would build APIs.',
  duties: ['Build APIs'],
  skills: ['Go', 'Rust'],
  pay: { value: { currency: 'INR', min: 30000, max: null, period: 'month' }, quote: 'Stipend: ₹30,000 per month' },
  experienceYears: null,
  graduationYears: { value: [2027], quote: '2027 batch' },
  degrees: null,
  minCgpa: null,
  deadline: null,
};

let server: Server | undefined;
afterEach(() => {
  server?.close();
  vi.unstubAllEnvs();
});

/** A stand-in for Ollama that gives one fixed answer and keeps the request. */
async function ollama(content: string, over: object = {}, status = 200) {
  const requests: any[] = [];
  server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    requests.push(JSON.parse(body));
    response.statusCode = status;
    response.end(JSON.stringify({ message: { content }, done_reason: 'stop', prompt_eval_count: 10, eval_count: 5, ...over }));
  });
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  vi.stubEnv('OLLAMA_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  return requests;
}

test('keeps what the posting proves and drops what the model added', async () => {
  const requests = await ollama(JSON.stringify(details));
  const { details: read } = await readPosting(readers.local, job);
  expect(read.pay).toEqual(details.pay);
  expect(read.skills).toEqual(['Go']);
  expect(read.graduationYears).toBeNull();
  expect(requests[0].messages[1].content).toContain(job.description);
  expect(requests[0].format.required).toContain('deadline');
});

test('a malformed or cut-off answer is an error, never empty details', async () => {
  await ollama('{"summary": "x"}');
  await expect(readPosting(readers.local, job)).rejects.toThrow('duties');
  server!.close();
  const requests = await ollama(JSON.stringify(details), { done_reason: 'length' });
  await expect(readPosting(readers.local, job)).rejects.toThrow('too long');
  // Cut off while thinking, it is asked once more to answer straight away.
  expect(requests.map(({ think }) => think)).toEqual([true, false]);
});

test('the run ends when Ollama is closed or the model is missing', async () => {
  await ollama('', { error: 'model not found' }, 404);
  await expect(readPosting(readers.local, job)).rejects.toThrow(CannotRead);
  vi.stubEnv('OLLAMA_URL', 'http://127.0.0.1:1');
  await expect(readPosting(readers.local, job)).rejects.toThrow(CannotRead);
});

test('a posting is read again only when its text changes', () => {
  const key = (over: Partial<RawJob>) => detailsKey(readers.local, { ...job, ...over });
  expect(key({ postedAt: '2026-12-01T00:00:00Z' })).toBe(key({}));
  expect(key({ description: 'New text' })).not.toBe(key({}));
});

test("Claude's reading is preferred, and the local one does not stand in for it", () => {
  const saved = { [detailsKey(readers.local, job)]: details };
  expect(savedReading(saved, job)).toBe(details);
  expect(savedReading(saved, job, readers.claude)).toBeNull();
  const better = { ...details, summary: 'Better.' };
  expect(savedReading({ ...saved, [detailsKey(readers.claude, job)]: better }, job)).toBe(better);
});

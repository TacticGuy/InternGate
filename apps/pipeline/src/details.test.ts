import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import Anthropic from '@anthropic-ai/sdk';
import type { JobDetails, RawJob } from '@interngate/core';
import { afterEach, expect, test } from 'vitest';
import { detailsKey, readPosting } from './details.ts';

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
afterEach(() => server?.close());

/** A stand-in for the Claude API that gives one fixed answer and keeps the request. */
async function claude(content: object[], stop_reason = 'end_turn') {
  const requests: any[] = [];
  server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    requests.push(JSON.parse(body));
    response.setHeader('content-type', 'application/json');
    const usage = { input_tokens: 10, output_tokens: 5 };
    response.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'm', content, stop_reason, usage }));
  });
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  const baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { client: new Anthropic({ apiKey: 'test', baseURL, maxRetries: 0 }), requests };
}

test('keeps what the posting proves and drops what Claude added', async () => {
  const { client, requests } = await claude([
    { type: 'thinking', thinking: '', signature: 'x' },
    { type: 'text', text: JSON.stringify(details) },
  ]);
  const { details: read } = await readPosting(client, job);
  expect(read.pay).toEqual(details.pay);
  expect(read.skills).toEqual(['Go']);
  expect(read.graduationYears).toBeNull();
  expect(requests[0].messages[0].content).toContain(job.description);
  expect(requests[0].output_config.format.schema.required).toContain('deadline');
});

test('a refusal or a malformed answer is an error, never empty details', async () => {
  const refused = await claude([], 'refusal');
  await expect(readPosting(refused.client, job)).rejects.toThrow('refusal');
  server!.close();
  const malformed = await claude([{ type: 'text', text: '{"summary": "x"}' }]);
  await expect(readPosting(malformed.client, job)).rejects.toThrow('parse');
});

test('a posting is read again only when its text changes', () => {
  expect(detailsKey({ ...job, postedAt: '2026-12-01T00:00:00Z' })).toBe(detailsKey(job));
  expect(detailsKey({ ...job, description: 'New text' })).not.toBe(detailsKey(job));
});

import type { RawJob } from '@interngate/core';
import { expect, test } from 'vitest';
import { explainer, explanationsIn } from './explanations.ts';

const entry = {
  id: '7',
  company: 'Acme India Pvt. Ltd.',
  title: 'QA Intern',
  location: 'Pune, India',
  url: 'https://www.linkedin.com/jobs/view/4504833623/',
  applyUrl: 'https://jobs.acme.com/job/12345/apply?ref=x',
  summary: 'Tests things.',
  bullets: ['Write tests'],
  keySkills: ['python'],
};
const job: RawJob = {
  externalId: '1', title: 'Other title', locations: ['Pune'], countryCode: 'IN', commitment: null, workMode: null,
  applyUrl: 'https://acme.example/', description: '', postedAt: null,
};
const explain = explainer(explanationsIn({ jobs: [entry, { ...entry, id: '8', summary: null }, null] }));

test('matches the same entry, posting, or title in the same city', () => {
  const expected = { summary: 'Tests things.', duties: ['Write tests'], skills: ['python'], pay: null, deadline: null };
  expect(explain('Any', true, { ...job, externalId: '7' })).toMatchObject(expected);
  expect(explain('Any', false, { ...job, applyUrl: 'https://jobs.acme.com/job/12345/' })).toMatchObject(expected);
  expect(explain('Acme', false, { ...job, title: 'QA  intern' })).toMatchObject(expected);
});

test('does not guess between two roles with the same title and city', () => {
  const twins = explainer(explanationsIn({ jobs: [entry, { ...entry, id: '9', applyUrl: null, url: null }] }));
  expect(twins('Acme', false, { ...job, title: 'QA Intern' })).toBeNull();
  expect(twins('Acme', true, { ...job, externalId: '9' })).not.toBeNull();
});

test('does not match a different role', () => {
  expect(explain('Acme', false, { ...job, externalId: '7' })).toBeNull();
  expect(explain('Acme', false, { ...job, title: 'QA Intern', locations: ['Chennai'] })).toBeNull();
  expect(explain('Other', false, { ...job, title: 'QA Intern' })).toBeNull();
  expect(explain('Acme', false, { ...job, applyUrl: 'https://jobs.acme.com/job/99999' })).toBeNull();
});

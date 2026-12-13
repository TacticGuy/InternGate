import { expect, test } from 'vitest';
import { jobSlug, slugify } from './slug.ts';

test.each([
  ['Software Engineer (Intern)', 'software-engineer-intern'],
  ['Research & Development', 'research-and-development'],
  ['Ingénieur Système', 'ingenieur-systeme'],
  ['  --  ', ''],
])('slugify(%j)', (input, expected) => {
  expect(slugify(input)).toBe(expected);
});

test('cutting a long slug never leaves a trailing dash', () => {
  expect(slugify('abc def', 4)).toBe('abc');
});

test('job slugs stay unique and valid when the title has no Latin letters', () => {
  expect(jobSlug({ company: 'Acme', title: 'इंजीनियर', shortId: 'a1b2c3' })).toBe('acme-a1b2c3');
});

test('a malformed short id is rejected', () => {
  expect(() => jobSlug({ company: 'Acme', title: 'Intern', shortId: 'A/1' })).toThrow();
});

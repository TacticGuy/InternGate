import { expect, test } from 'vitest';
import { ago, comingUp, merge, moved, read, sorted, until, webAddress, write, type Application } from './applications.ts';

const TODAY = '2026-12-26';
const make = (id: string, more: Partial<Application> = {}): Application => ({
  id,
  company: 'Acme',
  title: 'Intern',
  stage: 'saved',
  added: '2026-12-20',
  updated: 1,
  ...more,
});

test('what is written is read back the same', () => {
  const items = [make('a', { note: 'Ask Priya', deadline: '2026-12-29', url: 'https://acme.com/1', logo: '/_astro/acme.B1-x.png', listed: true })];
  expect(read(write(items))).toEqual(items);
});

test('a file that is not our list is refused, and bad entries are dropped', () => {
  expect(read('not json')).toBeNull();
  expect(read('null')).toBeNull();
  expect(read('{"applications":3}')).toBeNull();
  const kept = read(JSON.stringify({ applications: [null, { id: 'x' }, { ...make('../up') }, { ...make('ok'), stage: 'gone', added: '2026-12-20' }] }));
  expect(kept).toEqual([make('ok')]);
});

test('links and logos cannot smuggle in scripts or other sites', () => {
  expect(webAddress('javascript:alert(1)')).toBeUndefined();
  expect(webAddress('acme')).toBeUndefined();
  expect(webAddress(' https://acme.com/a ')).toBe('https://acme.com/a');
  const [item] = read(JSON.stringify({ applications: [{ ...make('a'), url: 'javascript:alert(1)', logo: '//evil.example/x.png' }] }))!;
  expect(item).toEqual(make('a'));
});

test('restoring keeps the copy changed last', () => {
  const merged = merge([make('a', { updated: 5, stage: 'offer' }), make('b')], [make('a', { updated: 3 }), make('c')]);
  expect(merged.map(({ id, stage }) => [id, stage])).toEqual([['a', 'offer'], ['b', 'saved'], ['c', 'saved']]);
});

test('applying notes the day it was opened, or today, and never changes a noted day', () => {
  expect(moved(make('a', { opened: '2026-12-24' }), 'applied', TODAY)).toMatchObject({ stage: 'applied', appliedOn: '2026-12-24' });
  expect(moved(make('a', { opened: '2026-12-24' }), 'applied', TODAY)).not.toHaveProperty('opened');
  expect(moved(make('a'), 'interview', TODAY).appliedOn).toBe(TODAY);
  expect(moved(make('a', { appliedOn: '2026-12-01' }), 'offer', TODAY).appliedOn).toBe('2026-12-01');
  expect(moved(make('a'), 'withdrawn', TODAY).appliedOn).toBeUndefined();
});

test('coming up has deadlines of saved roles and interviews of open ones, soonest first', () => {
  const due = comingUp(
    [
      make('late', { deadline: '2026-12-25' }),
      make('talk', { stage: 'interview', interviewOn: '2026-12-28' }),
      make('last', { deadline: TODAY }),
      make('sent', { stage: 'applied', deadline: '2026-12-30' }),
      make('shut', { stage: 'rejected', interviewOn: '2026-12-30' }),
    ],
    TODAY,
  );
  expect(due.map(({ item, what }) => [item.id, what])).toEqual([['last', 'deadline'], ['talk', 'interview']]);
});

test('sorts by what is due, by day and by company', () => {
  const items = [make('a', { company: 'Zed' }), make('b', { added: '2026-12-22' }), make('c', { added: '2026-12-01', deadline: '2026-12-30' })];
  const ids = (sort: Parameters<typeof sorted>[1]) => sorted(items, sort, TODAY).map(({ id }) => id).join('');
  expect(ids('soonest')).toBe('cba');
  expect(ids('newest')).toBe('bac');
  expect(ids('oldest')).toBe('cab');
  expect(ids('company')).toBe('bca');
});

test('says days in words', () => {
  expect([ago(TODAY, TODAY), ago('2026-12-25', TODAY), ago('2026-12-16', TODAY), ago('2026-12-01', TODAY), ago('2026-10-01', TODAY)]).toEqual([
    'today', 'yesterday', '10 days ago', '3 weeks ago', '2 months ago',
  ]);
  expect([until(TODAY, TODAY), until('2026-12-27', TODAY), until('2027-01-05', TODAY)]).toEqual(['today', 'tomorrow', 'in 10 days']);
});

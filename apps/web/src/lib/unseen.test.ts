import { expect, test } from 'vitest';
import { isNew, opened, roleId, show, visit, write } from './unseen.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

test('a role is remembered by the id that ends its address', () => {
  expect(roleId('acme-software-engineer-ad851ff9')).toBe('ad851ff9');
});

test('nothing is new on a first visit, or when what was stored cannot be read', () => {
  for (const stored of [null, '', 'nonsense', '[]', '{"at":1}', '{"at":"1","known":"a"}'])
    expect(visit(stored, ['a', 'b'], DAY).unseen.size).toBe(0);
});

test('roles that arrived since are new until shown, and stay new until shown on later visits', () => {
  const first = visit(null, ['a'], 0);
  const second = visit(write(first), ['a', 'b', 'c'], DAY);
  expect([...second.unseen]).toEqual(['b', 'c']);
  expect(show(second, ['a', 'b'])).toBe(true);
  expect(show(second, ['a', 'b'])).toBe(false);
  expect([...second.unseen]).toEqual(['c']);
  expect(isNew(second, 'b')).toBe(true);
  expect(isNew(second, 'a')).toBe(false);

  const third = visit(write(second), ['a', 'b', 'c'], 2 * DAY);
  expect([...third.unseen]).toEqual(['c']);
  expect(isNew(third, 'b')).toBe(false);
});

test('a reload keeps the marks, and an opened role loses its own', () => {
  const memory = visit(write(visit(null, ['a'], 0)), ['a', 'b', 'c'], DAY);
  show(memory, ['b', 'c']);
  opened(memory, 'b');
  const again = visit(write(memory), ['a', 'b', 'c'], DAY + MINUTE);
  expect(isNew(again, 'b')).toBe(false);
  expect(isNew(again, 'c')).toBe(true);
  expect(again.unseen.size).toBe(0);
});

test('a role that was away for one update is not new when it returns', () => {
  const away = visit(write(visit(null, ['a', 'b'], 0)), ['a'], DAY);
  expect(visit(write(away), ['a', 'b'], 2 * DAY).unseen.size).toBe(0);
});

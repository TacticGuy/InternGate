import { expect, test } from 'vitest';
import { tooManyFailed } from './alarm.ts';

test('a few failures are normal, a tenth of a large run is not', () => {
  expect(tooManyFailed(0, 0)).toBe(false);
  expect(tooManyFailed(5, 6)).toBe(false);
  expect(tooManyFailed(66, 660)).toBe(false);
  expect(tooManyFailed(67, 660)).toBe(true);
  expect(tooManyFailed(6, 6)).toBe(true);
});

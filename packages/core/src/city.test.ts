import { expect, test } from 'vitest';
import { citiesIn } from './city.ts';

test.each([
  [['Banglorenorth, India'], ['Bengaluru']],
  [['Bangalore South, Karnataka'], ['Bengaluru']],
  [['Bengaluru / Hydrabad'], ['Bengaluru', 'Hyderabad']],
  [['Noida, Uttar Pradesh', 'Gurugram'], ['Delhi NCR']],
  [['Ahmadabad City, India'], ['Ahmedabad']],
  [['Mumbai/ Pune, India', 'London'], ['Pune', 'Mumbai']],
  [['India'], []],
])('citiesIn(%j) is %j', (locations, cities) => {
  expect(citiesIn(locations)).toEqual(cities);
});

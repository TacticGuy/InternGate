import { expect, test } from 'vitest';
import { parseSmartRecruiters, placeName, toListing } from './smartrecruiters.ts';

// Field names and formats match the live Posting API; the text is invented.
const posting = (over: Record<string, unknown> = {}) => ({
  id: '744000168700409',
  name: 'Software Engineer Intern',
  releasedDate: '2026-12-23T09:02:34.025Z',
  location: { city: 'Bengaluru', region: 'Karnataka', country: 'in', remote: false, hybrid: true, fullLocation: 'Bengaluru, Karnataka, India' },
  typeOfEmployment: { id: 'intern', label: 'Internship' },
  postingUrl: 'https://jobs.smartrecruiters.com/Acme/744000168700409-software-engineer-intern',
  applyUrl: 'https://jobs.smartrecruiters.com/Acme/744000168700409-software-engineer-intern?oga=true',
  jobAd: {
    sections: {
      companyDescription: { title: 'Company Description', text: '<p>We make things.</p>' },
      jobDescription: { title: 'Job Description', text: '<p>Build services &amp; tests.</p>' },
      qualifications: { title: 'Qualifications', text: '<ul><li>Python</li></ul>' },
      additionalInformation: { title: 'Additional Information', text: '' },
    },
  },
  ...over,
});

test('reads a posting into a raw job, leaving out the company blurb', () => {
  const board = parseSmartRecruiters([posting()]);
  expect(board).toMatchObject({ unreadable: 0, complete: true });
  expect(board.jobs[0]).toMatchObject({
    externalId: '744000168700409',
    title: 'Software Engineer Intern',
    locations: ['Bengaluru, Karnataka'],
    countryCode: 'IN',
    commitment: 'Internship',
    workMode: 'hybrid',
    applyUrl: 'https://jobs.smartrecruiters.com/Acme/744000168700409-software-engineer-intern',
    postedAt: '2026-12-23T09:02:34.025Z',
  });
  expect(board.jobs[0]!.description).toContain('Build services & tests.');
  expect(board.jobs[0]!.description).toContain('Python');
  expect(board.jobs[0]!.description).not.toContain('We make things');
});

test('counts a broken posting as unreadable and keeps the rest', () => {
  const board = parseSmartRecruiters([posting(), { id: 'x' }]);
  expect(board.jobs).toHaveLength(1);
  expect(board).toMatchObject({ unreadable: 1, complete: false });
});

test('names the place from its parts, or from the full location', () => {
  expect(placeName({ city: 'Pune', region: null, country: 'in' })).toBe('Pune');
  expect(placeName({ city: null, region: null, fullLocation: 'Bengaluru, , India' })).toBe('Bengaluru, India');
  expect(toListing({ id: '1', name: 'Intern', location: { city: 'Pune', country: 'in' } })).toEqual({
    title: 'Intern',
    locations: ['Pune'],
    countryCode: 'IN',
  });
});

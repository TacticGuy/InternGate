import type { JobDetails, SiteListing } from '@interngate/core';

const dayFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
export const day = (date: string) => dayFormat.format(new Date(date));

export const jobPath = (job: SiteListing) => `/jobs/${job.slug}/`;

export const typeName = (job: SiteListing) => (job.type === 'internship' ? 'Internship' : 'Full-time');

export const place = (job: SiteListing) => {
  const named = job.cities.join(', ') || job.place || 'Place not stated';
  return job.remote ? `Remote (${named})` : named;
};

/** Null when the posting states no years. */
export const experience = ({ minYears }: SiteListing) => {
  if (minYears === null) return null;
  if (minYears === 0) return 'Freshers can apply';
  return `${minYears}+ ${minYears === 1 ? 'year' : 'years'}`;
};

const PERIOD = { month: 'a month', year: 'a year', total: 'in total' };

export const pay = ({ currency, min, max, period }: NonNullable<JobDetails['pay']>['value']) => {
  if (min === 0 && !max) return 'Unpaid';
  const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 });
  if (min === 0 && max) return `Up to ${money.format(max)} ${PERIOD[period]}`;
  const amount = max === null || max === min ? money.format(min) : `${money.format(min)} to ${money.format(max)}`;
  return `${amount} ${PERIOD[period]}`;
};

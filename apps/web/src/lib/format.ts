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

const HOUR = 60 * 60 * 1000;

/** How long ago, in the short form a list can scan: "Just now", "5h", "3d", "2w", "4mo". */
export function age(postedAt: string, now: number): string {
  const hours = Math.max(0, (now - Date.parse(postedAt)) / HOUR);
  if (hours < 1) return 'Just now';
  if (hours < 24) return `${Math.floor(hours)}h`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `${days}d`;
  if (days < 60) return `${Math.floor(days / 7)}w`;
  return `${Math.floor(days / 30)}mo`;
}

/** Posted within the last day, which the list marks out. */
export const isFresh = (postedAt: string | null, now: number) => postedAt !== null && now - Date.parse(postedAt) < 24 * HOUR;

/** Up to two letters for a company's badge, since we show no logos. */
export function initials(company: string): string {
  const words = company.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '?').slice(0, 2);
  return letters.toUpperCase();
}

/** One of six badge shades, always the same for a company. */
export function tone(company: string): number {
  let sum = 0;
  for (const char of company) sum = (sum * 31 + char.codePointAt(0)!) % 9973;
  return sum % 6;
}

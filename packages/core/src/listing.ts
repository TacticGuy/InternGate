import type { AtsType, EmploymentType, JobDetails } from './job.ts';

/** One role as the site shows it. Null means the posting does not say. */
export interface SiteListing {
  /** The last part of the role's own address: /jobs/<slug>/ */
  slug: string;
  company: string;
  title: string;
  type: EmploymentType;
  minYears: number | null;
  cities: string[];
  /** The employer's own words for the place, used when no known city is named. */
  place: string | null;
  remote: boolean;
  postedAt: string | null;
  url: string;
  source: AtsType;
  /** What the AI step read from the posting, or null when it has not read this one yet. */
  details: JobDetails | null;
  /** True when `details` is another job site's explanation. It holds only the summary, duties and skills. */
  borrowed?: boolean;
}

export interface SiteData {
  checkedAt: string;
  listings: SiteListing[];
}

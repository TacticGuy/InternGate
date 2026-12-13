import type { AtsType, EmploymentType } from './job.ts';

/** One role as the site shows it. Null means the posting does not say. */
export interface SiteListing {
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
}

export interface SiteData {
  checkedAt: string;
  listings: SiteListing[];
}

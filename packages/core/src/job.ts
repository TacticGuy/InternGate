import { z } from 'zod';

/** Apply links come from postings we do not control, so only web links are accepted. */
export const webUrl = z.url({ protocol: /^https?$/ });

export const employmentType = z.enum(['internship', 'fulltime']);
export const workMode = z.enum(['onsite', 'hybrid', 'remote']);
export const jobStatus = z.enum(['open', 'closed']);
export const atsType = z.enum(['greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workday', 'workable', 'zoho']);

/** What every connector returns: the posting as the employer wrote it, before filtering or AI. */
export const rawJob = z.object({
  externalId: z.string().min(1),
  title: z.string().trim().min(1),
  locations: z.array(z.string().trim().min(1)),
  /** Two-letter code, when the ATS states the country separately. */
  countryCode: z.string().length(2).nullable(),
  /** The employer's own label, such as "Intern" or "Full time". */
  commitment: z.string().nullable(),
  workMode: workMode.nullable(),
  applyUrl: webUrl,
  description: z.string(),
  postedAt: z.iso.datetime({ offset: true }).nullable(),
});

/** A value read from a posting, with the words that prove it. */
const stated = <T extends z.ZodType>(value: T) =>
  z.object({ value, quote: z.string().trim().min(1) }).nullable();

const isOrdered = (r: { min: number; max: number | null }) => r.max === null || r.max >= r.min;

/** Null always means "the posting does not say". It is shown as "Not stated" and never guessed. */
export const jobDetails = z.object({
  summary: z.string().trim().min(1),
  duties: z.array(z.string().trim().min(1)),
  skills: z.array(z.string().trim().min(1)),
  pay: stated(
    z
      .object({
        currency: z.string().regex(/^[A-Z]{3}$/),
        min: z.number().nonnegative(),
        max: z.number().nonnegative().nullable(),
        period: z.enum(['month', 'year', 'total']),
      })
      .refine(isOrdered, 'max must not be below min'),
  ),
  experienceYears: stated(
    z
      .object({ min: z.number().nonnegative(), max: z.number().nonnegative().nullable() })
      .refine(isOrdered, 'max must not be below min'),
  ),
  graduationYears: stated(z.array(z.int().min(2000).max(2100)).min(1)),
  degrees: stated(z.array(z.string().trim().min(1)).min(1)),
  minCgpa: stated(z.number().min(0).max(10)),
  deadline: stated(z.iso.date()),
});

export type EmploymentType = z.infer<typeof employmentType>;
export type WorkMode = z.infer<typeof workMode>;
export type JobStatus = z.infer<typeof jobStatus>;
export type AtsType = z.infer<typeof atsType>;
export type RawJob = z.infer<typeof rawJob>;
export type JobDetails = z.infer<typeof jobDetails>;

const squash = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

/** Drops every stated value whose quote is not actually in the posting, and every skill it never names. */
export function keepProven(details: JobDetails, posting: string): JobDetails {
  const source = squash(posting);
  const check = <T extends { quote: string } | null>(field: T): T | null =>
    field && source.includes(squash(field.quote)) ? field : null;

  return {
    ...details,
    skills: details.skills.filter((skill) => source.includes(squash(skill))),
    pay: check(details.pay),
    experienceYears: check(details.experienceYears),
    graduationYears: check(details.graduationYears),
    degrees: check(details.degrees),
    minCgpa: check(details.minCgpa),
    deadline: check(details.deadline),
  };
}

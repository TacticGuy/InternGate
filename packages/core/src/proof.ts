import type { JobDetails } from './job.ts';

const squash = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const numbersIn = (quote: string): number[] => {
  const text = squash(quote);
  const digits = text.replace(/(?<=\d),(?=\d)/g, '').match(/\d+(\.\d+)?/g) ?? [];
  const words = text.match(/[a-z]+/g) ?? [];
  return [...digits.map(Number), ...words.map((word) => WORDS.indexOf(word)).filter((n) => n >= 0)];
};

/** "B.Tech in C.S." becomes btech, in, cs. "B. Tech" is the same degree. */
const namesIn = (text: string): string[] =>
  squash(text).replace(/\b([bm])\. (?=(tech|e|sc|com)\b)/g, '$1').replace(/[.'’]/g, '').match(/[\p{L}\p{N}+#]+/gu) ?? [];

type Value<K extends keyof JobDetails> = NonNullable<JobDetails[K]> extends { value: infer V } ? V : never;

const RUPEES = /₹|\b(rs|inr|lpa|lakhs?|lacs?)\b/i;
const OTHER_MONEY = /[$€£]|\b(usd|eur|gbp)\b/i;

/** "6-8 LPA", "15k" and "₹15,000" all write the same kind of amount differently. */
function provesPay({ currency, min, max }: Value<'pay'>, quote: string): boolean {
  if (min === 0 && !max) return /\b(unpaid|no (stipend|pay|salary)|without (stipend|pay|salary))\b/i.test(quote);
  const isForeign = OTHER_MONEY.test(quote);
  if (currency === 'INR' ? isForeign : !isForeign || RUPEES.test(quote)) return false;
  if (!isForeign && !RUPEES.test(quote) && !/\b(stipend|salary|ctc|pay|package|compensation|per (month|annum|year))\b/i.test(quote)) return false;

  const scales = [1];
  if (/\d\s*k\b/i.test(quote)) scales.push(1_000);
  if (/\b(lpa|lakhs?|lacs?)\b|\d\s*l\b/i.test(quote)) scales.push(100_000);
  const amounts = numbersIn(quote).flatMap((n) => scales.map((scale) => Math.round(n * scale)));
  // "Up to 3.5 LPA" gives no lowest amount.
  const lowest = min === 0 && /\bup ?to\b/i.test(quote) ? max! : min;
  return [lowest, max ?? min].every((amount) => amounts.includes(Math.round(amount)));
}

function provesExperience({ min }: Value<'experienceYears'>, quote: string): boolean {
  if (min === 0 && /\b(freshers?|no (prior |previous |work )*experience|up to)\b/i.test(quote)) return true;
  const numbers = numbersIn(quote);
  const inMonths = /\bmonths?\b/i.test(quote) && numbers.some((n) => Math.abs(n / 12 - min) < 0.05);
  return inMonths || (/\b(years?|yrs?)\b/i.test(quote) && numbers.includes(min));
}

/** The first and last year must be named. "2025 to 2027" also proves 2026. */
function provesGraduation(years: Value<'graduationYears'>, quote: string): boolean {
  const named = numbersIn(quote).map((n) => (n < 100 ? 2000 + n : n));
  return named.includes(Math.min(...years)) && named.includes(Math.max(...years));
}

const provesCgpa = (cgpa: number, quote: string) =>
  cgpa > 0 && /\bc?gpa\b/i.test(quote.replace(/\./g, '')) && !/(\/|out of|scale of)\s*[45]\b/i.test(quote) && numbersIn(quote).includes(cgpa);

function provesDeadline(date: string, quote: string): boolean {
  const [year, , day] = date.split('-').map(Number);
  const numbers = numbersIn(quote);
  return numbers.includes(year!) && numbers.includes(day!);
}

/**
 * Drops every value the posting does not prove. A quote must be in the posting and must itself contain the value,
 * because a model that has nothing to report may invent a value and attach an unrelated quote to it.
 */
export function keepProven(details: JobDetails, posting: string): JobDetails {
  const source = squash(posting);
  const check = <V>(field: { value: V; quote: string } | null, proves: (value: V, quote: string) => boolean) => {
    // Models tend to close a quote with a full stop of their own.
    const quote = field?.quote.trim().replace(/[.,;:]+$/, '');
    return field && quote && source.includes(squash(quote)) && proves(field.value, quote) ? { ...field, quote } : null;
  };

  const { degrees, pay } = details;
  if (pay) {
    const { value, quote } = pay;
    // "Up to 3.5 LPA" is a limit, not an exact amount.
    const min = value.min === value.max && /\bup ?to\b/i.test(quote) ? 0 : value.min;
    const period = /\b(lpa|per annum|p\.?a|per year|a year)\b/i.test(quote)
      ? 'year'
      : /\b(per|a) month\b|\/\s*month|\bmonthly\b/i.test(quote)
        ? 'month'
        : value.period;
    details = { ...details, pay: { quote, value: { ...value, min, period } } };
    // A model may turn a monthly amount into a yearly one. The posting's own figure is the one to show.
    const monthly = { ...value, min: min / 12, max: value.max && value.max / 12, period };
    if (period === 'month' && value.period === 'year' && min > 0 && !provesPay(value, quote) && provesPay(monthly, quote))
      details.pay = { quote, value: monthly };
  }
  const named = namesIn(degrees?.quote ?? '');
  const provenDegrees = degrees && {
    ...degrees,
    value: degrees.value.filter((degree) => !/\brelated\b/i.test(degree) && namesIn(degree).every((word) => named.includes(word))),
  };

  return {
    ...details,
    skills: details.skills.filter((skill) => source.includes(squash(skill))),
    pay: check(details.pay, provesPay),
    experienceYears: check(details.experienceYears, provesExperience),
    graduationYears: check(details.graduationYears, provesGraduation),
    degrees: check(provenDegrees, (value) => value.length > 0),
    minCgpa: check(details.minCgpa, provesCgpa),
    deadline: check(details.deadline, provesDeadline),
  };
}

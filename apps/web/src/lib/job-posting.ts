import type { SiteListing } from '@interngate/core';

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Search engines' description of a role (schema.org JobPosting), as the text of a JSON-LD script.
 * Not on the site: Google requires the full job description here and may penalise sites that give less, and we
 * publish only a summary. See PLAN.md, stage 2.
 * Null when a field they require is unknown, because a partial record is treated as an error.
 */
export function jobPosting(job: SiteListing): string | null {
  const { details, postedAt } = job;
  if (!details || !postedAt || !(job.cities.length || job.remote)) return null;

  const pay = details.pay?.value;
  const description = [
    `<p>${escapeHtml(details.summary)}</p>`,
    details.duties.length ? `<ul>${details.duties.map((duty) => `<li>${escapeHtml(duty)}</li>`).join('')}</ul>` : '',
  ].join('');

  const record = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description,
    datePosted: postedAt,
    validThrough: details.deadline ? `${details.deadline.value}T23:59:59+05:30` : undefined,
    employmentType: job.type === 'internship' ? 'INTERN' : 'FULL_TIME',
    hiringOrganization: { '@type': 'Organization', name: job.company },
    jobLocation: job.cities.length
      ? job.cities.map((city) => ({
          '@type': 'Place',
          address: { '@type': 'PostalAddress', addressLocality: city, addressCountry: 'IN' },
        }))
      : undefined,
    jobLocationType: job.remote ? 'TELECOMMUTE' : undefined,
    applicantLocationRequirements: job.remote ? { '@type': 'Country', name: 'India' } : undefined,
    baseSalary:
      pay && pay.min > 0 && pay.period !== 'total'
        ? {
            '@type': 'MonetaryAmount',
            currency: pay.currency,
            value: {
              '@type': 'QuantitativeValue',
              ...(pay.max === null ? { value: pay.min } : { minValue: pay.min, maxValue: pay.max }),
              unitText: pay.period.toUpperCase(),
            },
          }
        : undefined,
    directApply: false,
  };
  // Posting text could contain "</script>", which would end the script element early.
  return JSON.stringify(record).replace(/</g, '\\u003c');
}

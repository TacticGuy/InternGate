export function slugify(text: string, maxLength = 70): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, maxLength)
    .replace(/^-+|-+$/g, '');
}

/**
 * The address of a job page. Computed once, when a job is first seen, then stored:
 * the database refuses to change it, so a retitled job keeps its URL.
 */
export function jobSlug(job: { company: string; title: string; shortId: string }): string {
  if (!/^[a-z0-9]{6,}$/.test(job.shortId)) {
    throw new Error(`shortId must be 6 or more lowercase letters or digits: ${job.shortId}`);
  }
  return [slugify(job.company), slugify(job.title), job.shortId].filter(Boolean).join('-');
}

import type { APIRoute } from 'astro';
import { roleGroups, rolePath } from '../lib/roles.ts';
import { siteData } from '../lib/site-data.ts';

/** The pages search engines should list. Roles without a summary are left out, as their pages ask not to be listed. */
export const GET: APIRoute = ({ site }) => {
  const jobs = (siteData?.listings ?? []).filter((job) => job.details && !job.borrowed).map((job) => `/jobs/${job.slug}/`);
  const roles = roleGroups.filter((group) => group.jobs.length).map((group) => rolePath(group.kind));
  const urls = ['/', '/roles/', ...roles, '/companies/', '/applications/', '/about/', '/privacy/', '/terms/', '/contact/', ...jobs]
    .map((path) => `<url><loc>${new URL(path, site).href}</loc></url>`)
    .join('\n');
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
    { headers: { 'content-type': 'application/xml' } },
  );
};

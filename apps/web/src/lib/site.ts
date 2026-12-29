/** The address employers and readers write to: removal requests, corrections and privacy questions. */
export const CONTACT_EMAIL = 'supportinterngate@gmail.com';

/**
 * The site's token from Cloudflare Web Analytics (dash.cloudflare.com > Web Analytics > Manage site). It is not a
 * secret: every visitor's browser sees it. While it is empty, no analytics are loaded.
 */
export const ANALYTICS_TOKEN: string = 'a42cd16302b24fbe8fce26d7e74c100b';

/** When About, Privacy and Terms last changed in substance. Update it with them. */
export const POLICIES_UPDATED = '2026-12-26';

/** Tells search engines the site's name and logo, and that it is not another organisation called InternGate. */
const HOME = 'https://interngate.in/';
export const ABOUT_SITE = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${HOME}#website`,
      url: HOME,
      name: 'InternGate',
      alternateName: 'interngate.in',
      description: 'A job board for engineering internships and entry-level jobs in India.',
      inLanguage: 'en-IN',
      publisher: { '@id': `${HOME}#organization` },
    },
    {
      '@type': 'Organization',
      '@id': `${HOME}#organization`,
      url: HOME,
      name: 'InternGate',
      logo: `${HOME}logo-512.png?v=3`,
      email: CONTACT_EMAIL,
      description: 'InternGate runs interngate.in, a free job board for engineering internships and entry-level jobs in India.',
      disambiguatingDescription: 'The online job board at interngate.in. Not connected to other organisations with the same name.',
    },
  ],
};

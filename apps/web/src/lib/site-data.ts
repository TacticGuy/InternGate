import type { SiteData } from '@interngate/core';

// Written by `npm run survey`. Missing on a fresh checkout, so every page must also work without it.
const files = import.meta.glob<SiteData>('../data/jobs.json', { eager: true, import: 'default' });

export const siteData: SiteData | undefined = Object.values(files)[0];

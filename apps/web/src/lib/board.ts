import type { SiteListing } from '@interngate/core';

/** Roles on one page of the list. */
export const PAGE = 20;

/** Every job card, for the list to load once the home page is showing (pages/board/cards.astro). */
export const CARDS = '/board/cards/';

export const newestFirst = (listings: SiteListing[]) =>
  listings.toSorted((a, b) => (b.postedAt ?? '').localeCompare(a.postedAt ?? ''));

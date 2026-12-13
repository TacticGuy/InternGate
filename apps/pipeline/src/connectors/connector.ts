import { rawJob, type RawJob } from '@interngate/core';
import { convert } from 'html-to-text';

export interface Board {
  jobs: RawJob[];
  /** Postings the ATS listed but we could not read. */
  unreadable: number;
  /** True only when every open posting is in `jobs`. Otherwise a missing job does not prove it closed. */
  complete: boolean;
}

/** What is known about a posting before its page is opened. */
export type Listing = Pick<RawJob, 'title' | 'locations' | 'countryCode'>;

/** Throws when the board cannot be read at all, so a failure never looks like an empty board. */
/**
 * `isWanted` lets a connector that needs one request per posting skip those the filter would reject anyway.
 */
export type Connector = (token: string, isWanted: (listing: Listing) => boolean) => Promise<Board>;

/** Maps each posting on its own, so one broken posting does not lose the whole board. */
export function readPostings(postings: unknown[], toRawJob: (posting: unknown) => unknown): Board {
  const board: Board = { jobs: [], unreadable: 0, complete: true };
  for (const posting of postings) {
    try {
      board.jobs.push(rawJob.parse(toRawJob(posting)));
    } catch {
      board.unreadable++;
      board.complete = false;
    }
  }
  return board;
}

export function htmlToText(html: string): string {
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: 'a', options: { ignoreHref: true } },
      { selector: 'img', format: 'skip' },
      ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((selector) => ({ selector, options: { uppercase: false } })),
    ],
  }).trim();
}

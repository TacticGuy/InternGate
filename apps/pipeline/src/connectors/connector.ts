import { rawJob, type RawJob } from '@interngate/core';
import { convert } from 'html-to-text';

export interface Board {
  jobs: RawJob[];
  /** Postings the ATS listed but we could not read. While above zero, absence does not prove a job closed. */
  unreadable: number;
}

/** Throws when the board cannot be read at all, so a failure never looks like an empty board. */
export type Connector = (token: string) => Promise<Board>;

/** Maps each posting on its own, so one broken posting does not lose the whole board. */
export function readPostings(postings: unknown[], toRawJob: (posting: unknown) => unknown): Board {
  const board: Board = { jobs: [], unreadable: 0 };
  for (const posting of postings) {
    try {
      board.jobs.push(rawJob.parse(toRawJob(posting)));
    } catch {
      board.unreadable++;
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

// The roles a reader keeps on the My applications page. They are stored in the reader's own browser and never sent
// anywhere (scripts/track.ts), so everything read back is checked: it may be an old version or an edited backup.

/** The stages in order, each with the group it is listed under and how far along it is, out of 5. */
export const STAGES = {
  saved: { label: 'Saved', about: 'You mean to apply', group: 'saved', step: 0 },
  applied: { label: 'Applied', about: 'You have sent it', group: 'waiting', step: 1 },
  review: { label: 'Under review', about: 'The employer has opened it', group: 'moving', step: 2 },
  shortlisted: { label: 'Shortlisted', about: 'You are through the first cut', group: 'moving', step: 2 },
  test: { label: 'Online test', about: 'An assessment has arrived', group: 'moving', step: 3 },
  interview: { label: 'Interview', about: 'You are asked to talk', group: 'moving', step: 4 },
  offer: { label: 'Offer', about: 'They said yes', group: 'moving', step: 5 },
  rejected: { label: 'Rejected', about: 'They said no', group: 'closed', step: 0 },
  withdrawn: { label: 'Withdrawn', about: 'You stepped out', group: 'closed', step: 0 },
} as const;
export type Stage = keyof typeof STAGES;
export type Group = (typeof STAGES)[Stage]['group'];
export const stages = Object.keys(STAGES) as Stage[];

/** The groups in the order the list shows them. */
export const GROUPS: Record<Group, string> = {
  moving: 'Moving forward',
  waiting: 'Waiting to hear',
  saved: 'Saved to apply',
  closed: 'Closed',
};

/** The board's columns: the stages each holds, and the one a card gets when it is dropped there. */
export const COLUMNS: { label: string; holds: Stage[]; drop: Stage }[] = [
  { label: 'Saved', holds: ['saved'], drop: 'saved' },
  { label: 'Applied', holds: ['applied', 'review', 'shortlisted'], drop: 'applied' },
  { label: 'Online test', holds: ['test'], drop: 'test' },
  { label: 'Interview', holds: ['interview'], drop: 'interview' },
  { label: 'Offer', holds: ['offer'], drop: 'offer' },
  { label: 'Closed', holds: ['rejected', 'withdrawn'], drop: 'rejected' },
];

/** Dates are days as the reader's own calendar has them, written 2026-12-26. */
export interface Application {
  /** The role's slug, or a made-up id for one the reader typed in. */
  id: string;
  company: string;
  title: string;
  stage: Stage;
  added: string;
  /** When it last changed, in milliseconds. Decides which copy wins when a backup is restored. */
  updated: number;
  /** True for a role on this site, whose page is /jobs/<id>/. */
  listed?: boolean;
  url?: string;
  logo?: string;
  /** The day Apply was pressed, until the reader says whether they went through with it. */
  opened?: string;
  appliedOn?: string;
  deadline?: string;
  interviewOn?: string;
  note?: string;
}

export const dayOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value));
/** Whole days from one day to another. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Only web addresses: a link in a backup file could otherwise run a script. */
export function webAddress(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const text = (value: unknown, most: number) => (typeof value === 'string' ? value.trim().slice(0, most) : '');

function readOne(raw: unknown): Application | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const from = raw as Record<string, unknown>;
  const id = text(from.id, 200);
  const company = text(from.company, 120);
  const title = text(from.title, 200);
  if (!/^[\w-]+$/.test(id) || !company || !title || !isDay(from.added)) return null;
  const item: Application = {
    id,
    company,
    title,
    stage: stages.includes(from.stage as Stage) ? (from.stage as Stage) : 'saved',
    added: from.added,
    updated: typeof from.updated === 'number' ? from.updated : 0,
  };
  if (from.listed === true) item.listed = true;
  const url = webAddress(from.url);
  if (url) item.url = url;
  // Logos are files of this site.
  if (typeof from.logo === 'string' && /^\/[\w][\w./-]*$/.test(from.logo)) item.logo = from.logo;
  for (const name of ['opened', 'appliedOn', 'deadline', 'interviewOn'] as const) {
    const value = from[name];
    if (isDay(value)) item[name] = value;
  }
  const note = text(from.note, 4000);
  if (note) item.note = note;
  return item;
}

/** Reads what was stored or backed up. Null when it is not our list at all; single bad entries are dropped. */
export function read(json: string): Application[] | null {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  const items = (data as { applications?: unknown } | null)?.applications;
  if (!Array.isArray(items)) return null;
  return merge(items.map(readOne).filter((item) => item !== null), []);
}
export const write = (applications: Application[]) => JSON.stringify({ version: 1, applications });

/** Both lists as one. Of two copies of a role, the one changed last stays. */
export function merge(mine: Application[], theirs: Application[]): Application[] {
  const all = new Map<string, Application>();
  for (const item of [...mine, ...theirs]) {
    const other = all.get(item.id);
    if (!other || item.updated > other.updated) all.set(item.id, item);
  }
  return [...all.values()];
}

/** The item at a new stage. Applying notes the day, unless one is noted already. */
export function moved(item: Application, stage: Stage, today: string): Application {
  const next = { ...item, stage };
  delete next.opened;
  if (stage !== 'saved' && !next.appliedOn && STAGES[stage].group !== 'closed') next.appliedOn = item.opened ?? today;
  return next;
}

export interface Due {
  item: Application;
  what: 'deadline' | 'interview';
  day: string;
}
/** Dates still ahead: last days to apply for saved roles, and interviews. Soonest first. */
export function comingUp(items: Application[], today: string): Due[] {
  return items
    .flatMap((item): Due[] => {
      if (item.stage === 'saved') return item.deadline ? [{ item, what: 'deadline', day: item.deadline }] : [];
      if (STAGES[item.stage].group === 'closed' || !item.interviewOn) return [];
      return [{ item, what: 'interview', day: item.interviewOn }];
    })
    .filter(({ day }) => day >= today)
    .sort((a, b) => a.day.localeCompare(b.day));
}

export type Sort = 'soonest' | 'newest' | 'oldest' | 'company';
const since = (item: Application) => item.appliedOn ?? item.added;
export function sorted(items: Application[], sort: Sort, today: string): Application[] {
  const due = new Map(comingUp(items, today).map(({ item, day }) => [item.id, day]));
  const newest = (a: Application, b: Application) => since(b).localeCompare(since(a)) || b.updated - a.updated;
  return items.toSorted((a, b) => {
    if (sort === 'company') return a.company.localeCompare(b.company, 'en', { sensitivity: 'base' }) || newest(a, b);
    if (sort === 'oldest') return newest(b, a);
    if (sort === 'soonest') return (due.get(a.id) ?? '9').localeCompare(due.get(b.id) ?? '9') || newest(a, b);
    return newest(a, b);
  });
}

/** "today", "yesterday", "5 days ago", "3 weeks ago", "2 months ago". */
export function ago(day: string, today: string): string {
  const days = daysBetween(day, today);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}
/** "today", "tomorrow", "in 5 days". */
export function until(day: string, today: string): string {
  const days = daysBetween(today, day);
  return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
}

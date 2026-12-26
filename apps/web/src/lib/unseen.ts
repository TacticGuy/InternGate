// Which roles are new to this reader. The browser remembers which roles were on the board, because a role's posting
// date can be missing or older than the day it was listed here. Kept in local storage and never sent anywhere.

/** Roles are remembered by the short id that ends their address, which stays when a title is corrected. */
export const roleId = (slug: string) => slug.slice(slug.lastIndexOf('-') + 1);

export interface Memory {
  /** When the board was last open, in milliseconds. */
  at: number;
  /** Every role the board has had while the reader was here. */
  known: Set<string>;
  /** Arrived since, and not shown to the reader yet. */
  unseen: Set<string>;
  /** Arrived since, and shown during this visit. They keep their dot until the next one. */
  shown: Set<string>;
}

/** Coming back within this time, or reloading, continues the same visit. */
const VISIT_GAP = 30 * 60 * 1000;
/** Roles that left the board are remembered up to this many in all, so one that returns is not new again. */
const MOST = 8000;

function read(stored: string | null): Memory | null {
  try {
    const from = JSON.parse(stored ?? 'null') as Record<string, unknown> | null;
    if (typeof from?.at !== 'number' || typeof from.known !== 'string' || !from.known) return null;
    const ids = (value: unknown) => new Set(typeof value === 'string' && value ? value.split(' ') : []);
    return { at: from.at, known: ids(from.known), unseen: ids(from.unseen), shown: ids(from.shown) };
  } catch {
    return null;
  }
}

export const write = ({ at, known, unseen, shown }: Memory) =>
  JSON.stringify({ at, known: [...known].join(' '), unseen: [...unseen].join(' '), shown: [...shown].join(' ') });

/** What is new now that the board holds these roles. Nothing is on a first visit: it would be everything. */
export function visit(stored: string | null, current: string[], now: number): Memory {
  const last = read(stored);
  if (!last) return { at: now, known: new Set(current), unseen: new Set(), shown: new Set() };
  const same = now - last.at <= VISIT_GAP;
  return {
    at: now,
    known: new Set([...new Set([...current, ...last.known])].slice(0, Math.max(MOST, current.length))),
    unseen: new Set(current.filter((id) => last.unseen.has(id) || !last.known.has(id))),
    shown: new Set(same ? current.filter((id) => last.shown.has(id)) : []),
  };
}

export const isNew = (memory: Memory, id: string) => memory.unseen.has(id) || memory.shown.has(id);

/** The reader has these roles in front of them. True when that changed anything. */
export function show(memory: Memory, ids: string[]): boolean {
  const first = ids.filter((id) => memory.unseen.delete(id));
  for (const id of first) memory.shown.add(id);
  return first.length > 0;
}

/** The reader opened this role, so it is no longer new. */
export function opened(memory: Memory, id: string) {
  memory.unseen.delete(id);
  memory.shown.delete(id);
}

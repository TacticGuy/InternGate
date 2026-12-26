// Keeps the reader's applications in their browser's local storage, and works the Save buttons on roles. Pressing
// Apply keeps the role too, since the employer's site opens elsewhere and the role is easily lost; the My
// applications page then asks whether they went through with it.

import { dayOf, read, STAGES, write, type Application } from '../lib/applications.ts';

const KEY = 'applications';
/** Sent on the document after every change, in this tab or another. */
export const CHANGED = 'applications:change';

export function load(): Application[] {
  try {
    return read(localStorage.getItem(KEY) ?? '') ?? [];
  } catch {
    return [];
  }
}

/** False when the browser refuses, as with storage turned off or full. */
export function store(items: Application[]): boolean {
  try {
    if (items.length) localStorage.setItem(KEY, write(items));
    else localStorage.removeItem(KEY);
  } catch {
    return false;
  }
  document.dispatchEvent(new Event(CHANGED));
  return true;
}

/** The role a button or link belongs to: its card, or the role's own page, which may be open beside the list. */
function roleOf(element: Element): Application | null {
  const card = element.closest<HTMLElement>('.row');
  const from = card ?? (element.closest('.pane') ?? document).querySelector<HTMLElement>('[data-role]');
  if (!from) return null;
  const { slug, company, deadline } = from.dataset;
  const title = card ? card.querySelector('.role a')?.textContent : from.dataset.title;
  const url = card ? card.querySelector<HTMLAnchorElement>('[data-apply]')?.href : from.dataset.url;
  const logo = (card ?? from.closest('article, .pane'))?.querySelector('.crest img')?.getAttribute('src');
  if (!slug || !company || !title) return null;
  return {
    id: slug,
    company,
    title: title.trim(),
    stage: 'saved',
    added: dayOf(new Date()),
    updated: Date.now(),
    listed: true,
    ...(url && { url }),
    ...(logo && { logo }),
    ...(deadline && { deadline }),
  };
}

export function setUpTracking() {
  /** Shows on each Save button whether its role is kept, and at which stage. */
  function mark() {
    const kept = new Map(load().map((item) => [item.id, item]));
    for (const button of document.querySelectorAll<HTMLElement>('[data-save]')) {
      const slug = button.closest<HTMLElement>('[data-slug]')?.dataset.slug;
      const stage = slug ? kept.get(slug)?.stage : undefined;
      if (button.dataset.save === (stage ?? '')) continue;
      button.dataset.save = stage ?? '';
      const label = stage ? STAGES[stage].label : 'Save';
      button.setAttribute('aria-label', !stage ? 'Save this role' : stage === 'saved' ? 'Saved. Press to remove' : `${label}. Open My applications`);
      button.title = label;
      const words = button.querySelector('span');
      if (words) words.textContent = label;
    }
  }

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest<HTMLElement>('[data-save]');
    if (button) {
      const role = roleOf(button);
      if (!role) return;
      const items = load();
      const kept = items.find(({ id }) => id === role.id);
      // Past "saved" there are dates and notes to lose, so the button leads to them instead of removing the role.
      if (kept && (kept.stage !== 'saved' || kept.note)) location.href = '/applications/';
      else if (!store(kept ? items.filter((item) => item !== kept) : [role, ...items])) button.title = 'Your browser does not allow saving';
      return;
    }
    const apply = target?.closest('[data-apply]');
    const role = apply && roleOf(apply);
    if (!role) return;
    const items = load();
    const kept = items.find(({ id }) => id === role.id);
    if (kept && kept.stage !== 'saved') return;
    const opened: Application = { ...(kept ?? role), opened: role.added, updated: role.updated };
    store([opened, ...items.filter((item) => item !== kept)]);
  });

  document.addEventListener(CHANGED, mark);
  addEventListener('storage', (event) => {
    if (event.key === KEY || event.key === null) document.dispatchEvent(new Event(CHANGED));
  });
  // Going back can bring up a page as it was left.
  addEventListener('pageshow', (event) => {
    if (event.persisted) document.dispatchEvent(new Event(CHANGED));
  });
  // Cards and the role beside them are drawn as they are needed.
  const main = document.querySelector('main')!;
  if (!main.querySelector('#jobs, [data-role]')) return;
  let waiting = false;
  new MutationObserver(() => {
    if (waiting) return;
    waiting = true;
    queueMicrotask(() => {
      mark();
      waiting = false;
    });
  }).observe(main, { childList: true, subtree: true });
  mark();
}

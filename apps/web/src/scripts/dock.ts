// Phones only: the bottom bar (components/Dock.astro) and, on the board, the search and filter buttons that stand in
// for the row of filters. The filters themselves are the same form on every screen; on a phone they sit in a sheet.

import { addLinkLens } from './lens.ts';

/** Sent by the board after each change (components/JobBoard.astro). */
export interface Rendered {
  /** How many roles match. */
  found: number;
}

export function setUpDock() {
  const dock = document.querySelector<HTMLElement>('[data-dock]');
  if (!dock) return;

  // Going back keeps the reader's place in the list, which opening the home page again would lose.
  dock.querySelector('[data-dock-back]')?.addEventListener('click', (event) => {
    const from = document.referrer && new URL(document.referrer);
    if (!from || from.origin !== location.origin || from.pathname !== '/' || history.length < 2) return;
    event.preventDefault();
    history.back();
  });

  const tabs = dock.querySelector<HTMLElement>('.dock-tabs');
  if (tabs) addLinkLens(tabs);
  // The tab of the page being read goes to its top.
  tabs?.addEventListener('click', (event) => {
    if (!(event.target as Element).closest('a[aria-current]')) return;
    event.preventDefault();
    toTop(0);
  });

  const form = document.querySelector<HTMLFormElement>('#filters');
  const sheet = document.querySelector<HTMLElement>('#picks');
  if (!form || !sheet) return;
  const query = form.querySelector<HTMLInputElement>('[name=q]')!;
  const selects = [...sheet.querySelectorAll('select')];
  const changed = () => form.dispatchEvent(new Event('input', { bubbles: true }));

  // Past the filters, the tabs give way to a search bar. The round button brings them back until the next scroll.
  let past = false;
  new IntersectionObserver(
    ([entry]) => {
      past = !entry!.isIntersecting && entry!.boundingClientRect.top < 100;
      dock.classList.toggle('is-find', past);
    },
    { rootMargin: '-62px 0px 0px' },
  ).observe(form);
  let since = 0;
  dock.querySelector('[data-dock-tabs]')?.addEventListener('click', () => {
    dock.classList.remove('is-find');
    since = scrollY;
    dock.querySelector<HTMLElement>('.dock-tabs a')?.focus({ preventScroll: true });
  });
  addEventListener(
    'scroll',
    () => {
      if (past && Math.abs(scrollY - since) > 60) dock.classList.add('is-find');
    },
    { passive: true },
  );

  const search = (on: boolean) => form.classList.toggle('is-searching', on);
  for (const button of document.querySelectorAll('[data-search-open]'))
    button.addEventListener('click', () => {
      search(true);
      toTop(0);
      // In the same tap, or a phone does not bring up its keyboard.
      query.focus({ preventScroll: true });
    });
  form.querySelector('[data-search-cancel]')!.addEventListener('click', () => {
    search(false);
    if (!query.value) return;
    query.value = '';
    changed();
  });
  // Enter has nothing to send, since the list already follows the typing; it puts the keyboard away.
  form.addEventListener('submit', () => query.blur());

  sheet.querySelector('[data-filters-show]')!.addEventListener('click', () => {
    sheet.hidePopover();
    if (past) toTop(form.getBoundingClientRect().top + scrollY - 70);
  });
  sheet.querySelector('[data-filters-reset]')!.addEventListener('click', () => {
    for (const select of selects) select.value = '';
    document.dispatchEvent(new Event('picks:sync'));
    changed();
  });
  // A wider window shows the filters in their row again.
  matchMedia('(max-width: 52rem)').addEventListener('change', ({ matches }) => {
    if (!matches && sheet.matches(':popover-open')) sheet.hidePopover();
  });

  const update = (found?: number) => {
    const set = selects.filter((select) => select.value).length;
    for (const button of document.querySelectorAll<HTMLElement>('[popovertarget=picks]')) {
      button.toggleAttribute('data-on', set > 0);
      button.setAttribute('aria-label', set ? `Filters, ${set} set` : 'Filters');
    }
    if (query.value) search(true);
    else if (document.activeElement !== query && !form.contains(document.activeElement)) search(false);
    if (found === undefined) return;
    const roles = `${found} ${found === 1 ? 'role' : 'roles'}`;
    sheet.querySelector('[data-filters-show]')!.textContent = found ? `Show ${roles}` : 'No roles match';
    dock.querySelector('[data-search-label]')!.textContent = query.value ? `“${query.value}”, ${roles}` : `Search ${roles}`;
  };
  document.addEventListener('board:render', (event) => update((event as CustomEvent<Rendered>).detail.found));
  update();
}

function toTop(top: number) {
  scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

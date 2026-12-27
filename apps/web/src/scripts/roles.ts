// The filters on /roles/ and on each kind's page (components/RoleTools.astro). They live in the address, and the
// links from the cards carry the city and type on to the page they open.

import { setUpPicks, syncPicks } from './pick.ts';
import { setUpSegs, syncSegs } from './seg.ts';

type Filters = Record<'q' | 'city' | 'type', string>;

const number = new Intl.NumberFormat('en-IN');
const amount = (n: number, one: string) => `${number.format(n)} ${n === 1 ? one : `${one}s`}`;

/** `draw` shows what fits the filters, and returns what the line beside them says, or null when nothing fits. */
function setUp(draw: (filters: Filters, link: string) => string | null) {
  const form = document.querySelector<HTMLFormElement>('#ro-tools');
  if (!form) return;
  const count = document.querySelector<HTMLElement>('#ro-count')!;
  const none = document.querySelector<HTMLElement>('#ro-none')!;
  const names = ['q', 'city', 'type'] as const;

  function render() {
    const data = new FormData(form!);
    const filters = Object.fromEntries(names.map((name) => [name, String(data.get(name) ?? '').trim()])) as Filters;
    const query = (keys: readonly (keyof Filters)[]) => {
      const params = new URLSearchParams(keys.filter((key) => filters[key]).map((key) => [key, filters[key]]));
      return params.size ? `?${params}` : '';
    };
    const text = draw(filters, query(['city', 'type']));
    count.textContent = text ?? 'No roles match';
    none.hidden = text !== null;
    history.replaceState(null, '', location.pathname + query(names));
  }

  setUpPicks(form);
  setUpSegs(form);
  for (const [name, value] of new URLSearchParams(location.search)) {
    const field = form.elements.namedItem(name);
    if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof RadioNodeList) field.value = value;
    // A city with nothing here would otherwise leave the menu blank.
    if (field instanceof HTMLSelectElement && field.selectedIndex < 0) field.selectedIndex = 0;
  }
  syncPicks();
  syncSegs();
  render();

  form.addEventListener('input', (event) => {
    // Typing in the menu's own search box only narrows that menu.
    if (!(event.target as Element).closest('.pick-menu')) render();
  });
  form.addEventListener('submit', (event) => event.preventDefault());
  document.querySelector('#ro-clear')!.addEventListener('click', () => {
    form.reset();
    syncPicks();
    syncSegs();
    render();
  });
}

/** The cards on /roles/, one for each kind of work. */
export function setUpRoleCards() {
  const grid = document.querySelector<HTMLElement>('#ro-grid')!;
  const cards = [...grid.children].map((item) => {
    const card = item as HTMLElement;
    const link = card.querySelector('a')!;
    return {
      card,
      link,
      path: link.pathname,
      names: ` ${card.dataset.names!.replace(/[(),]/g, ' ')}`,
      counts: JSON.parse(card.dataset.counts!) as Record<string, [number, number]>,
      open: card.querySelector('.ro-open b')!,
      unit: card.querySelector('.ro-open span')!,
      split: card.querySelector('.ro-split')!,
    };
  });
  setUp(({ q, city, type }, query) => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    let total = 0;
    const order: [HTMLElement, number][] = [];
    for (const { card, link, path, names, counts, open, unit, split } of cards) {
      const [internships, fulltime] = counts[city] ?? [0, 0];
      const here = (type === 'fulltime' ? 0 : internships) + (type === 'internship' ? 0 : fulltime);
      card.hidden = here === 0 || !words.every((word) => names.includes(` ${word}`));
      open.textContent = number.format(here);
      unit.textContent = here === 1 ? 'opening' : 'openings';
      split.textContent = [
        type !== 'fulltime' && internships && amount(internships, 'internship'),
        type !== 'internship' && fulltime && `${number.format(fulltime)} full-time`,
      ].filter(Boolean).join(' · ');
      link.href = path + query;
      order.push([card, path.endsWith('/other/') ? -1 : here]);
      if (card.hidden) continue;
      shown++;
      total += here;
    }
    // The busiest kind first, for this city and type.
    grid.append(...order.sort((a, b) => b[1] - a[1]).map(([card]) => card));
    grid.hidden = shown === 0;
    return shown ? `${amount(shown, 'kind')} of work, ${amount(total, 'opening')}` : null;
  });
}

/** The roles on one kind's page. */
export function setUpRoleList() {
  const sections = [...document.querySelectorAll<HTMLElement>('#ro-lists > section')].map((section) => ({
    section,
    count: section.querySelector('h2 b')!,
    items: [...section.querySelectorAll('li')].map((item) => ({ item, type: item.dataset.type, cities: item.dataset.cities!.split('|') })),
  }));
  setUp(({ city, type }) => {
    let shown = 0;
    for (const { section, count, items } of sections) {
      let here = 0;
      for (const { item, type: own, cities } of items) {
        item.hidden = !((!type || own === type) && (!city || cities.includes(city)));
        if (!item.hidden) here++;
      }
      section.hidden = here === 0;
      count.textContent = number.format(here);
      shown += here;
    }
    return shown ? amount(shown, 'opening') : null;
  });
}

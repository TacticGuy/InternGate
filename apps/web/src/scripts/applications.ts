// The My applications page: draws the reader's list from their browser and saves what they change. Everything typed
// or restored is put in as text, never as HTML.

import {
  ago,
  COLUMNS,
  comingUp,
  dayOf,
  daysBetween,
  GROUPS,
  merge,
  moved,
  read,
  sorted,
  STAGES,
  stages,
  until,
  webAddress,
  write,
  type Application,
  type Group,
  type Sort,
  type Stage,
} from '../lib/applications.ts';
import { initials, tone } from '../lib/format.ts';
import { setUpSegs } from './seg.ts';
import { CHANGED, load, store } from './track.ts';

type Child = Node | string | null | false | undefined;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children.filter((child): child is Node | string => Boolean(child)));
  return element;
}
const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const dayFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' });
const short = (day: string) => dayFormat.format(new Date(day));

export function setUpApplications() {
  const form = find<HTMLFormElement>('#ap-form');
  const adder = find<HTMLButtonElement>('#ap-add');
  const said = find('#ap-said');
  const undo = said.querySelector('button')!;
  const all = find('#ap-all');
  const list = find('#ap-list');
  const board = find('#ap-board');
  const query = find<HTMLInputElement>('#ap-q');
  const sort = find<HTMLSelectElement>('#ap-sort');
  const chips = [...document.querySelectorAll<HTMLButtonElement>('.ap-chips button')];
  let items = load();
  let today = dayOf(new Date());
  let group: Group | '' = '';
  /** The role whose details are open. */
  let open: string | null = null;
  /** Roles that have since left the site, so their page is gone. */
  const gone = new Set<string>();
  const checked = new Set<string>();
  /** Set while this page saves, as it draws the change itself. */
  let own = false;

  let hide = 0;
  function say(message: string, back?: Application[]) {
    said.querySelector('span')!.textContent = message;
    undo.hidden = !back;
    undo.onclick = () => {
      save(back!);
      say('Put back.');
    };
    said.hidden = false;
    clearTimeout(hide);
    hide = window.setTimeout(() => (said.hidden = true), back ? 12_000 : 5_000);
  }

  function keep(next: Application[]) {
    own = true;
    const kept = store(next);
    own = false;
    if (kept) items = next;
    else say('Your browser did not allow saving. Storage may be full or turned off.');
    return kept;
  }
  function save(next: Application[]) {
    const kept = keep(next);
    render();
    return kept;
  }
  const replace = (id: string, change: (item: Application) => Application) =>
    items.map((item) => (item.id === id ? { ...change(item), updated: Date.now() } : item));
  function move(item: Application, stage: Stage) {
    if (item.stage === stage) return;
    const before = items;
    if (save(replace(item.id, (old) => moved(old, stage, today)))) say(`${item.title}: ${STAGES[stage].label}.`, before);
  }
  function remove(item: Application) {
    const before = items;
    if (save(items.filter(({ id }) => id !== item.id))) say(`Removed ${item.title} at ${item.company}.`, before);
  }

  function crest({ company, logo }: Application) {
    const letters = () => el('span', `crest tone-${tone(company)}`, initials(company));
    if (!logo) return letters();
    const image = Object.assign(el('img'), { src: logo, alt: '', width: 44, height: 44 });
    const box = el('span', 'crest has-logo', image);
    // Logos get a new address when they change.
    image.addEventListener('error', () => box.replaceWith(letters()));
    return box;
  }

  /** The title, linked to the role's page here while it is up, or else to the posting. */
  function heading(item: Application) {
    const href = item.listed && !gone.has(item.id) ? `/jobs/${item.id}/` : item.url;
    if (!href) return el('span', '', item.title);
    const link = Object.assign(el('a', '', item.title), { href });
    if (!href.startsWith('/')) Object.assign(link, { target: '_blank', rel: 'noopener noreferrer' });
    return link;
  }

  function when(item: Application) {
    if (item.stage === 'saved' && item.deadline) {
      const left = daysBetween(today, item.deadline);
      return el('span', left < 0 ? '' : left <= 3 ? 'is-soon' : '', left < 0 ? `Closed ${short(item.deadline)}` : `Apply by ${short(item.deadline)}`);
    }
    if (item.interviewOn && item.interviewOn >= today && STAGES[item.stage].group === 'moving')
      return el('span', 'is-soon', `Interview ${until(item.interviewOn, today)}`);
    return el('span', '', item.appliedOn ? `Applied ${ago(item.appliedOn, today)}` : `Saved ${ago(item.added, today)}`);
  }

  function stagePicker(item: Application) {
    const select = el('select');
    select.setAttribute('aria-label', `Stage of ${item.title} at ${item.company}`);
    for (const stage of stages) select.append(new Option(STAGES[stage].label, stage, false, stage === item.stage));
    select.addEventListener('change', () => move(item, select.value as Stage));
    const box = el('label', 'ap-pick ap-stage', select);
    box.dataset.group = STAGES[item.stage].group;
    return box;
  }

  function details(item: Application, refresh: () => void) {
    // Saved field by field without drawing the list again, which would take the focus from the next field.
    const field = (label: string, name: 'url' | 'appliedOn' | 'deadline' | 'interviewOn' | 'note', type: string, wide = false) => {
      const input = type === 'note' ? Object.assign(el('textarea'), { rows: 3, maxLength: 4000 }) : Object.assign(el('input'), { type });
      input.value = item[name] ?? '';
      input.addEventListener('change', () => {
        const value = name === 'url' ? webAddress(input.value) : input.value.trim();
        input.toggleAttribute('aria-invalid', name === 'url' && input.value.trim() !== '' && !value);
        if (name === 'url' && input.value.trim() && !value) return say('That link needs to start with https://');
        const saved = keep(
          replace(item.id, (old) => {
            const next = { ...old };
            if (value) next[name] = value;
            else delete next[name];
            return next;
          }),
        );
        if (!saved) return;
        refresh();
        drawDue();
        say('Saved.');
      });
      return el('label', wide ? 'is-wide' : '', el('span', '', label), input);
    };
    const removes = Object.assign(el('button', 'link ap-remove', 'Remove'), { type: 'button' });
    removes.addEventListener('click', () => remove(item));
    const posting = item.url && Object.assign(el('a', 'alt', 'Open the posting'), { href: item.url, target: '_blank', rel: 'noopener noreferrer' });
    return el(
      'div',
      'ap-more',
      field('Date applied', 'appliedOn', 'date'),
      field('Last day to apply', 'deadline', 'date'),
      field('Interview date', 'interviewOn', 'date'),
      !item.listed && field('Link to the posting', 'url', 'url', true),
      field('Notes', 'note', 'note', true),
      el('div', 'ap-form-acts', posting, removes),
    );
  }

  function row(item: Application) {
    const { step } = STAGES[item.stage];
    const steps = el('span', 'ap-steps');
    steps.setAttribute('aria-hidden', 'true');
    if (step) for (let i = 1; i <= 5; i++) steps.append(el('i', i <= step ? 'is-done' : ''));
    const time = el('p', 'ap-when', when(item));
    const button = Object.assign(el('button', 'alt', 'Details'), { type: 'button' });
    const isOpen = open === item.id;
    button.setAttribute('aria-expanded', String(isOpen));
    button.setAttribute('aria-label', `Details of ${item.title} at ${item.company}`);
    const refresh = () => {
      const now = items.find(({ id }) => id === item.id);
      if (now) time.replaceChildren(when(now));
    };
    const box = el(
      'li',
      'ap-row',
      crest(item),
      el(
        'div',
        'ap-what',
        el('h3', '', heading(item)),
        el('p', '', item.company, gone.has(item.id) && el('em', '', 'No longer listed'), !item.listed && el('em', '', 'Added by you')),
      ),
      steps,
      time,
      stagePicker(item),
      button,
      isOpen && details(item, refresh),
    );
    button.addEventListener('click', () => {
      open = open === item.id ? null : item.id;
      render();
      list.querySelector<HTMLElement>(`[data-id="${item.id}"] > button`)?.focus({ preventScroll: true });
    });
    box.dataset.id = item.id;
    return box;
  }

  function drawList(shown: Application[]) {
    list.replaceChildren(
      ...(Object.keys(GROUPS) as Group[]).flatMap((name) => {
        const here = shown.filter(({ stage }) => STAGES[stage].group === name);
        if (!here.length) return [];
        return [el('section', 'ap-group', el('h2', '', GROUPS[name], el('b', '', String(here.length))), el('ul', '', ...here.map(row)))];
      }),
    );
  }

  let dragged: string | null = null;
  function drawBoard(shown: Application[]) {
    // Drawing again must not send a phone's sideways scroll back to the first column.
    const at = board.scrollLeft;
    board.replaceChildren(
      ...COLUMNS.map(({ label, holds, drop }) => {
        const here = shown.filter(({ stage }) => holds.includes(stage));
        const cards = here.map((item) => {
          const card = el('li', 'ap-card', el('p', 'ap-card-co', crest(item), item.company), el('h3', '', heading(item)), el('p', 'ap-when', when(item)), stagePicker(item));
          card.draggable = true;
          card.addEventListener('dragstart', (event) => {
            dragged = item.id;
            event.dataTransfer!.effectAllowed = 'move';
            event.dataTransfer!.setData('text/plain', item.title);
            card.classList.add('is-dragged');
          });
          card.addEventListener('dragend', () => {
            dragged = null;
            card.classList.remove('is-dragged');
          });
          return card;
        });
        const column = el('section', 'ap-col', el('h2', '', label, el('b', '', String(here.length))), here.length ? el('ul', '', ...cards) : el('p', 'ap-col-none', 'Nothing here'));
        column.setAttribute('aria-label', label);
        column.addEventListener('dragover', (event) => {
          if (!dragged) return;
          event.preventDefault();
          column.classList.add('is-over');
        });
        column.addEventListener('dragleave', (event) => {
          if (!column.contains(event.relatedTarget as Node | null)) column.classList.remove('is-over');
        });
        column.addEventListener('drop', (event) => {
          event.preventDefault();
          column.classList.remove('is-over');
          const item = items.find(({ id }) => id === dragged);
          dragged = null;
          if (item && !holds.includes(item.stage)) move(item, drop);
        });
        return column;
      }),
    );
    board.scrollLeft = at;
  }

  function drawDue() {
    const due = comingUp(items, today).slice(0, 5);
    find('#ap-due').hidden = !due.length;
    find('.ap-dues').replaceChildren(
      ...due.map(({ item, what, day }) => {
        const [number, month] = short(day).split(' ');
        return el(
          'li',
          daysBetween(today, day) <= 3 ? 'is-soon' : '',
          el('span', 'ap-date', el('b', '', number), month),
          el(
            'div',
            'ap-what',
            el('h3', '', `${what === 'deadline' ? 'Last day to apply' : 'Interview'}, ${weekday.format(new Date(day))}, ${until(day, today)}`),
            el('p', '', `${item.title} at ${item.company}`),
          ),
          crest(item),
        );
      }),
    );
  }

  function drawAsk() {
    const asked = items.filter(({ stage, opened }) => stage === 'saved' && opened);
    find('#ap-ask').hidden = !asked.length;
    find('.ap-asks').replaceChildren(
      ...asked.map((item) => {
        const yes = Object.assign(el('button', 'go', 'Yes, I applied'), { type: 'button' });
        yes.addEventListener('click', () => move(item, 'applied'));
        const no = Object.assign(el('button', 'alt', 'Not yet'), { type: 'button' });
        no.addEventListener('click', () => {
          if (save(replace(item.id, ({ opened: _, ...rest }) => rest))) say(`${item.title} stays in Saved.`);
        });
        return el(
          'li',
          '',
          crest(item),
          el('div', 'ap-what', el('h3', '', heading(item)), el('p', '', `${item.company}. You opened it ${ago(item.opened!, today)}.`)),
          el('div', 'ap-ask-acts', yes, no),
        );
      }),
    );
  }

  function render() {
    today = dayOf(new Date());
    const any = items.length > 0;
    find('#ap-empty').hidden = any;
    all.hidden = !any;
    find('#ap-wipe').hidden = !any;
    find<HTMLButtonElement>('#ap-backup').disabled = !any;
    drawAsk();
    drawDue();

    const count = (name: string) => (name ? items.filter(({ stage }) => STAGES[stage].group === name).length : items.length);
    if (group && !count(group)) group = '';
    for (const chip of chips) {
      const name = chip.dataset.group!;
      chip.querySelector('b')!.textContent = String(count(name));
      chip.hidden = !count(name);
      chip.setAttribute('aria-pressed', String(name === group));
    }
    for (const part of find('#ap-bar').querySelectorAll<HTMLElement>('i')) {
      part.style.flexGrow = String(count(part.dataset.group!));
      part.hidden = !count(part.dataset.group!);
    }

    const words = query.value.toLowerCase().split(/\s+/);
    const shown = sorted(items, sort.value as Sort, today).filter((item) => {
      const text = `${item.company} ${item.title} ${item.note ?? ''}`.toLowerCase();
      return (!group || STAGES[item.stage].group === group) && words.every((word) => text.includes(word));
    });
    const asBoard = document.querySelector<HTMLInputElement>('#ap-view input:checked')!.value === 'board';
    list.hidden = asBoard;
    board.hidden = !asBoard || !shown.length;
    find('#ap-none').hidden = shown.length > 0;
    if (asBoard) drawBoard(shown);
    else drawList(shown);
  }

  /** Asks whether each saved role's page is still there, since postings close. Once per role and visit. */
  async function checkListed() {
    const ask = items.filter(({ id, listed, stage }) => listed && stage === 'saved' && !checked.has(id)).slice(0, 40);
    for (const { id } of ask) checked.add(id);
    const answers = await Promise.all(
      ask.map(({ id }) => fetch(`/jobs/${id}/`, { method: 'HEAD' }).then(({ status }) => status === 404, () => false)),
    );
    ask.forEach(({ id }, i) => answers[i] && gone.add(id));
    // Not while something is being typed or chosen here.
    if (answers.includes(true) && !all.contains(document.activeElement)) render();
  }

  function showForm(on: boolean) {
    form.hidden = !on;
    adder.setAttribute('aria-expanded', String(on));
    form.querySelector('.ap-error')!.textContent = '';
    if (!on) return adder.focus();
    form.reset();
    const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    input('appliedOn').value = today;
    input('company').focus();
  }
  adder.addEventListener('click', () => showForm(Boolean(form.hidden)));
  find('#ap-cancel').addEventListener('click', () => showForm(false));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const get = (name: string) => String(data.get(name) ?? '').trim();
    const error = (message: string, name: string) => {
      form.querySelector('.ap-error')!.textContent = message;
      (form.elements.namedItem(name) as HTMLElement).focus();
    };
    if (!get('company')) return error('Which company is it?', 'company');
    if (!get('title')) return error('Which role is it?', 'title');
    const url = webAddress(get('url'));
    if (get('url') && !url) return error('The link needs to start with https://', 'url');
    const stage = get('stage') as Stage;
    const item: Application = {
      id: `own-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      company: get('company'),
      title: get('title'),
      stage,
      added: today,
      updated: Date.now(),
      ...(url && { url }),
      ...(stage !== 'saved' && get('appliedOn') && { appliedOn: get('appliedOn') }),
      ...(get('note') && { note: get('note') }),
    };
    if (!save([item, ...items])) return;
    showForm(false);
    say(`Added ${item.title} at ${item.company}.`);
  });

  for (const chip of chips)
    chip.addEventListener('click', () => {
      group = chip.dataset.group as Group | '';
      render();
    });
  query.addEventListener('input', render);
  sort.addEventListener('change', render);
  find('#ap-view').addEventListener('input', render);

  find('#ap-backup').addEventListener('click', () => {
    const link = el('a');
    link.href = URL.createObjectURL(new Blob([write(items)], { type: 'application/json' }));
    link.download = `interngate-applications-${today}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  });
  const file = find<HTMLInputElement>('#ap-file');
  find('#ap-restore').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (!chosen) return;
    const restored = chosen.size < 5_000_000 ? read(await chosen.text()) : null;
    if (!restored) return say('That file is not a backup from this page.');
    const before = items;
    if (save(merge(items, restored))) say(`Restored ${restored.length} ${restored.length === 1 ? 'application' : 'applications'}.`, before);
    void checkListed();
  });
  find('#ap-wipe').addEventListener('click', () => {
    const before = items;
    if (save([])) say('Deleted everything.', before);
  });

  document.addEventListener(CHANGED, () => {
    if (own) return;
    items = load();
    render();
  });
  setUpSegs();
  render();
  void checkListed();
}

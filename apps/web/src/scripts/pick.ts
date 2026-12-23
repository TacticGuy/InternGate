// Makes the dropdowns from Pick.astro work: a button that opens a menu of options, set into a hidden <select>.
// Follows the listbox pattern: arrow keys move, Enter picks, Escape closes, typing jumps to an option.
// The menu opens and closes like beUI's menu panel, and one highlight glides between options (src/scripts/motion.ts).

import { closePanel, glider, openPanel } from './motion.ts';

interface Pick {
  select: HTMLSelectElement;
  sync(): void;
}

const picks: Pick[] = [];

/** Shows each select's value on its button. Run after the form changes without the menu, as on reset. */
export const syncPicks = () => picks.forEach((pick) => pick.sync());

export function setUpPicks(root: ParentNode = document) {
  for (const box of root.querySelectorAll<HTMLElement>('[data-pick]')) {
    const select = box.querySelector('select')!;
    const button = box.querySelector<HTMLButtonElement>('.pick-btn')!;
    const value = box.querySelector<HTMLElement>('.pick-value')!;
    const menu = box.querySelector<HTMLElement>('.pick-menu')!;
    const list = menu.querySelector<HTMLUListElement>('[role=listbox]')!;
    const find = menu.querySelector<HTMLInputElement>('.pick-find input');
    const none = menu.querySelector<HTMLElement>('.pick-none')!;
    const options = [...list.querySelectorAll<HTMLLIElement>('[role=option]')];
    const typed = { text: '', at: 0 };
    const highlight = glider(list, 'pick-hl');
    let isOpen = false;

    const shown = () => options.filter((option) => !option.hidden);
    const active = () => options.find((option) => option.classList.contains('is-active'));

    /** `instant` for keyboard moves: the highlight jumps, where a glide would trail behind fast arrowing. */
    function activate(option: HTMLLIElement | undefined, instant = false) {
      for (const other of options) other.classList.toggle('is-active', other === option);
      const owner = find ?? list;
      if (option) {
        owner.setAttribute('aria-activedescendant', option.id);
        option.scrollIntoView({ block: 'nearest' });
      } else owner.removeAttribute('aria-activedescendant');
      highlight.to(option, instant);
    }

    function sync() {
      const chosen = options.find((option) => option.dataset.value === select.value) ?? options[0]!;
      for (const option of options) option.setAttribute('aria-selected', String(option === chosen));
      value.textContent = chosen.querySelector('span')!.textContent;
      box.classList.toggle('is-set', select.value !== '');
    }

    /** The menu is fixed to the screen, so a row of filters that scrolls sideways cannot clip it. */
    function place() {
      const room = button.getBoundingClientRect();
      const width = Math.max(room.width, 240);
      const left = Math.min(Math.max(8, room.left), innerWidth - width - 8);
      const below = innerHeight - room.bottom - 12;
      const above = room.top - 12;
      // Opens above the button when there is little room below, such as with a phone keyboard open.
      const up = below < 200 && above > below;
      const height = Math.max(160, Math.min(380, up ? above : below));
      menu.style.left = `${left}px`;
      menu.style.width = `${width}px`;
      menu.style.top = up ? `${Math.max(8, room.top - 6 - Math.min(height, menu.scrollHeight || height))}px` : `${room.bottom + 6}px`;
      menu.style.maxHeight = `${height}px`;
      menu.classList.toggle('is-up', up);
    }

    function open() {
      if (isOpen) return;
      for (const other of document.querySelectorAll<HTMLElement>('.pick-menu:not([hidden])')) other.dispatchEvent(new Event('close'));
      isOpen = true;
      menu.hidden = false;
      place();
      openPanel(menu, menu.classList.contains('is-up'));
      highlight.reset();
      button.setAttribute('aria-expanded', 'true');
      box.classList.add('is-open');
      if (find) {
        find.value = '';
        filter();
        find.focus();
      } else list.focus();
      activate(
        options.find((option) => option.getAttribute('aria-selected') === 'true' && !option.hidden),
        true,
      );
    }

    function close(focus = true) {
      if (!isOpen) return;
      isOpen = false;
      closePanel(menu, menu.classList.contains('is-up'), () => (menu.hidden = true));
      button.setAttribute('aria-expanded', 'false');
      box.classList.remove('is-open');
      if (focus) button.focus();
    }

    function choose(option: HTMLLIElement) {
      select.value = option.dataset.value!;
      sync();
      close();
      select.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function filter() {
      const words = (find?.value ?? '').toLowerCase().split(/\s+/);
      for (const option of options) option.hidden = !words.every((word) => option.textContent!.toLowerCase().includes(word));
      none.hidden = shown().length > 0;
      highlight.reset();
      activate(shown()[0], true);
    }

    function move(by: number) {
      const visible = shown();
      const at = visible.indexOf(active()!);
      activate(visible[Math.min(visible.length - 1, Math.max(0, at + by))], true);
    }

    function keys(event: KeyboardEvent) {
      const key = event.key;
      if (key === 'ArrowDown' || key === 'ArrowUp') move(key === 'ArrowDown' ? 1 : -1);
      else if (key === 'Home' || key === 'End') activate(key === 'Home' ? shown()[0] : shown().at(-1), true);
      else if (key === 'PageDown' || key === 'PageUp') move(key === 'PageDown' ? 8 : -8);
      else if (key === 'Enter') {
        const option = active();
        if (option) choose(option);
      } else if (key === 'Escape') close();
      else if (key === 'Tab') return close(false);
      else if (!find && key.length === 1 && !event.ctrlKey && !event.metaKey) {
        // Typing a name jumps to it.
        typed.text = Date.now() - typed.at < 700 ? typed.text + key.toLowerCase() : key.toLowerCase();
        typed.at = Date.now();
        activate(options.find((option) => option.textContent!.trim().toLowerCase().startsWith(typed.text)) ?? active(), true);
      } else return;
      event.preventDefault();
    }

    button.addEventListener('click', () => (isOpen ? close() : open()));
    button.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        open();
      }
    });
    list.addEventListener('keydown', keys);
    find?.addEventListener('keydown', keys);
    find?.addEventListener('input', filter);
    list.addEventListener('click', (event) => {
      const option = event.target instanceof Element && event.target.closest<HTMLLIElement>('[role=option]');
      if (option) choose(option);
    });
    list.addEventListener('pointermove', (event) => {
      const option = event.target instanceof Element && event.target.closest<HTMLLIElement>('[role=option]');
      if (option && option !== active()) activate(option);
    });
    menu.addEventListener('close', () => close(false));
    document.addEventListener('pointerdown', (event) => {
      if (!box.contains(event.target as Node)) close(false);
    });
    // The menu is fixed to the screen, so it follows its button when the page scrolls or the
    // screen resizes (a phone's keyboard opening resizes it). It closes once the button is gone.
    function follow(event: Event) {
      if (!isOpen || menu.contains(event.target as Node)) return;
      const room = button.getBoundingClientRect();
      if (room.bottom < 0 || room.top > innerHeight || room.right < 0 || room.left > innerWidth) close(false);
      else place();
    }
    addEventListener('resize', follow);
    addEventListener('scroll', follow, true);

    picks.push({ select, sync });
    sync();
  }
}

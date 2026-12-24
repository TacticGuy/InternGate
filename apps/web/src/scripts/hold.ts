// Press and hold on a sliding switch: the lens moves to the option under the pointer, magnifies it, and follows
// as the pointer is dragged. Letting go picks that option; letting go well away from the switch picks nothing.

/** How far above or below the switch, in pixels, a drag still counts. */
const SLACK = 48;

interface Hold {
  /** Matches the options inside the switch. */
  items: string;
  /** Moves the lens onto an option, without choosing it. */
  show: (item: HTMLElement) => void;
  /** Puts the lens back on the chosen option. */
  restore: () => void;
  choose: (item: HTMLElement) => void;
}

export function holdToSlide(track: HTMLElement, { items, show, restore, choose }: Hold) {
  let pointer: number | null = null;
  let held: HTMLElement | null = null;
  let pressed: HTMLElement | null = null;

  const hold = (item: HTMLElement) => {
    if (item === held) return;
    held?.classList.remove('is-held');
    held = item;
    item.classList.add('is-held');
    show(item);
  };
  const release = () => {
    held?.classList.remove('is-held');
    track.classList.remove('is-holding');
    held = pointer = null;
  };
  const near = ({ clientY }: PointerEvent) => {
    const { top, bottom } = track.getBoundingClientRect();
    return clientY > top - SLACK && clientY < bottom + SLACK;
  };

  track.addEventListener('pointerdown', (event) => {
    const item = (event.target as Element).closest<HTMLElement>(items);
    if (!item || event.button !== 0 || pointer !== null) return;
    pointer = event.pointerId;
    pressed = item;
    track.classList.add('is-holding');
    hold(item);
  });
  addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointer) return;
    // The option nearest the pointer, so the lens stays put over a gap or past either end.
    const distance = (item: HTMLElement) => {
      const { left, right } = item.getBoundingClientRect();
      return Math.max(left - event.clientX, event.clientX - right, 0);
    };
    const all = [...track.querySelectorAll<HTMLElement>(items)];
    if (all.length) hold(all.reduce((best, item) => (distance(item) < distance(best) ? item : best)));
  });
  addEventListener('pointerup', (event) => {
    if (event.pointerId !== pointer) return;
    const item = held;
    release();
    if (!item || !near(event)) return restore();
    // A plain press is followed by the browser's own click on the option; a drag to another one is not.
    if (item !== pressed || !item.contains(event.target as Node)) choose(item);
  });
  addEventListener('pointercancel', (event) => {
    if (event.pointerId !== pointer) return;
    release();
    restore();
  });
}

// Press and hold on a sliding switch: the highlight goes to the option under the pointer and follows as the pointer
// is dragged. Letting go picks the option nearest the pointer; letting go well away from the switch picks nothing.

/** How far above or below the switch, in pixels, a drag still counts. */
const SLACK = 48;
/** A finger never holds quite still. Moving less than this is a press, not a drag. */
const DRAG = 4;

interface Hold {
  /** Matches the options inside the switch. */
  items: string;
  /** Shows an option as held, without choosing it. `x` is the pointer's place in the window once it is dragging. */
  show: (item: HTMLElement, x: number | null) => void;
  /** Puts the highlight back on the chosen option. */
  restore: () => void;
  choose: (item: HTMLElement) => void;
}

export function holdToSlide(track: HTMLElement, { items, show, restore, choose }: Hold) {
  let pointer: number | null = null;
  let held: HTMLElement | null = null;
  let from = 0;
  let dragging = false;
  let releasedAt = -Infinity;

  const hold = (item: HTMLElement) => {
    if (item === held) return;
    held?.classList.remove('is-held');
    held = item;
    item.classList.add('is-held');
  };
  const release = () => {
    held?.classList.remove('is-held');
    track.classList.remove('is-holding');
    held = pointer = null;
  };

  track.addEventListener('pointerdown', (event) => {
    const item = (event.target as Element).closest<HTMLElement>(items);
    if (!item || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || pointer !== null) return;
    pointer = event.pointerId;
    from = event.clientX;
    dragging = false;
    track.classList.add('is-holding');
    hold(item);
    show(item, null);
  });
  addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointer) return;
    dragging ||= Math.abs(event.clientX - from) > DRAG;
    if (!dragging) return;
    // The option nearest the pointer, so one stays held over a gap or past either end.
    const distance = (item: HTMLElement) => {
      const { left, right } = item.getBoundingClientRect();
      return Math.max(left - event.clientX, event.clientX - right, 0);
    };
    const all = [...track.querySelectorAll<HTMLElement>(items)];
    if (!all.length) return;
    hold(all.reduce((best, item) => (distance(item) < distance(best) ? item : best)));
    show(held!, event.clientX);
  });
  addEventListener('pointerup', (event) => {
    if (event.pointerId !== pointer) return;
    const item = held;
    const { top, bottom } = track.getBoundingClientRect();
    release();
    releasedAt = event.timeStamp;
    if (item && event.clientY > top - SLACK && event.clientY < bottom + SLACK) choose(item);
    restore();
  });
  addEventListener('pointercancel', (event) => {
    if (event.pointerId !== pointer) return;
    release();
    restore();
  });

  // The option was chosen above, because browsers send no click after a drag or a long press. This drops the click
  // that follows a short press. Clicks made by the keyboard or by a script have no detail, and pass.
  track.addEventListener(
    'click',
    (event) => {
      if (event.detail === 0 || event.timeStamp - releasedAt > 400) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
  // Holding a finger down would otherwise open the browser's menu or select the text around the switch.
  track.addEventListener('contextmenu', (event) => {
    if (pointer !== null) event.preventDefault();
  });
  document.addEventListener('selectstart', (event) => {
    if (pointer !== null) event.preventDefault();
  });
}

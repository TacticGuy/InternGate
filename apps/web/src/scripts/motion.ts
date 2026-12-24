// Motion adapted from beUI (beui.dev, MIT licence, copyright Saurabh Chauhan; see THIRD_PARTY_NOTICES.md),
// rebuilt from React and Motion into plain DOM code. Springs are CSS curves in global.css (--spring-*).

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
/** beUI's EASE_OUT. */
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
/** beUI's SPRING_PANEL (stiffness 420, damping 40, mass 0.5) as a curve; scripts cannot read CSS variables here. */
const SPRING_PANEL = CSS.supports('transition-timing-function', 'linear(0, 1)')
  ? 'linear(0, 0.086, 0.232, 0.372, 0.488, 0.587, 0.667, 0.732, 0.783, 0.825, 0.859, 0.887, 0.908, 0.926, 0.94, 0.952, 0.961, 0.969, 0.975, 0.98, 0.984, 0.987, 0.989, 0.991, 0.993, 0.994, 0.995, 0.996, 0.997, 0.998, 0.998, 0.998, 1)'
  : EASE_OUT;

/**
 * Digit Swap: text in fixed character slots, where only the characters that change roll out and in.
 * Each slot keeps an invisible copy of its character, so it sits on the text's baseline and keeps its width;
 * digits get a 1ch slot so numbers never jitter. Screen readers get the plain text.
 */
export function digitSwap(host: HTMLElement, text: string, direction: 'up' | 'down' = 'up') {
  let spoken = host.querySelector<HTMLElement>(':scope > .sr-only');
  let slots = host.querySelector<HTMLElement>(':scope > .ds');
  if (!spoken || !slots) {
    spoken = Object.assign(document.createElement('span'), { className: 'sr-only' });
    slots = Object.assign(document.createElement('span'), { className: 'ds' });
    slots.setAttribute('aria-hidden', 'true');
    host.replaceChildren(spoken, slots);
  }
  const before = spoken.textContent ?? '';
  spoken.textContent = text;
  if (before === text) return;

  const old = [...slots.children] as HTMLElement[];
  const animate = before !== '' && !reduced.matches;
  const from = direction === 'up' ? '45%' : '-45%';
  const to = direction === 'up' ? '-45%' : '45%';
  const fresh = [...text].map((character, position) => {
    const kept = old[position];
    if (kept?.dataset.char === character) return kept;
    const slot = document.createElement('span');
    slot.className = /\d/.test(character) ? 'ds-slot ds-digit' : 'ds-slot';
    slot.dataset.char = character;
    const ghost = Object.assign(document.createElement('span'), { className: 'ds-ghost', textContent: character });
    const glyph = Object.assign(document.createElement('span'), { className: 'ds-glyph', textContent: character });
    slot.append(ghost, glyph);
    if (animate) {
      const timing = { duration: 180, delay: position * 6, easing: EASE_OUT, fill: 'backwards' as const };
      glyph.animate({ opacity: [0, 1], transform: [`translateY(${from})`, 'none'] }, timing);
      const leaving = kept?.querySelector('.ds-glyph');
      if (leaving) {
        const exit = leaving.cloneNode(true) as HTMLElement;
        slot.append(exit);
        exit.animate({ opacity: [1, 0], transform: ['none', `translateY(${to})`] }, { ...timing, fill: 'forwards' }).finished.then(
          () => exit.remove(),
          () => exit.remove(),
        );
      }
    }
    return slot;
  });
  slots.replaceChildren(...fresh);
}

/**
 * The shared highlight from beUI's menus and pagination: one shape that glides between items instead of each
 * item lighting up on its own. `track` holds the items and is the positioned parent; the shape is added to it.
 */
export function glider(track: HTMLElement, className: string) {
  const shape = document.createElement('span');
  shape.className = className;
  shape.setAttribute('aria-hidden', 'true');
  track.prepend(shape);
  let placed = false;

  return {
    /** Moves the shape onto `item`, or hides it. `instant` jumps, as for keyboard moves a spring would trail. */
    to(item: HTMLElement | null | undefined, instant = false) {
      if (!track.contains(shape)) track.prepend(shape);
      if (!item) {
        shape.classList.add('is-off');
        placed = false;
        return;
      }
      const jump = instant || !placed || reduced.matches;
      shape.classList.toggle('is-instant', jump);
      shape.style.width = `${item.offsetWidth}px`;
      shape.style.height = `${item.offsetHeight}px`;
      // `translate`, not `transform`: it is not stretched when the shape is also scaled.
      shape.style.translate = `${item.offsetLeft}px ${item.offsetTop}px`;
      if (jump) void shape.offsetWidth;
      shape.classList.remove('is-off', 'is-instant');
      placed = true;
    },
    /** The next move jumps, as when the shape was hidden or its track was rebuilt. */
    reset() {
      placed = false;
    },
  };
}

/** beUI's menu panel: it grows out of its button on a spring and leaves quickly, shrinking a little. */
export function openPanel(panel: HTMLElement, up: boolean) {
  if (reduced.matches) return;
  panel.getAnimations().forEach((animation) => animation.cancel());
  panel.animate({ transform: [`translateY(${up ? 6 : -6}px) scale(0.94)`, 'none'] }, { duration: 560, easing: SPRING_PANEL });
  panel.animate({ opacity: [0, 1] }, { duration: 120, easing: EASE_OUT });
}

export function closePanel(panel: HTMLElement, up: boolean, done: () => void) {
  if (reduced.matches) return done();
  panel.getAnimations().forEach((animation) => animation.cancel());
  panel
    .animate({ opacity: [1, 0], transform: ['none', `translateY(${up ? 3 : -3}px) scale(0.97)`] }, { duration: 120, easing: EASE_OUT })
    .finished.then(done, () => {});
}

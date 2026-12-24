// The type switch (All, Internships, Full-time): a lens slides under the chosen option on a spring,
// instead of the highlight jumping. Each lens is a span the script adds; without it the CSS still marks the choice.

import { holdToSlide } from './hold.ts';

const segs: (() => void)[] = [];

/** Moves each lens to its checked option. Run after the form changes without a click, as on reset. */
export const syncSegs = () => segs.forEach((move) => move());

export function setUpSegs(root: ParentNode = document) {
  for (const seg of root.querySelectorAll<HTMLElement>('[data-seg]')) {
    const lens = document.createElement('span');
    lens.className = 'seg-lens';
    lens.setAttribute('aria-hidden', 'true');
    seg.prepend(lens);

    // The label, not its text: labels are placed against the switch, which pads its options by 3px.
    // `translate`, not `transform`: it is not stretched by the lens's own scale while held.
    const show = (label: HTMLElement) => {
      lens.style.width = `${label.offsetWidth}px`;
      lens.style.translate = `${label.offsetLeft - 3}px`;
    };
    const move = () => {
      const chosen = seg.querySelector<HTMLInputElement>('input:checked')?.closest('label');
      if (chosen) show(chosen);
    };
    holdToSlide(seg, { items: 'label', show, restore: move, choose: (label) => label.querySelector('input')?.click() });
    seg.addEventListener('change', move);
    new ResizeObserver(move).observe(seg);
    move();
    // Only animate after the first placement, so it does not slide in on load.
    requestAnimationFrame(() => seg.classList.add('has-lens'));
    segs.push(move);
  }
}

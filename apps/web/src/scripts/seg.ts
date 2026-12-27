// Switches between a few options, such as Software, Hardware and Misc, with a glass lens over the chosen one
// (lens.ts). The script adds the lens; without it the CSS still marks the choice.

import { addLens } from './lens.ts';

const segs: (() => void)[] = [];

/** Moves each lens to its checked option. Run after the form changes without a click, as on reset. */
export const syncSegs = () => segs.forEach((move) => move());

export function setUpSegs(root: ParentNode = document) {
  for (const seg of root.querySelectorAll<HTMLElement>('[data-seg]')) {
    const move = addLens(seg, {
      items: 'label',
      chosen: () => seg.querySelector<HTMLInputElement>('input:checked')?.closest('label'),
      choose: (label) => label.querySelector('input')?.click(),
      landFirst: true,
    });
    seg.addEventListener('change', move);
    segs.push(move);
  }
}

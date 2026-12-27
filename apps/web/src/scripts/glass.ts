// Liquid Glass, adapted from freedesignmd (freedesignmd.com, MIT licence, copyright Tammo Elsner; see
// THIRD_PARTY_NOTICES.md), rebuilt from React into plain DOM code. The CSS in global.css gives every glass
// button its fill and edge; this adds the light on its rim, drawn for its exact size, and the glow that follows
// the pointer. The sliding lenses also bend what is behind them, which only Chromium browsers can do.

/** Everything with the glass surface. Keep in step with the Liquid Glass section of global.css. */
const BUTTONS = '.go, .alt, .icon-btn, .pane-tool, .pick-btn, .find, .pg-step';
const LENSES = '.seg-lens, .pg-pill';

const STEPS = 512;
const IOR = 1.5;
/** The bevel is a convex squircle; t runs from 0 at the rim to 1 where the glass turns flat. */
const height = (t: number) => (1 - (1 - t) ** 4) ** 0.25;
const slope = (t: number) => (1 - t) ** 3 * (1 - (1 - t) ** 4) ** -0.75;

/** How far the bevel bends light (Snell's law), and which way its surface faces, for each t. */
const optics = Array.from({ length: STEPS }, (_, i) => {
  const s = slope(Math.max(i / (STEPS - 1), 1e-4));
  const angle = Math.atan(s);
  const bend = Math.tan(angle - Math.asin(Math.sin(angle) / IOR)) * (0.55 + height(i / (STEPS - 1)));
  return { bend, side: s / Math.hypot(s, 1), up: 1 / Math.hypot(s, 1) };
});
const mostBend = Math.max(...optics.map(({ bend }) => bend));

const bevelOf = (w: number, h: number) => Math.min(Math.max(Math.min(w, h) * 0.26, 6), 40);

/** An image for a capsule of this size: the light on its rim, or the map the lens filter bends by. */
function draw(w: number, h: number, kind: 'light' | 'bend'): string {
  const scale = kind === 'light' ? Math.min(devicePixelRatio || 1, 2) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(w * scale));
  canvas.height = Math.max(2, Math.round(h * scale));
  const context = canvas.getContext('2d');
  if (!context) return '';
  const image = context.createImageData(canvas.width, canvas.height);
  const { data } = image;
  const r = Math.min(w, h) / 2;
  const bevel = bevelOf(w, h);
  for (let row = 0; row < canvas.height; row++) {
    for (let column = 0; column < canvas.width; column++) {
      const at = (row * canvas.width + column) * 4;
      // From the capsule's spine to this pixel: its length says how near the rim is, its direction is the normal.
      const x = (column + 0.5) / scale - w / 2;
      const y = (row + 0.5) / scale - h / 2;
      const dx = Math.sign(x) * Math.max(Math.abs(x) - (w / 2 - r), 0);
      const dy = Math.sign(y) * Math.max(Math.abs(y) - (h / 2 - r), 0);
      const far = Math.hypot(dx, dy);
      const t = (r - far) / bevel;
      const onBevel = t > 0 && t < 1;
      const { bend, side, up } = optics[Math.round(Math.min(Math.max(t, 0), 1) * (STEPS - 1))]!;
      const nx = far ? dx / far : 0;
      const ny = far ? dy / far : 0;
      if (kind === 'bend') {
        const m = onBevel ? (bend / mostBend) * 127 : 0;
        data.set([128 - nx * m, 128 - ny * m, 128, 255], at);
      } else if (onBevel) {
        // Light from the top left, and a faint counter light from the bottom right.
        const main = Math.max(0, nx * side * -0.5 + ny * side * -0.72 + up * 0.48);
        const counter = Math.max(0, nx * side * 0.55 + ny * side * 0.7 + up * 0.45);
        const alpha = Math.min(1, 0.95 * main ** 5 * side + 0.42 * counter ** 5 * side + 0.22 * side ** 7);
        data.set([255, 255, 255, alpha * 255], at);
      }
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

/** Most buttons share a few sizes, so each image is drawn once. */
const drawn = new Map<string, string>();
function imageFor(w: number, h: number, kind: 'light' | 'bend') {
  const key = `${kind} ${w} ${h}`;
  if (!drawn.has(key)) drawn.set(key, draw(w, h, kind));
  return drawn.get(key)!;
}

const canBend =
  /Chrom(e|ium)\/\d/.test(navigator.userAgent) &&
  !matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)').matches;

const SVG = 'http://www.w3.org/2000/svg';
let filters = 0;

/** The filter that bends what is behind a lens, red, green and blue by slightly different amounts. */
function bender(lens: HTMLElement) {
  const id = `glass-${++filters}`;
  const holder = document.createElementNS(SVG, 'svg');
  holder.setAttribute('class', 'glass-filter');
  holder.setAttribute('aria-hidden', 'true');
  const channel = (name: string, row: number) => {
    const keep = [0, 1, 2].map((i) => (i === row ? [0, 1, 2].map((j) => +(j === row)).join(' ') : '0 0 0') + ' 0 0').join(' ');
    return `<feDisplacementMap in="SourceGraphic" in2="map" scale="0" xChannelSelector="R" yChannelSelector="G" result="d${name}"/>
      <feColorMatrix in="d${name}" values="${keep} 0 0 0 1 0" result="${name}"/>`;
  };
  holder.innerHTML = `<filter id="${id}" color-interpolation-filters="sRGB">
    <feImage x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="map"/>
    ${channel('r', 0)}${channel('g', 1)}${channel('b', 2)}
    <feComposite in="r" in2="g" operator="arithmetic" k2="1" k3="1" result="rg"/>
    <feComposite in="rg" in2="b" operator="arithmetic" k2="1" k3="1"/>
  </filter>`;
  document.body.append(holder);
  const image = holder.querySelector('feImage')!;
  const bends = [...holder.querySelectorAll('feDisplacementMap')];
  lens.style.setProperty('--lg-bend', `url(#${id})`);
  return (w: number, h: number) => {
    image.setAttribute('width', String(w));
    image.setAttribute('height', String(h));
    image.setAttribute('href', imageFor(w, h, 'bend'));
    bends.forEach((bend, i) => bend.setAttribute('scale', String(bevelOf(w, h) * 1.8 * (0.95 + i * 0.05))));
  };
}

const benders = new WeakMap<Element, ReturnType<typeof bender>>();
const known = new WeakSet<Element>();

/** Draws the light on an element's rim for its size. A moving lens stretches the last one until it rests (lens.ts). */
export function refit(element: HTMLElement) {
  const w = element.offsetWidth;
  const h = element.offsetHeight;
  if (!known.has(element) || w < 4 || h < 4 || element.classList.contains('is-moving')) return;
  element.style.setProperty('--lg-light', `url("${imageFor(w, h, 'light')}")`);
  benders.get(element)?.(w, h);
}
const sizes = new ResizeObserver((entries) => {
  for (const { target } of entries) refit(target as HTMLElement);
});

function polish(root: ParentNode) {
  for (const element of root.querySelectorAll<HTMLElement>(`${BUTTONS}, ${LENSES}`)) {
    if (known.has(element)) continue;
    known.add(element);
    if (canBend && element.matches(LENSES)) benders.set(element, bender(element));
    sizes.observe(element);
  }
}

export function setUpGlass() {
  polish(document);
  // The list, its pages and the role beside it are drawn as they are needed.
  new MutationObserver((changes) => {
    if (changes.some(({ addedNodes }) => [...addedNodes].some((node) => node instanceof Element))) polish(document);
  }).observe(document.querySelector('main')!, { childList: true, subtree: true });

  const follow = (event: PointerEvent) => {
    // A button, and the job card it may sit on, each light up under the pointer. So do the boxes beside the list, the companies and the kinds of work.
    for (const lit of [BUTTONS, '.row, .pane-idle, .pane, .co-cell, .ro-card']) {
      const element = (event.target as Element).closest?.<HTMLElement>(lit);
      if (!element) continue;
      const box = element.getBoundingClientRect();
      element.style.setProperty('--lg-x', `${Math.round(event.clientX - box.left)}px`);
      element.style.setProperty('--lg-y', `${Math.round(event.clientY - box.top)}px`);
    }
  };
  document.addEventListener('pointermove', follow, { passive: true });
  document.addEventListener('pointerdown', follow, { passive: true });
}

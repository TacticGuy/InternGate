// The glass lens of a sliding switch. At rest it lies on the chosen option. Held, it rises out of its track, follows
// the pointer and magnifies whatever is under it, also halfway between two options: it carries a copy of the options,
// drawn larger around its middle. More copies show only at its rim, where thick glass bends light most: at the sides
// one drawn smaller, and above and below the larger one squeezed and upside down, as in a mirror.
// Phones get a plain pill instead, which only glides.

import { refit } from './glass.ts';
import { holdToSlide } from './hold.ts';
import { glider } from './motion.ts';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const phone = matchMedia('(max-width: 52rem), (pointer: coarse)');
/** How long the plain pill glides, in milliseconds; also in global.css. */
const GLIDE = 220;

/** How much a held lens grows on each side, in pixels, and how much it magnifies. */
const RISE = { x: 9, y: 7 };
const ZOOM = 0.2;
const RIM_ZOOM = -0.18;
/** The rim's width, also in global.css, and how flat the mirrors above and below squeeze what they show. */
const RIM = 5;
const SQUEEZE = 0.24;
/** How long a press lasts, in milliseconds, before it counts as holding. */
const HOLD = 140;

/** What a copied option needs to look the same outside its switch. */
const LOOK = [
  'display', 'alignItems', 'alignContent', 'justifyContent', 'justifyItems', 'gap', 'padding', 'boxSizing', 'borderRadius',
  'fontFamily', 'fontSize', 'fontWeight', 'fontVariantNumeric', 'lineHeight', 'letterSpacing', 'whiteSpace',
] as const;

interface Spring {
  at: number;
  to: number;
  speed: number;
  stiffness: number;
  damping: number;
  /** Close enough to its target to stop. */
  near: number;
}
const spring = (near: number): Spring => ({ at: 0, to: 0, speed: 0, stiffness: 0, damping: 0, near });
const tune = (s: Spring, stiffness: number, damping: number) => Object.assign(s, { stiffness, damping });

function step(s: Spring, seconds: number) {
  s.speed += ((s.to - s.at) * s.stiffness - s.speed * s.damping) * seconds;
  s.at += s.speed * seconds;
}
const still = (s: Spring) => Math.abs(s.to - s.at) < s.near && Math.abs(s.speed) < s.near * 20;

function copyOf(item: HTMLElement): HTMLElement {
  const copy = document.createElement('span');
  copy.className = 'lens-item';
  copy.append(...[...item.childNodes].filter((node) => !(node instanceof HTMLInputElement)).map((node) => node.cloneNode(true)));
  const parts = [item, ...item.querySelectorAll('*')].filter((part) => !(part instanceof HTMLInputElement) && !part.closest('svg > *'));
  const twins = [copy, ...copy.querySelectorAll('*')].filter((part) => !part.closest('svg > *'));
  twins.forEach((twin, i) => {
    if (!(twin instanceof HTMLElement)) return;
    const look = getComputedStyle(parts[i]!);
    for (const name of LOOK) twin.style[name] = look[name];
  });
  Object.assign(copy.style, {
    left: `${item.offsetLeft}px`,
    top: `${item.offsetTop}px`,
    width: `${item.offsetWidth}px`,
    height: `${item.offsetHeight}px`,
  });
  return copy;
}

interface Options {
  /** Matches the options inside the switch. */
  items: string;
  chosen: () => HTMLElement | null | undefined;
  choose: (item: HTMLElement) => void;
  /** Choose once the lens has landed, when choosing is slow enough to stop it on its way, as redrawing a list is. */
  landFirst?: boolean;
}

function addPill(track: HTMLElement, { items, chosen, choose, landFirst }: Options): () => void {
  const pill = glider(track, 'seg-lens is-plain');
  /** Picked, but not chosen until the pill has landed on it. */
  let landing: HTMLElement | null = null;
  let timer = 0;
  let holding = false;

  function home() {
    if (holding) return;
    const item = landing ?? chosen();
    // An unseen switch has no sizes yet, and is placed at once when it appears.
    if (item && !item.offsetWidth) pill.reset();
    else pill.to(item);
  }
  holdToSlide(track, {
    items,
    // A press alone moves nothing, since it may be the start of a scroll.
    show(item, x) {
      if (x === null) return;
      holding = true;
      pill.to(item);
    },
    restore() {
      holding = false;
      home();
    },
    choose(item) {
      if (!landFirst || reduced.matches) return choose(item);
      landing = item;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        landing = null;
        choose(item);
      }, GLIDE);
    },
  });
  let width = 0;
  new ResizeObserver(() => {
    if (track.offsetWidth !== width) pill.reset();
    width = track.offsetWidth;
    home();
  }).observe(track);
  home();
  return home;
}

/** Adds a lens to a switch. Returns what moves it to the chosen option, for changes made without the pointer. */
export function addLens(track: HTMLElement, options: Options): () => void {
  if (phone.matches) return addPill(track, options);
  const { items, chosen, choose, landFirst = false } = options;
  const lens = document.createElement('span');
  lens.className = 'seg-lens';
  lens.setAttribute('aria-hidden', 'true');
  track.prepend(lens);

  // Each edge has its own spring, and the one in front is quicker: gliding, the lens stretches and then gathers itself.
  const left = spring(1);
  const right = spring(1);
  const lift = spring(0.02);
  tune(lift, 460, 36);
  const springs = [left, right, lift];
  /** Its copies of the options: at the rim, in the middle, and in the mirrors above and below. */
  let copies: HTMLElement[] = [];
  /** The track's height and the space around a resting lens, read once per move: reading them on every frame is slow. */
  let trackHeight = 0;
  let gap = 0;
  let restingWidth = 0;
  let holding = false;
  /** Picked, but not chosen until the lens has landed on it. */
  let landing: HTMLElement | null = null;
  let placed = false;
  let frame = 0;
  let last = 0;
  let wait = 0;

  const all = () => [...track.querySelectorAll<HTMLElement>(items)];
  const middleOf = (item: HTMLElement) => item.offsetLeft + item.offsetWidth / 2;

  function measure(item: HTMLElement) {
    trackHeight = track.clientHeight;
    gap = item.offsetTop;
  }

  function aim(middle: number, width: number) {
    const forward = middle > (left.to + right.to) / 2;
    if (Math.abs(middle - (left.to + right.to) / 2) > 0.5) {
      tune(forward ? right : left, 520, 43);
      tune(forward ? left : right, holding ? 400 : 270, holding ? 38 : 32);
    }
    left.to = middle - width / 2;
    right.to = middle + width / 2;
    restingWidth = width;
  }

  function draw() {
    const middle = (left.at + right.at) / 2;
    const stretch = Math.max(0, right.at - left.at - restingWidth);
    const w = right.at - left.at + 2 * RISE.x * lift.at;
    // Stretched, it is also flatter.
    const inset = gap - RISE.y * lift.at + Math.min(5, stretch * 0.11);
    const h = trackHeight - 2 * inset;
    lens.style.width = `${w}px`;
    lens.style.top = lens.style.bottom = `${inset}px`;
    lens.style.translate = `${middle - w / 2}px`;
    const [rim, core, top, bottom] = copies;
    if (!rim || !core || !top || !bottom) return;
    const zoomed = (zoom: number) => `translate(${w / 2}px, ${h / 2}px) scale(${1 + zoom * lift.at}) translate(${-middle}px, -50%)`;
    rim.style.transform = zoomed(RIM_ZOOM);
    core.style.transform = zoomed(ZOOM);
    top.style.transform = `translateY(${RIM * (1 + SQUEEZE)}px) scaleY(${-SQUEEZE}) ${zoomed(ZOOM)}`;
    bottom.style.transform = `translateY(${(h - RIM) * SQUEEZE}px) scaleY(${-SQUEEZE}) ${zoomed(ZOOM)}`;
    // The mirrors span the straight run between the lens's round ends, and fade as it comes down.
    lens.style.setProperty('--cap', `${h / 2 - 4}px`);
    lens.style.setProperty('--up', String(Math.min(Math.max(lift.at, 0), 1)));
  }

  /** Gives the lens its copies. The page is read first and changed once, so it is laid out only once. */
  function carry() {
    if (copies.length) return;
    const copy = document.createElement('span');
    copy.className = 'lens-copy';
    copy.style.height = `${trackHeight}px`;
    copy.append(...all().map(copyOf));
    const views = ['lens-rim', 'lens-core', 'lens-top', 'lens-bottom'].map((name) => {
      const view = document.createElement('span');
      view.className = name;
      const own = copy.cloneNode(true) as HTMLElement;
      copies.push(own);
      view.append(own);
      return view;
    });
    lens.classList.add('is-lifted');
    lens.append(...views);
  }

  function rest() {
    if (landing) {
      const item = landing;
      landing = null;
      choose(item);
    }
    lens.replaceChildren();
    copies = [];
    lens.classList.remove('is-lifted', 'is-moving');
    refit(lens);
  }

  function settle() {
    for (const s of springs) Object.assign(s, { at: s.to, speed: 0 });
    draw();
    if (!holding) rest();
  }

  function tick(now: number) {
    // Small steps, so a slow frame cannot throw a spring off or skip the way there. A frame's own time can also be a
    // little before the moment it was asked for.
    const passed = Math.min(Math.max(now - last, 0), 32) / 1000;
    last = now;
    for (let i = 0; i < 8; i++) for (const s of springs) step(s, passed / 8);
    if (springs.every(still)) {
      frame = 0;
      settle();
      return;
    }
    draw();
    frame = requestAnimationFrame(tick);
  }

  function go() {
    if (!placed || reduced.matches) {
      cancelAnimationFrame(frame);
      frame = 0;
      settle();
      return;
    }
    lens.classList.add('is-moving');
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function home() {
    if (holding) return;
    const item = landing ?? chosen();
    // None is chosen on a page that is not in the menu.
    lens.classList.toggle('is-off', !item);
    if (!item) {
      placed = false;
      rest();
      return;
    }
    // An unseen switch has no sizes yet, and is placed at once when it appears.
    if (!item.offsetWidth) return;
    measure(item);
    const [middle, width] = [middleOf(item), item.offsetWidth];
    // It carries its copies on the way too, so the options pass through it instead of under it.
    if (placed && !reduced.matches && Math.abs(middle - (left.at + right.at) / 2) > 1) carry();
    aim(middle, width);
    lift.to = 0;
    go();
    placed = true;
  }

  function follow(item: HTMLElement, x: number | null) {
    clearTimeout(wait);
    if (!holding) {
      holding = true;
      measure(item);
      if (!placed) {
        aim(middleOf(item), item.offsetWidth);
        for (const s of [left, right]) Object.assign(s, { at: s.to, speed: 0 });
        lens.classList.remove('is-off');
        placed = true;
      }
      carry();
      lift.to = 1;
      go();
    }
    // Pressed, it rises where it is. A press that lasts brings it under the finger, and a short one lets it glide over.
    if (x === null) {
      wait = window.setTimeout(() => {
        if (!holding) return;
        aim(middleOf(item), item.offsetWidth);
        go();
      }, HOLD);
      return;
    }
    const options = all();
    const middles = options.map(middleOf);
    const middle = Math.min(Math.max(x - track.getBoundingClientRect().left - track.clientLeft, middles[0]!), middles.at(-1)!);
    // Between two options, its width is between theirs.
    const next = Math.max(1, middles.findIndex((at) => at >= middle));
    const before = options[next - 1]!;
    const after = options[next] ?? before;
    const share = before === after ? 0 : (middle - middles[next - 1]!) / (middles[next]! - middles[next - 1]!);
    aim(middle, before.offsetWidth + (after.offsetWidth - before.offsetWidth) * share);
    go();
  }

  holdToSlide(track, {
    items,
    show: follow,
    restore() {
      clearTimeout(wait);
      holding = false;
      home();
    },
    choose(item) {
      if (landFirst) landing = item;
      else choose(item);
    },
  });
  // A new size places it at once: there is nothing to slide from.
  new ResizeObserver(() => {
    if (!holding && !frame) placed = false;
    home();
  }).observe(track);
  home();
  return home;
}

/** A lens over links. It goes to the link that was picked while its page loads. */
export function addLinkLens(track: HTMLElement) {
  let picked: HTMLElement | null = null;
  const home = addLens(track, {
    items: 'a',
    chosen: () => picked ?? track.querySelector<HTMLElement>('[aria-current]'),
    choose(link) {
      picked = link;
      link.click();
    },
  });
  // Going back can bring this page up as it was left.
  addEventListener('pageshow', () => {
    picked = null;
    home();
  });
}

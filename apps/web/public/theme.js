// Runs before the page is drawn, so it never flashes the wrong theme. Dark unless the reader picked light.
// A file rather than inline code, because the content security policy allows scripts from this site only.
//
// Switching spreads the new theme out in a circle from the button, using the browser's View Transitions.
// Adapted from Magic UI's Animated Theme Toggler (magicui.design, MIT licence, copyright Magic UI; see
// THIRD_PARTY_NOTICES.md). Browsers without View Transitions, and readers who ask for reduced motion,
// switch at once.
(() => {
  const root = document.documentElement;
  let saved = null;
  try {
    saved = localStorage.getItem('theme');
  } catch {}
  root.dataset.theme = saved === 'light' ? 'light' : 'dark';

  // The opening: the logo shows in the centre and glides to the header, then the page opens out from it (.intro in
  // global.css). Only when a visit starts on the home page, and not for readers who ask for reduced motion.
  // The board waits for `intro:done` before it reads all the roles in, which would make the opening stutter.
  let seen = 'yes';
  try {
    seen = sessionStorage.getItem('intro');
    sessionStorage.setItem('intro', 'yes');
  } catch {}
  if (!seen && location.pathname === '/' && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    root.dataset.intro = '';
    const skips = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    const end = () => {
      if (!('intro' in root.dataset)) return;
      delete root.dataset.intro;
      for (const name of skips) removeEventListener(name, end);
      document.dispatchEvent(new Event('intro:done'));
    };
    document.addEventListener('animationend', (event) => {
      if (event.animationName === 'intro-open') end();
    });
    // Anyone who starts using the page gets it at once.
    for (const name of skips) addEventListener(name, end, { passive: true });
  }

  // "25min ago" in the header. The page is built hours before it is read, so the time is worked out here, as the
  // browser reaches the element: a script that ran any later would show the date first.
  const ago = (date) => {
    const minutes = Math.floor((Date.now() - Date.parse(date)) / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes}min ago`;
    if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}hr ago`;
    const days = Math.floor(minutes / (24 * 60));
    return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  };
  customElements.define(
    'time-ago',
    class extends HTMLElement {
      connectedCallback() {
        const show = () => {
          const text = ago(this.getAttribute('datetime'));
          if (this.textContent !== text) this.textContent = text;
        };
        show();
        // Stays right while the page is open, and when the reader comes back to it.
        setInterval(show, 20000);
        document.addEventListener('visibilitychange', show);
      }
    },
  );

  const LENGTH = 520;

  // Quick clicks on the button count as double clicks, which would select the text beside it.
  document.addEventListener('mousedown', (event) => {
    if (event.detail > 1 && event.target instanceof Element && event.target.closest('[data-theme-toggle]')) event.preventDefault();
  });

  document.addEventListener('click', (event) => {
    const button = event.target instanceof Element && event.target.closest('[data-theme-toggle]');
    if (!button || root.dataset.themeSwitching) return;
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    const apply = () => {
      root.dataset.theme = next;
      try {
        localStorage.setItem('theme', next);
      } catch {}
    };

    const width = innerWidth;
    const height = innerHeight;
    if (typeof document.startViewTransition !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      apply();
      return;
    }

    // The circle grows from the button's centre until it covers the farthest corner. Percentages,
    // not pixels: Chrome places pixel clip paths wrongly on scaled Windows displays (Magic UI #989).
    const box = button.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
    const at = `${(x / width) * 100}% ${(y / height) * 100}%`;
    const from = `circle(0% at ${at})`;
    const to = `circle(${(radius / (Math.hypot(width, height) / Math.SQRT2)) * 100}% at ${at})`;

    root.dataset.themeSwitching = 'true';
    // Holds the new view clipped until the animation starts, so Firefox does not show it whole first.
    root.style.setProperty('--theme-clip-from', from);
    const done = () => {
      delete root.dataset.themeSwitching;
      root.style.removeProperty('--theme-clip-from');
    };
    let transition;
    try {
      transition = document.startViewTransition(apply);
    } catch {
      done();
      apply();
      return;
    }
    transition.ready
      .then(() => {
        root.animate(
          { clipPath: [from, to] },
          { duration: LENGTH, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' },
        );
        // Keeps the new view whole once the circle has grown. Not `fill: 'forwards'`, which crashes Chrome when
        // text is selected on the page, as double clicking the button does.
        root.style.setProperty('--theme-clip-from', to);
      })
      .catch(() => {});
    transition.finished.finally(done).catch(() => {});
  });
})();

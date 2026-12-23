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

  const LENGTH = 520;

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
      .then(() =>
        root.animate(
          { clipPath: [from, to] },
          { duration: LENGTH, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards', pseudoElement: '::view-transition-new(root)' },
        ),
      )
      .catch(() => {});
    transition.finished.finally(done).catch(() => {});
  });
})();

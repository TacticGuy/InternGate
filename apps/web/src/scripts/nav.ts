// The top menu (Jobs, Internships, Full-time, Companies). On the home page the first three switch the list in place
// instead of reloading it, and an underline slides to the chosen link, as the type switch's lens does.
// The underline follows the address, so it also moves when the reader uses the type switch below.

type Key = 'jobs' | 'internship' | 'fulltime';

/** The menu entry an address belongs to, or null for pages the menu does not list, such as a role. */
function keyOf(url: URL): Key | null {
  if (url.pathname !== '/') return null;
  const type = url.searchParams.get('type');
  return type === 'internship' || type === 'fulltime' ? type : 'jobs';
}

export function setUpNav() {
  const nav = document.querySelector<HTMLElement>('.bar-nav');
  if (!nav) return;
  const links = [...nav.querySelectorAll<HTMLAnchorElement>('a')];
  const line = document.createElement('span');
  line.className = 'bar-nav-line';
  line.setAttribute('aria-hidden', 'true');
  nav.append(line);
  nav.classList.add('has-line');

  const move = () => {
    const chosen = links.find((link) => link.getAttribute('aria-current') === 'page');
    line.classList.toggle('is-off', !chosen);
    if (!chosen) return;
    line.style.width = `${chosen.offsetWidth}px`;
    line.style.transform = `translateX(${chosen.offsetLeft}px)`;
  };

  const mark = () => {
    const here = keyOf(new URL(location.href));
    // Pages the menu does not list keep what the server marked.
    if (here === null) return move();
    for (const link of links) {
      if (keyOf(new URL(link.href)) === here) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    move();
  };

  // The board rewrites the address after each change; see JobBoard.astro.
  document.addEventListener('board:render', mark);
  new ResizeObserver(move).observe(nav);
  mark();
  requestAnimationFrame(() => nav.classList.add('is-ready'));

  const types = [...document.querySelectorAll<HTMLInputElement>('#kind input[name="type"]')];
  if (!types.length) return;
  nav.addEventListener('click', (event) => {
    const link = (event.target as Element).closest('a');
    // A new tab or window keeps the browser's own behaviour.
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const key = keyOf(new URL(link.href));
    const radio = types.find((input) => input.value === (key === 'jobs' ? '' : key));
    if (!radio) return;
    event.preventDefault();
    radio.checked = true;
    // The type switch's lens listens for change; the board for input.
    radio.dispatchEvent(new Event('change', { bubbles: true }));
    radio.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

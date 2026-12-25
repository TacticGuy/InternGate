import { readdirSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { slugify } from '@interngate/core';
import { parseDocument } from 'htmlparser2';
import sharp, { type Metadata } from 'sharp';
import { employers, type Employer } from './employers.ts';
import { getBytes, getJson, getText } from './http.ts';
import { OUT } from './site.ts';

// Each employer's logo is saved as one 256px square PNG, which the site shows beside the employer's roles at about
// 52px. A phone's 3x screen draws that with about 156 real pixels, so 256px stays sharp. Sources, in order:
//   1. a logo address picked by hand (`logo` in employers.ts);
//   2. the icon the employer's website shows in browser tabs and on phone home screens;
//   3. Google's favicon service, which has the same icon for sites that refuse automated visits;
//   4. the logo the website's structured data gives;
//   5. the logo Wikidata records for the organisation with that official website;
//   6. the logo in the website's header.
// Declared sizes are often wrong: many sites enlarge a 32px icon and call it 192px. So each image's real detail is
// measured, and one with less than LEAST px of it is refused, as are flat colours, gradients and the
// stock icons that website tools ship with. An employer left without any keeps its letter badge.
//
// A logo saved by hand in apps/pipeline/logos, under the name logoFile gives, is used as it is, and nothing is fetched.
// It is for employers whose website has no usable logo or refuses automated visits.
//
// Logos are kept in out/logos and copied into the web app, which bundles them. Each is read again
// after REFRESH_DAYS, and a failure is retried after RETRY_DAYS, so a usual run fetches almost nothing.
// `npm run logos -- --only "Acme,Example"` reads just those employers again.

const SIZE = 256;
const GOOD = 256;
const LEAST = 64;
/** Raise this when the rules for choosing a logo change, so every logo is chosen again. */
const RULES = 2;
const REFRESH_DAYS = 30;
const RETRY_DAYS = 7;
const DAY = 86_400_000;
const LOGOS = new URL('logos/', OUT);
const STATE = new URL('logos.json', OUT);
const SAVED = new URL('../logos/', import.meta.url);
export const savedLogos = new Set(readdirSync(SAVED));
const WEB_LOGOS = new URL('../../web/src/data/logos/', import.meta.url);

interface Entry {
  website?: string;
  checkedAt: string;
  /** Where the logo came from; missing when none was usable. */
  source?: string;
  /** The icon's width before it was resized to SIZE. */
  width?: number;
  /** Why no logo was found. */
  problem?: string;
  /** The RULES the logo was chosen by. */
  rules?: number;
}

export interface Candidate {
  url: string;
  /** Expected width in pixels; vector images count as large. */
  size: number;
}

/** The file name of an employer's logo. The web app finds logos by the same name (src/components/Crest.astro). */
export const logoFile = (company: string) => `${slugify(company)}.png`;

/** Icons a page declares, largest first, then the usual fixed addresses as a last resort. */
export function findIcons(html: string, pageUrl: string): { icons: Candidate[]; manifest: string | null } {
  const document = parseDocument(html);
  const icons: Candidate[] = [];
  let manifest: string | null = null;
  const links: { attribs: Record<string, string> }[] = [];
  const walk = (node: { name?: string; attribs?: Record<string, string>; children?: unknown[] }) => {
    if (node.name === 'link' && node.attribs) links.push({ attribs: node.attribs });
    for (const child of (node.children ?? []) as (typeof node)[]) walk(child);
  };
  walk(document as never);
  for (const { attribs } of links) {
    const rel = (attribs.rel ?? '').toLowerCase().split(/\s+/);
    const href = attribs.href?.trim();
    if (!href || href.startsWith('data:')) continue;
    let url: string;
    try {
      url = new URL(href, pageUrl).href;
    } catch {
      continue;
    }
    if (rel.includes('manifest')) manifest ??= url;
    // A mask icon is a one-colour shape for Safari's pinned tabs, not the logo.
    if (rel.includes('mask-icon') || !rel.some((word) => word === 'icon' || word.startsWith('apple-touch-icon'))) continue;
    const declared = sizeOf(attribs.sizes);
    const vector = /\.svg(\?|$)/i.test(url) || attribs.type === 'image/svg+xml';
    icons.push({ url, size: vector ? 512 : (declared ?? (rel.some((word) => word.startsWith('apple-touch-icon')) ? 180 : 32)) });
  }
  const origin = new URL(pageUrl).origin;
  icons.push({ url: `${origin}/apple-touch-icon.png`, size: 180 }, { url: `${origin}/favicon.ico`, size: 32 });
  return { icons: rank(icons), manifest };
}

/** Icons a web app manifest lists. */
export function manifestIcons(json: string, manifestUrl: string): Candidate[] {
  const icons: Candidate[] = [];
  try {
    const manifest = JSON.parse(json) as { icons?: { src?: string; sizes?: string; purpose?: string }[] };
    for (const icon of manifest.icons ?? []) {
      // Monochrome icons are single-colour shapes; maskable ones are cropped by phones and pad the logo.
      if (!icon.src || /monochrome/.test(icon.purpose ?? '')) continue;
      const url = new URL(icon.src, manifestUrl).href;
      icons.push({ url, size: /\.svg(\?|$)/i.test(url) ? 512 : (sizeOf(icon.sizes) ?? 0) });
    }
  } catch {
    // A broken manifest adds nothing.
  }
  return icons;
}

const sizeOf = (sizes: string | undefined) => {
  if (!sizes || sizes === 'any') return sizes === 'any' ? 512 : null;
  const widths = [...sizes.matchAll(/(\d+)x\d+/gi)].map((match) => Number(match[1]));
  return widths.length ? Math.max(...widths) : null;
};

const rank = (icons: Candidate[]) => {
  const seen = new Set<string>();
  return icons
    .filter(({ url }) => !seen.has(url) && seen.add(url))
    .sort((a, b) => b.size - a.size);
};

/** The largest image in a Windows .ico file. Bitmaps are read only in 32-bit colour, which all large ones use. */
export function fromIco(bytes: Uint8Array): { data: Uint8Array; raw?: { width: number; height: number; channels: 4 } } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 6 || view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) return null;
  let best: { width: number; start: number; length: number } | null = null;
  for (let i = 0; i < view.getUint16(4, true); i++) {
    const at = 6 + i * 16;
    if (at + 16 > bytes.length) break;
    const width = bytes[at] || 256;
    const length = view.getUint32(at + 8, true);
    const start = view.getUint32(at + 12, true);
    if (start + length > bytes.length || length < 40) continue;
    const isPng = view.getUint32(start) === 0x89504e47;
    const isBitmap = view.getUint32(start, true) === 40 && view.getUint16(start + 14, true) === 32 && length >= 40 + width * width * 4;
    if ((isPng || isBitmap) && (!best || width > best.width)) best = { width, start, length };
  }
  if (!best) return null;
  const { width, start, length } = best;
  if (view.getUint32(start) === 0x89504e47) return { data: bytes.slice(start, start + length) };
  // Rows are stored bottom to top, as blue, green, red and alpha.
  const data = new Uint8Array(width * width * 4);
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const from = start + 40 + ((width - 1 - y) * width + x) * 4;
      data.set([bytes[from + 2]!, bytes[from + 1]!, bytes[from]!, bytes[from + 3]!], (y * width + x) * 4);
    }
  }
  return { data, raw: { width, height: width, channels: 4 } };
}

/**
 * Logos in the page itself, most trustworthy first: the one its structured data gives for the organisation, then
 * those in its header. Flags, badges and warnings sit in headers too, so an image must be called a logo or be the
 * link to the home page. Pages also show customers' and partners' logos, so elsewhere on the page an image counts
 * only when its address or description names this company. Drawings written into the page come as SVG text.
 */
export function findPageLogos(html: string, pageUrl: string, company: string): { declared: string[]; shown: (string | { svg: string })[] } {
  interface Node {
    type: string;
    name?: string;
    data?: string;
    attribs?: Record<string, string>;
    children?: Node[];
    startIndex?: number;
    endIndex?: number;
  }
  const declared: string[] = [];
  const inHeader: (string | { svg: string })[] = [];
  const named: string[] = [];
  const word = slugify(company).split('-').find((part) => part.length > 2) ?? slugify(company);
  const home = new URL(pageUrl);

  const readData = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(readData);
    if (!value || typeof value !== 'object') return;
    const { logo, ...rest } = value as Record<string, unknown>;
    const image = Array.isArray(logo) ? logo[0] : logo;
    const url = typeof image === 'string' ? image : ((image as { url?: unknown; contentUrl?: unknown })?.url ?? (image as { contentUrl?: unknown })?.contentUrl);
    if (typeof url === 'string') declared.push(url);
    Object.values(rest).forEach(readData);
  };
  const isHome = (href: string | undefined) => {
    if (!href) return false;
    try {
      const url = new URL(href, home);
      return url.hostname.replace(/^www\./, '') === home.hostname.replace(/^www\./, '') && url.pathname === '/' && !url.hash;
    } catch {
      return false;
    }
  };

  let homeFound = false;
  const walk = (node: Node, header: boolean, logo: boolean, inHome: boolean) => {
    const a = node.attribs ?? {};
    const label = `${a.class ?? ''} ${a.id ?? ''} ${a['aria-label'] ?? ''} ${a.title ?? ''} ${a.alt ?? ''}`.toLowerCase();
    if (node.type === 'script' && a.type?.includes('ld+json')) {
      try {
        readData(JSON.parse(node.children?.[0]?.data ?? ''));
      } catch {
        // Broken structured data adds nothing.
      }
      return;
    }
    if (node.name === 'footer') return;
    header ||= node.name === 'header' || node.name === 'nav' || /\b(site-?header|navbar|header)\b/.test(label);
    // The first link home that holds a picture is the logo. Later ones are often a language menu's flags.
    if (node.name === 'a' && isHome(a.href) && !homeFound) {
      const before = inHeader.length;
      for (const child of node.children ?? []) walk(child, true, true, true);
      homeFound = inHeader.length > before;
      return;
    }
    logo ||= /logo/.test(label);
    const isOwn = inHome || (header && logo);
    if (node.name === 'img') {
      const src = [a['data-src'], a.src, a.srcset?.trim().split(/\s+/)[0]].find((url) => url && !url.startsWith('data:'));
      const text = `${src} ${label}`.toLowerCase();
      if (/flag|ecovadis|badge|award|partner|client|customer/.test(text)) return;
      // The site's own address says nothing about whose logo a file on it is, so only the file's name counts.
      const said = `${src?.split(/[?#]/)[0]!.split('/').pop()} ${label}`.toLowerCase();
      if (src && (isOwn || (header && text.includes('logo')))) inHeader.push(src);
      else if (src && text.includes('logo') && said.replace(/[^a-z0-9]/g, '').includes(word)) named.push(src);
    }
    if (node.name === 'svg') {
      // Icons for menus and searches are drawings too, but only a logo sits in the link to the home page.
      if (isOwn && node.startIndex !== undefined && node.endIndex !== undefined) {
        const svg = html.slice(node.startIndex, node.endIndex + 1);
        // One that borrows its shapes from elsewhere in the page comes out empty.
        const borrows = [...svg.matchAll(/<use\b[^>]*href="#?([^"]*)"/g)].some(([, id]) => !svg.includes(`id="${id}"`));
        if (!borrows) inHeader.push({ svg: /\sxmlns=/.test(svg) ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"') });
      }
      return;
    }
    for (const child of node.children ?? []) walk(child, header, logo, inHome);
  };
  walk(parseDocument(html, { withStartIndices: true, withEndIndices: true }) as unknown as Node, false, false, false);

  const seen = new Set<string>();
  const absolute = (items: string[]) =>
    items.flatMap((item) => {
      try {
        const url = new URL(item, pageUrl).href;
        return /^https?:/.test(url) && !seen.has(url) && seen.add(url) ? [url] : [];
      } catch {
        return []; // Not an address.
      }
    });
  return {
    declared: absolute(declared).slice(0, 2),
    shown: [...inHeader.flatMap((item): (string | { svg: string })[] => (typeof item === 'string' ? absolute([item]) : [item])).slice(0, 3), ...absolute(named).slice(0, 2)],
  };
}

export interface Logo {
  png: Buffer;
  /** The pixels of real detail across the image before resizing; vector images count as SIZE. */
  width: number;
}

/**
 * Turns an image into a square PNG of SIZE px, or returns null when it is too small to look sharp or shows no logo.
 * The whole image is always kept: a wide name is fitted into the square, on its own background colour. One with a
 * transparent background is set on a plate, white unless the logo itself is mostly white,
 * so every logo reads on both the dark and the light theme. `picked` lets a long, thin name through, for a logo that
 * someone has looked at and chosen by hand.
 */
export async function normalise(bytes: Uint8Array, picked = false): Promise<Logo | null> {
  const logo = await toSquare(bytes, picked).catch(() => null);
  return logo && !(await isStock(logo.png)) ? logo : null;
}

const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

async function toSquare(bytes: Uint8Array, picked: boolean): Promise<Logo | null> {
  const ico = fromIco(bytes);
  let image: Buffer | Uint8Array = ico?.raw ? await sharp(ico.data, { raw: ico.raw }).png().toBuffer() : (ico?.data ?? bytes);
  let meta: Metadata;
  try {
    meta = await sharp(image).metadata();
  } catch {
    return null; // Not an image: often a "checking your browser" page sent in its place.
  }
  const vector = meta.format === 'svg';
  // Drawn large enough for a wide name, whatever size the file gives itself.
  if (vector) image = await sharp(image, { density: Math.min(2400, Math.max(72, (72 * 4 * SIZE) / Math.max(meta.width ?? 1, meta.height ?? 1))) }).png().toBuffer();
  const { isOpaque, channels } = await sharp(image).stats();
  // An SVG the converter cannot fully read, such as one coloured by CSS variables, comes out as one flat
  // colour without an error. A blank image is no logo, so the next one is tried.
  if (channels.every((channel) => channel.stdev < 3)) return null;

  const { data: full, info } = await sharp(image).ensureAlpha().png().toBuffer({ resolveWithObject: true });
  const pixel = await sharp(full).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
  const corner = { r: pixel[0]!, g: pixel[1]!, b: pixel[2]! };
  // What is left without the empty margin around it. trim() fails when nothing would be left.
  const trimmed = await sharp(full).trim({ background: isOpaque ? corner : CLEAR, threshold: 12 }).png().toBuffer({ resolveWithObject: true });
  const { width, height } = trimmed.info;
  const wide = Math.max(width, height);
  if (!picked && wide / Math.min(width, height) > 9) return null; // A rule or a banner, or a name too long to read this small.

  let detail = vector ? SIZE : Math.max(info.width, info.height);
  if (!vector) {
    if (detail < LEAST) return null;
    detail = Math.min(await realDetail(trimmed.data, wide, detail), await realDetail(full, detail, detail));
    if (detail < LEAST) return null;
  }
  if (vector && (await isShapeless(trimmed.data))) return null;

  // An opaque square that is not mostly margin is a finished icon.
  if (isOpaque && info.width === info.height && wide > info.width * 0.55) return { png: await sharp(full).resize(SIZE, SIZE).removeAlpha().png().toBuffer(), width: detail };

  const isName = wide / Math.min(width, height) > 1.6;
  const plate = isOpaque ? corner : await plateFor(trimmed.data);
  const inner = Math.round(SIZE * (isName ? 0.86 : 0.78));
  const png = await sharp(await sharp(trimmed.data).resize(inner, inner, { fit: 'contain', background: CLEAR }).png().toBuffer())
    .flatten({ background: plate })
    .extend({ top: Math.floor((SIZE - inner) / 2), bottom: Math.ceil((SIZE - inner) / 2), left: Math.floor((SIZE - inner) / 2), right: Math.ceil((SIZE - inner) / 2), background: plate })
    .png()
    .toBuffer();
  return { png, width: detail };
}

/** How much of an image is lost, from 0 for nothing, when it is made `size` px small and enlarged again. */
async function lossAt(image: Buffer, size: number): Promise<number> {
  const across = 192;
  const grey = (input: Buffer) => sharp(input).flatten({ background: '#808080' }).greyscale().raw().toBuffer();
  const base = await sharp(image).resize(across, across, { fit: 'contain', background: CLEAR }).png().toBuffer();
  const a = await grey(base);
  const mean = a.reduce((sum, value) => sum + value, 0) / a.length;
  const spread = Math.sqrt(a.reduce((sum, value) => sum + (value - mean) ** 2, 0) / a.length) || 1;
  // Which way an image was enlarged is unknown, so each likely way is tried, and the closest match counts.
  const losses: number[] = [];
  for (const down of ['lanczos3', 'nearest'] as const) {
    const small = await sharp(base).resize(size, size, { kernel: down }).png().toBuffer();
    for (const up of ['cubic', 'nearest'] as const) {
      const b = await grey(await sharp(small).resize(across, across, { kernel: up }).png().toBuffer());
      losses.push(Math.sqrt(a.reduce((sum, value, k) => sum + (value - b[k]!) ** 2, 0) / a.length) / spread);
    }
  }
  return Math.min(...losses);
}

/** An image without a single clear edge is a background, not a logo. */
async function isShapeless(image: Buffer): Promise<boolean> {
  // A gradient can span strong colours, but no two neighbouring points differ much.
  const across = 48;
  const { data, info } = await sharp(image).flatten({ background: '#808080' }).resize(across, across, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const row = across * info.channels;
  let sharpest = 0;
  for (let i = 0; i < data.length - row; i++) {
    const across1 = i % row < row - info.channels ? Math.abs(data[i]! - data[i + info.channels]!) : 0;
    sharpest = Math.max(sharpest, across1, Math.abs(data[i]! - data[i + row]!));
  }
  return sharpest < 30;
}

/** Finds enlarged images: one that loses nothing at 32 or 48px was that small to begin with. */
async function realDetail(image: Buffer, wide: number, claimed: number): Promise<number> {
  if (await isShapeless(image)) return 0;
  // Smaller images are enlarged for the comparison itself, so they would all look soft.
  if (wide < 150) return claimed;
  if ((await lossAt(image, 32)) < 0.085) return 32;
  if ((await lossAt(image, 48)) < 0.09) return 48;
  return claimed;
}

/** A 64-bit outline of an image: whether each of 8x8 cells is lighter than the next one along. */
export async function outline(png: Buffer): Promise<string> {
  const { data } = await sharp(png).greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  let bits = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += data[y * 9 + x]! > data[y * 9 + x + 1]! + 2 ? '1' : '0';
  return BigInt(`0b${bits}`).toString(16).padStart(16, '0');
}

/** Icons that website tools put in every new site, by outline. They say nothing about the employer. */
const STOCK = [
  '004050e0e0504000', // React's atom, from Create React App.
  '40c0c0c0ccc4c0c0', // Lovable's heart.
];

async function isStock(png: Buffer): Promise<boolean> {
  const own = BigInt(`0x${await outline(png)}`);
  // The same icon at another size can differ in a few cells.
  return STOCK.some((stock) => (own ^ BigInt(`0x${stock}`)).toString(2).replaceAll('0', '').length <= 4);
}

const DARK = { r: 17, g: 19, b: 24 };
const WHITE = { r: 255, g: 255, b: 255 };

/**
 * The colour to set a transparent logo on. White, unless the logo's outline is partly white and would vanish, as with
 * a name in white letters. White inside a coloured icon is part of its drawing and reads on any plate.
 */
async function plateFor(png: Buffer): Promise<typeof WHITE> {
  const { data, info } = await sharp(png).toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const isSeen = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3]! >= 128;
  let seen = 0;
  let light = 0;
  let edge = 0;
  let lightEdge = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isSeen(x, y)) continue;
      const at = (y * width + x) * 4;
      const isLight = 0.2126 * data[at]! + 0.7152 * data[at + 1]! + 0.0722 * data[at + 2]! > 225;
      seen++;
      if (isLight) light++;
      if (isSeen(x - 1, y) && isSeen(x + 1, y) && isSeen(x, y - 1) && isSeen(x, y + 1)) continue;
      edge++;
      if (isLight) lightEdge++;
    }
  }
  // A logo that fills its box brings its own background, so the plate continues it.
  if (seen > width * height * 0.97 && isSeen(0, 0)) return { r: data[0]!, g: data[1]!, b: data[2]! };
  if (light / seen > 0.85) return DARK;
  const isCard = seen > width * height * 0.75;
  return !isCard && lightEdge / edge > 0.3 ? DARK : WHITE;
}

/** The logo files Wikidata records for the organisation whose official website this is, when its name agrees too. */
async function wikidataLogos(website: string, company: string): Promise<string[]> {
  const host = website.replace(/^www\./, '');
  const sites = ['http://', 'https://'].flatMap((scheme) => ['', 'www.'].flatMap((www) => ['', '/'].map((end) => `<${scheme}${www}${host}${end}>`)));
  const query = `SELECT ?itemLabel ?logo ?small WHERE { VALUES ?site { ${sites.join(' ')} } ?item wdt:P856 ?site . OPTIONAL { ?item wdt:P154 ?logo } OPTIONAL { ?item wdt:P8972 ?small } SERVICE wikibase:label { bd:serviceParam wikibase:language "en" } }`;
  const answer = (await getJson(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`)) as {
    results: { bindings: Record<'itemLabel' | 'logo' | 'small', { value: string } | undefined>[] };
  };
  const plain = (name: string) => slugify(name).replaceAll('-', '');
  const own = plain(company);
  const rows = answer.results.bindings
    .map((row) => ({ name: plain(row.itemLabel?.value ?? ''), files: [row.small?.value, row.logo?.value] }))
    .filter(({ name }) => name && (name.startsWith(own) || own.startsWith(name)))
    // One website can belong to a company and to its products: the closest name is the company.
    .sort((a, b) => Math.abs(a.name.length - own.length) - Math.abs(b.name.length - own.length));
  const files = rows.flatMap((row) => row.files).filter((file) => file !== undefined);
  // Asking for a width gives a PNG, which Wikimedia draws more faithfully than our converter would.
  return [...new Set(files)].slice(0, 3).map((file) => `${file.replace(/^http:/, 'https:')}?width=500`);
}

type Found = Logo & { source: string };

/** Finds and converts one employer's logo. See the sources at the top of this file. */
async function fetchLogo({ name, website, logo: picked }: Employer): Promise<Found | { problem: string }> {
  const read = async (url: string): Promise<Found | null> => {
    const bytes = await getBytes(url, 'image/*').catch(() => null);
    const logo = bytes && (await normalise(bytes, url === picked));
    return logo && { ...logo, source: url };
  };
  if (picked) return (await read(picked)) ?? { problem: `the logo picked by hand could not be used: ${picked}` };

  let problem = `no logo with ${LEAST}px of detail was found`;
  let page: { html: string; url: string } | null = null;
  // Some sites answer only with www, and some only without.
  for (const url of [`https://${website}/`, `https://www.${website}/`]) {
    try {
      page = { html: await getText(url), url };
      break;
    } catch (error) {
      problem = `website could not be read: ${error instanceof Error ? error.message : error}`;
      if (website!.startsWith('www.')) break;
    }
  }

  let best: Found | null = null;
  if (page) {
    const { icons, manifest } = findIcons(page.html, page.url);
    if (manifest) icons.push(...manifestIcons(await getText(manifest, 'application/manifest+json').catch(() => ''), manifest));
    // Each icon is measured, and the search stops at the first sharp one.
    // WordPress offers one picture at several sizes: when the largest is refused, so are the rest.
    const refused = new Set<string>();
    const picture = (url: string) => url.split('?')[0]!.replace(/-?\d+x\d+/g, '');
    for (const icon of rank(icons).slice(0, 8)) {
      if (refused.has(picture(icon.url))) continue;
      const logo = await read(icon.url);
      if (!logo) refused.add(picture(icon.url));
      if (logo && (!best || logo.width > best.width)) best = logo;
      if (best && best.width >= GOOD) return best;
    }
  }
  // Google rarely has a larger icon than the site itself, so it is asked only when the site's is small or missing.
  const google = best && best.width >= 128 ? null : await read(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(website!)}&sz=${SIZE}`);
  if (google && (!best || google.width > best.width)) best = google;
  if (best) return best;

  const { declared, shown } = page ? findPageLogos(page.html, page.url, name) : { declared: [], shown: [] };
  for (const source of [() => declared, () => wikidataLogos(website!, name).catch(() => []), () => shown]) {
    for (const item of await source()) {
      const logo = typeof item === 'string' ? await read(item) : await normalise(Buffer.from(item.svg));
      if (logo) return { source: `${page?.url} (drawn in the page)`, ...logo };
    }
  }
  return { problem };
}

async function readState(): Promise<Record<string, Entry>> {
  try {
    return JSON.parse(await readFile(STATE, 'utf8'));
  } catch {
    return {};
  }
}

const hasSource = ({ name, website, logo }: Employer) =>
  !savedLogos.has(logoFile(name)) && logo !== null && (website !== undefined || logo !== undefined);

const isDue = (entry: Entry | undefined, { website, logo }: Employer, now: number) =>
  !entry ||
  (typeof logo === 'string' && entry.source !== logo) ||
  entry.website !== website ||
  entry.rules !== RULES ||
  now - Date.parse(entry.checkedAt) > (entry.source ? REFRESH_DAYS : RETRY_DAYS) * DAY;

async function main() {
  const all = process.argv.includes('--all');
  const at = process.argv.indexOf('--only');
  const only = at > 0 ? new Set(process.argv[at + 1]?.split(',').map((name) => name.trim())) : null;
  const now = Date.now();
  const state = await readState();
  await mkdir(LOGOS, { recursive: true });

  const due = employers.filter((employer) => hasSource(employer) && (only ? only.has(employer.name) : all || isDue(state[employer.name], employer, now)));
  console.log(`Logos: ${due.length} of ${employers.length} employers to check.`);
  // Sites are all different, so a few are read at once; each is still visited one request at a time.
  const queue = [...due];
  const work = async () => {
    for (let employer = queue.shift(); employer; employer = queue.shift()) {
      const { website } = employer;
      const file = new URL(logoFile(employer.name), LOGOS);
      const result = await fetchLogo(employer);
      const checkedAt = new Date().toISOString();
      if ('png' in result) {
        await writeFile(file, result.png);
        state[employer.name] = { website, checkedAt, source: result.source, width: result.width, rules: RULES };
        console.log(`  ${employer.name}: ${result.width}px from ${result.source}`);
      } else {
        // A logo that worked before is kept until a new one is found, unless today's rules would refuse it.
        const kept = state[employer.name]?.source ? await readFile(file).then((png) => normalise(png, typeof employer.logo === 'string'), () => null) : null;
        if (!kept) await rm(file, { force: true });
        const { source, width } = kept ? state[employer.name]! : {};
        state[employer.name] = { website, checkedAt, ...(source && { source, width }), problem: result.problem, rules: RULES };
        console.log(`  ${employer.name}: no logo (${result.problem})`);
      }
    }
  };
  await Promise.all(Array.from({ length: 16 }, work));

  // Employers no longer listed, or without a website, lose their logo.
  const keep = new Set(employers.filter(hasSource).map((employer) => logoFile(employer.name)));
  for (const name of await readdir(LOGOS)) if (!keep.has(name)) await rm(new URL(name, LOGOS));
  for (const name of Object.keys(state)) if (!employers.some((employer) => employer.name === name && hasSource(employer))) delete state[name];
  await writeFile(STATE, `${JSON.stringify(state, null, 2)}\n`);

  // The web app bundles whatever is in its data folder.
  await rm(WEB_LOGOS, { recursive: true, force: true });
  await cp(LOGOS, WEB_LOGOS, { recursive: true });
  await cp(SAVED, WEB_LOGOS, { recursive: true });
  const have = (await readdir(WEB_LOGOS)).length;
  console.log(`Logos: ${have} employers have one; copied to ${fileURLToPath(WEB_LOGOS)}`);
}

if (import.meta.main) await main();

import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { slugify } from '@interngate/core';
import { parseDocument } from 'htmlparser2';
import robotsParser from 'robots-parser';
import sharp, { type Metadata } from 'sharp';
import { employers } from './employers.ts';
import { getBytes, getText, HttpError, USER_AGENT } from './http.ts';
import { OUT } from './site.ts';

// Each employer's logo is the icon its own website shows in browser tabs and on phone home screens.
// It is read from the site's <link rel="icon"> and <link rel="apple-touch-icon"> tags and its web app manifest,
// the largest usable one is turned into one 256px PNG, and the site shows that beside the employer's roles.
// The site draws logos at about 52px, which needs about 156 real pixels on a phone's 3x screen, so 256px stays sharp.
// When the website blocks automated visits, Google's favicon service supplies the same icon.
// Icons of GOOD px or more look sharp. Smaller ones are accepted when nothing larger exists, down to LEAST px;
// below that, scaling up makes them visibly blurry, so an employer without a confirmed website, or without an
// icon of LEAST px, keeps its letter badge.
//
// Logos are kept in out/logos and copied into the web app, which bundles them. Each is read again
// after REFRESH_DAYS, and a failure is retried after RETRY_DAYS, so a nightly run fetches almost nothing.

const SIZE = 256;
const GOOD = 256;
const LEAST = 64;
const REFRESH_DAYS = 30;
const RETRY_DAYS = 7;
const DAY = 86_400_000;
const LOGOS = new URL('logos/', OUT);
const STATE = new URL('logos.json', OUT);
const WEB_LOGOS = new URL('../../web/src/data/logos/', import.meta.url);

interface Entry {
  website: string;
  checkedAt: string;
  /** Where the logo came from; missing when none was usable. */
  source?: string;
  /** The icon's width before it was resized to SIZE. */
  width?: number;
  /** Why no logo was found. */
  problem?: string;
  /** The size the logo was saved at; a logo saved at another size is fetched again. */
  size?: number;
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

/** The largest image in a Windows .ico file, when it is stored as PNG. Older bitmap entries are skipped. */
export function fromIco(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 6 || view.getUint16(0, true) !== 0 || view.getUint16(2, true) !== 1) return null;
  let best: { width: number; start: number; length: number } | null = null;
  for (let i = 0; i < view.getUint16(4, true); i++) {
    const at = 6 + i * 16;
    if (at + 16 > bytes.length) break;
    const width = bytes[at] || 256;
    const length = view.getUint32(at + 8, true);
    const start = view.getUint32(at + 12, true);
    const isPng = bytes[start] === 0x89 && bytes[start + 1] === 0x50 && bytes[start + 2] === 0x4e && bytes[start + 3] === 0x47;
    if (isPng && start + length <= bytes.length && (!best || width > best.width)) best = { width, start, length };
  }
  return best ? bytes.slice(best.start, best.start + best.length) : null;
}

export interface Logo {
  png: Buffer;
  /** The icon's own width before resizing; vector images count as SIZE. */
  width: number;
}

/**
 * Turns an icon into a square PNG of SIZE px, or returns null when it is too small to look sharp.
 * Icons with a transparent background are set on a plate, white unless the icon itself is mostly white,
 * so every logo reads on both the dark and the light theme.
 */
export async function normalise(bytes: Uint8Array): Promise<Logo | null> {
  const logo = await toSquare(bytes).catch(() => null);
  // An SVG the converter cannot fully read, such as one coloured by CSS variables, comes out as one flat
  // colour without an error. A blank square is no logo, so the next icon is tried.
  return logo && !(await isBlank(logo.png)) ? logo : null;
}

async function isBlank(png: Buffer): Promise<boolean> {
  const { channels } = await sharp(png).stats();
  return channels.every((channel) => channel.stdev < 3);
}

async function toSquare(bytes: Uint8Array): Promise<Logo | null> {
  const image = fromIco(bytes) ?? bytes;
  let meta: Metadata;
  try {
    meta = await sharp(image).metadata();
  } catch {
    return null; // Not an image: often a "checking your browser" page sent in its place.
  }
  const vector = meta.format === 'svg';
  const width = vector ? SIZE : Math.min(meta.width ?? 0, meta.height ?? 0);
  if (width < LEAST) return null;
  const load = () => sharp(image, vector ? { density: 384 } : {});
  const { isOpaque } = await load().stats();
  if (isOpaque) return { png: await load().resize(SIZE, SIZE, { fit: 'cover' }).png().toBuffer(), width };

  const inner = Math.round(SIZE * 0.78);
  const glyph = await load().resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const plate = (await isMostlyWhite(glyph)) ? { r: 17, g: 19, b: 24 } : { r: 255, g: 255, b: 255 };
  const pad = (SIZE - inner) / 2;
  const png = await sharp(glyph)
    .extend({ top: Math.floor(pad), bottom: Math.ceil(pad), left: Math.floor(pad), right: Math.ceil(pad), background: { ...plate, alpha: 1 } })
    .flatten({ background: plate })
    .png()
    .toBuffer();
  return { png, width };
}

/** True when the visible pixels of a transparent icon are nearly all white, so it needs a dark plate. */
async function isMostlyWhite(png: Buffer): Promise<boolean> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let seen = 0;
  let light = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i + 3]! < 128) continue;
    seen++;
    if (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]! > 225) light++;
  }
  return seen > 0 && light / seen > 0.85;
}

async function readRobots(origin: string): Promise<(url: string) => boolean> {
  const url = `${origin}/robots.txt`;
  try {
    const robots = robotsParser(url, await getText(url, 'text/plain'));
    return (address) => robots.isAllowed(address, USER_AGENT) !== false;
  } catch (error) {
    // No robots.txt means no rules. If it failed to load, the rules are unknown, so only the fallback is used.
    if (error instanceof HttpError && (error.status === 404 || error.status === 410)) return () => true;
    return () => false;
  }
}

type Found = Logo & { source: string };

/** Finds and converts one employer's logo: the largest of the icons its site offers. */
async function fetchLogo(website: string): Promise<Found | { problem: string }> {
  const home = `https://${website}/`;
  const origin = new URL(home).origin;
  const mayRead = await readRobots(origin);
  let problem = 'robots.txt does not allow reading the home page';
  let best: Found | null = null;
  if (mayRead(home)) {
    try {
      const html = await getText(home);
      const { icons, manifest } = findIcons(html, home);
      if (manifest && mayRead(manifest)) {
        const json = await getText(manifest, 'application/manifest+json').catch(() => '');
        icons.push(...manifestIcons(json, manifest));
      }
      // Declared sizes are often wrong, so each icon is measured; the search stops at the first sharp one.
      for (const icon of rank(icons)) {
        if (!mayRead(icon.url)) continue;
        const bytes = await getBytes(icon.url, 'image/*').catch(() => null);
        const logo = bytes && (await normalise(bytes));
        if (logo && (!best || logo.width > best.width)) best = { ...logo, source: icon.url };
        if (best && best.width >= GOOD) return best;
      }
      problem = `no icon of at least ${LEAST}px on the website`;
    } catch (error) {
      problem = `website could not be read: ${error instanceof Error ? error.message : error}`;
    }
  }
  // Sites behind bot checks refuse us; Google's favicon service has usually seen the same icon.
  const google = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(new URL(home).hostname)}&sz=${SIZE}`;
  const bytes = await getBytes(google, 'image/*').catch(() => null);
  const logo = bytes && (await normalise(bytes));
  if (logo && (!best || logo.width > best.width)) best = { ...logo, source: google };
  return best ?? { problem };
}

async function readState(): Promise<Record<string, Entry>> {
  try {
    return JSON.parse(await readFile(STATE, 'utf8'));
  } catch {
    return {};
  }
}

const isDue = (entry: Entry | undefined, website: string, now: number) =>
  !entry ||
  entry.website !== website ||
  (entry.source !== undefined && entry.size !== SIZE) ||
  now - Date.parse(entry.checkedAt) > (entry.source ? REFRESH_DAYS : RETRY_DAYS) * DAY;

async function main() {
  const all = process.argv.includes('--all');
  const now = Date.now();
  const state = await readState();
  await mkdir(LOGOS, { recursive: true });

  const due = employers.filter(({ name, website }) => website && (all || isDue(state[name], website, now)));
  console.log(`Logos: ${due.length} of ${employers.length} employers to check.`);
  // Sites are all different, so a few are read at once; each is still visited one request at a time.
  const queue = [...due];
  const work = async () => {
    for (let employer = queue.shift(); employer; employer = queue.shift()) {
      const website = employer.website!;
      const file = new URL(logoFile(employer.name), LOGOS);
      const result = await fetchLogo(website);
      const checkedAt = new Date().toISOString();
      if ('png' in result) {
        await writeFile(file, result.png);
        state[employer.name] = { website, checkedAt, source: result.source, width: result.width, size: SIZE };
        console.log(`  ${employer.name}: ${result.width}px from ${result.source}`);
      } else {
        // A logo that worked before is kept until a new one is found.
        state[employer.name] = { ...state[employer.name], website, checkedAt, problem: result.problem };
        console.log(`  ${employer.name}: no logo (${result.problem})`);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));

  // Employers no longer listed, or without a website, lose their logo.
  const keep = new Set(employers.filter((employer) => employer.website).map((employer) => logoFile(employer.name)));
  for (const name of await readdir(LOGOS)) if (!keep.has(name)) await rm(new URL(name, LOGOS));
  for (const name of Object.keys(state)) if (!employers.some((employer) => employer.name === name && employer.website)) delete state[name];
  // A logo kept from an earlier run under an older, lower minimum looks blurry: the letter badge replaces it.
  for (const [name, entry] of Object.entries(state)) {
    if (!entry.source || (entry.width ?? 0) >= LEAST) continue;
    await rm(new URL(logoFile(name), LOGOS), { force: true });
    delete entry.source;
    delete entry.width;
    entry.problem ??= `no icon of at least ${LEAST}px on the website`;
  }
  await writeFile(STATE, `${JSON.stringify(state, null, 2)}\n`);

  // The web app bundles whatever is in its data folder.
  await rm(WEB_LOGOS, { recursive: true, force: true });
  await cp(LOGOS, WEB_LOGOS, { recursive: true });
  const have = (await readdir(WEB_LOGOS)).length;
  console.log(`Logos: ${have} employers have one; copied to ${fileURLToPath(WEB_LOGOS)}`);
}

if (import.meta.main) await main();

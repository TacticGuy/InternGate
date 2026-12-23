import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { employers } from './employers.ts';
import { findIcons, fromIco, logoFile, manifestIcons, normalise } from './logos.ts';

const square = (size: number, colour: { r: number; g: number; b: number; alpha: number }) =>
  sharp({ create: { width: size, height: size, channels: 4, background: colour } }).png().toBuffer();

/** A transparent square with a filled circle in the middle, as many favicons are. */
const glyph = (size: number, fill: string) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 3}" fill="${fill}"/></svg>`))
    .png()
    .toBuffer();

const corner = async (png: Buffer) => {
  const { data } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  return [data[0], data[1], data[2]];
};

describe('findIcons', () => {
  it('ranks declared icons by size, ignores mask icons and adds the usual addresses last', () => {
    const html = `<head>
      <link rel="icon" href="/favicon-32.png" sizes="32x32">
      <link rel="apple-touch-icon" href="/touch.png">
      <link rel="icon" href="https://cdn.example.com/logo.svg" type="image/svg+xml">
      <link rel="mask-icon" href="/pinned.svg">
      <link rel="manifest" href="/site.webmanifest">
      <link rel="stylesheet" href="/site.css">
    </head>`;
    const { icons, manifest } = findIcons(html, 'https://example.com/');
    expect(manifest).toBe('https://example.com/site.webmanifest');
    expect(icons.map((icon) => icon.url)).toEqual([
      'https://cdn.example.com/logo.svg',
      'https://example.com/touch.png',
      'https://example.com/apple-touch-icon.png',
      'https://example.com/favicon-32.png',
      'https://example.com/favicon.ico',
    ]);
  });

  it('reads the largest of several declared sizes', () => {
    const { icons } = findIcons('<link rel="shortcut icon" href="/f.ico" sizes="16x16 48x48 256x256">', 'https://a.com/');
    expect(icons[0]).toEqual({ url: 'https://a.com/f.ico', size: 256 });
  });
});

describe('manifestIcons', () => {
  it('lists icons relative to the manifest and skips single-colour ones', () => {
    const json = JSON.stringify({
      icons: [
        { src: 'icons/512.png', sizes: '512x512' },
        { src: 'icons/mono.png', sizes: '512x512', purpose: 'monochrome' },
      ],
    });
    expect(manifestIcons(json, 'https://a.com/app/manifest.json')).toEqual([{ url: 'https://a.com/app/icons/512.png', size: 512 }]);
  });

  it('treats a broken manifest as having no icons', () => {
    expect(manifestIcons('not json', 'https://a.com/m.json')).toEqual([]);
  });
});

describe('fromIco', () => {
  it('takes the largest PNG stored in an .ico file', async () => {
    const small = await square(16, { r: 255, g: 0, b: 0, alpha: 1 });
    const large = await square(64, { r: 0, g: 0, b: 255, alpha: 1 });
    const header = Buffer.alloc(6 + 2 * 16);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(2, 4);
    const entries = [
      [16, small],
      [64, large],
    ] as const;
    let offset = header.length;
    entries.forEach(([width, png], i) => {
      header[6 + i * 16] = width;
      header.writeUInt32LE(png.length, 6 + i * 16 + 8);
      header.writeUInt32LE(offset, 6 + i * 16 + 12);
      offset += png.length;
    });
    const ico = new Uint8Array(Buffer.concat([header, small, large]));
    expect(Buffer.from(fromIco(ico)!).equals(large)).toBe(true);
  });

  it('returns null for anything that is not an .ico file', () => {
    expect(fromIco(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBeNull();
  });
});

describe('normalise', () => {
  it('turns an icon into a 256px square and reports its own width', async () => {
    const logo = await normalise(await glyph(180, '#1d4ed8'));
    expect(logo?.width).toBe(180);
    expect(await sharp(logo!.png).metadata()).toMatchObject({ width: 256, height: 256 });
  });

  it('refuses icons too small to look sharp', async () => {
    expect(await normalise(await glyph(32, '#1d4ed8'))).toBeNull();
    expect(await normalise(await glyph(48, '#1d4ed8'))).toBeNull();
  });

  it('refuses a blank square, which is how an unreadable SVG comes out', async () => {
    expect(await normalise(await square(180, { r: 255, g: 255, b: 255, alpha: 1 }))).toBeNull();
  });

  it('refuses a page that is not an image', async () => {
    expect(await normalise(new TextEncoder().encode('<html>Checking your browser…</html>'))).toBeNull();
  });

  it('sets a transparent dark icon on white, and a transparent white one on dark', async () => {
    const dark = await normalise(await glyph(128, '#102030'));
    const white = await normalise(await glyph(128, '#ffffff'));
    expect(await corner(dark!.png)).toEqual([255, 255, 255]);
    expect(await corner(white!.png)).toEqual([17, 19, 24]);
  });
});

it('names logo files after the company', () => {
  expect(logoFile('GE Vernova')).toBe('ge-vernova.png');
});

it('lists every employer website as a bare host name', () => {
  for (const { name, website } of employers) {
    if (website) expect(website, name).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
  }
});

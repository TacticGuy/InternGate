import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { employers } from './employers.ts';
import { findIcons, findPageLogos, fromIco, logoFile, manifestIcons, normalise, savedLogos } from './logos.ts';

const square = (size: number, colour: { r: number; g: number; b: number; alpha: number }) =>
  sharp({ create: { width: size, height: size, channels: 4, background: colour } }).png().toBuffer();

/** A transparent square with a filled circle in the middle, as many favicons are. */
const glyph = (size: number, fill: string) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 3}" fill="${fill}"/></svg>`))
    .png()
    .toBuffer();

/** A detailed square: rows of thin bars and dots, so losing pixels shows. */
const letters = (size: number) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}"><rect width="64" height="64" fill="#fff"/>${Array.from({ length: 6 }, (_, i) => `<path d="M${6 + i * 9} 8l5 24" stroke="#123" stroke-width="2"/><circle cx="${8 + i * 9}" cy="46" r="3" fill="#c22"/>`).join('')}</svg>`,
    ),
  )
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
    expect(Buffer.from(fromIco(ico)!.data).equals(large)).toBe(true);
  });

  it('returns null for anything that is not an .ico file', () => {
    expect(fromIco(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBeNull();
  });
});

describe('findPageLogos', () => {
  const find = (html: string) => findPageLogos(html, 'https://acme.com/', 'Acme Robotics');

  it('reads the logo in structured data and the one in the header', () => {
    const html = `<script type="application/ld+json">{"@graph":[{"@type":"Organization","logo":{"@type":"ImageObject","url":"/brand.png"}}]}</script>
      <header><a href="/"><img src="/img/top.svg" alt="Acme"></a><a href="/menu"><img src="/menu.png"></a></header>`;
    expect(find(html)).toEqual({ declared: ['https://acme.com/brand.png'], shown: ['https://acme.com/img/top.svg'] });
  });

  it('reads a logo drawn into the page, and not the other drawings', () => {
    const { shown } = find('<header><a href="/" class="logo"><svg viewBox="0 0 9 9"><path d="M0 0h9v9z"/></svg></a><button><svg><path d="M1 1"/></svg></button></header>');
    expect(shown).toEqual([{ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h9v9z"/></svg>' }]);
  });

  it('takes the first link home as the logo, not the flags that follow in a language menu', () => {
    const { shown } = find('<a href="/"><svg><path d="M1 1"/></svg></a><nav><a href="/"><svg><path d="M2 2"/></svg></a></nav>');
    expect(shown).toEqual([{ svg: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 1"/></svg>' }]);
  });

  it("skips flags, badges and customers' logos, even on the company's own address", () => {
    const html = `<header><a href="/fr"><svg><path d="M0 0"/></svg></a><img src="/flag-logo.png"></header>
      <main><img src="https://acme.com/uploads/globex_logo.jpg" alt="Globex"><img src="/acme-logo.png"></main>`;
    expect(find(html).shown).toEqual(['https://acme.com/acme-logo.png']);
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

  it('takes a long, thin name only when it was picked by hand, and keeps it when read again', async () => {
    const letters = Array.from({ length: 24 }, (_, i) => `<rect x="${i * 50}" width="${i % 2 ? 20 : 34}" height="90"/>`).join('');
    const thin = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="90" fill="#cc0000">${letters}</svg>`);
    expect(await normalise(thin)).toBeNull();
    const logo = await normalise(thin, true);
    expect(logo).not.toBeNull();
    expect(await normalise(logo!.png, true)).not.toBeNull();
  });

  it('refuses a small icon that was enlarged, whatever size it claims', async () => {
    const small = await sharp(await letters(32)).png().toBuffer();
    expect(await normalise(await sharp(small).resize(192, 192, { kernel: 'cubic' }).png().toBuffer())).toBeNull();
    expect(await normalise(await sharp(small).resize(192, 192, { kernel: 'nearest' }).png().toBuffer())).toBeNull();
    expect((await normalise(await letters(192)))?.width).toBe(192);
  });

  it('refuses a colour gradient', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><linearGradient id="g"><stop stop-color="#7a10ff"/><stop offset="1" stop-color="#1040ff"/></linearGradient><rect width="200" height="200" fill="url(#g)"/></svg>';
    expect(await normalise(Buffer.from(svg))).toBeNull();
  });

  it('fits a wide name into the square without cutting it', async () => {
    const wide = await sharp({ create: { width: 400, height: 100, channels: 3, background: '#0a5' } })
      .composite([{ input: await sharp({ create: { width: 20, height: 60, channels: 3, background: '#fff' } }).png().toBuffer(), left: 10, top: 20 }, { input: await sharp({ create: { width: 20, height: 60, channels: 3, background: '#fff' } }).png().toBuffer(), left: 370, top: 20 }])
      .png()
      .toBuffer();
    const { data, info } = await sharp((await normalise(wide))!.png).raw().toBuffer({ resolveWithObject: true });
    const middle = Array.from({ length: 256 }, (_, x) => data[(128 * 256 + x) * info.channels]! > 200);
    expect([middle.indexOf(true) < 40, middle.lastIndexOf(true) > 215]).toEqual([true, true]);
  });

  it('sets a name partly in white on dark, so its letters show', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="60"><rect width="50" height="60" fill="#f80"/>${[70, 120, 170, 220, 270].map((x) => `<rect x="${x}" width="20" height="60" fill="#fff"/>`).join('')}</svg>`;
    expect(await corner((await normalise(Buffer.from(svg)))!.png)).toEqual([17, 19, 24]);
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
  for (const { name, website, logo } of employers) {
    if (logo) expect(logo, name).toMatch(/^https:\/\//);
    if (website) expect(website, name).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
  }
});

it('has an employer for every logo saved by hand', () => {
  const files = new Set(employers.map(({ name }) => logoFile(name)));
  expect([...savedLogos].filter((file) => !files.has(file))).toEqual([]);
});

import cloudflare from '@astrojs/cloudflare';
import { defineConfig } from 'astro/config';

export default defineConfig({
  // The main address, used for canonical links and the sitemap.
  site: 'https://interngate.in',
  // No image resizing or server sessions yet, so neither needs a Cloudflare binding.
  adapter: cloudflare({ imageService: 'passthrough' }),
  session: false,
  // Keeps styles and scripts in files, so the content security policy can forbid inline ones.
  build: { inlineStylesheets: 'never' },
  vite: { build: { assetsInlineLimit: 0 } },
});

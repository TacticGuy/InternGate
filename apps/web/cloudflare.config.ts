import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'interngate',
    compatibilityDate: '2026-12-01',
    domains: ['interngate.in', 'www.interngate.in'],
    // The first address, which people may have saved. Cloudflare turns it off once there are domains, unless told not to.
    workersDev: true,
  },
});

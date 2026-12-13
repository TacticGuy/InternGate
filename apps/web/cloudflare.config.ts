import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'interngate',
    compatibilityDate: '2026-12-01',
  },
});

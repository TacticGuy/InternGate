import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['packages/**/*.test.ts', 'apps/pipeline/**/*.test.ts', 'supabase/**/*.test.ts'] },
});

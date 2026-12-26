import { bindings, defineConfig, triggers } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'interngate-timer',
    entrypoint: './src/index.ts',
    compatibilityDate: '2026-12-01',
    // It has no page to visit: only the timer runs it.
    workersDev: false,
    // UTC. In India: 5:53 am, 7:53 am, 9:53 am and so on.
    triggers: [triggers.scheduled({ schedule: '23 */2 * * *' })],
    env: { GITHUB_TOKEN: bindings.secret() },
    observability: { enabled: true },
  },
});

import { spawn } from 'node:child_process';
import { CannotRead } from './cannot-read.ts';

/** Not Ollama's usual port, so the Ollama app can stay open with its own settings. */
const HOST = '127.0.0.1:11435';

const isUp = (url: string) => fetch(`${url}/api/version`).then((r) => r.ok, () => false);

/**
 * Starts Ollama with compressed working memory. Without it the model does not fit in 6 GB of graphics memory.
 * Reads models from OLLAMA_MODELS when set. Uses OLLAMA_URL instead when that names a running server.
 */
export async function startOllama(): Promise<() => void> {
  if (process.env.OLLAMA_URL) return () => {};
  const url = `http://${HOST}`;
  process.env.OLLAMA_URL = url;
  if (await isUp(url)) return () => {};

  let problem: Error | undefined;
  const server = spawn('ollama', ['serve'], {
    stdio: 'ignore',
    env: { ...process.env, OLLAMA_HOST: HOST, OLLAMA_FLASH_ATTENTION: '1', OLLAMA_KV_CACHE_TYPE: 'q8_0' },
  });
  server.on('error', (error) => (problem = error));
  for (let waited = 0; waited < 30 && !problem; waited++) {
    if (await isUp(url)) return () => server.kill();
    await new Promise((done) => setTimeout(done, 1000));
  }
  server.kill();
  throw new CannotRead(problem ? 'Ollama is not installed. Get it from https://ollama.com' : 'Ollama did not start.');
}

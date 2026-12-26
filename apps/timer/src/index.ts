// Starts the "Update jobs" workflow on GitHub every two hours. GitHub's own timer often starts it hours late or not at
// all; a run that is asked for starts at once. The jobs are still collected on GitHub's computers.

const START = 'https://api.github.com/repos/TacticGuy/InternGate/actions/workflows/nightly.yml/dispatches';
const ATTEMPTS = 3;

/** `token` is a GitHub token that may only start workflows of this repository ("Actions: read and write"). */
export async function startUpdate(token: string, waitMs = 5_000): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let canRetry = true;
    try {
      const res = await fetch(START, {
        method: 'POST',
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${token}`,
          // GitHub refuses requests that do not name their sender.
          'user-agent': 'interngate-timer',
        },
        body: JSON.stringify({ ref: 'main' }),
        signal: AbortSignal.timeout(30_000),
      });
      await res.body?.cancel();
      if (res.ok) return;
      problem = `GitHub answered ${res.status}`;
      // A refused token or a wrong address will not get better by asking again.
      canRetry = res.status >= 500 || res.status === 429;
    } catch (error) {
      problem = (error as Error).message;
    }
    // Thrown, so Cloudflare marks this run as failed in the timer's log.
    if (!canRetry || attempt === ATTEMPTS) throw new Error(`The job update was not started: ${problem}`);
    await new Promise((done) => setTimeout(done, waitMs * attempt));
  }
}

export default {
  async scheduled(_event: unknown, env: { GITHUB_TOKEN: string }): Promise<void> {
    await startUpdate(env.GITHUB_TOKEN);
    console.log('Started the job update');
  },
};

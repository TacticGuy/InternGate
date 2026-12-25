/**
 * Whether so many of a run's parts failed that someone should look. Among hundreds of employers and postings a few
 * fail on most nights and are tried again on the next, so those are only reported.
 */
export const tooManyFailed = (failed: number, total: number) => failed > Math.max(5, total * 0.1);

/** Shows a line on the run's page on GitHub, without marking the run as failed. Elsewhere it is printed. */
export function warn(message: string) {
  console.log(process.env.GITHUB_ACTIONS ? `::warning::${message.replaceAll('%', '%25').replaceAll('\n', '%0A')}` : message);
}

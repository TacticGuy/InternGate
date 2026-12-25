# InternGate

Engineering internships and entry-level jobs in India, filterable by graduation year and eligibility.
[PLAN.md](PLAN.md) has the product plan, architecture and build stages.

## Run it

Needs Node 24 or newer.

```
npm install
npm run survey
npm run dev
```

The survey fills the site with live listings. It takes about 30 minutes, and the site works without it but shows no roles.
No accounts or keys are needed for that.

Role pages also show a summary, skills, pay and eligibility once an AI model has read the posting.
The fast free way is Google's free models: get a key at [Google AI Studio](https://aistudio.google.com/apikey)
and put it in `.env` as `GEMINI_API_KEY`. Google may use the text sent to it, which here is only published postings.
As a backup for when Google cannot answer, add a free key from [Groq](https://console.groq.com/keys) as `GROQ_API_KEY`;
it manages roughly 150 postings a day. Without either key, a model on your own computer does it: install [Ollama](https://ollama.com) and run
`ollama pull qwen3:8b` (5 GB) once. Either way, try a few first with `npm run enrich -- --limit 5`.

| Command | What it does |
|---|---|
| `npm run dev` | Site with live reload |
| `npm run verify` | Type checks, tests and production build. CI runs this too. |
| `npm run preview` | Serves the production build |
| `npm run survey` | Reads every employer's live job board, reports how many roles qualify and gives them to the local site. Pauses 1 to 5 seconds between requests, so allow about 30 minutes. Pages on employers' own careers sites are kept for two weeks, so later runs open only new ones. |
| `npm run survey -- --cached` | Reports again on the last download, after a filter change |
| `npm run survey -- --ats lever` | Downloads one hiring system again and keeps the last download of the others |
| `npm run enrich` | Has the AI model read each listed posting that is new or changed, and adds the results to the local site. Saves after each posting, so it can be stopped and run again. Skips a posting that failed on six runs until it changes. |
| `npm run enrich -- --with local` | Uses the model on this computer even when `GEMINI_API_KEY` is set |
| `npm run enrich -- --with claude` | Uses Claude instead. Costs money and needs `ANTHROPIC_API_KEY` in `.env`. |
| `npm run enrich -- --dry-run` | Counts what would be read |
| `npm run enrich -- --minutes 210` | Starts no new reading after 210 minutes. The rest wait for the next run. |
| `npm run check-site` | Refuses to approve a site that lost over 30% of its roles since the last approved one |

## Publishing

The site runs on Cloudflare Workers. To publish by hand, run `npx cf deploy` in `apps/web` after `npx cf auth login`.
It is open to search engines. `/sitemap.xml` lists its pages, and `https://interngate.in` is the main address.

## Job updates

[`.github/workflows/nightly.yml`](.github/workflows/nightly.yml) runs four times a day on GitHub's computers, at about 12:53 and
6:53, am and pm, India time. GitHub often starts scheduled runs late, sometimes by hours.

1. Collects the jobs. A board that fails keeps its last good copy for 3 days, then its roles are taken down.
2. Has the AI read new postings for up to 60 minutes, internships first. Google's free models do this when the
   `GEMINI_API_KEY` secret is set, about 1,000 postings a day. Without it, a model runs on GitHub's computer, which has no graphics card and manages
   about 5 postings in an hour. Any left over wait for the next run.
3. Checks the result (`npm run check-site`), saves the data for the next run, and publishes to Cloudflare.

A few employers or postings fail on most days; the run's page lists them as warnings and the next run tries again.
When more than a tenth fail, or a step breaks, the run fails and GitHub emails the repository owner. A failed check
publishes nothing.

Setup, once:

- **Secrets** (Settings > Secrets and variables > Actions > Secrets): `CLOUDFLARE_API_TOKEN`, a token made from
  Cloudflare's "Edit Cloudflare Workers" template, and `CLOUDFLARE_ACCOUNT_ID`. Also
  `JOB_FEED_URL`, the address of the job file that lists Juspay and the Workday employers; without it, their roles are taken
  down after 3 days.
- **Secret for summaries**: `GEMINI_API_KEY`, a free key from [Google AI Studio](https://aistudio.google.com/apikey).
  Optional backup: `GROQ_API_KEY`, a free key from [Groq](https://console.groq.com/keys).
- **Variable** (same page, Variables), optional: `CRAWLER_USER_AGENT`, how the crawler names itself, with a contact
  address. Without it, the crawler points to this repository.
- **Readings copy**: every run adds the readings in `details.json`, attached to a release named `readings`, to its own.
  GitHub keeps its own copy between runs, but deletes it after 7 days without one; the release then fills the gap.

To read many postings without Google, use a computer with a graphics card: run `npm run survey`, then `npm run enrich`. Then open
the `readings` release on GitHub, choose Edit, remove the old `details.json`, attach the new one from
`apps/pipeline/out/`, and choose Update release. The next run uses it.

GitHub pauses scheduled runs in a public repository after 60 days without a commit. Re-enable it from the Actions tab.
Run it by hand from Actions > Update jobs > Run workflow.

## Layout

| Path | Contents |
|---|---|
| `apps/web` | Astro site on Cloudflare Workers |
| `apps/pipeline` | Job board connectors, employer list, the filter that decides what is listed, and the AI step that reads postings |
| `packages/core` | Job schema and URL rules shared by every app |
| `supabase/migrations` | Database schema |
| `supabase/schema.test.ts` | Runs the migrations in an in-process Postgres and checks their rules |

The survey writes its results to `apps/pipeline/out` and the site's listings to `apps/web/src/data/jobs.json` (neither is committed). It does not write to the database yet.
Set `CRAWLER_USER_AGENT` to the site name and a contact address before running it on a schedule.

## Rules the code enforces

- Pay, experience, degree, graduation year, CGPA and deadline are kept only with a quote found in the posting. Otherwise they are null and shown as "Not stated". A skill is kept only if the posting names it.
- A role page says so when its posting has not been read yet. It never shows "Not stated" for pay or eligibility.
- A role whose stated deadline has passed is not listed.
- A posting is read again only when its text, the prompt or the model changes.
- A job's URL never changes once it is stored.
- Apply links must be `http` or `https`.
- A full-time role that requires 3 or more years of experience is never listed. Years marked "preferred" do not count.
- A posting more than a year old is never listed.
- On an employer's own careers site, robots.txt is checked for every page, and the first refusal ends the run for that site.
- Workable's feed is downloaded at most once an hour.
- A board that cannot be read is an error, never an empty board, so an outage cannot close jobs.
- When a hiring system answers "too many requests" without a short waiting time, the crawler sends it nothing more in that run.
- Every table has row-level security, and browser keys can read nothing by default.
- A role without a summary asks search engines not to list its page.
- Pages carry no `JobPosting` data, because Google requires the full job description in it.

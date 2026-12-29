<div align="center">

<h1>
  <a href="https://interngate.in">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
      <img src="docs/logo-light.svg" alt="InternGate" width="320">
    </picture>
  </a>
</h1>

**Engineering internships and entry-level jobs in India, all in one place.**

[![CI](https://github.com/TacticGuy/InternGate/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/TacticGuy/InternGate/actions/workflows/ci.yml)
[![Update jobs](https://github.com/TacticGuy/InternGate/actions/workflows/nightly.yml/badge.svg?branch=main)](https://github.com/TacticGuy/InternGate/actions/workflows/nightly.yml)

[Website](https://interngate.in) · [Companies](https://interngate.in/companies/) · [Running guide](docs/operations.md) · [Contact](mailto:supportinterngate@gmail.com)

<img src="docs/home.png" alt="The InternGate home page, with search, filters, a list of open roles and one role's details" width="900">

</div>

## About

InternGate gathers engineering roles for students and recent graduates, so they don't have to check hundreds of careers
pages. It lists over 3,000 roles from more than 750 employers, and every role links to the employer's site or its
LinkedIn posting.

- **Made for early careers.** Internships, and full-time roles that ask for less than three years of experience.
- **Easy to narrow down.** Search, browse by role or company, and filter by city, experience, work mode and field.
- **Track your applications.** Save roles and note how far each application has got. It all stays in your browser.
- **Kept fresh.** Listings are collected again every two hours, and closed roles drop off.
- **Summaries with evidence.** AI sums up each posting. Pay, eligibility and deadlines appear only with a matching quote
  from the posting.
- **Free and private.** No account, no advertising and no cookies.

## How it works

```mermaid
flowchart LR
    A["Employers' job boards"] --> B[Collect]
    B --> C[Filter]
    C --> D[Summarise with AI]
    D --> E[Check]
    E --> F[interngate.in]
```

A GitHub Actions workflow runs every step, started every two hours by a small Cloudflare timer. The final check stops a faulty update from being published.

## Built with

| Part | Technology |
|---|---|
| Website | [Astro](https://astro.build), TypeScript and plain CSS |
| Hosting | [Cloudflare Workers](https://workers.cloudflare.com) |
| Job collection | Node.js, with [Zod](https://zod.dev) to check the data |
| Summaries | Gemma or Groq models, or a local model through [Ollama](https://ollama.com) |
| Tests | [Vitest](https://vitest.dev) |

## Getting started

You need [Node.js](https://nodejs.org) 24 or newer.

```bash
npm install
npm run survey   # collects live jobs, about 30 minutes
npm run dev      # starts the site with live reload
```

No accounts or keys are needed. The site also runs without the survey, but shows no roles.

Before sending a change, run `npm run verify`, which runs the type checks, tests and production build. The
[running guide](docs/operations.md) covers every command, AI summaries, publishing and scheduled updates.

## Project structure

| Path | Contents |
|---|---|
| [`apps/web`](apps/web) | The website |
| [`apps/pipeline`](apps/pipeline) | Collects, filters and summarises jobs |
| [`apps/timer`](apps/timer) | Starts the job update every two hours |
| [`packages/core`](packages/core) | Job format and URL rules shared by both |
| [`supabase`](supabase) | Database schema and its tests, not used by the site yet |
| [`docs`](docs) | Running guide |

## Contact

Found a wrong listing, or want a role removed? Write to
[supportinterngate@gmail.com](mailto:supportinterngate@gmail.com).

InternGate is not the employer for any role it lists. Always read the employer's posting before you apply.

Third-party code is credited in [THIRD_PARTY_NOTICES.md](apps/web/THIRD_PARTY_NOTICES.md).

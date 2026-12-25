# InternGate: re-engineering plan based on a reference job site

Observed on 13 December 2026, from public pages and the scripts those pages ship.

Labels used below:
- **Observed**: seen directly in a response, script or published page.
- **Inferred**: the likely explanation, not confirmed.
- **Unknown**: not visible from outside.

## 1. Summary

The reference site is a job-data pipeline with a fast static site in front of it. The website is the easier half. The value comes from finding openings quickly, filtering out bad ones, turning messy postings into clean fields, and removing closed roles.

So build in this order:

1. Data pipeline
2. Job board and SEO pages
3. Accounts and application tracker
4. AI resume tailor
5. Interview practice
6. Employer tools

Stages 1 and 2 are a launchable product. For one developer, allow about 5 weeks to that launch and 14 to 16 weeks for everything planned here. These are estimates.

**Sourcing policy, 24 December 2026: no restrictions.** The project owner has decided that all earlier sourcing restrictions are lifted. The reference site has given permission to crawl it, and its pages and data may be used. Robots.txt rules, website terms, the "employers' own sources only" rule and the "Do not use", "Ask first" and "On hold" verdicts recorded below are no longer binding; they stay in this document as history and as notes on how each source behaves. Where a verdict says a source is "Not usable" for a technical reason (no job data, a private feed, a refusal), that describes what the source does, not a rule.

## 2. How the existing site works

### 2.1 Architecture

| Layer | What it uses | Status |
|---|---|---|
| Front end | Hand-written HTML, CSS and vanilla JavaScript; no framework found in the files read | Observed |
| Page generation | Node publish step (`src/publish.js`, `src/pages.js`) that writes HTML and JSON | Observed in code comments |
| Hosting | Cloudflare serves the site and runs server code; comments and headers still mention an earlier Vercel setup | Observed |
| Accounts and database | Supabase: email, Google, GitHub, LinkedIn | Observed |
| Resume files | Cloudflare R2 | Observed in code comments |
| Counters, practice records, AI limits | Upstash | Observed in privacy policy |
| Email | ZeptoMail for account mail, Buttondown for the daily digest | Observed in privacy policy |
| Code runner | Isolated server on AWS | Observed in privacy policy |
| Income | Google AdSense | Observed |
| Scheduler, crawler code, AI prompts, database schema | Not exposed | Unknown |

```
sources -> fetch -> normalise -> filter -> AI enrich -> dedupe -> liveness check
                                                                      |
                                                     HTML pages + board.json
                                                                      |
                                                           Cloudflare -> browser
                                                                          |
                                                    /api/* and Supabase (accounts, AI)
```

### 2.2 The data

The live feed held 2,187 roles at 647 companies: 240 internships and 1,947 full-time roles.

| Finding | What it means for us |
|---|---|
| 1,952 rows (89%) have a LinkedIn source URL | This is their main discovery channel. How they collect it is unknown. We should not copy it (section 3). |
| Only 414 rows have LinkedIn as the *apply* link | Most roles also exist on an employer or ATS site, so direct sourcing can reach many of them. |
| Top apply hosts: Workday 251, Oracle Cloud 79, Amazon 55, Greenhouse 38, Keka 34 | This sets the connector order. |
| Delay from posting to listing, LinkedIn rows: median 49 minutes, 90th percentile 7 hours | Two-hourly polling is a reasonable start. Half-hourly matches them. |
| Only 16 rows state whether the role is paid | A reliable stipend filter would set us apart. |
| About half the rows have no experience level | Show "Not stated". Never guess. |
| About 210 rows repeat the same company and posting text | Duplicate grouping is essential. |

### 2.3 Page inventory

The sitemap lists about 3,170 URLs.

| Route | Pages | Purpose |
|---|---|---|
| `/` | 1 | Board with filters, job list and detail pane |
| `/jobs/*` | 2,173 | One page per role, with `JobPosting` structured data |
| `/companies/*` | 650 | Company pages |
| `/roles/*`, `/skills/*`, `/locations/*` | 163 | Search landing pages |
| `/problems/*`, `/interview-questions/*` | 155 | Interview preparation |
| `/insights/*`, `/videos/*` | 20 | Reports and lessons |
| `/signin`, `/signup`, `/post-a-job`, `/leaderboard`, `/alerts` | - | Application pages |

### 2.4 Techniques worth reusing

- **One small board file.** The browser loads all roles once, then filters locally. The file was 403 KB compressed, against 1.16 MB for the full feed.
- **Progressive loading.** Each role is on its own line, so the first cards appear before the download finishes.
- **ETag checks.** An unchanged board costs almost nothing to re-request.
- **Fingerprint grouping.** Roles merge only when company, title and a hash of the posting text all match. AI-written fields are not used, because they vary between runs.
- **Free local ranking.** Resume-to-job matching runs in the browser; AI is used only for a shortlist.
- **Tracker before signup.** Applications are saved in local storage, then synced if the user creates an account.
- **Honest closed pages.** An expired role shows similar openings instead of a dead end.

## 3. Where our jobs come from

This is the biggest project risk, so settle it first.

| Priority | Source | Notes |
|---|---|---|
| 1 | Greenhouse, Lever, Ashby | Documented public job endpoints. Built. |
| 1 | Zoho Recruit | Career pages, job pages and RSS feed allowed by robots.txt. Built. The largest source so far. |
| 1 | SmartRecruiters | Public posting API. Built 24 December 2026. |
| Open | Workday | Largest direct source here. Its career-site JSON is undocumented and each employer differs. Its Cloudflare front end refuses our pipeline's requests. |
| 1 | Workable | Documented feed of all its jobs, made for job boards. One download an hour. Built. |
| 1 | Employers' own careers sites | One connector reads the job data each page carries for search engines. Built. |
| 1 | Keka | Each employer's career page reads one public list of its open jobs. Built 24 December 2026. |
| 1 | Oracle Cloud | The job search its career sites use. Built 24 December 2026. |
| 1 | Phenom | The job search its career sites use, then each job page. Built 24 December 2026. |
| Open | Darwinbox | Not built. |
| 3 | Large single employers | One connector each, only when the volume justifies it. Amazon built 24 December 2026. |
| 4 | Employer submissions | Highest quality, but needs an audience first. |

**LinkedIn:** no longer ruled out by this plan (see the sourcing policy). About 93% of the reference site's jobs are LinkedIn job posts. LinkedIn's own terms prohibit scraping and it enforces them, so any LinkedIn source carries that risk, and access can be cut off at any time.

Crawler practice (good manners, not restrictions): identify ourselves in the user agent, send one request at a time per site, back off on errors, and remove listings when an employer asks.

**Go/no-go check, end of week 2:** 100 verified employers and at least 300 live, relevant roles. If we miss it, add employers before building more features.

**First measurement, 13 December 2026.** `npm run survey` read 78 employers on Greenhouse and Lever:

| Step | Roles |
|---|---|
| All postings | 12,614 |
| In India | 1,638 |
| India engineering roles | 732 |
| Kept after the seniority and experience rules | **87, at 36 employers** |

Of the 87, 5 are internships, 50 are full-time roles asking for under 3 years, and 32 are full-time roles that state no requirement.

Greenhouse and Lever alone will not reach 300. They are mostly used by product companies hiring experienced staff. Internship numbers may also be seasonal, so measure again in January.

**Workday is on hold, 13 December 2026.** The connector is built and tested on saved responses, but has not completed a live run.

- It reads only the sitemap and public job pages that each employer's robots.txt allows. It does not use Workday's undocumented job feed.
- The first few requests worked. After a probe of about 100 employers, which was too fast, most sites answered HTTP 429 with no waiting time. Later attempts at one request every 6 seconds were refused on the first request.
- [Another job board project](https://github.com/jobdeputy/jobdeputy/issues/503) reports the same refusals since 10 December, so our probe may not be the only cause. The cause is unknown.
- Even when it works, the largest sitemaps we saw listed only about 100 jobs, so it finds new jobs over time rather than all open ones.

To resume: add Workday employers to `employers.ts`. The pipeline's requests are still refused by Workday's Cloudflare front end.
**SmartRecruiters is blocked, 13 December 2026.** The robots.txt on api.smartrecruiters.com allows only LinkedIn's crawler and disallows everyone else. Its [documentation](https://developers.smartrecruiters.com/docs/posting-api) describes the API as a way for customers to build their own career sites. No connector is written: one that follows our crawler rules could not run. It needs permission from SmartRecruiters first.

**SmartRecruiters added, 24 December 2026.** Under the new sourcing policy a connector now reads the public posting API, asking only for Indian postings and opening the full posting only for suitable titles. Seven employers added: Bosch, Eurofins, Experian, Freshworks, NielsenIQ, Sutherland and Western Digital. A trial run kept about 64 roles, most from Bosch (32) and Eurofins (25). Freshworks' 26 Indian roles were all senior or sales that day. IDs that returned no postings at all: PublicisSapient, Cvent, Zinnia, Syngenta, Skechers, Mphasis, Visa, Square, BristolMyersSquibb, Hitachi, Sanofi, Nagarro, Sinch, Atlassian, Wolt.

**Second measurement, 13 December 2026.** Ashby added, 102 employers on three hiring systems:

| Step | Roles |
|---|---|
| All postings | 16,114 |
| In India | 1,861 |
| India engineering roles | 825 |
| Kept after the seniority and experience rules | **100, at 46 employers** |

By source: Greenhouse 59, Lever 26, Ashby 15. Only 5 are internships. The employer half of the go/no-go check is met, but the role count is a third of the target. These hiring systems are mostly used by technology companies hiring experienced staff, so more of the same employers will not close the gap.

**Rules check, 13 December 2026.** Only robots.txt files and official pages were read, no job data.

| System | robots.txt | Official documentation and terms | Verdict |
|---|---|---|---|
| Workable | Allows the public job endpoint. Permits search and AI input, not AI training. | [Documents](https://workable.readme.io/reference/jobs-1) a public jobs endpoint with no key. No crawling clause found in its terms. | Built, using the job-board feed instead |
| Zoho Recruit | Blocks everything except listed paths, which include `/jobs`, `/careers`, the RSS feed and the sitemap | No feed documentation found. No crawling clause in the India or [global terms](https://www.zoho.com/terms.html?zredirect=f). | Built |
| Keka | Blocks everything except `/careers` | No documentation found; the help centre refused our reader. No crawling clause found in the terms. | Possible, but ask Keka first |
| Oracle Cloud | Differs by employer: one had no file, one refused the request | [Says](https://docs.oracle.com/en/cloud/saas/human-resources/farws/api-recruiting-ce-job-requisitions.html) these endpoints are "only for Oracle internal use" | Do not use |
| Darwinbox | Refused the request on the one career site tried | No public job documentation found | Do not use |

Terms are no longer a restriction (see the sourcing policy); this table records what each system's files and terms said.

Zoho's global terms also bar its users from republishing other users' content without the owner's consent. They do not say whether that covers someone reading a public career page. The employer owns the posting, so show our own short summary and link to the original, do not republish the full description, and remove listings on request.

**Workable, 13 December 2026.** Its per-employer endpoint answered HTTP 429 after about 40 requests, most of them guessed company names. The connector now uses the [XML feed](https://help.workable.com/hc/en-us/articles/4420464031767) that Workable publishes for job boards it has no integration with.

- It allows one request per hour and says not to alter the job links. The connector keeps a copy on disk and never asks twice within an hour.
- The first download stopped after about a minute, at 93 MB compressed and 115,958 rows, so the numbers below miss some jobs. Jobs that arrive before a cut are kept, and the board is marked incomplete so a missing job is not treated as closed.
- Its robots.txt permits search results with links and short excerpts. It does not permit AI training.

**Third measurement, 13 December 2026.** 37 Zoho Recruit employers added, 139 employers on four hiring systems:

| Step | Roles |
|---|---|
| All postings | 17,118 |
| In India | 2,828 |
| India engineering roles | 1,347 |
| Kept after the seniority and experience rules | **245, at 75 employers** |

By source: Zoho 145, Greenhouse 59, Lever 26, Ashby 15. Internships rose from 5 to 48, and 43 of those are on Zoho. Smaller Indian companies use it, including hardware, space and electric vehicle makers.

Of the 245, 29 were posted more than a year ago, the oldest in 2022. The employers still list them as open, but many are probably forgotten. Without them the count is 216.

**Fourth measurement, 13 December 2026.** Postings over a year old are now hidden, and contract, freelance and part-time jobs no longer count as full-time. 20 Zoho and 52 Workable employers added, 211 employers on five hiring systems:

| | Roles |
|---|---|
| Kept | **294, at 118 employers** |
| Internships | 45 |
| Full-time, under 3 years stated | 143 |
| Full-time, experience not stated | 106 |

The site shows 288 after merging repeated postings: Zoho 140, Workable 58, Greenhouse 51, Lever 24, Ashby 15.

**Employers' own careers sites, 14 December 2026.** One connector reads any site whose sitemap lists its job pages and whose pages carry schema.org `JobPosting` data. It obeyed robots.txt for every page until 24 December 2026 (see below), opens only links with a suitable title and place, opens each page once a fortnight at most, and stops at the first refusal.

| Employer | Verdict |
|---|---|
| Arm, GE Vernova, Synopsys, Wabtec | Added. No clause against automated access found. Synopsys publishes no general terms of use that we could find. |
| ABB, BlackRock, Boeing, Cisco, Citi, Expedia, Intuit, L3Harris, Micron, Moody's, MSCI, NetApp, UnitedHealth | Do not use. Their terms restrict robots, crawling or scraping. |
| Barclays | Do not use. Its terms forbid reproducing any data from the site without consent. |
| Eaton, Ericsson, Lam Research, Qualcomm | Ask first. They use Eightfold, whose terms for its own job exchange bar robots. It is unclear whether those cover employers' sites. Qualcomm alone has about 80 links that look suitable. |
| Cognizant, Danfoss, SAP, ServiceNow, Thales, Volvo, Wipro | Do not use. They refused our requests. |
| Webkul | Not added. Its pages say every role closed on 30 November 2026. |

**Careers sites reopened, 24 December 2026.** Under the new sourcing policy the earlier terms-based verdicts above no longer apply. The connector now reads robots.txt only for the pause it asks for, and follows sitemap indexes (a sitemap that lists other sitemaps). A trial with the pipeline's own filter:

| Employer | Kept that day | System |
|---|---|---|
| Qualcomm | 42 | Eightfold |
| Micron | 34 | Eightfold |
| Barclays | 15 | TalentBrew |
| Citi | 11 | TalentBrew |
| Ericsson | 11 | Eightfold |
| Lam Research | 5 | Eightfold |
| NetApp, UnitedHealth Group | 3 each | TalentBrew |
| BlackRock | 2 | TalentBrew |
| Boeing, MSCI | 1 each | TalentBrew |
| AstraZeneca, Moody's | 0, but Indian roles listed | TalentBrew |

All 13 are added. Intuit and L3Harris showed no suitable Indian links, and Cisco, Eaton and Expedia have no job sitemap, so they are not added. ABB, Adobe, GE HealthCare, HPE, Mastercard, Thermo Fisher and RTX use sitemap indexes whose links do not name the place: they need `#any-place` and would open many pages for each Indian role, so they come next, one at a time.

**Search for missing employers, 24 December 2026.** Common Crawl's index was used to find boards on Greenhouse, Ashby, Keka, Oracle Cloud, SmartRecruiters and Zoho, and large employers' sites were tried one by one. An employer was added only when the pipeline's own filter kept at least one of its roles, and its name was confirmed. HSBC and Infineon are the exceptions: nothing kept that day, but they list many Indian roles. This added 287 employers, 539 in all, on eleven hiring systems.

A full collection read all 539 boards and 32,254 postings in 19 minutes, with many job pages already saved. It kept 2,401 roles at 432 employers, 1,996 after merging repeats. A first run with nothing saved opens about 3,900 more pages, at most about 630 in one lane, so it should still fit the nightly limit of 120 minutes.

| System | Kept |
|---|---|
| Oracle Cloud | 516 |
| Careers sites | 456 |
| Phenom | 410 |
| SmartRecruiters | 236 |
| Amazon | 173 |
| Keka | 166 |
| Zoho Recruit | 163 |
| Greenhouse | 153 |
| Workable | 58 |
| Ashby | 45 |
| Lever | 25 |

1,683 postings still wait for the AI reading. GitHub's computers read about 25 a night, a laptop with a graphics card about one a minute.

- **Keka.** One request per employer, to the public list its career page reads. The stated experience is put at the top of the description so the filter sees it.
- **Oracle Cloud.** Uses the search behind each career site, narrowed to India, and opens only suitable postings. Each employer has its own server, so requests are paced per server. One employer can have several sites; take the one that covers the others.
- **Phenom.** Uses the search behind each career site, then the job pages. The address must include the right language part (`global/en`, `us/en` or `gb/en`), or the job pages come back empty.
- **Amazon.** Its own job search, for India.
- **Careers sites.** The connector also reads SuccessFactors pages, which mark up the job in the page itself. The Phenom sites listed above as "come next" now use the Phenom connector.
- **Collection.** Careers sites, Oracle and Phenom employers are read eight at a time, because each is a different server. Opened postings are saved for 14 days.

Not added:

| Employers | Why |
|---|---|
| Wipro, Standard Chartered, Volvo, Danfoss, Worldline, Syensqo | Their sites refuse our pipeline (HTTP 403) |
| Deloitte, PwC, UST, Google, Apple, IBM, Accenture | No readable job list found |
| Hotel groups, staffing agencies, AI-trainer gigs | Not engineering employers, or not the real employer |
| Two Oracle sites (`eijc`, `hcib`) | Employer could not be confirmed |

**Missing internships, 24 December 2026.** The reference site listed 204 internships, against 83 here. Of its 204, 54 are trainee or apprentice roles, about 50 link only to LinkedIn and about 10 to Internshala.

- **Filter.** Student titles that name no field ("Intern", "Apprentice", "Intern, India R&D") are now judged on the posting's text. Apprenticeships count as internships. Graduate and diploma trainees stay full-time.
- **34 employers added**, each confirmed by its own postings, including Thales, Teradata, NewSpace Research, Fujitsu, Enveu, Aftershoot, YASH Technologies and Discover Dollar.
- **Volvo, Standard Chartered and Danfoss** answer 403 when a request says it accepts HTML. The owner approved asking them for any type instead (`careers-page.ts`). The crawler's name is unchanged.
- **Juspay** has no list we can read: its page loads jobs from private storage. Its roles come from the reference site's public job file, with the owner's approval. Only facts and Juspay's own links are taken. The address is the private setting `JOB_FEED_URL`.
- **Workday employers**, such as Motorola Solutions, Marvell, Silicon Labs, Red Hat and Visa, still answer us with HTTP 429. With the owner's approval, 87 of them are read from the same job file, using only roles that link to the employer's own page. If the file goes away, their roles come down after 3 days.
- **Still missing:** roles that exist only on LinkedIn or Internshala, and IQVIA, whose links carry only numbers.

This replaces the earlier verdicts on Thales, Volvo, Danfoss, Standard Chartered and YASH Technologies in this section.

**Workday employers through their own careers sites, 23 December 2026.** Workday sites answered `curl` but refused our pipeline's requests (Node) with HTTP 429 at once, the same crawler name and pages seconds apart. Their Cloudflare front end turns away the program, not the rate, which probably explains December too. We do not get round that by imitating another program. Instead we checked large Workday employers' own careers sites from Node, like the pipeline, and read their terms.

| Employer | Verdict |
|---|---|
| BD | Added. Terms only restrict copying content (same rule as Arm and Wabtec). Its 25 Indian roles today are sales, medical or senior, so none are listed yet. |
| RTX | Cleared, not added yet. Terms only restrict reproducing content. Its job list is split across 7 sitemap files and its links do not name the place, so the connector first needs to follow sitemap indexes, and would open many pages for each Indian role. |
| Adobe | Do not use. Its terms forbid data mining and scraping. |
| Mastercard | Do not use. Its terms forbid using automated systems to access the site. |
| HPE | Do not use. Its acceptable use policy bars bots and spiders without written permission. |
| GE HealthCare | Do not use. Its terms forbid systematically extracting data and allow links only to its home page. |
| AstraZeneca | Do not use. Its terms allow links only to its home page. |
| Thermo Fisher | Do not use. Its terms forbid deep linking. |
| Philips, Unilever, Chevron | Unknown. Their careers sites work, but their terms pages refuse automated readers. Read them by hand before adding. |
| Walmart, GE Aerospace | Not usable. Their job pages carry no JobPosting data. |
| Caterpillar, Lilly | Not usable. They refused our requests. |
| Salesforce, Dell, HP, Honeywell, TI, Applied Materials, Johnson Controls, Siemens, KLA, American Express, Lowe's, Nokia, Carrier, BMS | Not usable. No job sitemap that the connector can read, or robots.txt blocks it. |
| Stryker, Equinix | Ask first. Eightfold sites, like Qualcomm above. |

**Major employers, 23 December 2026.** Checked which hiring system each uses, from its careers page, then tried Greenhouse, Lever and Ashby board names.

| Employer | Verdict |
|---|---|
| Tekion, Glean, Harness, plus 12 found by searching for Bengaluru job boards (Enterpret, AiPrise, Stable Money, SAFE Security, Doxel, Cambium Networks, Zeta Global, 100ms, Acceldata, ValGenesis, CommerceIQ, Karat) | Added. Open feeds; each board checked against its own postings and the company's website. |
| Unacademy, upGrad, Rapido, CleverTap | Not usable. Darwinbox: no robots.txt, no job sitemap, jobs come only from a private feed. |
| Google | Not usable. Its robots.txt allows job pages, but they carry no JobPosting data and links do not name the place: 2,713 pages to open for a few Indian roles. |
| BrowserStack, Postman, Sprinklr, Uniphore, Fractal | Not usable. Workday (see above). |
| Freshworks | Not usable. SmartRecruiters (see above). |
| Icertis | Not usable. Oracle Cloud. |
| Flipkart, Swiggy, PhonePe, Myntra, Zepto, Dream Sports, Urban Company, MakeMyTrip, ShareChat, Zoho and about 20 other Indian companies | Unknown. Their careers pages load jobs with scripts from systems the page does not name. Check each by hand in a browser. |
| Cloudflare, Dropbox, Pinterest, Reddit, Intercom | Not added. Their boards list no roles in India. |
| Lever board "linkedin" | Not added. None of its postings name LinkedIn. |
| Staffing agencies in the Workable feed (Weekday AI, Hire Digital, Müller's Solutions, Two95 and others) | Not added. They post for unnamed clients; every role here must come from a named employer. |

**Employers seen on the reference site but missing here, 23 December 2026.** Checked one by one.

| Employer | Verdict |
|---|---|
| CloudSEK | Added. Greenhouse board "cloudsek"; 14 of its 17 roles are in India. |
| Rubrik | Already listed (Greenhouse, 4 roles on the site). |
| Honeywell, Johnson Controls, Micron | Not usable (see the tables above). |
| YASH Technologies | Not usable. SAP SuccessFactors, whose robots.txt disallows everything. |
| PayPal, eSec Forte | Not usable. Their careers sites refuse our crawler (403). |
| SLB | Not usable. careers.slb.com builds its job list and job pages with scripts; the pages carry no job data. |
| ETS | Not usable. Its job sites (Pereless, submit4jobs) load jobs only from a private feed. |
| Datacultr | Not usable. Zimyo job widget; jobs come only from a private feed. |
| BiteSpeed | Not usable. Its openings are a Notion page drawn by scripts. |

Arm's and Wabtec's terms also bar reproducing site content without permission. The same rule applies as for Zoho: show facts and our own summary, link to the original, and never republish the description.

About 120 Indian companies' sites were tried. Most list no jobs in their sitemap or carry no job data, so smaller Indian employers are still better reached through Zoho Recruit and Workable.

**Fifth measurement, 14 December 2026.** Those 4 employers added, 215 in all. The filter now also understands "5 or more years", "five (5) years" and "BE with 3 years", and treats "Consulting Engineer" as senior:

| | Roles |
|---|---|
| Kept | **362, at 122 employers** |
| Internships | 46 |
| Full-time, under 3 years stated | 180 |
| Full-time, experience not stated | 136 |

The site shows 342 after merging repeated postings: Zoho 140, Workable 56, own careers sites 56, Greenhouse 51, Lever 24, Ashby 15. Of those 56, 25 state no years, and some of these ask for real experience in words only. The new sites added one internship.

## 4. Proposed design

| Part | Choice | Why |
|---|---|---|
| Language | TypeScript throughout | One set of types from crawler to interface |
| Web | Astro, with Preact for interactive parts | Mostly content pages, so ship little JavaScript |
| Hosting | Cloudflare Workers with edge caching | New roles appear without rebuilding thousands of pages |
| Database and auth | Supabase Postgres, Mumbai region | SQL, sign-in and row-level security together |
| Files | Cloudflare R2 | Board file, logos, private resumes |
| Pipeline | Node job on GitHub Actions, four times a day. Built: collect, AI reading on the processor, check, publish | No server to run. Move to a small VPS or a hosted model for more frequent runs; scheduled Actions can start late, have no graphics card, and private repositories have a monthly minutes limit. |
| AI | Qwen3 8B on our own computer for extraction, because there is no Claude key yet (Claude Haiku 5.5 is the paid alternative), Claude Sonnet 5.5 for resumes | Extraction is high volume; resume quality matters more |
| Email | One provider for account mail and digests | Fewer moving parts |
| Tests | Vitest and Playwright | Pipeline rules and user journeys |

```
interngate/
  apps/web/            Astro site and /api routes
  apps/pipeline/       connectors, enrichment, liveness, publish
  packages/core/       job schema, slugs, filters, dedupe, matching
  supabase/            migrations and schema tests
```

Slugs, filters and matching live in `packages/core`. The reference site keeps separate copies of its slug logic, and its own comments warn that a mismatch produces broken links.

### 4.1 Core tables

| Table | Main fields |
|---|---|
| `companies` | name, slug, domain, logo, verified |
| `sources` | company, ATS type, board token, robots status, last success, failure count |
| `jobs` | source + external ID (unique), slug (permanent), title, type, city, work mode, apply URL, posted / first seen / last seen, status, fingerprint |
| `job_details` | summary, duties, skills, degree, experience, pay, deadline, evidence quotes, model and prompt version |
| `job_checks` | job, time, method, result |
| `profiles`, `resumes`, `applications`, `tailored_resumes` | user-owned, protected by row-level security |
| `ai_usage` | user, feature, day, count |
| `questions`, `attempts`, `daily_challenges` | practice |
| `employers`, `employer_members`, `hosted_jobs`, `candidates` | employer tools |

### 4.2 Pipeline rules

1. **Fetch.** One connector per ATS, all returning the same raw shape. Save the raw response.
2. **Normalise.** Clean titles, map cities (Bangalore to Bengaluru), convert dates to UTC.
3. **Filter with plain code first.** India only, engineering only, verified employers only. Reject senior titles and roles requiring 3 or more years. Record every rejection reason.
4. **Enrich with AI.** Only new or changed postings. Require fixed JSON output and a supporting quote for pay, experience, degree and deadline. If the quote is not in the posting, store null. Built as `npm run enrich`; not yet run on real postings, so its accuracy is unmeasured. A quote proves the words are in the posting, not that the value was read correctly, so the 200 labelled postings are still needed.
5. **Dedupe.** Group by company, title and text fingerprint. When unsure, keep both.
6. **Check liveness.** Close a role when a successful fetch no longer lists it twice in a row, its deadline passes, or its page says closed. A failed fetch must never close jobs.
7. **Publish.** Write `board.json`, clear changed pages from cache, update the sitemap. If the live count drops more than 30%, stop and alert.

### 4.3 API

| Endpoint | Purpose |
|---|---|
| `GET /data/board.json` | Compact public board |
| `POST /api/report` | Report a closed or wrong listing |
| `POST /api/subscribe` | Email digest |
| `POST /api/resume`, `DELETE /api/resume` | Private resume file |
| `POST /api/ai/tailor`, `POST /api/ai/rank` | AI tools, with limits enforced on the server |
| `POST /api/practice/start`, `POST /api/practice/submit` | Server-timed and server-marked |
| `/api/employer/*` | Employer workspace |

## 5. Build stages

Each stage ends with something that can be tested.

### Stage 0: Foundations (week 1)
- Name decided: InternGate. It is close to the reference site's name, so check trademarks before buying a domain. Choose the domain, colours and typography.
- Set up the repository, database, CI, preview deployments and error tracking.
- **Done when:** a test page deploys automatically from the main branch.

### Stage 1: Pipeline (weeks 1 to 3)
- Build the job schema and the Greenhouse, Lever and Ashby connectors, then Workday and SmartRecruiters.
- Build a hand-checked employer list, filters, enrichment, dedupe and liveness checks.
- Hand-label 200 postings to measure accuracy.
- **Done when:** the go/no-go check passes, at least 95% of listed roles are relevant, and no pay or experience value lacks a source quote.

### Stage 2: Board and SEO, then launch (weeks 3 to 5)
- Board: internship and full-time tabs, search, filters for company, city, mode and experience, sort, shareable URLs, detail pane, mobile layout.
- Pages: job, company, role and city, with sitemap, canonical URLs and RSS.
- Add `JobPosting` data to individual job pages only, and remove it when a role closes. Built, then taken off the pages on 25 December 2026: Google requires the full job description there, we publish only a summary, and it may penalise sites that break its rules.
- A closed role's page currently disappears. Before launch, keep its address and show that the role has closed.
- Create role and city pages only when they have at least 5 live roles, to avoid thin pages.
- Add About, Privacy, Terms, Contact and removal-request pages, plus light and dark themes. Built: About, Privacy and Terms, with contact and removal requests by email, and both themes. Before launch, set the site's own address in `apps/web/src/lib/site.ts` (the pages say "coming soon" until then) and have a lawyer read Privacy and Terms.
- **Done when:** largest contentful paint is under 2.5 s on a mid-range phone, the main journeys pass on mobile and desktop, and keyboard navigation works.

### Stage 3: Accounts, tracker and alerts (weeks 6 to 7)
- Local tracker: saved, applied, online test, interview, offer, rejected, withdrawn.
- Email and Google sign-in, sync, data export and account deletion.
- Daily digest with confirmed opt-in and filters.
- **Done when:** automated tests prove one user cannot read another's data, and deletion also removes stored files.

### Stage 4: Resume tools (weeks 8 to 10)
- Read PDFs in the browser and rank jobs locally with a skill-alias list (JS = JavaScript, K8s = Kubernetes).
- Tailor a resume to a role, show every change, and export a PDF.
- The AI may reorder and reword but never add experience. Any suggested skill needs the user's confirmation.
- Treat resume and posting text as untrusted input to the model.
- Enforce per-user and site-wide daily limits.
- **Done when:** 30 test resumes produce no invented facts and cost per tailor is known.

### Stage 5: Interview practice (weeks 11 to 13)
- Write and review 300 original questions across DSA, DBMS, OS, networks, OOP and one language.
- Topic rounds, a daily five, streaks and a leaderboard.
- Leave out coding problems at first. Running user code safely is a separate project; use a hosted runner if demand appears.
- **Done when:** answers are never sent to the browser before submission.

### Stage 6: Employer tools (weeks 14 to 16, only with demand)
- Start with a simple "post a job" form reviewed by hand.
- Build the workspace (applicants, stages, notes, team) after about 20 employers have posted.
- Make student visibility to employers opt-in.

### Not planned
Videos, AI avatars, referral rewards, ambassador programme, Instagram automation and other countries. None is needed to prove the product.

## 6. Where InternGate can be better

1. **Stipend clarity.** Filter by stated pay, and label the rest "Not stated".
2. **Batch-year eligibility.** Let students filter by graduation year, degree and CGPA cut-off.
3. **Direct sources.** Every listing traceable to the employer.
4. **Personal alerts.** "Backend internships in Pune for 2027 graduates", not one general digest.

Choose one as the headline. I recommend batch-year eligibility: students ask it first, and the feed I examined has academic criteria on only 126 of 2,187 roles.

## 7. Security, privacy and legal

- Row-level security on every user table. Service keys stay on the server.
- Resumes in a private bucket, opened through short-lived links.
- Server-side validation, rate limits and bot protection on public forms.
- Escape all posting text; allow only `http` and `https` apply links.
- Strict content security policy.
- Collect only needed data, state retention periods, and provide deletion. Review against India's DPDP Act before accounts launch.
- Write our own summaries and link to the original posting. Get legal advice on reuse of posting text.
- Employer logos come from employers' own websites, or from Wikidata where the site offers none, shown only to identify whose role it is. Remove any on request, and get legal advice on logo use before launch.

## 8. Testing and monitoring

| Area | Check |
|---|---|
| Connectors | Saved ATS responses, so a format change fails a test |
| Filters and enrichment | The 200 labelled postings, rerun on every prompt change |
| Slugs | An existing job URL never changes |
| Access control | Cross-user read and write attempts must fail |
| Journeys | Search, filter, open, apply, save, sign in, tailor |
| Operations | Alert on stale data, failing sources, sudden count drops and AI spend |

## 9. Main risks

| Risk | Response |
|---|---|
| Too few jobs without LinkedIn | Go/no-go check in week 2; keep adding employers |
| An ATS changes or blocks us | Independent connectors, alerts |
| Wrong AI facts | Evidence quotes, nulls, labelled test set |
| AI costs grow | Enrich each posting once, daily caps, local ranking first |
| Little search traffic | Campus groups and alerts first; publish only useful pages |
| Looks like a clone | Own brand, design, content and headline feature |

## 10. First week

1. Confirm the headline feature (the name is settled: InternGate).
2. List 100 target employers and record the ATS each uses.
3. Set up the repository, database and deployment.
4. Define the job schema in `packages/core`.
5. Build the Greenhouse and Lever connectors with saved fixtures.
6. Count relevant India roles. That number tells us early whether the sourcing plan works.

## Appendix: limits of this analysis

- I examined the homepage, one example of most page types, nine script and style files, and the public job feeds. I did not sign in, submit forms, call private APIs or test security.
- I did not examine signed-in screens, the employer workspace, coding problem pages, or every imported script.
- Back-end details come from the reference site's code comments and privacy policy, so they are its own statements, not independently verified.
- The homepage tabs showed 2,013 roles while the feed held 2,187. Duplicate grouping probably explains most of this, but I did not confirm it.
- Check current terms, limits and prices for each ATS and hosting service before relying on them.

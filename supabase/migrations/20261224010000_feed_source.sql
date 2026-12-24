-- Employers read from another site's public job file (apps/pipeline/src/connectors/feed.ts).
alter table public.sources drop constraint sources_ats_check;
alter table public.sources add constraint sources_ats_check
  check (ats in ('greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workday', 'workable', 'zoho', 'keka', 'oracle', 'phenom', 'amazon', 'careers-page', 'feed'));

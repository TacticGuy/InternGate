alter table public.sources drop constraint sources_ats_check;
alter table public.sources add constraint sources_ats_check
  check (ats in ('greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workday', 'workable', 'zoho', 'careers-page'));

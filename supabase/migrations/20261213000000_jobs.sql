-- Job data written by the pipeline and read by the web server.
-- Row-level security is on with no policies, so browser keys can read nothing.

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  website text check (website ~* '^https?://'),
  logo_path text,
  verified boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.sources (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  ats text not null check (ats in ('greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workday')),
  board_token text not null,
  enabled boolean not null default true,
  last_success_at timestamptz,
  failure_count integer not null default 0 check (failure_count >= 0),
  unique (ats, board_token)
);
create index sources_company_idx on public.sources (company_id);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  source_id uuid not null references public.sources (id) on delete cascade,
  external_id text not null,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null,
  employment_type text not null check (employment_type in ('internship', 'fulltime')),
  work_mode text check (work_mode in ('onsite', 'hybrid', 'remote')),
  cities text[] not null default '{}',
  apply_url text not null check (apply_url ~* '^https?://'),
  description text not null,
  fingerprint text not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  missed_checks integer not null default 0 check (missed_checks >= 0),
  posted_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (source_id, external_id),
  check ((status = 'closed') = (closed_at is not null))
);
create index jobs_open_idx on public.jobs (first_seen_at desc) where status = 'open';
create index jobs_company_idx on public.jobs (company_id);

-- Null in a "stated" column means the posting does not say. Each holds {value, quote}.
create table public.job_details (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  summary text not null,
  duties text[] not null default '{}',
  skills text[] not null default '{}',
  pay jsonb check (pay ?& array['value', 'quote']),
  experience_years jsonb check (experience_years ?& array['value', 'quote']),
  graduation_years jsonb check (graduation_years ?& array['value', 'quote']),
  degrees jsonb check (degrees ?& array['value', 'quote']),
  min_cgpa jsonb check (min_cgpa ?& array['value', 'quote']),
  deadline jsonb check (deadline ?& array['value', 'quote']),
  model text not null,
  prompt_version text not null,
  created_at timestamptz not null default now()
);

create table public.job_checks (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.jobs (id) on delete cascade,
  checked_at timestamptz not null default now(),
  method text not null check (method in ('source_list', 'apply_page', 'deadline')),
  result text not null check (result in ('open', 'closed', 'unknown'))
);
create index job_checks_job_idx on public.job_checks (job_id, checked_at desc);

-- A published job address must keep working, so it can never change.
create function public.keep_job_slug() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'jobs.slug is permanent';
end;
$$;

create trigger jobs_slug_is_permanent
before update of slug on public.jobs
for each row when (old.slug is distinct from new.slug)
execute function public.keep_job_slug();

alter table public.companies enable row level security;
alter table public.sources enable row level security;
alter table public.jobs enable row level security;
alter table public.job_details enable row level security;
alter table public.job_checks enable row level security;

create table if not exists public.spider_jobs (
  id uuid primary key default gen_random_uuid(),
  title_id uuid not null references public.catalog_titles(id) on delete cascade,
  source_url text not null,
  status text not null default 'queued' check (status in ('queued','running','uploading','converting','paused','failed','done','cancelled','published')),
  progress integer not null default 0 check (progress between 0 and 100),
  total_bytes bigint,
  processed_bytes bigint not null default 0,
  output_path text,
  error_message text,
  convert boolean not null default true,
  publish_after_check boolean not null default false,
  telegram_after_publish boolean not null default false,
  checks_passed boolean not null default false,
  authorised_by uuid not null references auth.users(id),
  authorised_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists spider_jobs_created_at_idx on public.spider_jobs(created_at desc);
create index if not exists spider_jobs_status_idx on public.spider_jobs(status);
alter table public.spider_jobs enable row level security;
drop policy if exists "Spider admins read jobs" on public.spider_jobs;
create policy "Spider admins read jobs" on public.spider_jobs for select to authenticated
using (public.has_role(auth.uid(), 'super_admin'::public.app_role) or public.has_role(auth.uid(), 'content_admin'::public.app_role));
drop policy if exists "Spider admins create jobs" on public.spider_jobs;
create policy "Spider admins create jobs" on public.spider_jobs for insert to authenticated
with check ((public.has_role(auth.uid(), 'super_admin'::public.app_role) or public.has_role(auth.uid(), 'content_admin'::public.app_role)) and authorised_by = auth.uid());
drop policy if exists "Spider admins update jobs" on public.spider_jobs;
create policy "Spider admins update jobs" on public.spider_jobs for update to authenticated
using (public.has_role(auth.uid(), 'super_admin'::public.app_role) or public.has_role(auth.uid(), 'content_admin'::public.app_role));
grant select, insert, update on public.spider_jobs to authenticated;
grant all on public.spider_jobs to service_role;
\nalter table public.spider_jobs add column if not exists original_path text;\n
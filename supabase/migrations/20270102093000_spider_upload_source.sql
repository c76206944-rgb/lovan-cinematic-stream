alter table public.spider_jobs alter column source_url drop not null;
alter table public.spider_jobs add column if not exists source_path text;
alter table public.spider_jobs drop constraint if exists spider_jobs_exactly_one_source;
alter table public.spider_jobs add constraint spider_jobs_exactly_one_source
check ((source_url is not null) <> (source_path is not null));

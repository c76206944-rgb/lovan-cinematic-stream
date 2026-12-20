create table if not exists public.viewer_events (
  id uuid primary key default gen_random_uuid(),
  visitor_id uuid not null,
  viewer_type text not null check (viewer_type in ('guest','registered')),
  event_name text not null check (event_name in ('video_start','video_progress','video_complete','video_error')),
  title_id uuid references public.catalog_titles(id) on delete set null,
  title_name text not null default '',
  content_type text not null default 'movie' check (content_type in ('movie','episode')),
  episode_label text,
  percent_watched integer check (percent_watched is null or percent_watched between 0 and 100),
  created_at timestamptz not null default now()
);

create index if not exists viewer_events_created_at_idx on public.viewer_events (created_at desc);
create index if not exists viewer_events_title_created_idx on public.viewer_events (title_id, created_at desc);
create index if not exists viewer_events_visitor_created_idx on public.viewer_events (visitor_id, created_at desc);

alter table public.viewer_events enable row level security;
revoke all on public.viewer_events from anon, authenticated;
grant select on public.viewer_events to authenticated;

drop policy if exists "Staff can read viewer analytics" on public.viewer_events;
create policy "Staff can read viewer analytics" on public.viewer_events
for select to authenticated
using ((select public.is_staff(auth.uid())));

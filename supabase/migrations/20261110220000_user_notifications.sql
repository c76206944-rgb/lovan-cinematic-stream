-- In-app notifications, filled automatically when a title request is fulfilled.
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null default '',
  link_url text,
  type text not null default 'system',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists user_notifications_user_idx on public.user_notifications (user_id, created_at desc);
alter table public.user_notifications enable row level security;
grant select, update on public.user_notifications to authenticated;
create policy "own notifications read" on public.user_notifications for select to authenticated using (auth.uid() = user_id);
create policy "own notifications update" on public.user_notifications for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create or replace function public.notify_request_fulfilled()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'acquired' and coalesce(old.status, '') <> 'acquired' then
    insert into public.user_notifications (user_id, title, body, link_url, type)
    values (new.user_id, 'Your request is live', new.title_name || ' is now streaming on LOVAN.',
            '/search?q=' || replace(new.title_name, ' ', '+'), 'request_fulfilled');
  end if;
  return new;
end $$;

drop trigger if exists title_requests_fulfilled on public.title_requests;
create trigger title_requests_fulfilled after update of status on public.title_requests
for each row execute function public.notify_request_fulfilled();

alter publication supabase_realtime add table public.user_notifications;

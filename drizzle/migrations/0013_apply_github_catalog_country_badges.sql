create table if not exists public.catalog_badge_positions (
  title_id uuid primary key references public.catalog_titles(id) on delete cascade,
  x_percent numeric(5,2) not null default 74 check (x_percent >= 0 and x_percent <= 100),
  y_percent numeric(5,2) not null default 0 check (y_percent >= 0 and y_percent <= 100),
  size_scale numeric(4,2) not null default 1 check (size_scale >= 0.5 and size_scale <= 2.5),
  updated_at timestamptz not null default now()
);
grant select on public.catalog_badge_positions to anon, authenticated;
grant insert, update on public.catalog_badge_positions to authenticated;
grant all on public.catalog_badge_positions to service_role;
alter table public.catalog_badge_positions enable row level security;
create policy "Badge positions are publicly readable" on public.catalog_badge_positions for select to anon, authenticated using (true);
create policy "Only super admins insert badge positions" on public.catalog_badge_positions for insert to authenticated with check (public.has_role((select auth.uid()), 'super_admin'::public.app_role));
create policy "Only super admins update badge positions" on public.catalog_badge_positions for update to authenticated using (public.has_role((select auth.uid()), 'super_admin'::public.app_role)) with check (public.has_role((select auth.uid()), 'super_admin'::public.app_role));

alter table public.profiles add column if not exists country_code text;
alter table public.catalog_titles add column if not exists translated_for_uganda boolean not null default false;
create index if not exists catalog_titles_translated_uganda_published_idx on public.catalog_titles (translated_for_uganda, published, archived);

update public.profiles as p
set country_code = case when upper(coalesce(u.raw_user_meta_data ->> 'country_code', '')) ~ '^[A-Z]{2}$' then upper(u.raw_user_meta_data ->> 'country_code') else null end
from auth.users as u where u.id = p.user_id;

create or replace function public.handle_new_lovan_profile()
returns trigger language plpgsql security definer set search_path = public as $$
declare selected_country text;
begin
  selected_country := upper(nullif(new.raw_user_meta_data ->> 'country_code', ''));
  if selected_country !~ '^[A-Z]{2}$' then selected_country := null; end if;
  insert into public.profiles (user_id, country_code, updated_at)
  values (new.id, selected_country, now())
  on conflict (user_id) do update set country_code = excluded.country_code, updated_at = now();
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_lovan_profile on auth.users;
create trigger on_auth_user_created_lovan_profile after insert on auth.users for each row execute function public.handle_new_lovan_profile();
create table if not exists public.catalog_badge_positions (
  title_id uuid primary key references public.catalog_titles(id) on delete cascade,
  x_percent numeric(5,2) not null default 74 check (x_percent >= 0 and x_percent <= 100),
  y_percent numeric(5,2) not null default 0 check (y_percent >= 0 and y_percent <= 100),
  size_scale numeric(4,2) not null default 1 check (size_scale >= 0.5 and size_scale <= 2.5),
  updated_at timestamptz not null default now()
);

alter table public.catalog_badge_positions enable row level security;
grant select on public.catalog_badge_positions to anon, authenticated;
grant insert, update on public.catalog_badge_positions to authenticated;

create policy "Badge positions are publicly readable"
on public.catalog_badge_positions for select to anon, authenticated using (true);

create policy "Only super admins insert badge positions"
on public.catalog_badge_positions for insert to authenticated
with check (public.has_role((select auth.uid()), 'super_admin'::public.app_role));

create policy "Only super admins update badge positions"
on public.catalog_badge_positions for update to authenticated
using (public.has_role((select auth.uid()), 'super_admin'::public.app_role))
with check (public.has_role((select auth.uid()), 'super_admin'::public.app_role));

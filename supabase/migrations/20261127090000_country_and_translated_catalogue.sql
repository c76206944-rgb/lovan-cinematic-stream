alter table public.profiles
  add column if not exists country_code text not null default 'UG';

alter table public.catalog_titles
  add column if not exists translated_for_uganda boolean not null default false;

create index if not exists catalog_titles_translated_uganda_published_idx
  on public.catalog_titles (translated_for_uganda, published, archived);

comment on column public.profiles.country_code is
  'Viewer-selected ISO 3166-1 alpha-2 country code used for catalogue experience.';
comment on column public.catalog_titles.translated_for_uganda is
  'Studio label for titles in the Uganda translated catalogue; separate from original-language catalogue.';

create or replace function public.handle_new_lovan_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  selected_country text;
begin
  selected_country := upper(coalesce(new.raw_user_meta_data ->> 'country_code', 'UG'));
  if selected_country !~ '^[A-Z]{2}$' then
    selected_country := 'UG';
  end if;
  insert into public.profiles (user_id, country_code, updated_at)
  values (new.id, selected_country, now())
  on conflict (user_id) do update
    set country_code = excluded.country_code,
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_lovan_profile on auth.users;
create trigger on_auth_user_created_lovan_profile
after insert on auth.users
for each row execute function public.handle_new_lovan_profile();

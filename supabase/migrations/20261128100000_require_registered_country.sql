-- Country is an explicit registration choice, not an assumed default.
-- Remove the old Uganda default so legacy accounts are not incorrectly classified.
alter table public.profiles
  alter column country_code drop default,
  alter column country_code drop not null;

-- Backfill only from a country explicitly stored in the user's sign-up metadata.
-- Accounts without that metadata remain unassigned and do not qualify for Uganda-only titles.
update public.profiles as p
set country_code = case
  when upper(coalesce(u.raw_user_meta_data ->> 'country_code', '')) ~ '^[A-Z]{2}$'
    then upper(u.raw_user_meta_data ->> 'country_code')
  else null
end
from auth.users as u
where u.id = p.user_id;

create or replace function public.handle_new_lovan_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  selected_country text;
begin
  selected_country := upper(nullif(new.raw_user_meta_data ->> 'country_code', ''));
  if selected_country !~ '^[A-Z]{2}$' then
    selected_country := null;
  end if;

  insert into public.profiles (user_id, country_code, updated_at)
  values (new.id, selected_country, now())
  on conflict (user_id) do update
    set country_code = excluded.country_code,
        updated_at = now();
  return new;
end;
$$;

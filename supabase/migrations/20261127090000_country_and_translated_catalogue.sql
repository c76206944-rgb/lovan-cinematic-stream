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

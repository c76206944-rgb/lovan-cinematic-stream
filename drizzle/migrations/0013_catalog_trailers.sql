-- Store official trailer links returned by TMDB (normally YouTube URLs).
ALTER TABLE public.catalog_titles
  ADD COLUMN IF NOT EXISTS trailer_url text;

COMMENT ON COLUMN public.catalog_titles.trailer_url IS 'Official trailer URL sourced from TMDB video metadata; typically a YouTube watch URL.';

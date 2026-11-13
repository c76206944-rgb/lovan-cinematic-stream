-- LOVAN hybrid catalogue metadata and publishing status.
ALTER TABLE public.catalog_titles
  ADD COLUMN IF NOT EXISTS tmdb_id bigint,
  ADD COLUMN IF NOT EXISTS imdb_id text,
  ADD COLUMN IF NOT EXISTS stream_status text NOT NULL DEFAULT 'self_hosted';

ALTER TABLE public.catalog_titles
  DROP CONSTRAINT IF EXISTS catalog_titles_stream_status_check;

ALTER TABLE public.catalog_titles
  ADD CONSTRAINT catalog_titles_stream_status_check
  CHECK (stream_status IN ('self_hosted', 'stream_only', 'coming_soon'));

CREATE INDEX IF NOT EXISTS catalog_titles_tmdb_id_idx
  ON public.catalog_titles (tmdb_id) WHERE tmdb_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS catalog_titles_imdb_id_idx
  ON public.catalog_titles (imdb_id) WHERE imdb_id IS NOT NULL;

COMMENT ON COLUMN public.catalog_titles.stream_status IS
  'self_hosted: private uploaded video; stream_only: approved external stream integration; coming_soon: metadata and trailer only.';

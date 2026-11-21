-- Prevent the same stored video object from being attached to multiple catalogue rows.
-- Existing duplicate paths were checked before this index was applied.
CREATE UNIQUE INDEX IF NOT EXISTS catalog_titles_video_path_unique_idx
ON public.catalog_titles (video_path)
WHERE video_path IS NOT NULL;

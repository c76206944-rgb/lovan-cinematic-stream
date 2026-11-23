-- Merge the public and staff SELECT rules without changing who can read rows.
-- Staff can continue to read unpublished titles and collections.
ALTER POLICY "Published titles are readable"
ON public.catalog_titles
USING (
  published = true
  OR (SELECT public.is_staff((SELECT auth.uid())))
);
DROP POLICY "Staff read all titles" ON public.catalog_titles;

ALTER POLICY "Published collections readable"
ON public.collections
USING (
  published = true
  OR (SELECT public.is_staff((SELECT auth.uid())))
);
DROP POLICY "Staff read collections" ON public.collections;

-- Harden role-check RPCs, add supporting foreign-key indexes, and cache auth.uid() in RLS policies.

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL
     AND auth.uid() = _user_id
     AND EXISTS (
       SELECT 1 FROM public.user_roles
       WHERE user_id = auth.uid() AND role = _role
     );
$function$;

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.admin_storage_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_storage_stats() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.claim_owner_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_owner_admin() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rating_stats()
RETURNS TABLE(title_id uuid, average numeric, votes bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT r.title_id, round(avg(r.score)::numeric, 1), count(*)
  FROM public.title_ratings r
  JOIN public.catalog_titles c ON c.id = r.title_id AND c.published AND NOT c.archived
  GROUP BY r.title_id;
$function$;
GRANT EXECUTE ON FUNCTION public.rating_stats() TO anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS title_comments_user_id_idx ON public.title_comments (user_id);
CREATE INDEX IF NOT EXISTS title_requests_user_id_idx ON public.title_requests (user_id);
CREATE INDEX IF NOT EXISTS watch_progress_title_id_idx ON public.watch_progress (title_id);
CREATE INDEX IF NOT EXISTS watchlist_title_id_idx ON public.watchlist (title_id);

DO $$
DECLARE
  p record;
  using_expr text;
  check_expr text;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (coalesce(qual, '') LIKE '%auth.uid()%' OR coalesce(with_check, '') LIKE '%auth.uid()%')
  LOOP
    using_expr := CASE WHEN p.qual IS NULL THEN NULL ELSE replace(p.qual, 'auth.uid()', '(select auth.uid())') END;
    check_expr := CASE WHEN p.with_check IS NULL THEN NULL ELSE replace(p.with_check, 'auth.uid()', '(select auth.uid())') END;
    EXECUTE format(
      'ALTER POLICY %I ON %I.%I%s%s',
      p.policyname, p.schemaname, p.tablename,
      CASE WHEN using_expr IS NULL THEN '' ELSE format(' USING (%s)', using_expr) END,
      CASE WHEN check_expr IS NULL THEN '' ELSE format(' WITH CHECK (%s)', check_expr) END
    );
  END LOOP;
END
$$;

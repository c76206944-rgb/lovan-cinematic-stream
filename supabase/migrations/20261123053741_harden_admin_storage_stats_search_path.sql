-- Keep the staff-only storage statistics function on an empty search path.
-- All non-system objects are schema-qualified.
CREATE OR REPLACE FUNCTION public.admin_storage_stats()
RETURNS TABLE(folder text, files bigint, bytes bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  RETURN QUERY
  SELECT pg_catalog.split_part(o.name, '/', 1)::text AS folder,
         count(*)::bigint,
         coalesce(sum((o.metadata->>'size')::bigint), 0)::bigint
  FROM storage.objects o
  WHERE o.bucket_id = 'media'
  GROUP BY 1;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_storage_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_storage_stats() TO authenticated, service_role;

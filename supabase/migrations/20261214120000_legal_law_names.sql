-- Distinct law titles of one jurisdiction, as one array.
-- Used by lawNamesForJurisdiction (lib/legalActParent.ts) to resolve an
-- enabling clause's "Zakon o ..." to a stored title. Before this, the linker
-- read every legal_articles row of the jurisdiction by offset and hit the
-- service_role statement timeout (30s) on Serbia.
-- Returns text[] (one row) because PostgREST caps set-returning RPCs at max-rows.
-- Applied 2026-12-14 via apply_migration "legal_law_names". The function text
-- below is pg_get_functiondef of the live function, byte for byte.
CREATE OR REPLACE FUNCTION public.legal_law_names(p_jurisdiction text)
 RETURNS text[]
 LANGUAGE sql
 STABLE
AS $function$
  SELECT coalesce(array_agg(n ORDER BY n), '{}')
    FROM (SELECT DISTINCT law_name_local AS n
            FROM public.legal_articles
           WHERE jurisdiction = p_jurisdiction) d
$function$
;
REVOKE ALL ON FUNCTION public.legal_law_names(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.legal_law_names(text) TO service_role;

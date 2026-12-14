-- Implementing acts of one statute, with their stored row counts, as one jsonb
-- array ordered by rows descending, then name. Used by lookupImplementingActs
-- (lib/legalActParent.ts) for the research page line "Овај закон је разрађен
-- подзаконским актима". Before this, the reader opened a pg pool on
-- DATABASE_URL, which production does not have, so the line never rendered.
-- Returns one jsonb value because PostgREST caps set-returning RPCs at max-rows.
-- Applied 2026-12-14 via apply_migration "legal_implementing_acts". The function
-- text below is pg_get_functiondef of the live function, byte for byte.
CREATE OR REPLACE FUNCTION public.legal_implementing_acts(p_jurisdiction text, p_statute text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object('name', g.name, 'rows', g.rows) ORDER BY g.rows DESC, g.name ASC), '[]'::jsonb)
    FROM (
      SELECT c.child_law_name_local AS name,
             count(a.law_name_local)::int AS rows
        FROM (
          SELECT DISTINCT child_law_name_local
            FROM public.legal_act_parent
           WHERE jurisdiction = p_jurisdiction
             AND parent_law_name_local = p_statute
        ) c
        LEFT JOIN public.legal_articles a
          ON a.jurisdiction = p_jurisdiction
         AND a.law_name_local = c.child_law_name_local
       GROUP BY c.child_law_name_local
    ) g
$function$
;
REVOKE ALL ON FUNCTION public.legal_implementing_acts(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.legal_implementing_acts(text, text) TO service_role;

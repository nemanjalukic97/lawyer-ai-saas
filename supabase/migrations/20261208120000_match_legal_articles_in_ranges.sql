-- match_legal_articles restricted to named acts and article ranges (lib/contractAnchor.ts).
-- filter_ranges: [{"law": <exact law_name_local>, "from_num": int, "to_num": int | null}].
-- The range compares the article's leading integer, so lettered articles (20a) fall inside 20-34.
-- Exact cosine over the rows in range: ORDER BY the similarity expression, not embedding <=> q,
-- so the IVFFlat index is not used and no in-range row is missed.
CREATE OR REPLACE FUNCTION public.match_legal_articles_in_ranges(query_embedding vector, filter_jurisdiction text, filter_ranges jsonb, filter_category text DEFAULT NULL::text, match_count integer DEFAULT 6, similarity_threshold double precision DEFAULT 0.50, include_state_court boolean DEFAULT false)
 RETURNS TABLE(id uuid, jurisdiction text, law_name text, law_name_local text, law_category text, article_num text, paragraph_num text, text text, text_local text, source_url text, similarity double precision, is_excerpt boolean)
 LANGUAGE plpgsql
AS $function$
BEGIN
  SET LOCAL statement_timeout = '35s';

  RETURN QUERY
  SELECT
    la.id,
    la.jurisdiction,
    la.law_name,
    la.law_name_local,
    la.law_category,
    la.article_num,
    la.paragraph_num,
    la.text,
    la.text_local,
    la.source_url,
    1 - (la.embedding <=> query_embedding) AS similarity,
    la.is_excerpt
  FROM legal_articles la
  JOIN jsonb_to_recordset(filter_ranges) AS r(law text, from_num integer, to_num integer)
    ON la.law_name_local = r.law
   AND nullif(substring(la.article_num from '^[0-9]+'), '')::integer
       BETWEEN r.from_num AND coalesce(r.to_num, 2147483647)
  WHERE
    la.jurisdiction = filter_jurisdiction
    AND (
      filter_category IS NULL
      OR la.law_category = filter_category
      OR la.law_category = 'constitutional'
    )
    AND la.embedding IS NOT NULL
    AND 1 - (la.embedding <=> query_embedding) >= similarity_threshold
    AND (include_state_court OR la.applies_before IS NULL)
  ORDER BY 1 - (la.embedding <=> query_embedding) DESC, la.id
  LIMIT match_count;
END;
$function$;

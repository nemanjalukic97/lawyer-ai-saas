-- Backfill is_excerpt = false on curated Croatian lettered articles ("Članak 133.c", stored as article_num 133c).
-- The 2026-12-02 backfill read the heading "Članak 133.c" as 133 and left these rows true.
-- Curated: text differs from text_local. Sound: the first article heading in text_local, dot removed, is article_num.
-- 202 rows on 2026-12-07. Undo: scripts/out/excerpt-backfill-lettered-affected-2026-12-07.jsonl.
UPDATE public.legal_articles
   SET is_excerpt = false
 WHERE is_excerpt
   AND jurisdiction = 'croatia'
   AND text <> coalesce(text_local, '')
   AND article_num ~ '^[0-9]{1,4}[a-z]$'
   AND regexp_replace(substring(coalesce(text_local, '') from '(?:Član|Члан|Članak|Чланак)\s+([0-9]{1,4}(?:\.[a-z])?)(?![[:alpha:]])'), '\.', '') = article_num;

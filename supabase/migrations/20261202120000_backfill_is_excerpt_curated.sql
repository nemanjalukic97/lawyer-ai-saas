-- Backfill is_excerpt = false on curated statute rows whose own heading carries their article number.
-- is_excerpt arrived as NOT NULL DEFAULT true after these rows existed; ingest-legal-texts.ts never wrote it.
-- Curated: text (English stub or translation) differs from text_local.
-- Sound: the first article heading in text_local is article_num.
-- 15,100 rows on 2026-12-02. Undo: scripts/out/excerpt-backfill-affected-2026-12-02.jsonl.
UPDATE public.legal_articles
   SET is_excerpt = false
 WHERE is_excerpt
   AND text <> coalesce(text_local, '')
   AND article_num <> ''
   AND lower(CASE WHEN jurisdiction = 'slovenia'
                  THEN substring(coalesce(text_local, '') from '(?:^|\s)(\d{1,4}[a-z]?)\.\s+člen')
                  ELSE substring(coalesce(text_local, '') from '(?:Član|Члан|Članak|Чланак)\s+(\d{1,4}[[:alpha:]]?)')
             END) = lower(article_num);

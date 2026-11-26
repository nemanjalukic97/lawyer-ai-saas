/**
 * Read-only. Is the Slovenian stub text inside the fuller copy?
 * Credential: DATABASE_URL. Never printed.
 */
import { existsSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: "scripts/outreach/.env", quiet: true })
dotenv.config({ path: ".env.local", quiet: true })

const OUT = "scripts/out/slovenia-stub-check.json"
if (existsSync(OUT)) throw new Error(`refusing to overwrite ${OUT}`)

const db = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  statement_timeout: 0,
})
await db.connect()
try {
  await db.query("BEGIN READ ONLY")
  const rows = await db.query(
    `WITH stub AS (
       SELECT law_name_local, source_url, article_num,
              char_length(text_local)::int AS chars,
              left(regexp_replace(text_local, '\\s+', ' ', 'g'), 100) AS head
         FROM public.legal_articles
        WHERE jurisdiction = 'slovenia'
          AND source_url IN (
            'https://www.pisrs.si/Pis.web/pregledPredpisa?id=ZAKO5761',
            'https://www.pisrs.si/Pis.web/pregledPredpisa?id=ZAKO5944'
          )
     )
     SELECT s.law_name_local, s.article_num, s.chars, s.head,
            EXISTS (
              SELECT 1 FROM public.legal_articles f
               WHERE f.jurisdiction = 'slovenia'
                 AND f.source_url <> s.source_url
                 AND f.law_name_local = s.law_name_local
                 AND strpos(regexp_replace(f.text_local, '\\s+', ' ', 'g'), s.head) > 0
            ) AS in_same_title,
            EXISTS (
              SELECT 1 FROM public.legal_articles f
               WHERE f.jurisdiction = 'slovenia'
                 AND f.law_name_local = 'Kazenski zakonik (KZ)'
                 AND s.law_name_local = 'Kazenski zakonik'
                 AND strpos(regexp_replace(f.text_local, '\\s+', ' ', 'g'), s.head) > 0
            ) AS in_kz
       FROM stub s
      ORDER BY s.law_name_local, s.article_num`,
  )
  const coverage = await db.query(
    `SELECT law_name_local, source_url,
            count(*)::int AS rows,
            count(DISTINCT article_num)::int AS distinct_articles,
            min(CASE WHEN article_num ~ '^[0-9]+$' THEN article_num::int END) AS min_n,
            max(CASE WHEN article_num ~ '^[0-9]+$' THEN article_num::int END) AS max_n,
            count(*) FILTER (WHERE embedding IS NOT NULL)::int AS embedded,
            count(*) FILTER (WHERE is_excerpt)::int AS excerpts
       FROM public.legal_articles
      WHERE jurisdiction = 'slovenia'
        AND law_name_local IN ('Kazenski zakonik', 'Kazenski zakonik (KZ)', 'Zakon o delovnih razmerjih (ZDR-1)')
      GROUP BY 1, 2
      ORDER BY 1, 4`,
  )
  await db.query("ROLLBACK")
  const report = { stubs: rows.rows, coverage: coverage.rows }
  await writeFile(OUT, JSON.stringify(report, null, 2), "utf8")
  process.stdout.write(`${JSON.stringify(report)}\n`)
} finally {
  await db.end().catch(() => {})
}

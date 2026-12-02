/**
 * READ-ONLY. Before the is_excerpt backfill: dump every row the UPDATE will touch,
 * and list the curated rows it deliberately leaves alone.
 *
 * Predicate (the one _tmp-excerpt-population.ts counted as "curated, sound"):
 *   is_excerpt
 *   AND text <> coalesce(text_local, '')                 -- curated: English text differs from the local text
 *   AND article_num <> ''
 *   AND lower(first heading in text_local) = lower(article_num)
 * First heading: Član|Члан|Članak|Чланак N, or "N. člen" for slovenia.
 *
 * Writes (refuses to overwrite):
 *   scripts/out/excerpt-backfill-affected-2026-12-02.jsonl   one row per id: the undo file
 *   scripts/out/excerpt-backfill-excluded-2026-12-02.jsonl   curated is_excerpt rows left true, with their heading number
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
const OUT = path.join(process.cwd(), "scripts", "out")

const HEAD = `case when jurisdiction = 'slovenia'
       then substring(coalesce(text_local, '') from '(?:^|\\s)(\\d{1,4}[a-z]?)\\.\\s+člen')
       else substring(coalesce(text_local, '') from '(?:Član|Члан|Članak|Чланак)\\s+(\\d{1,4}[[:alpha:]]?)') end`

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  await c.query("SET statement_timeout = '600s'")
  const rows = (
    await c.query(`
      select id, jurisdiction, law_name_local, article_num, paragraph_num, is_excerpt,
             ${HEAD} as first_head,
             length(text) en_len
        from legal_articles
       where is_excerpt
         and text <> coalesce(text_local, '')`)
  ).rows
  await c.end()

  const sound = (r: any) => r.article_num !== "" && r.first_head != null && r.first_head.toLowerCase() === r.article_num.toLowerCase()
  const affected = rows.filter(sound)
  const excluded = rows.filter((r) => !sound(r))

  const a = path.join(OUT, "excerpt-backfill-affected-2026-12-02.jsonl")
  const e = path.join(OUT, "excerpt-backfill-excluded-2026-12-02.jsonl")
  for (const f of [a, e]) if (fs.existsSync(f)) throw new Error("refusing to overwrite " + f)
  fs.writeFileSync(a, affected.map((r) => JSON.stringify({ id: r.id, jurisdiction: r.jurisdiction, law_name_local: r.law_name_local, article_num: r.article_num, paragraph_num: r.paragraph_num, is_excerpt: r.is_excerpt })).join("\n") + "\n")
  fs.writeFileSync(e, excluded.map((r) => JSON.stringify({ id: r.id, jurisdiction: r.jurisdiction, law_name_local: r.law_name_local, article_num: r.article_num, heading_number: r.first_head, reason: r.first_head == null ? "no heading in text_local" : "heading carries a different number" })).join("\n") + "\n")

  const by = (list: any[]) => list.reduce((m: Record<string, number>, r) => ((m[r.jurisdiction] = (m[r.jurisdiction] ?? 0) + 1), m), {})
  console.log("curated is_excerpt rows:", rows.length)
  console.log("affected:", affected.length, by(affected), "all currently true:", affected.every((r) => r.is_excerpt === true))
  console.log("excluded:", excluded.length, by(excluded))
  const reasons = excluded.reduce((m: Record<string, number>, r) => ((m[r.first_head == null ? "no heading" : "different number"] = (m[r.first_head == null ? "no heading" : "different number"] ?? 0) + 1), m), {})
  console.log("excluded reasons:", reasons)
  const laws = excluded.reduce((m: Record<string, number>, r) => ((m[`${r.jurisdiction} | ${r.law_name_local}`] = (m[`${r.jurisdiction} | ${r.law_name_local}`] ?? 0) + 1), m), {})
  console.log("excluded by law:", laws)
  console.log("sample excluded:", excluded.slice(0, 8).map((r) => `${r.jurisdiction} ${r.law_name_local.slice(0, 40)} čl.${r.article_num} heading ${r.first_head}`))
}
main().catch((e) => { console.error(e.message); process.exit(1) })

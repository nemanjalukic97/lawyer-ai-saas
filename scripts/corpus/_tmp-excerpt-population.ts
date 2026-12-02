/**
 * READ-ONLY. Who carries is_excerpt = true, and is their article_num a real article number?
 * Session is SET default_transaction_read_only = on. Credentials by name from .env.local.
 * Output: scripts/out/excerpt-population-2026-12-02.json (refuses to overwrite).
 *
 * Per row with is_excerpt = true:
 *   shape   texts_equal  text = text_local (bulk scrape / re-split rows)
 *           stub         text <> text_local and length(text) < 100 (curated ingest, English stub)
 *           translated   text <> text_local, longer English text
 *   number  sound        the first article heading in text_local carries article_num
 *           other_head   the first heading carries a different number (window index, or a weld)
 *           no_head      no heading in the text
 *           empty        article_num is ''
 * Heading: Član|Члан|Članak|Чланак N (N. člen for slovenia), as excerptTrim's markers.
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })

const SQL = `
with r as (
  select jurisdiction, law_name_local, article_num, is_excerpt, created_at,
         coalesce(text_local,'') tl, text,
         case when jurisdiction = 'slovenia'
              then substring(coalesce(text_local,'') from '(?:^|\\s)(\\d{1,4}[a-z]?)\\.\\s+člen')
              else substring(coalesce(text_local,'') from '(?:Član|Члан|Članak|Чланак)\\s+(\\d{1,4}[[:alpha:]]?)') end first_head
    from legal_articles
)
select jurisdiction,
       is_excerpt,
       case when text = tl then 'texts_equal' when length(text) < 100 then 'stub' else 'translated' end shape,
       case when article_num = '' then 'empty'
            when first_head is null then 'no_head'
            when lower(first_head) = lower(article_num) then 'sound'
            else 'other_head' end num_class,
       to_char(date_trunc('month', created_at), 'YYYY-MM') ingest_month,
       count(*)::int n,
       count(distinct law_name_local)::int laws
  from r
 group by 1,2,3,4,5
`

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  await c.query("SET statement_timeout = '900s'")
  const rows = (await c.query(SQL)).rows
  // Serbian ZOO and the other big curated codes, for the subset the user named.
  const zoo = (await c.query(`
    select law_name_local, is_excerpt, count(*)::int n,
           count(*) filter (where text <> coalesce(text_local,'') and length(text) < 100)::int stub,
           min(created_at)::date first, max(created_at)::date last
      from legal_articles
     where jurisdiction = 'serbia' and law_name_local ilike '%облигационим односима%'
     group by 1,2`)).rows
  const stubLaws = (await c.query(`
    select jurisdiction, law_name_local, count(*)::int n, min(created_at)::date first, max(created_at)::date last,
           bool_and(is_excerpt) all_true, min(length(text)) min_en, max(length(text)) max_en
      from legal_articles
     where is_excerpt and text <> coalesce(text_local,'') and length(text) < 100
     group by 1,2 order by 3 desc`)).rows
  await c.end()
  const file = path.join(process.cwd(), "scripts", "out", "excerpt-population-2026-12-02.json")
  if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
  fs.writeFileSync(file, JSON.stringify({ generated: new Date().toISOString(), rows, zoo, stubLaws }, null, 1))

  const sum = (f: (r: any) => boolean) => rows.filter(f).reduce((a, r) => a + r.n, 0)
  const jurs = [...new Set(rows.map((r) => r.jurisdiction))].sort()
  console.log("jurisdiction | rows | is_excerpt true | true & sound | true & other_head | true & no_head | true & empty | true & texts_equal | true & stub | true & translated")
  for (const j of jurs) {
    const t = (f: (r: any) => boolean) => sum((r) => r.jurisdiction === j && r.is_excerpt && f(r))
    console.log([j, sum((r) => r.jurisdiction === j), t(() => true), t((r) => r.num_class === "sound"), t((r) => r.num_class === "other_head"), t((r) => r.num_class === "no_head"), t((r) => r.num_class === "empty"), t((r) => r.shape === "texts_equal"), t((r) => r.shape === "stub"), t((r) => r.shape === "translated")].join(" | "))
  }
  console.log("\nshape x num_class, is_excerpt true, all jurisdictions")
  for (const s of ["texts_equal", "stub", "translated"]) console.log(s.padEnd(12), ["sound", "other_head", "no_head", "empty"].map((k) => `${k} ${sum((r) => r.is_excerpt && r.shape === s && r.num_class === k)}`).join("  "))
  console.log("\nshape x num_class, is_excerpt false")
  for (const s of ["texts_equal", "stub", "translated"]) console.log(s.padEnd(12), ["sound", "other_head", "no_head", "empty"].map((k) => `${k} ${sum((r) => !r.is_excerpt && r.shape === s && r.num_class === k)}`).join("  "))
  console.log("\nSerbian ZOO:", JSON.stringify(zoo))
  console.log("\nstub laws with is_excerpt true:", stubLaws.length, "laws,", stubLaws.reduce((a: number, r: any) => a + r.n, 0), "rows")
  for (const l of stubLaws.slice(0, 25)) console.log(`  ${l.jurisdiction.padEnd(10)} ${String(l.n).padStart(5)} ${l.first}..${l.last} en ${l.min_en}-${l.max_en} ${l.law_name_local.slice(0, 70)}`)
}
main().catch((e) => { console.error(e.message); process.exit(1) })

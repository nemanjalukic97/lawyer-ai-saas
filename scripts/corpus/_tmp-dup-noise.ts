/** READ-ONLY. Publisher noise by source domain for BiH duplicate laws. */
import path from "path"; import fs from "fs"; import dotenv from "dotenv"; import pg from "pg"
const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
const o = JSON.parse(fs.readFileSync("scripts/out/dup-law-corpus-2026-12-01.json", "utf8"))
async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const names = o.groups.filter((g: any) => g.jurisdiction.startsWith("bih")).flatMap((g: any) => g.names.map((n: any) => [g.jurisdiction, n.name]))
  const r = await c.query(`select split_part(split_part(source_url,'//',2),'/',1) dom, count(*)::int n,
      count(*) filter (where coalesce(text_local,text) ilike '%Priprema%legalist%')::int footer,
      count(*) filter (where coalesce(text_local,text) ~ 'ñ')::int mojibake_n,
      count(*) filter (where coalesce(text_local,text) ~* '(Napomena|op\. a|prim\. a)')::int editor_note,
      count(*) filter (where coalesce(text_local,text) ~ 'Članak')::int clanak
    from legal_articles where (jurisdiction, law_name_local) in (select * from unnest($1::text[], $2::text[])) group by 1`, [names.map((x: any) => x[0]), names.map((x: any) => x[1])])
  console.table(r.rows)
  await c.end()
}
main()

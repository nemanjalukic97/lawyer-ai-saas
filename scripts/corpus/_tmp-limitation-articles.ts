/** READ-ONLY. Limitation-period articles in each jurisdiction's obligations act, as stored. */
import path from "path"; import fs from "fs"; import dotenv from "dotenv"; import pg from "pg"
dotenv.config({ path: path.join(process.env.ENV_DIR!, ".env.local"), quiet: true })
async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const laws = await c.query(`select jurisdiction, law_name_local, count(*)::int n from legal_articles
                               where law_name_local ~* '(облигацион|obligacion|obvezn|obligacijsk)' group by 1,2 having count(*) > 500 order by 1`)
  console.log(laws.rows.map((l) => `${l.jurisdiction} | ${l.law_name_local.slice(0, 80)} | ${l.n}`).join("\n"))
  const r = await c.query(`
    select la.jurisdiction, la.law_name_local, la.article_num, left(regexp_replace(la.text_local, '\s+', ' ', 'g'), 240) t
      from legal_articles la
      join (select jurisdiction, law_name_local from legal_articles where law_name_local ~* '(облигацион|obligacion|obvezn|obligacijsk)'
             group by 1,2 having count(*) > 500) l using (jurisdiction, law_name_local)
     where la.text_local ~* '(застарев|застарјев|zastarijev|zastarev|zastarjev|zastaraju|zastara |zastari |zastarajo|zastaralni|zastarа)'
       and la.text_local ~* '(годин|godin|let[ao]?\b|leti\b|mjesec|месец|mesec)'
     order by la.jurisdiction, la.law_name_local, nullif(regexp_replace(la.article_num, '\D', '', 'g'), '')::int`)
  const file = path.join(process.cwd(), "scripts", "out", "limitation-articles-2026-12-02-v2.json")
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify({ laws: laws.rows, rows: r.rows }, null, 1))
  console.log(r.rows.length, "rows")
  await c.end()
}
main().catch((e) => { console.error(e.message); process.exit(1) })

/**
 * READ-ONLY. Map fixes: SZ-1 chapter headings around the lease chapter (VI), the Croatian
 * trade-secret act's rows (excerpt windows: where the definition of "poslovna tajna" sits), and
 * the Serbian trade-secret act row count.
 */
import path from "path"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })
const flat = (s: string, n = 150) => s.replace(/\s+/g, " ").slice(0, n)

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  console.log("== SZ-1: rows that open a chapter (Roman numeral heading)")
  const sz = await c.query(
    `select article_num, coalesce(text_local,'') t from legal_articles
      where jurisdiction='slovenia' and law_name_local='Stanovanjski zakon (SZ-1)'
        and text_local ~ '(^|\\s)(V|VI|VII|VIII|IX|X)(\\.[0-9]+)?\\.? [A-ZČŠŽ]{4,}'
      order by nullif(substring(article_num from '^[0-9]+'),'')::int`,
  )
  for (const x of sz.rows) console.log(x.article_num.padEnd(5), flat(x.t))
  const mx = await c.query(
    `select max(nullif(substring(article_num from '^[0-9]+'),'')::int) mx, count(*)::int n from legal_articles
      where jurisdiction='slovenia' and law_name_local='Stanovanjski zakon (SZ-1)'`,
  )
  console.log("SZ-1 rows", mx.rows[0].n, "max article", mx.rows[0].mx)
  console.log("== HR trade-secret act rows")
  const hr = await c.query(
    `select article_num, is_excerpt, length(coalesce(text_local,''))::int len, coalesce(text_local,'') t from legal_articles
      where jurisdiction='croatia' and law_name_local='Zakon o zaštiti neobjavljenih informacija s tržišnom vrijednosti'
      order by nullif(substring(article_num from '^[0-9]+'),'')::int`,
  )
  for (const x of hr.rows) {
    const m = x.t.match(/.{0,60}(»poslovna tajna«|poslovnom tajnom smatra|Poslovna tajna je|Pojmovi|Značenje pojmova|Članak \d+\.)/)
    console.log(x.article_num.padEnd(4), `exc=${x.is_excerpt}`, String(x.len).padStart(5), "|", flat(x.t, 70), "|", m ? flat(m[0], 90) : "")
  }
  const sr = await c.query(
    `select count(*)::int n, count(*) filter (where is_excerpt)::int exc from legal_articles
      where jurisdiction='serbia' and law_name_local='ЗАКОН о заштити пословне тајне'`,
  )
  console.log("SR trade-secret act rows", sr.rows[0])
  await c.end()
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

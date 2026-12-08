/**
 * READ-ONLY. Which candidate governing acts for the six contract types exist in the stored corpus,
 * per jurisdiction: law_name_local as stored, rows, article range, curated share, is_excerpt share.
 */
import path from "path"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })

const NAME_RE = [
  "obligac", "obvezn", "облигацион", "obligacijsk",
  "o radu", "о раду", "delovnih razmerjih",
  "najm", "stanovanj", "станов", "zakup", "закуп", "poslovnim prostor", "пословн.*простор",
  "poslovn.*tajn", "пословн.*тајн", "poslovni skrivnost", "neobjavljenih informacija", "tajnost",
  "privrednim društv", "привредним друштв", "trgovačkim društv", "gospodarskih družbah",
  "obligacijski zakonik", "obrt", "zaštiti potrošač", "заштити потрошач", "varstvu potrošnikov",
]

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  await c.query("SET statement_timeout = '600s'")
  const rows = (
    await c.query(
      `select jurisdiction, law_name_local, law_category, count(*)::int n,
              min(nullif(substring(article_num from '^[0-9]+'), '')::int) lo,
              max(nullif(substring(article_num from '^[0-9]+'), '')::int) hi,
              count(*) filter (where text <> coalesce(text_local, ''))::int curated,
              count(*) filter (where is_excerpt)::int excerpt
         from legal_articles
        where law_name_local ~* $1
        group by 1, 2, 3
        order by 1, 4 desc`,
      [NAME_RE.join("|")],
    )
  ).rows
  let j = ""
  for (const r of rows) {
    if (r.law_name_local.match(/izmjen|измен|izmen|spremembah|dopun|допун|ratifikac|budžet|буџет|pravilnik|правилник|uredb|уредб|odluk|одлук/i)) continue
    if (r.n < 20) continue
    if (r.jurisdiction !== j) console.log(`\n== ${(j = r.jurisdiction)}`)
    console.log(`  ${String(r.n).padStart(5)}  čl.${r.lo}–${r.hi}  cur ${r.curated}  exc ${r.excerpt}  ${r.law_category}  ${JSON.stringify(r.law_name_local)}`)
  }
  await c.end()
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

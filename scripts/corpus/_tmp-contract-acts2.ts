/** READ-ONLY. Second pass: acts the first name screen filtered or missed, any row count. */
import path from "path"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })

const PROBES: Array<[string, string, string]> = [
  ["bih_fbih", "labour / obligations", "o radu|obligacion"],
  ["bih_brcko", "obligations / companies / trade secret", "obligac|preduze|privredn|društv|tajn|zakup|najam|stan"],
  ["bih_rs", "trade secret / lease", "tajn|тајн|zakup|закуп|stanov|станов|poslovn.*prostor"],
  ["croatia", "lease / trade secret", "najm|zakup|tajn|neobjavljen"],
  ["montenegro", "trade secret / lease", "tajn|zakup|stanov|najm"],
  ["serbia", "lease / trade secret", "закуп|zakup|станов|stanov|тајн|tajn"],
  ["slovenia", "trade secret / lease", "skrivnost|najem|stanovanj"],
]

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  await c.query("SET statement_timeout = '600s'")
  for (const [j, what, re] of PROBES) {
    const rows = (
      await c.query(
        `select law_name_local, law_category, count(*)::int n,
                count(*) filter (where text <> coalesce(text_local, ''))::int curated,
                count(*) filter (where is_excerpt)::int excerpt
           from legal_articles where jurisdiction = $1 and law_name_local ~* $2
          group by 1, 2 order by 3 desc limit 25`,
        [j, re],
      )
    ).rows
    console.log(`\n== ${j}: ${what}`)
    for (const r of rows) console.log(`  ${String(r.n).padStart(5)} cur ${r.curated} exc ${r.excerpt} ${r.law_category} ${JSON.stringify(r.law_name_local).slice(0, 170)}`)
  }
  await c.end()
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

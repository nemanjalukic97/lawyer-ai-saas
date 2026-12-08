/** READ-ONLY. Every law_name_local in CONTRACT_ANCHORS exists for its jurisdiction, and every range has rows. */
import path from "path"
import dotenv from "dotenv"
import pg from "pg"
import { CONTRACT_ANCHORS } from "../../lib/contractAnchor"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  let bad = 0
  for (const [j, byType] of Object.entries(CONTRACT_ANCHORS)) {
    for (const [t, e] of Object.entries(byType)) {
      for (const r of e!.ranges) {
        const q = await c.query(
          `select count(*)::int n,
                  count(*) filter (where article_num !~ '^[0-9]+$')::int lettered,
                  count(*) filter (where is_excerpt)::int exc
             from legal_articles
            where jurisdiction = $1 and law_name_local = $2
              and nullif(substring(article_num from '^[0-9]+'), '')::int between $3 and coalesce($4::int, 2147483647)`,
          [j, r.law, r.from, r.to],
        )
        const x = q.rows[0]
        if (x.n === 0) bad++
        console.log(`${x.n === 0 ? "MISSING" : "ok     "} ${j.padEnd(10)} ${t.padEnd(11)} ${String(r.from).padStart(4)}–${String(r.to ?? "end").padEnd(4)} rows ${String(x.n).padStart(4)} lettered ${x.lettered} excerpt ${x.exc}  ${r.law.slice(0, 50)}`)
      }
    }
  }
  await c.end()
  console.log(bad === 0 ? "ALL RANGES HAVE ROWS" : `${bad} RANGES EMPTY`)
  if (bad) process.exitCode = 1
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

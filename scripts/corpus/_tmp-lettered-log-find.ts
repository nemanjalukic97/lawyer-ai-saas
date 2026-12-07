/** READ-ONLY. Acceptance (a): the rag_query_logs rows of the two lettered-article runs (2026-12-07). */
import path from "path"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  const r = await c.query(`select created_at, jurisdiction, feature_type, answer_mode, chunks_retrieved, valid_citations, invalid_citations, left(query_preview, 90) q
                             from rag_query_logs
                            where created_at >= now() - interval '2 hours' and jurisdiction = 'croatia' and feature_type = 'case_prediction'
                            order by created_at`)
  for (const x of r.rows) console.log(x.created_at.toISOString(), x.answer_mode, "chunks", x.chunks_retrieved, "valid", JSON.stringify(x.valid_citations), "invalid", JSON.stringify(x.invalid_citations), "| q:", x.q)
  await c.end()
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

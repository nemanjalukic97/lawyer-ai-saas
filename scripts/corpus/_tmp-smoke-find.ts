/** READ-ONLY. The 30 November rag_query_logs rows that scored 379 / 1065 invalid. */
import path from "path"; import dotenv from "dotenv"; import pg from "pg"
dotenv.config({ path: path.join(process.env.ENV_DIR!, ".env.local"), quiet: true })
async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const r = await c.query(`select created_at, jurisdiction, feature_type, answer_mode, chunks_retrieved, valid_citations, invalid_citations, left(query_preview, 200) q
                             from rag_query_logs
                            where created_at >= '2026-11-29' and created_at < '2026-12-02'
                              and (invalid_citations::text ~ '379|1065')
                            order by created_at`)
  for (const x of r.rows) console.log(x.created_at.toISOString(), x.jurisdiction, x.feature_type, x.answer_mode, "chunks", x.chunks_retrieved, "valid", x.valid_citations, "invalid", JSON.stringify(x.invalid_citations), "\n   q:", x.q)
  await c.end()
}
main().catch((e) => { console.error(e.message); process.exit(1) })

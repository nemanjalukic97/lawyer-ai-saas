/**
 * READ-ONLY. Context for the prediction audit: the account's plan and today's AI usage,
 * and the stored answers of the 29 November smoke runs (case_predictions, document_analyses).
 * Writes scripts/out/prediction-audit-november-2026-12-02-v2.json (refuses to overwrite).
 */
import path from "path"; import fs from "fs"; import dotenv from "dotenv"; import pg from "pg"
dotenv.config({ path: path.join(process.env.ENV_DIR!, ".env.local"), quiet: true })
async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const q = async (s: string, p: unknown[] = []) => (await c.query(s, p)).rows
  console.log("created_at types", await q(`select table_name, data_type from information_schema.columns where column_name = 'created_at' and table_name in ('rag_query_logs','case_predictions','document_analyses')`), "db tz", (await q("show timezone"))[0])
  const runs = await q(`select user_id, created_at::text created_txt, created_at, feature_type from rag_query_logs
                         where created_at between '2026-11-29 15:00' and '2026-11-29 20:00' and (invalid_citations::text ~ '379|1065') and jurisdiction = 'serbia' order by created_at`)
  const userId = runs[0]?.user_id
  const prof = await q(`select p.subscription_tier, p.law_firm_id, f.subscription_tier firm_tier from user_profiles p left join law_firms f on f.id = p.law_firm_id where p.id = $1`, [userId])
  const usage = await q(`select count(*)::int n from usage_stats where user_id = $1 and usage_date = current_date`, [userId])
  const preds = await q(`select id, created_at, case_type, jurisdiction, left(case_facts, 160) facts, full_analysis from case_predictions
                          where user_id = $1 and created_at between '2026-11-29 15:00' and '2026-11-29 20:00' order by created_at`, [userId])
  const cols = (await q(`select column_name from information_schema.columns where table_name = 'document_analyses'`)).map((r) => r.column_name)
  const docs = await q(`select * from document_analyses where user_id = $1 and created_at between '2026-11-29 15:00' and '2026-11-29 20:00' order by created_at`, [userId])
  await c.end()
  const file = path.join(process.cwd(), "scripts", "out", "prediction-audit-november-2026-12-02-v2.json")
  if (fs.existsSync(file)) throw new Error("exists")
  fs.writeFileSync(file, JSON.stringify({ runs, prof, usage, preds, docCols: cols, docs }, null, 1))
  console.log("runs", runs.map((r) => `${r.created_txt} ${r.feature_type}`), "\nplan", prof, "usage today", usage[0].n)
  console.log("case_predictions", preds.length, "document_analyses", docs.length, "doc columns", cols.join(","))
}
main().catch((e) => { console.error(e.message); process.exit(1) })

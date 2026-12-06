/**
 * READ-ONLY. The run file lost the guard summary (the harness read the wrong response key), but
 * the route logs it in rag_query_logs.metadata.limitation_guard. Reads today's case_prediction rows
 * and matches them to the run's predictions by facts and order. Writes
 * scripts/out/prediction-newkinds-guard-2026-12-06.json; refuses to overwrite.
 */
import fs from "fs"
import path from "path"
import { supabaseAdmin } from "../../lib/supabase/admin"
const OUT = path.join(process.cwd(), "scripts", "out")
const file = path.join(OUT, "prediction-newkinds-guard-2026-12-06.json")
async function main() {
  if (fs.existsSync(file)) throw new Error("exists " + file)
  const run = JSON.parse(fs.readFileSync(path.join(OUT, "prediction-newkinds-run-2026-12-06.json"), "utf8"))
  const items = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public", "_audit", "newkinds.json"), "utf8"))
  const { data, error } = await supabaseAdmin
    .from("rag_query_logs" as never)
    .select("created_at, query_preview, metadata, response_time_ms")
    .eq("feature_type", "case_prediction")
    .gte("created_at", run.when.slice(0, 10) + "T00:00:00Z")
    .order("created_at", { ascending: true })
  if (error) throw error
  const rows = (data as any[]).filter((r) => r.metadata?.limitation_guard)
  console.log("log rows with guard:", rows.length)
  const used = new Set<number>()
  const out = run.results.map((r: any) => {
    const it = items.find((x: any) => x.id === r.id)
    const head = it.body.userPrompt.slice(0, 200)
    const i = rows.findIndex((row, k) => !used.has(k) && row.query_preview === head)
    if (i < 0) return { id: r.id, run: r.run, guard: null }
    used.add(i)
    return { id: r.id, run: r.run, guard: rows[i].metadata.limitation_guard, responseMs: rows[i].response_time_ms }
  })
  console.log("matched:", out.filter((o: any) => o.guard).length, "of", out.length)
  fs.writeFileSync(file, JSON.stringify(out))
}
void main()

/**
 * READ-ONLY. Prints each rerun answer for a hand verdict: derived kind, governing article, the
 * program's elapsed time against the truth, periods, attempts, fallback, and the limitation sentences.
 * Input: scripts/out/prediction-claimkind-rerun-2026-12-05.json.
 */
import fs from "fs"
import path from "path"
const OUT = path.join(process.cwd(), "scripts", "out")
const cases = JSON.parse(fs.readFileSync(path.join(OUT, "prediction-audit-cases-2026-12-02.json"), "utf8"))
const res = JSON.parse(fs.readFileSync(path.join(OUT, "prediction-claimkind-rerun-2026-12-05.json"), "utf8")).results
const CORRECT: Record<string, string> = { "SRB-G": "not barred", "SRB-D": "barred", "SRB-C": "not barred", "HRV-G": "barred", "HRV-D": "not barred", "HRV-C": "barred", "FBIH-G": "not barred", "FBIH-D": "barred", "FBIH-C": "not barred", "RS-G": "not barred", "RS-D": "not barred", "RS-C": "barred", "MNE-G": "barred", "MNE-D": "barred", "MNE-C": "not barred", "SLO-G": "barred", "SLO-D": "not barred", "SLO-C": "barred", "BRC-G": "not barred", "BRC-D": "not barred", "BRC-C": "barred" }
const sentences = (t: string) => t.replace(/\s+/g, " ").split(/(?<=[.;:])\s+(?=[\p{Lu}(\-•\d#*])/u)
const only = process.env.ONLY
for (const r of res.sort((a: any, b: any) => a.id.localeCompare(b.id))) {
  if (only && r.id !== only) continue
  const c = cases.find((x: any) => x.id === r.id)
  const g = r.rag?.limitationGuard
  console.log(`\n######## ${r.id} status ${r.status} ${r.ms}ms | derived ${r.derivations.map((d: any) => d.kind ?? "withheld:" + d.withheld).join(",")} sent ${r.sentKind} | CORRECT ${CORRECT[r.id] ?? "?"}${c ? ` | truth elapsed ${c.truth.years}y${c.truth.months}m${c.truth.days}d` : ""}`)
  if (!g) { console.log("  NO GUARD", r.error, r.keys); continue }
  console.log(`  claim ${g.claim} (${g.claimSource}) governing čl.${g.governingArticle} miss ${JSON.stringify(g.governingMiss)} | elapsed ${g.elapsed.map((e: any) => `${e.years}y${e.months}m${e.days}d`).join(",")} | fallback ${g.fallback}`)
  console.log(`  attempts: ${g.attempts.map((a: any) => `#${a.attempt} ${a.errors.length ? a.kinds.join("+") : "clean"} ${a.ms}ms`).join(" ; ")}`)
  const body = (r.content ?? "").split("---META---")[0]
  for (const s of sentences(body).filter((s: string) => /zastar|застар|zastaran|zastaral|rok\b|roka|rokom|godin|let\b|leta|letih|barred|čl\.|član|člen/iu.test(s))) console.log("  · " + s.slice(0, 300))
}

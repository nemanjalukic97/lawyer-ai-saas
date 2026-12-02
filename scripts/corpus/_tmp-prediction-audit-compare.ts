/**
 * READ-ONLY. Before/after for the prediction limitation guard.
 * Inputs (scripts/out): prediction-audit-cases-2026-12-02.json, prediction-audit-verdicts-2026-12-02.json (before, by hand),
 * prediction-audit-results-guarded-2026-12-02.json (after).
 * Prints, per case: truth, before verdict, the guard's computed facts and attempts, the
 * residual check on the final answer, and the answer's limitation sentences for a human read.
 */
import fs from "fs"
import path from "path"
import { checkLimitationAnswer, type LimitationFacts } from "../../lib/predictionLimitation"

const OUT = path.join(process.cwd(), "scripts", "out")
const cases = JSON.parse(fs.readFileSync(path.join(OUT, "prediction-audit-cases-2026-12-02.json"), "utf8"))
const before = JSON.parse(fs.readFileSync(path.join(OUT, "prediction-audit-verdicts-2026-12-02.json"), "utf8")).cases
const after = JSON.parse(fs.readFileSync(path.join(OUT, "prediction-audit-results-guarded-2026-12-02.json"), "utf8")).results

const sentences = (t: string) => t.replace(/\s+/g, " ").split(/(?<=[.;:])\s+(?=[\p{Lu}(\-•\d])/u)
for (const r of after) {
  const c = cases.find((x: any) => x.id === r.id)
  const b = before.find((x: any) => x.id === r.id)
  const g = r.rag?.limitationGuard
  console.log(`\n######## ${r.id}  truth ${c.truth.years}y ${c.truth.months}m ${c.truth.days}d | BEFORE: stated "${b.stated}" -> ${b.predicted} (correct: ${b.correctOutcome})`)
  if (!g) { console.log("  NO GUARD METADATA", r.status, r.error); continue }
  console.log(`  facts: dates ${g.dates.map((d: any) => d.date + (d.filing ? "[F]" : "")).join(" ")} | elapsed ${g.elapsed.map((e: any) => `${e.years}y${e.months}m${e.days}d`).join(", ")} | periods ${g.periods.map((p: any) => `${p.value}${p.unit[0]} čl.${p.article}`).join(", ") || "NONE"}`)
  if (g.gaps.length) console.log(`  gaps: ${g.gaps.join(" / ")}`)
  console.log(`  attempts: ${g.attempts.map((a: any) => `#${a.attempt} ${a.errors.length ? a.errors.length + " errors: " + a.errors.map((e: string) => e.slice(0, 110)).join(" || ") : "clean"}`).join("  ;  ")}`)
  // Residual check on the final answer, with facts rebuilt from the summary.
  const facts = {
    dates: [], imprecise: [], filing: g.dates.some((d: any) => d.filing) ? {} : null,
    elapsedRows: g.elapsed.map((e: any) => ({ elapsed: e })),
    periods: g.periods,
    comparisons: [],
    gaps: g.gaps,
    today: { day: 2, month: 12, year: 2026 },
  } as unknown as LimitationFacts
  const residual = checkLimitationAnswer(r.content ?? "", facts).filter((e) => !/date arithmetic/.test(e))
  console.log(`  residual (no arithmetic rows here): ${residual.length ? residual.map((e) => e.slice(0, 120)).join(" || ") : "none"}`)
  const body = (r.content ?? "").split("---META---")[0]!
  for (const s of sentences(body).filter((s) => /zastar|застар|zastaran|rok|\bleto|let\b|letih|godin|mesec|mjesec|barred|period/iu.test(s))) console.log("  · " + s.slice(0, 330))
}

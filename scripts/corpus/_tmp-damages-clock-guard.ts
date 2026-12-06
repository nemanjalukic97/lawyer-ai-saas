/**
 * READ-ONLY, no model calls. The damages boundary cases (_tmp-damages-clock-cases.ts) through the
 * production limitation code with the live anchor rows: dates parsed, filing date, elapsed rows,
 * the governing article's periods and every comparison, and what the guard says to a bare barred
 * conclusion that cites the governing article ("The claim is time-barred under čl. N.").
 *
 * Writes scripts/out/damages-clock-guard-2026-12-06.json; refuses to overwrite.
 */
import fs from "fs"
import path from "path"
import { fetchLimitationAnchor, governingSpec } from "../../lib/limitationAnchor"
import { buildLimitationFacts, checkLimitationIssues, formatLimitationFactsBlock, fmtDate } from "../../lib/predictionLimitation"
import { buildPredictionUserPrompt, type PredictionJurisdiction } from "../../lib/predictionPrompts"
import { allCases } from "./_tmp-damages-clock-cases"

const file = path.join(process.cwd(), "scripts", "out", "damages-clock-guard-2026-12-06.json")
const NOW = new Date(Date.UTC(2026, 11, 6))

async function main() {
  if (fs.existsSync(file)) throw new Error("exists " + file)
  const anchors = new Map<string, Awaited<ReturnType<typeof fetchLimitationAnchor>>>()
  const out = []
  for (const c of allCases()) {
    if (!anchors.has(c.jurisdiction)) anchors.set(c.jurisdiction, await fetchLimitationAnchor(c.jurisdiction))
    const anchor = anchors.get(c.jurisdiction)!
    const userPrompt = buildPredictionUserPrompt("civil", c.jurisdiction as PredictionJurisdiction, c.facts, "medium", "", c.context)
    const f = buildLimitationFacts(userPrompt, anchor, NOW, governingSpec(c.jurisdiction, "damages"))
    const g = f.governing
    const art = g?.article ?? "?"
    const barredIssues = checkLimitationIssues(`The claim is time-barred under čl. ${art}.`, f)
    const block = formatLimitationFactsBlock(f)
    const row = {
      id: c.id,
      truth: c.truth,
      dates: f.dates.map((d) => fmtDate(d) + (d === f.filing ? " (filing)" : "")),
      elapsed: f.elapsedRows.map((r) => `${fmtDate(r.from)} -> ${fmtDate(r.to)}: ${r.elapsed.years}y ${r.elapsed.months}m ${r.elapsed.days}d`),
      governing: g ? { article: g.article, heading: g.heading, rule: g.rule, periods: g.periods.map((p) => `${p.value} ${p.unit}`) } : null,
      governingMiss: f.governingMiss,
      comparisons: (g?.comparisons ?? []).map((x) => `${x.period.value}${x.period.unit[0]} from ${fmtDate(x.from)} ends ${fmtDate(x.ends)}: filing ${x.relation.toUpperCase()}`),
      guardOnBarred: barredIssues.length ? barredIssues.map((i) => i.kind) : "accepted",
      block,
    }
    out.push(row)
    console.log(`\n${row.id} truth=${row.truth} governing=čl.${art} ${row.governing?.periods.join("/")} rule=${row.governing?.rule}`)
    console.log("  dates: " + row.dates.join(", "))
    for (const e of row.elapsed) console.log("  elapsed " + e)
    for (const x of row.comparisons) console.log("  " + x)
    console.log("  guard on 'barred under čl. " + art + "': " + JSON.stringify(row.guardOnBarred))
  }
  fs.writeFileSync(file, JSON.stringify(out, null, 1))
  console.log("\nwrote " + file)
}
void main()

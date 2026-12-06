/**
 * READ-ONLY, no model calls. The changed limitation code (start dates, 15-year rule, insurance
 * arithmetic) on the live anchors:
 *  - 30 boundary cases: a bare "barred under čl. N", and a barred conclusion naming each date of the facts;
 *  - insurance probe in six jurisdictions;
 *  - 21 audit cases: a barred conclusion naming the case's own start date, and the truth by the
 *    governing period from that single date.
 * Usage: tsx _tmp-damages-start-guard.ts <audit-cases.json>. Writes
 * scripts/out/damages-start-guard-2026-12-06.json; refuses to overwrite.
 */
import fs from "fs"
import path from "path"
import { fetchLimitationAnchor, governingSpec } from "../../lib/limitationAnchor"
import { buildLimitationFacts, checkLimitationIssues, fmtDate, isEstablished, type LimitationFacts } from "../../lib/predictionLimitation"
import { buildPredictionUserPrompt, type PredictionJurisdiction } from "../../lib/predictionPrompts"
import type { LimitationClaimKind } from "../../lib/limitationClaim"
import { allCases } from "./_tmp-damages-clock-cases"
import { auditCases, insCases } from "./_tmp-damages-start-cases"

const file = path.join(process.cwd(), "scripts", "out", "damages-start-guard-2026-12-06.json")
const NOW = new Date(Date.UTC(2026, 11, 6))
const barredKinds = (f: LimitationFacts, text: string) => {
  const k = checkLimitationIssues(text, f).map((i) => i.kind).filter((x) => x.startsWith("barred"))
  return k.length ? k.join("+") : "accepted"
}

async function main() {
  if (fs.existsSync(file)) throw new Error("exists " + file)
  const anchors = new Map<string, Awaited<ReturnType<typeof fetchLimitationAnchor>>>()
  const anchor = async (j: string) => {
    if (!anchors.has(j)) anchors.set(j, await fetchLimitationAnchor(j))
    return anchors.get(j)!
  }
  const facts = async (j: string, caseType: "civil" | "commercial", text: string, ctx: string, kind: LimitationClaimKind) =>
    buildLimitationFacts(buildPredictionUserPrompt(caseType, j as PredictionJurisdiction, text, "medium", "", ctx), await anchor(j), NOW, governingSpec(j, kind))
  const out: Record<string, unknown[]> = { boundary: [], insurance: [], audit: [] }

  console.log("== boundary (bare | naming each date)")
  for (const c of allCases()) {
    const f = await facts(c.jurisdiction, "civil", c.facts, c.context, "damages")
    const g = f.governing!
    const bare = barredKinds(f, `The claim is time-barred under čl. ${g.article}.`)
    const named = g.starts.map((d) => [fmtDate(d), barredKinds(f, `The claim is time-barred under čl. ${g.article}, counted from ${fmtDate(d)}`)] as const)
    const row = { id: c.id, truth: c.truth, periods: g.periods.map((p) => p.value), status: g.status.map((s) => `${s.period.value}y:${s.status}`), bare, named }
    out.boundary!.push(row)
    console.log(`${c.id.padEnd(7)} ${c.truth.padEnd(10)} periods ${row.periods.join("/")} | ${row.status.join(" ")} | bare ${bare} | ${named.map(([d, k]) => `${d} ${k}`).join(" ; ")}`)
  }

  console.log("\n== insurance probe")
  for (const c of insCases()) {
    const f = await facts(c.jurisdiction, c.caseType, c.facts, c.context, "insurance")
    const g = f.governing
    const comps = (g?.comparisons ?? []).map((x) => `${x.period.value}y from ${fmtDate(x.start ?? x.from)} ends ${fmtDate(x.ends)} ${x.relation}`)
    const bare = g ? barredKinds(f, `The claim is time-barred under čl. ${g.article}.`) : "no governing"
    const named = g ? barredKinds(f, `The claim is time-barred under čl. ${g.article}, counted from 20.5.2021.`) : "no governing"
    out.insurance!.push({ id: c.id, article: g?.article, comps, bare, named, miss: f.governingMiss })
    console.log(`${c.id.padEnd(9)} čl.${g?.article} | ${comps.join(" ; ")} | bare ${bare} | named ${named}`)
  }

  console.log("\n== audit (single start date)")
  for (const c of auditCases(process.argv[2]!)) {
    const f = await facts(c.jurisdiction, c.caseType, c.facts, c.context, c.kind as LimitationClaimKind)
    const g = f.governing
    const d = f.elapsedRows[0]?.from
    const truth = g ? (g.status.some((s) => isEstablished(g, s)) ? "barred" : "not barred") : "no governing"
    const named = g && d ? barredKinds(f, `The claim is time-barred under čl. ${g.article}, counted from ${fmtDate(d)}`) : "-"
    out.audit!.push({ id: c.id, kind: c.kind, article: g?.article, starts: g?.starts.map((x) => fmtDate(x)), truth, named })
    console.log(`${c.id.padEnd(7)} ${c.kind.padEnd(10)} čl.${g?.article} starts ${g?.starts.length} | truth ${truth.padEnd(10)} | barred naming ${d ? fmtDate(d) : "-"}: ${named}`)
  }
  fs.writeFileSync(file, JSON.stringify(out, null, 1))
  console.log("\nwrote " + file)
}
void main()

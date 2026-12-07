/**
 * READ-ONLY, no model calls. Acceptance d (free part) for the invocation / per-delivery change
 * (2026-12-07): every final answer the guard accepted in the 2026-12-06 runs (start-date run, both
 * hedge runs) is checked again with the current checkLimitationIssues, on facts rebuilt as the bodies
 * built them, now with the jurisdiction. Lists each answer that passed before and is now flagged.
 * Usage: tsx _tmp-defence-recheck.ts <audit-cases.json> <dir holding the 2026-12-06 run files> [out name].
 * Writes scripts/out/defence-recheck-2026-12-07.json; refuses to overwrite.
 */
import fs from "fs"
import path from "path"
import { fetchLimitationAnchor, governingSpec } from "../../lib/limitationAnchor"
import { buildLimitationFacts, checkLimitationIssues } from "../../lib/predictionLimitation"
import { buildPredictionUserPrompt, type PredictionJurisdiction } from "../../lib/predictionPrompts"
import type { LimitationClaimKind } from "../../lib/limitationClaim"
import { allCases } from "./_tmp-damages-clock-cases"
import { auditCases, insCases } from "./_tmp-damages-start-cases"

const out = path.join(process.cwd(), "scripts", "out", process.argv[4] ?? "defence-recheck-2026-12-07.json")
const NOW = new Date(Date.UTC(2026, 11, 6))
type Res = { id: string; run: number; group?: string; content: string; guard?: { fallback?: boolean } }

async function main() {
  if (fs.existsSync(out)) throw new Error("exists " + out)
  const [casesFile, runDir] = process.argv.slice(2)
  const load = (name: string): Res[] => JSON.parse(fs.readFileSync(path.join(runDir!, name), "utf8")).results
  const anchors = new Map<string, Awaited<ReturnType<typeof fetchLimitationAnchor>>>()
  const anchor = async (j: string) => {
    if (!anchors.has(j)) anchors.set(j, await fetchLimitationAnchor(j))
    return anchors.get(j)!
  }
  type Case = { jurisdiction: string; caseType: "civil" | "commercial"; facts: string; context: string; kind: LimitationClaimKind }
  const boundary = new Map<string, Case>(allCases().map((c) => [c.id, { jurisdiction: c.jurisdiction, caseType: "civil", facts: c.facts, context: c.context, kind: "damages" }]))
  const ins = new Map<string, Case>(insCases().map((c) => [c.id, { ...c, kind: "insurance" as LimitationClaimKind }]))
  const audit = new Map<string, Case>(auditCases(casesFile!).map((c) => [c.id, { ...c, kind: c.kind as LimitationClaimKind }]))
  const rows: unknown[] = []
  let checked = 0
  for (const file of ["damages-start-run-2026-12-06.json", "damages-hedge-run-2026-12-06.json", "damages-hedge-run2-2026-12-06.json"]) {
    for (const r of load(file)) {
      if (!r.content || r.guard?.fallback) continue
      const c = r.group === "audit" ? audit.get(r.id) : r.group === "insurance" ? ins.get(r.id) : boundary.get(r.id)
      if (!c) throw new Error(`no case for ${file} ${r.id}`)
      const prompt = buildPredictionUserPrompt(c.caseType, c.jurisdiction as PredictionJurisdiction, c.facts, "medium", "", c.context)
      const f = buildLimitationFacts(prompt, await anchor(c.jurisdiction), NOW, governingSpec(c.jurisdiction, c.kind), c.jurisdiction)
      checked++
      const issues = checkLimitationIssues(r.content, f)
      if (!issues.length) continue
      const row = { file, id: r.id, run: r.run, group: r.group ?? "boundary", defenceRaised: f.defenceRaised, deliveriesKnown: f.governing?.deliveriesKnown ?? null, kinds: issues.map((i) => i.kind), messages: issues.map((i) => i.message) }
      rows.push(row)
      console.log(`\n## ${file.slice(0, 17)} ${r.id}#${r.run} ${row.group}: ${row.kinds.join(", ")}`)
      for (const m of row.messages) console.log("  - " + m.slice(0, 300))
    }
  }
  console.log(`\nchecked ${checked} accepted answers; now flagged ${rows.length}`)
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify({ when: "2026-12-07", checked, flagged: rows }, null, 1))
}
void main()

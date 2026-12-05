/**
 * READ-ONLY (database reads only). Re-checks every stored prediction-audit answer with the
 * current limitation checker and with an older copy of it, to measure what a checker change
 * catches and what it newly flags before any live call.
 *
 *   OLD_CHECKER=<path to an older predictionLimitation.ts> npx tsx scripts/corpus/_tmp-prediction-recheck.ts
 *
 * Facts are rebuilt the way the route builds them: the page's user prompt, the live anchor,
 * and the claim kind for the v5 claim runs. Writes scripts/out/prediction-recheck-<date>.json
 * (refuses to overwrite). Prints every answer whose barred/expiry kinds differ, with its
 * outcome section, for reading.
 */
import fs from "fs"
import path from "path"
import { pathToFileURL } from "url"
import { fetchLimitationAnchor, type LimitationAnchor } from "../../lib/limitationAnchor"
import { governingSpec, type LimitationClaimKind } from "../../lib/limitationClaim"
import { buildPredictionUserPrompt } from "../../lib/predictionPrompts"
import * as current from "../../lib/predictionLimitation"

const OUT = path.join(process.cwd(), "scripts", "out")
const outFile = path.join(OUT, process.env.RECHECK_OUT ?? "prediction-recheck-2026-12-02.json")
if (fs.existsSync(outFile)) throw new Error("refusing to overwrite " + outFile)

const RUNS: Array<[string, string, boolean]> = [
  ["pre-guard", "prediction-audit-results-2026-12-02.json", false],
  ["guard v1", "prediction-audit-results-guarded-2026-12-02.json", false],
  ["guard v2", "prediction-audit-results-anchored-2026-12-02.json", false],
  ["v3 run 1", "prediction-audit-results-anchored-v3-2026-12-02.json", false],
  ["v3 run 2", "prediction-audit-results-v3-run2-2026-12-02.json", false],
  ["v3 run 3", "prediction-audit-results-v3-run3-2026-12-02.json", false],
  ["v4 run 1", "prediction-audit-results-v4-run1-2026-12-02.json", false],
  ["v4 run 2", "prediction-audit-results-v4-run2-2026-12-02.json", false],
  ["v5 claim 1", "prediction-audit-results-v5-claim-run1-2026-12-02.json", true],
  ["v5 claim 2", "prediction-audit-results-v5-claim-run2-2026-12-02.json", true],
  ["v5 no claim", "prediction-audit-results-v5-noclaim-2026-12-02.json", false],
]
const CLAIM: Record<string, LimitationClaimKind> = { G: "general", D: "damages", C: "commercial" }
const outcome = (c: string) => c.split("---META---")[0]!.split(/\n\s*(?:2\)\s*)?(?:NIVO|RAZINA|STOPNJA)/u)[0]!.replace(/\s+/g, " ").trim()
const conclusionKinds = (kinds: string[]) => [...new Set(kinds.filter((k) => k !== "elapsed" && k !== "period"))].sort()

async function main() {
  const oldPath = process.env.OLD_CHECKER
  if (!oldPath) throw new Error("set OLD_CHECKER")
  const old = (await import(pathToFileURL(path.resolve(oldPath)).href)) as typeof current
  const cases = JSON.parse(fs.readFileSync(path.join(OUT, "prediction-audit-cases-2026-12-02.json"), "utf8")) as Array<any>
  const anchors = new Map<string, LimitationAnchor | null>()
  for (const j of new Set(cases.map((c) => c.jurisdiction as string))) anchors.set(j, await fetchLimitationAnchor(j))
  const now = new Date(Date.UTC(2026, 11, 2))
  const rows: any[] = []
  for (const [label, file, withClaim] of RUNS) {
    const f = path.join(OUT, file)
    if (!fs.existsSync(f)) continue
    for (const r of JSON.parse(fs.readFileSync(f, "utf8")).results as any[]) {
      const c = cases.find((x) => x.id === r.id)
      if (!c || !r.content) continue
      const userPrompt = buildPredictionUserPrompt(c.caseType, c.jurisdiction, c.facts, "medium", "", c.context)
      const spec = withClaim ? governingSpec(c.jurisdiction, CLAIM[c.kind]) : null
      const anchor = anchors.get(c.jurisdiction) ?? null
      const factsNew = current.buildLimitationFacts(userPrompt, anchor, now, spec)
      const factsOld = old.buildLimitationFacts(userPrompt, anchor, now, spec as never)
      const kNew = conclusionKinds(current.checkLimitationIssues(r.content, factsNew).map((i) => i.kind))
      const kOld = conclusionKinds(old.checkLimitationIssues(r.content, factsOld).map((i) => i.kind))
      rows.push({ run: label, id: r.id, truth: c.truth, old: kOld, new: kNew, changed: kOld.join() !== kNew.join(), messages: current.checkLimitationAnswer(r.content, factsNew), outcome: outcome(r.content) })
    }
  }
  fs.writeFileSync(outFile, JSON.stringify(rows, null, 1))
  const changed = rows.filter((r) => r.changed)
  console.log(`answers re-checked: ${rows.length}; conclusion kinds changed: ${changed.length}`)
  for (const r of changed) {
    console.log(`\n### ${r.run} ${r.id}  old [${r.old.join(",")}] -> new [${r.new.join(",")}]`)
    for (const m of r.messages) console.log(`  ! ${m.slice(0, 260)}`)
    console.log(`  ${r.outcome.slice(0, 700)}`)
  }
}
void main()

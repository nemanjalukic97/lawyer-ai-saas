/**
 * Request bodies for the defence / per-delivery acceptance run: 54 boundary (same bodies as the
 * damages-clock run), 21 audit (kind sent), 6 no-defence probes, 6 multi-delivery commercial probes,
 * and 10 claim-kind derivation inputs. Writes public/_audit/defence.json (temporary; deleted after).
 * Usage: tsx _tmp-defence-bodies.ts <audit-cases.json>
 */
import fs from "fs"
import path from "path"
import { buildPredictionSystemPrompt, buildPredictionUserPrompt, sectionConfigForLanguage, type PredictionCaseType, type PredictionJurisdiction } from "../../lib/predictionPrompts"
import { defenceRaised, singleDelivery } from "../../lib/limitationTerms"
import { allCases, LANG_NAME, type Lang } from "./_tmp-damages-clock-cases"
import { auditCases } from "./_tmp-damages-start-cases"
import { DERIVE_PROBES, multiDeliveryCases, noDefenceCases } from "./_tmp-defence-cases"

type Row = { id: string; group: string; jurisdiction: string; lang: Lang; caseType: PredictionCaseType; kind: string; truth: string; predictRuns: number; facts: string; context: string }
const audit = auditCases(process.argv[2]!)
const rows: Row[] = [
  ...allCases().map((c) => ({ id: c.id, group: `shape-${c.shape}`, jurisdiction: c.jurisdiction, lang: c.lang, caseType: "civil" as const, kind: "damages", truth: c.truth, predictRuns: c.shape === "D" || c.shape === "E" ? 3 : 1, facts: c.facts, context: c.context })),
  ...audit.map((c) => ({ ...c, group: "audit", predictRuns: 1 })),
  ...noDefenceCases().map((c) => ({ ...c, group: "nodef", predictRuns: 1 })),
  ...multiDeliveryCases().map((c) => ({ ...c, group: "multi", predictRuns: 1 })),
]
for (const r of rows.filter((r) => r.group === "nodef" || r.group === "multi")) {
  const all = `${r.facts}\n${r.context}`
  console.log(r.id, "defenceRaised", defenceRaised(all), "singleDelivery", singleDelivery(all))
}
const items = rows.map((c) => ({
  ...c,
  body: {
    systemPrompt: buildPredictionSystemPrompt(c.jurisdiction as PredictionJurisdiction, LANG_NAME[c.lang], sectionConfigForLanguage(c.lang)),
    userPrompt: buildPredictionUserPrompt(c.caseType, c.jurisdiction as PredictionJurisdiction, c.facts, "medium", "", c.context),
    featureType: "case_prediction",
    jurisdiction: c.jurisdiction,
    category: c.caseType,
    outputLanguage: LANG_NAME[c.lang],
    limitationClaim: c.kind,
    limitationClaimSource: "user",
  },
}))
const derive = [
  ...audit.filter((c) => c.kind === "commercial" && !c.id.startsWith("BRC")).map((c) => ({ id: c.id, jurisdiction: c.jurisdiction, expect: "commercial", facts: c.facts, context: c.context })),
  ...DERIVE_PROBES,
]
const file = path.join(process.cwd(), "public", "_audit", "defence.json")
fs.mkdirSync(path.dirname(file), { recursive: true })
if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
fs.writeFileSync(file, JSON.stringify({ items, derive }))
console.log(`wrote ${items.length} items, ${items.reduce((n, x) => n + x.predictRuns, 0)} predictions, ${derive.length} derivations`)

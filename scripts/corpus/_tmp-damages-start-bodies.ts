/**
 * Request bodies for the damages start-date acceptance run: the 54 boundary predictions (same cases
 * and bodies as _tmp-damages-clock-bodies.ts), the insurance probe (6) and the 21 audit cases, kind
 * sent as the user's. Writes public/_audit/damages-start.json (temporary; deleted after the run).
 * Usage: tsx _tmp-damages-start-bodies.ts <audit-cases.json>
 */
import fs from "fs"
import path from "path"
import { buildPredictionSystemPrompt, buildPredictionUserPrompt, sectionConfigForLanguage, type PredictionCaseType, type PredictionJurisdiction } from "../../lib/predictionPrompts"
import { allCases, LANG_NAME, type Lang } from "./_tmp-damages-clock-cases"
import { auditCases, insCases } from "./_tmp-damages-start-cases"

type Row = { id: string; group: string; jurisdiction: string; lang: Lang; caseType: PredictionCaseType; kind: string; truth: string; predictRuns: number; facts: string; context: string }
const rows: Row[] = [
  ...allCases().map((c) => ({ id: c.id, group: `shape-${c.shape}`, jurisdiction: c.jurisdiction, lang: c.lang, caseType: "civil" as const, kind: "damages", truth: c.truth, predictRuns: c.shape === "D" || c.shape === "E" ? 3 : 1, facts: c.facts, context: c.context })),
  ...insCases().map((c) => ({ ...c, group: "insurance", predictRuns: 1 })),
  ...auditCases(process.argv[2]!).map((c) => ({ ...c, group: "audit", predictRuns: 1 })),
]
const out = rows.map((c) => ({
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
const file = path.join(process.cwd(), "public", "_audit", "damages-start.json")
fs.mkdirSync(path.dirname(file), { recursive: true })
if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
fs.writeFileSync(file, JSON.stringify(out))
console.log(`wrote ${out.length} items, ${out.reduce((n, x) => n + x.predictRuns, 0)} predictions`)

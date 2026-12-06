/**
 * Request bodies for the hedge/expiry acceptance run (2026-12-06): shape E (3 runs per jurisdiction) and
 * shape A (1 run per jurisdiction), same bodies as the start-date run, 24 predictions. Kind
 * sent as the user's. Writes public/_audit/damages-hedge.json (temporary; deleted after the run).
 * Usage: tsx _tmp-damages-hedge-bodies.ts
 */
import fs from "fs"
import path from "path"
import { buildPredictionSystemPrompt, buildPredictionUserPrompt, sectionConfigForLanguage, type PredictionCaseType, type PredictionJurisdiction } from "../../lib/predictionPrompts"
import { allCases, LANG_NAME, type Lang } from "./_tmp-damages-clock-cases"

type Row = { id: string; group: string; jurisdiction: string; lang: Lang; caseType: PredictionCaseType; kind: string; truth: string; predictRuns: number; facts: string; context: string }
const rows: Row[] = [
  ...allCases().filter((c) => c.shape === "E" || c.shape === "A").map((c) => ({ id: c.id, group: `shape-${c.shape}`, jurisdiction: c.jurisdiction, lang: c.lang, caseType: "civil" as const, kind: "damages", truth: c.truth, predictRuns: c.shape === "E" ? 3 : 1, facts: c.facts, context: c.context })),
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
const file = path.join(process.cwd(), "public", "_audit", "damages-hedge.json")
fs.mkdirSync(path.dirname(file), { recursive: true })
if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
fs.writeFileSync(file, JSON.stringify(out))
console.log(`wrote ${out.length} items, ${out.reduce((n, x) => n + x.predictRuns, 0)} predictions`)

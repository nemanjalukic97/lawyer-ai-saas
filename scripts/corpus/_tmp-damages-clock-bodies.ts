/**
 * Request bodies for the damages boundary predictions (_tmp-damages-clock-cases.ts): kind sent as
 * "damages" (user), A/B/C one prediction each, D/E three. Writes public/_audit/damages-clock.json
 * (temporary, served by the dev server; deleted after the run). Refuses to overwrite.
 */
import fs from "fs"
import path from "path"
import { buildPredictionSystemPrompt, buildPredictionUserPrompt, sectionConfigForLanguage, type PredictionJurisdiction } from "../../lib/predictionPrompts"
import { allCases, LANG_NAME } from "./_tmp-damages-clock-cases"
const out = allCases().map((c) => ({
  ...c,
  predictRuns: c.shape === "D" || c.shape === "E" ? 3 : 1,
  body: {
    systemPrompt: buildPredictionSystemPrompt(c.jurisdiction as PredictionJurisdiction, LANG_NAME[c.lang], sectionConfigForLanguage(c.lang)),
    userPrompt: buildPredictionUserPrompt("civil", c.jurisdiction as PredictionJurisdiction, c.facts, "medium", "", c.context),
    featureType: "case_prediction",
    jurisdiction: c.jurisdiction,
    category: "civil",
    outputLanguage: LANG_NAME[c.lang],
    limitationClaim: "damages",
    limitationClaimSource: "user",
  },
}))
const file = path.join(process.cwd(), "public", "_audit", "damages-clock.json")
fs.mkdirSync(path.dirname(file), { recursive: true })
if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
fs.writeFileSync(file, JSON.stringify(out))
console.log(`wrote ${out.length} items, ${out.reduce((n, x) => n + x.predictRuns, 0)} predictions`)

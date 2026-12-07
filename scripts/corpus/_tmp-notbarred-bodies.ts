/**
 * Live exercise of the not_barred_run check (0586ffb): shape C of the damages boundary cases (3-year
 * period run from both dates, 5-year not), defence raised, all six jurisdictions, 3 runs each = 18.
 * Same bodies as the boundary run. Writes public/_audit/notbarred.json (temporary; deleted after).
 */
import fs from "fs"
import path from "path"
import { buildPredictionSystemPrompt, buildPredictionUserPrompt, sectionConfigForLanguage, type PredictionJurisdiction } from "../../lib/predictionPrompts"
import { allCases, LANG_NAME } from "./_tmp-damages-clock-cases"

const items = allCases().filter((c) => c.shape === "C").map((c) => ({
  id: c.id, group: "shape-C", jurisdiction: c.jurisdiction, lang: c.lang, kind: "damages", truth: c.truth, predictRuns: 3, facts: c.facts, context: c.context,
  body: {
    systemPrompt: buildPredictionSystemPrompt(c.jurisdiction as PredictionJurisdiction, LANG_NAME[c.lang], sectionConfigForLanguage(c.lang)),
    userPrompt: buildPredictionUserPrompt("civil", c.jurisdiction as PredictionJurisdiction, c.facts, "medium", "", c.context),
    featureType: "case_prediction", jurisdiction: c.jurisdiction, category: "civil", outputLanguage: LANG_NAME[c.lang],
    limitationClaim: "damages", limitationClaimSource: "user",
  },
}))
const file = path.join(process.cwd(), "public", "_audit", "notbarred.json")
fs.mkdirSync(path.dirname(file), { recursive: true })
if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
fs.writeFileSync(file, JSON.stringify({ items, derive: [] }))
console.log(`wrote ${items.length} items, ${items.reduce((n, x) => n + x.predictRuns, 0)} predictions`)

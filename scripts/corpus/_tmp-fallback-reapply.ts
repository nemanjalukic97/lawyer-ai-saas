/**
 * READ-ONLY (database reads only). Applies the current fallback to stored answers whose fallback
 * fired, and prints what the user would read, whole. The stored answers are already rewritten, so
 * their outcome section is the old statement; every other section is the model's own text.
 *
 *   FALLBACK_FILE=prediction-audit-results-v6-noclaim-2026-12-02.json npx tsx scripts/corpus/_tmp-fallback-reapply.ts
 */
import fs from "fs"
import path from "path"
import { fetchLimitationAnchor } from "../../lib/limitationAnchor"
import { applyLimitationFallbackDetailed, buildLimitationFacts } from "../../lib/predictionLimitation"
import { buildPredictionSystemPrompt, buildPredictionUserPrompt, sectionConfigForLanguage } from "../../lib/predictionPrompts"

const LANG_NAME = { sr: "Serbian", hr: "Croatian", bs: "Bosnian", me: "Montenegrin", sl: "Slovenian" } as const

async function main() {
  const OUT = path.join(process.cwd(), "scripts", "out")
  const file = process.env.FALLBACK_FILE
  if (!file) throw new Error("set FALLBACK_FILE")
  const cases = JSON.parse(fs.readFileSync(path.join(OUT, "prediction-audit-cases-2026-12-02.json"), "utf8")) as any[]
  const results = JSON.parse(fs.readFileSync(path.join(OUT, file), "utf8")).results as any[]
  for (const r of results.filter((x) => x.rag?.limitationGuard?.fallback)) {
    const c = cases.find((x) => x.id === r.id)
    const lang = c.lang as keyof typeof LANG_NAME
    const systemPrompt = buildPredictionSystemPrompt(c.jurisdiction, LANG_NAME[lang], sectionConfigForLanguage(lang))
    const userPrompt = buildPredictionUserPrompt(c.caseType, c.jurisdiction, c.facts, "medium", "", c.context)
    const facts = buildLimitationFacts(userPrompt, await fetchLimitationAnchor(c.jurisdiction), new Date(Date.UTC(2026, 11, 2)))
    const { content, removed } = applyLimitationFallbackDetailed(r.content, facts, systemPrompt, LANG_NAME[lang])
    console.log(`\n==================== ${r.id} (${file}) — removed ${removed.length}`)
    for (const s of removed) console.log(`  [removed] ${s}`)
    console.log("-------------------- what the user reads")
    console.log(content.split("---META---")[0]!.trim())
  }
}
void main()

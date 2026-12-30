/**
 * The citation rules (2026-12-30): cite only what the article says, and name a gap without filling it.
 * The rules before them demanded a citation on every legal sentence and gave two wrong sample articles.
 */
import test from "node:test"
import assert from "node:assert/strict"
import type { LegalChunk, RagResult } from "./legalRag"
import { buildLimitationFacts, checkLimitationIssues, isUnhedgedBarred } from "./predictionLimitation"
import { buildPredictionSystemPrompt, sectionConfigForLanguage } from "./predictionPrompts"

process.env.OPENAI_API_KEY ??= "test"
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost"
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test"

const chunk = (article: string, is_excerpt = false): LegalChunk =>
  ({ id: article, jurisdiction: "serbia", law_name: "ЗАКОН о раду", law_name_local: "ЗАКОН о раду", law_category: "labor", article_num: article, paragraph_num: null, text: "текст", text_local: "текст", source_url: null, similarity: 0.6, is_excerpt }) as LegalChunk

const rag = (confidence: RagResult["confidence"], chunks: LegalChunk[]) =>
  ({ chunks, contextBlock: "PROVISIONS", confidence, topSimilarity: 0.6, hasStrongMatch: true }) as unknown as RagResult

const noCases = { cases: [], confidence: "none", topSimilarity: 0 } as never

async function answerPrompts(): Promise<string[]> {
  const { buildCombinedRagPrompt, buildRagSystemPrompt } = await import("./legalRag")
  const out: string[] = []
  for (const conf of ["high", "medium", "low"] as const)
    for (const mode of ["extracted", "auto"] as const)
      for (const chunks of [[chunk("30")], [chunk("30"), chunk("7", true)]]) {
        out.push(buildCombinedRagPrompt("base", rag(conf, chunks), noCases, "serbia", "Serbian", mode, { allowUncitedFactualFactors: true }))
        out.push(buildRagSystemPrompt("base", rag(conf, chunks), "serbia", "Serbian", mode))
      }
  return out
}

test("every answer prompt carries the rules, names a gap, and demands no citation", async () => {
  const { CITATION_RULES } = await import("./legalRag")
  for (const p of await answerPrompts()) {
    assert.ok(p.includes(CITATION_RULES))
    assert.ok(p.includes("The provided articles do not cover this point."))
    assert.ok(p.includes("no rule, no article number, no period, no amount and no deadline, from memory or otherwise"))
    assert.doesNotMatch(p, /MUST end with a citation|needs its own citation|without citations are forbidden|NO CITATION = INVALID|at least one citation|CITATION REQUIRED|must cite its source|do not make that claim/i)
  }
})

test("the rules show no sample article number for the model to copy", async () => {
  for (const p of await answerPrompts()) {
    const rules = p.slice(p.indexOf("=== MANDATORY RULES"))
    assert.ok(rules.length > 500)
    assert.doesNotMatch(rules, /(?:Član|Članak|Člen|Article|čl\.)\s*\d/i)
  }
})

test("a drafted document is never told to write the gap sentence", async () => {
  const { buildCombinedRagPrompt } = await import("./legalRag")
  const p = buildCombinedRagPrompt("base", rag("medium", [chunk("30")]), noCases, "serbia", "Serbian", "drafting")
  assert.doesNotMatch(p, /do not cover this point|name the gap/)
  assert.match(p, /contracts do not contain citations/)
})

test("the prediction prompt asks for a citation only where an article states the rule", () => {
  const p = buildPredictionSystemPrompt("serbia", "Serbian", sectionConfigForLanguage("sr"))
  assert.ok(p.includes("A factor does not need a citation."))
  assert.ok(p.includes("name the gap and do not describe the mechanism"))
  assert.doesNotMatch(p, /^- Cite the highest-ranked/m)
})

test("an answer that cites nothing is valid; a number that was not provided is not", async () => {
  const { validateCitations } = await import("./legalRag")
  const gap = "Dostavljeni članovi ne pokrivaju ovo pitanje. Otvoreno je da li je potrebna overa. Proverite pre nego što se oslonite na odgovor."
  for (const chunks of [[chunk("30")], [chunk("7", true)], [chunk("30"), chunk("7", true)]]) {
    const v = validateCitations(gap, chunks, "extracted")
    assert.equal(v.valid, true)
    assert.equal(v.citedArticles.length, 0)
    const wrong = validateCitations("(Član 488, Zakon)", chunks, "extracted")
    assert.equal(wrong.valid, false)
    assert.deepEqual(wrong.invalidCitations, ["488"])
  }
  assert.equal(validateCitations("(Član 7, Zakon)", [chunk("7", true)], "extracted").valid, false)
})

test("the limitation guard does not read a named gap as a conclusion", () => {
  const law = "ЗАКОН о облигационим односима"
  const art = { ...chunk("371"), law_name: law, law_name_local: law, text_local: "Општи рок застарелости\nЧлан 371.\nПотраживања застаревају за десет година, ако законом није одређен неки други рок застарелости." } as LegalChunk
  const f = buildLimitationFacts("Rok za vraćanje bio je 1.6.2022. Tužba je podneta 15.10.2026.", { law, chunks: [art] }, new Date(Date.UTC(2026, 11, 2)))
  assert.ok(f.periods.length > 0)
  const gaps = [
    "Dostavljeni članovi ne pokrivaju ovo pitanje. Otvoreno je da li je potraživanje zastarelo. Proverite pre nego što se oslonite na odgovor.",
    "Dostavljeni članci ne pokrivaju ovo pitanje. Otvoreno je je li tražbina zastarjela. Provjerite prije nego što se oslonite na odgovor.",
    "Dostavljeni članovi ne pokrivaju ovo pitanje. Otvoreno je pitanje da li je zastara prekinuta. Provjerite prije nego što se oslonite na odgovor.",
    "Dostavljeni članovi ne pokrivaju ovo pitanje. Nije jasno koji rok zastarjelosti važi za ovo potraživanje. Provjerite prije nego što se oslonite na odgovor.",
    "Predloženi členi ne pokrivajo te točke. Odprto je vprašanje, ali je terjatev zastarala. Preverite, preden se zanesete na odgovor.",
    "The provided articles do not cover this point. The open question is whether the claim is time-barred. Check it before relying on the answer.",
  ]
  for (const g of gaps) assert.deepEqual(checkLimitationIssues(`ISHOD\n${g}`, f), [], g)
})

test("a conclusion beside a question is still read as a conclusion", () => {
  for (const s of [
    "Potraživanje je zastarelo, ali je otvoreno da li je tuženi platio.",
    "Pitanje je da li je dug priznat, a potraživanje je zastarelo.",
    "Tuženi je priznao dug, ali je potraživanje zastarelo.",
    "Otvoreno je da li je dug priznat; potraživanje je zastarelo.",
    "Odprto je vprašanje pripoznave, terjatev je zastarala.",
    "It is open whether the debt was acknowledged, and the claim is time-barred.",
  ]) assert.equal(isUnhedgedBarred(s), true, s)
})

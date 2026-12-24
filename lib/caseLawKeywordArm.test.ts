/**
 * The case-law keyword search is off on five pages and unchanged elsewhere.
 * No network: fetch is replaced, and the test looks at which calls were made.
 * Run: npx tsx --test lib/caseLawKeywordArm.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { runsCaseLawKeywordArm } from "./caseLawKeywordArm"

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://stub.test"
process.env.SUPABASE_SERVICE_ROLE_KEY = "stub"
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "stub"
process.env.OPENAI_API_KEY = "stub"

const decision = {
  id: "d1", jurisdiction: "serbia", court: "Vrhovni sud", court_level: "supreme",
  case_number: "Rev 1/2020", decision_date: "2020-01-01", legal_area: "civil",
  legal_question: "naknada štete", court_position: "p", reasoning: "r",
  keywords: [], related_articles: [], headnote: null, outcome: null,
  source_url: null, similarity: 0.7,
}

async function run(query: string, options: Record<string, unknown>) {
  const calls: Array<{ url: string; body: string }> = []
  const real = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    calls.push({ url, body: String(init?.body ?? "") })
    const data = url.includes("/embeddings")
      ? { object: "list", model: "m", data: [{ object: "embedding", index: 0, embedding: Array(1536).fill(0.01) }], usage: { prompt_tokens: 1, total_tokens: 1 } }
      : [decision]
    return new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } })
  }) as typeof fetch
  try {
    const { retrieveCaseLawContext } = await import("./legalRag")
    const result = await retrieveCaseLawContext(query, "serbia", options)
    const count = (part: string) => calls.filter((c) => c.url.includes(part)).length
    return { result, keyword: count("search_case_law_keyword"), vector: count("match_case_law") }
  } finally {
    globalThis.fetch = real
  }
}

test("off for predictions, document analysis, redline, contracts and Generate, on for research", () => {
  for (const f of ["case_prediction", "document_analysis", "contract_generation", "document_generation"]) {
    assert.equal(runsCaseLawKeywordArm(f), false, f)
  }
  assert.equal(runsCaseLawKeywordArm("legal_research"), true)
})

test("the research page's call, which passes no switch, still searches by keyword", async () => {
  const r = await run("naknada štete", { legalAreaMode: "filter" })
  assert.equal(r.keyword, 1)
  assert.ok(r.vector >= 1)
  assert.equal(r.result.cases[0].matchChannel, "both")
})

test("switched off, only the vector search runs and its decisions come back", async () => {
  const r = await run("naknada štete", { legalAreaMode: "hint", keywordArm: false })
  assert.equal(r.keyword, 0)
  assert.ok(r.vector >= 1)
  assert.equal(r.result.cases.length, 1)
  assert.equal(r.result.cases[0].matchChannel, "vector")
  assert.equal(r.result.timing?.keywordTimedOut, false)
})

test("the extra search for a question about which court has jurisdiction follows the switch", async () => {
  const q = "Koji je sud stvarno nadležan?"
  assert.ok((await run(q, { legalAreaMode: "hint" })).keyword > 1)
  assert.equal((await run(q, { legalAreaMode: "hint", keywordArm: false })).keyword, 0)
})

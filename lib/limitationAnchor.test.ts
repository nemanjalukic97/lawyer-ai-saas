/**
 * Run: npx tsx --test lib/limitationAnchor.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import dotenv from "dotenv"

dotenv.config({ path: ".env.local" })

test("the term articles are every article of the ranges the program's limitation sentence cites", async () => {
  const { limitationTermArticleNumbers } = await import("./limitationAnchor")
  const { establishedBarredText, LIMITATION_ARTICLES } = await import("./limitationTerms")
  const { extractArticleReferences } = await import("./legalRag")
  const lang = { serbia: "sr", bih_rs: "sr", bih_fbih: "bs", montenegro: "me", croatia: "hr", slovenia: "sl" } as const
  for (const [jurisdiction, x] of Object.entries(LIMITATION_ARTICLES)) {
    const sentence = establishedBarredText(lang[jurisdiction as keyof typeof lang], jurisdiction, "999", ["1.1.2020."], true)
    const cited = new Set(extractArticleReferences(sentence))
    const terms = limitationTermArticleNumbers(jurisdiction)
    for (const n of terms) assert.ok(cited.has(n), `${jurisdiction}: ${n} is cited by "${sentence}"`)
    // what the sentence cites beyond the ranges: the governing article and the waiver
    assert.deepEqual([...cited].filter((n) => !terms.includes(n)).sort(), ["999", x.waiver].sort(), jurisdiction)
  }
  assert.deepEqual(limitationTermArticleNumbers("serbia").slice(0, 3), ["381", "382", "383"])
  assert.equal(limitationTermArticleNumbers("serbia").length, 13)
  assert.equal(limitationTermArticleNumbers("montenegro").length, 12)
  assert.deepEqual(limitationTermArticleNumbers("bih_brcko"), [])
})

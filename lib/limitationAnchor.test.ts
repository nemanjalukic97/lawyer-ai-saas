/**
 * Run: npx tsx --test lib/limitationAnchor.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import dotenv from "dotenv"

dotenv.config({ path: ".env.local" })

test("every article the program's limitation sentence cites, except the governing one, is a term article", async () => {
  const { limitationTermArticleNumbers } = await import("./limitationAnchor")
  const { establishedBarredText, LIMITATION_ARTICLES } = await import("./limitationTerms")
  const { extractArticleReferences } = await import("./legalRag")
  const lang = { serbia: "sr", bih_rs: "sr", bih_fbih: "bs", montenegro: "me", croatia: "hr", slovenia: "sl" } as const
  for (const [jurisdiction, x] of Object.entries(LIMITATION_ARTICLES)) {
    const terms = limitationTermArticleNumbers(jurisdiction)
    for (const defenceRaised of [true, false]) {
      const sentence = establishedBarredText(lang[jurisdiction as keyof typeof lang], jurisdiction, "999", ["1.1.2020."], defenceRaised)
      const cited = extractArticleReferences(sentence)
      // the governing article is a period article, added to the sources by the anchor
      assert.deepEqual(cited.filter((n) => !terms.includes(n)), ["999"], `${jurisdiction} defenceRaised=${defenceRaised}: "${sentence}"`)
      assert.ok(cited.includes(x.waiver), `${jurisdiction}: waiver ${x.waiver} cited`)
      if (!defenceRaised) assert.ok(cited.includes(x.invoke), `${jurisdiction}: invoke ${x.invoke} cited`)
    }
  }
  assert.deepEqual(limitationTermArticleNumbers("serbia").slice(0, 4), ["360", "366", "381", "382"])
  assert.equal(limitationTermArticleNumbers("serbia").length, 15)
  assert.equal(limitationTermArticleNumbers("montenegro").length, 14)
  assert.deepEqual(limitationTermArticleNumbers("bih_brcko"), [])
})

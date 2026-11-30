/**
 * Run: npx tsx --test lib/researchStarterQueries.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { findReflexMismatches, resolveContractDialect } from "./contractDialect"
import { DIALECT_PAIRS } from "./dialectPairs"
import {
  RESEARCH_STARTER_QUERIES,
  STATUTE_LANGUAGE,
  starterJurisdiction,
  starterQueriesFor,
  toDbJurisdiction,
  type ResearchJurisdictionId,
} from "./researchStarterQueries"

const JURISDICTIONS = Object.keys(RESEARCH_STARTER_QUERIES) as ResearchJurisdictionId[]

const queries = (list: { query: string }[]) => list.map((item) => item.query)

test("the examples follow the selected jurisdiction, not the profile", () => {
  // The defect: an RS profile selecting Serbia was offered zastarjelost.
  assert.deepEqual(queries(starterQueriesFor("serbia", "bih_rs")), queries(RESEARCH_STARTER_QUERIES.serbia))
  assert.ok(queries(starterQueriesFor("serbia", "bih_rs")).includes("zastarelost potraživanja"))
  assert.deepEqual(queries(starterQueriesFor("slovenia", "serbia")), queries(RESEARCH_STARTER_QUERIES.slovenia))
  assert.deepEqual(queries(starterQueriesFor("bih_federation", null)), queries(RESEARCH_STARTER_QUERIES.bih_fbih))
  // "all" falls back to the profile, then to the default.
  assert.deepEqual(queries(starterQueriesFor("all", "bih_rs")), queries(RESEARCH_STARTER_QUERIES.bih_rs))
  assert.deepEqual(queries(starterQueriesFor("all", "bih_fbih")), queries(RESEARCH_STARTER_QUERIES.bih_fbih))
  assert.deepEqual(queries(starterQueriesFor("all", null)), queries(RESEARCH_STARTER_QUERIES.serbia))
})

test("a chip keeps an explicit selection and searches it", () => {
  assert.equal(starterJurisdiction("serbia", "bih_rs"), "serbia")
  assert.equal(starterJurisdiction("bih_federation", "serbia"), "bih_federation")
  assert.equal(starterJurisdiction("all", "bih_fbih"), "bih_federation")
  assert.equal(starterJurisdiction("all", null), "all")
})

test("toDbJurisdiction inverts the UI ids", () => {
  assert.equal(toDbJurisdiction("bih_federation"), "bih_fbih")
  assert.equal(toDbJurisdiction("serbia"), "serbia")
  assert.equal(toDbJurisdiction("all"), null)
  assert.equal(toDbJurisdiction("nowhere"), null)
})

test("each jurisdiction's examples are in the reflex resolveContractDialect gives it", () => {
  const surfaces = DIALECT_PAIRS.flatMap((pair) => [
    { word: pair.ije, reflex: "ijekavian" as const },
    { word: pair.eka, reflex: "ekavian" as const },
  ])
  for (const j of JURISDICTIONS) {
    const { reflex } = resolveContractDialect(STATUTE_LANGUAGE[j], j)
    for (const query of queries(RESEARCH_STARTER_QUERIES[j])) {
      if (reflex === null) continue
      assert.deepEqual(findReflexMismatches(query, reflex), [], `${j}: ${query}`)
      const words = query.toLocaleLowerCase().split(/\s+/)
      for (const { word, reflex: side } of surfaces) {
        if (side !== reflex) assert.equal(words.includes(word), false, `${j}: ${query} has ${side} ${word}`)
      }
      // The root behind the defect, which neither list above holds.
      const wrongRoot = reflex === "ekavian" ? "zastarj" : "zastarel"
      assert.equal(query.includes(wrongRoot), false, `${j}: ${query}`)
    }
  }
})

test("the reflex split is the one the contract generator uses", () => {
  const reflexOf = (j: ResearchJurisdictionId) => resolveContractDialect(STATUTE_LANGUAGE[j], j).reflex
  assert.equal(reflexOf("serbia"), "ekavian")
  for (const j of ["bih_rs", "bih_fbih", "bih_brcko", "montenegro", "croatia"] as const) {
    assert.equal(reflexOf(j), "ijekavian", j)
  }
  assert.equal(reflexOf("slovenia"), null)
})

test("Slovenia is offered Slovenian, not the Serbian default", () => {
  const slovenian = queries(RESEARCH_STARTER_QUERIES.slovenia)
  assert.deepEqual(slovenian, ["odpovedni rok", "zastaranje terjatev", "podjemna pogodba"])
  for (const query of queries(RESEARCH_STARTER_QUERIES.serbia)) {
    assert.equal(slovenian.includes(query), false, query)
  }
})

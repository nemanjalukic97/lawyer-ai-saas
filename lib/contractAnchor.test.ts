/**
 * Run: npx tsx --test lib/contractAnchor.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { CONTRACT_ANCHORS, contractAnchor, contractRetrievalPlan } from "./contractAnchor"

const JURISDICTIONS = ["serbia", "croatia", "bih_fbih", "bih_rs", "bih_brcko", "montenegro", "slovenia"]
const TYPES = ["employment", "service", "sales", "lease", "nda", "partnership"]
const UNMAPPED = [
  "bih_brcko/service",
  "bih_brcko/sales",
  "bih_brcko/lease",
  "bih_brcko/nda",
  "bih_brcko/partnership",
  "serbia/partnership",
  "bih_fbih/partnership",
  "bih_rs/partnership",
]
const PROMPT = "Document: Employment Contract.\nGoverning jurisdiction: …"

test("the eight pairs with no governing act keep today's call", () => {
  for (const key of UNMAPPED) {
    const [j, t] = key.split("/")
    assert.equal(contractAnchor(t, j), null, key)
    assert.deepEqual(contractRetrievalPlan(t, j, PROMPT), { query: PROMPT, restrictTo: null, anchored: false }, key)
  }
})

test("every other pair is anchored: 34 of 42", () => {
  let anchored = 0
  for (const j of JURISDICTIONS) {
    for (const t of TYPES) {
      const plan = contractRetrievalPlan(t, j, PROMPT)
      if (UNMAPPED.includes(`${j}/${t}`)) continue
      assert.equal(plan.anchored, true, `${j}/${t}`)
      assert.notEqual(plan.query, PROMPT)
      anchored++
    }
  }
  assert.equal(anchored, 34)
})

test("entries are well formed", () => {
  for (const [j, byType] of Object.entries(CONTRACT_ANCHORS)) {
    for (const [t, entry] of Object.entries(byType)) {
      assert.ok(entry && entry.name.trim().length > 0, `${j}/${t} name`)
      assert.ok(entry!.ranges.length > 0, `${j}/${t} ranges`)
      for (const r of entry!.ranges) {
        assert.ok(r.law.trim().length > 0, `${j}/${t} law`)
        assert.ok(Number.isInteger(r.from) && r.from >= 1, `${j}/${t} from`)
        assert.ok(r.to === null || (Number.isInteger(r.to) && r.to >= r.from), `${j}/${t} to`)
      }
    }
  }
})

test("unknown type, unknown jurisdiction, missing key: no anchor", () => {
  assert.equal(contractAnchor("power_of_attorney", "serbia"), null)
  assert.equal(contractAnchor("employment", "kosovo"), null)
  assert.equal(contractAnchor(null, "serbia"), null)
  assert.equal(contractAnchor("employment", null), null)
  assert.equal(contractAnchor("toString", "serbia"), null)
})

test("Slovenian residential lease: OZ zakup plus SZ-1 VI, ending at 114", () => {
  const e = contractAnchor("lease", "slovenia")!
  const sz = e.ranges.find((r) => r.law === "Stanovanjski zakon (SZ-1)")
  assert.deepEqual(sz, { law: "Stanovanjski zakon (SZ-1)", from: 83, to: 114 })
  assert.ok(e.ranges.some((r) => r.law === "Obligacijski zakonik (OZ)" && r.from === 587 && r.to === 618))
})

test("Croatian NDA: the trade-secret act first, then the obligations general part", () => {
  const e = contractAnchor("nda", "croatia")!
  assert.equal(e.ranges[0]!.law, "Zakon o zaštiti neobjavljenih informacija s tržišnom vrijednosti")
  assert.equal(e.ranges[0]!.to, null)
  assert.deepEqual(e.ranges[1], { law: "Zakon o obveznim odnosima", from: 1, to: 375 })
})

test("Serbian NDA: the trade-secret act", () => {
  assert.equal(contractAnchor("nda", "serbia")!.ranges[0]!.law, "ЗАКОН о заштити пословне тајне")
})

test("FBiH employment covers 20–34, where 20a sits (compared on the leading integer)", () => {
  const e = contractAnchor("employment", "bih_fbih")!
  assert.equal(e.ranges.length, 1)
  assert.equal(e.ranges[0]!.from, 20)
  assert.equal(e.ranges[0]!.to, 34)
})

test("Montenegrin lease spans general zakup and zakup stana", () => {
  assert.deepEqual(contractAnchor("lease", "montenegro")!.ranges, [{ law: "ZAKON O OBLIGACIONIM ODNOSIMA", from: 595, to: 636 }])
})

/**
 * Dialect decided from language AND jurisdiction, and the mixing check.
 * Run: npx tsx --test lib/contractDialect.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"

import { findReflexMismatches, resolveContractDialect } from "./contractDialect"
import { prepareContractRequest } from "./contractGeneration"
import { validateContractDocument } from "./contractDocument"

test("Serbian is ijekavian in RS, FBiH, Brčko and Montenegro; ekavian in Serbia", () => {
  assert.equal(resolveContractDialect("sr", "bih_rs").reflex, "ijekavian")
  assert.equal(resolveContractDialect("sr", "montenegro").reflex, "ijekavian")
  assert.equal(resolveContractDialect("sr", "bih_fbih").reflex, "ijekavian")
  assert.equal(resolveContractDialect("sr", "bih_brcko").reflex, "ijekavian")
  assert.equal(resolveContractDialect("sr", "serbia").reflex, "ekavian")
  assert.equal(resolveContractDialect("sr", "bih_rs").amountLocale, "sr-ijekavian")
  assert.equal(resolveContractDialect("sr", "serbia").amountLocale, "sr")
})

test("other languages do not depend on the jurisdiction", () => {
  for (const j of ["serbia", "bih_rs", "croatia"] as const) {
    assert.equal(resolveContractDialect("bs", j).reflex, "ijekavian")
    assert.equal(resolveContractDialect("hr", j).reflex, "ijekavian")
    assert.equal(resolveContractDialect("sl", j).reflex, null)
    assert.equal(resolveContractDialect("en", j).reflex, null)
  }
})

test("one decision drives prompt and amount words together", () => {
  const base = {
    documentKind: "Lease/Rental Agreement",
    documentKey: "lease",
    secondaryJurisdiction: null,
    language: "sr" as const,
    documentNumber: "",
    placeOfSigning: "Bijeljina",
    date: "2026-11-24",
    currency: "BAM" as const,
    details: [{ label: "Landlord address", value: "Mjesečeva 4, Bijeljina" }],
    amounts: [{ key: "monthlyRent", label: "Monthly rent", raw: "200" }],
    courtVenue: "",
  }
  const rs = prepareContractRequest({ ...base, jurisdiction: "bih_rs" })
  assert.equal(rs.amounts.monthlyRent, "200,00 KM (dvjesta konvertibilnih maraka)")
  assert.match(rs.systemPrompt, /Serbian, ijekavian pronunciation/)
  assert.match(rs.systemPrompt, /IJEKAVIAN pronunciation throughout: prije/)
  assert.equal(rs.validation.reflex, "ijekavian")
  assert.ok(rs.validation.reflexAllow?.includes("mjesečeva"))

  const rsd = prepareContractRequest({ ...base, jurisdiction: "serbia", currency: "RSD" })
  assert.equal(rsd.amounts.monthlyRent, "200,00 RSD (dvesta dinara)")
  assert.match(rsd.systemPrompt, /Serbian, ekavian pronunciation/)
  assert.equal(rsd.validation.reflex, "ekavian")
})

test("mixing is found in both directions; words in both variants pass", () => {
  const mixed = "Zakupac plaća mjesečno, a obaveštenje dostavlja pre roka u dva istovetna primerka."
  assert.deepEqual(
    findReflexMismatches(mixed, "ijekavian").map((m) => m.word),
    ["obaveštenje", "pre", "istovetna", "primerka"],
  )
  assert.deepEqual(findReflexMismatches(mixed, "ekavian").map((m) => m.word), ["mjesečno"])
  const neutral = "U roku od 30 dana, uslovi i procenat vremena ostaju isti."
  assert.deepEqual(findReflexMismatches(neutral, "ijekavian"), [])
  assert.deepEqual(findReflexMismatches(neutral, "ekavian"), [])
})

test("words the user typed are exempt", () => {
  const allow = new Set(["mjesečeva"])
  assert.deepEqual(findReflexMismatches("Stan u ulici Mjesečeva 4.", "ekavian", allow), [])
})

test("the validator rejects a mixed contract and names the fix", () => {
  const doc = {
    documentNumber: null,
    place: "Bijeljina",
    date: "24.11.2026.",
    legalBasis: null,
    title: "Ugovor o zakupu",
    parties: [
      { role: "zakupodavac", name: "Marko Marković", address: "Njegoševa 12, Bijeljina" },
      { role: "zakupac", name: "Jovana Petrović", address: "Ugljevik" },
    ],
    recital: null,
    articles: [
      { number: 1, rubrika: "Trajanje", body: "Ugovor se zaključuje na 12 mjeseci." },
      { number: 2, rubrika: "Izmene ugovora", body: "Izmjene se vrše pismeno, pre isteka roka." },
    ],
    signatories: [
      { role: "Zakupodavac", name: "Marko Marković" },
      { role: "Zakupac", name: "Jovana Petrović" },
    ],
    closing: null,
  }
  const r = validateContractDocument(doc, { requiredAmountKeys: [], reflex: "ijekavian" })
  assert.ok("errors" in r)
  if (!("errors" in r)) return
  const all = r.errors.join("\n")
  assert.match(all, /article 2 uses the ekavian form "Izmene"; .* write "izmjen…"/)
  assert.match(all, /article 2 uses the ekavian form "pre"; .* write "prije"/)
  assert.doesNotMatch(all, /mjeseci/)
  const ok = validateContractDocument(
    { ...doc, articles: [doc.articles[0], { ...doc.articles[1], rubrika: "Izmjene ugovora", body: "Izmjene se vrše pismeno, prije isteka roka." }] },
    { requiredAmountKeys: [], reflex: "ijekavian" },
  )
  assert.ok(ok.ok)
})

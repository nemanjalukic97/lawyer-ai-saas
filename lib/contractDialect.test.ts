/**
 * Dialect decided from language AND jurisdiction, and the mixing check.
 * Run: npx tsx --test lib/contractDialect.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"

import { findReflexMismatches, findVarietyMismatches, resolveContractDialect } from "./contractDialect"
import { amountInWords } from "./amountInWords"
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

/* ---------------- variety: future tense ---------------- */

const futures = (text: string, variety: "serbian" | "bosnian" | "croatian") =>
  findVarietyMismatches(text, variety, null).filter((m) => m.kind === "future")

test("Serbian: the split future is caught and the merged form named, in both reflexes", () => {
  assert.deepEqual(
    futures("Svi sporovi rješavat će se sporazumno.", "serbian").map((m) => [m.found, m.use]),
    [["rješavat će se", "rješavaće se"]],
  )
  assert.deepEqual(
    futures("Sporovi rešavat će se sporazumno, a zakupac platit će zakupninu i bit ćemo obaviješteni.", "serbian").map((m) => m.use),
    ["rešavaće se", "platiće", "bićemo"],
  )
  assert.deepEqual(futures("Radnik obavljat ću poslove.", "serbian").map((m) => m.use), ["obavljaću"])
  // A modal cut to -t is still a split future even before an infinitive.
  assert.deepEqual(futures("Zakupac morat će platiti.", "serbian").map((m) => m.use), ["moraće"])
})

test("Serbian: merged futures, -ći infinitives and noun subjects pass", () => {
  const fine = [
    "Sporovi će se rješavati sporazumno.",
    "Sporovi rješavaće se sporazumno, a zakupac platiće zakupninu.",
    "Radnik će obavljati poslove.",
    "Ugovor može doći će u obzir.",
    "Depozit će biti vraćen zakupcu.",
    "Depozit će se vratiti zakupcu.",
    "Predmet će biti predat.",
    "Dokument će sadržati podatke.",
  ]
  for (const s of fine) assert.deepEqual(futures(s, "serbian"), [], s)
})

test("Bosnian and Croatian: the split future is correct and never flagged", () => {
  assert.deepEqual(futures("Svi sporovi rješavat će se sporazumno.", "bosnian"), [])
  assert.deepEqual(futures("Zakupac platit će zakupninu.", "croatian"), [])
})

/* ---------------- variety: št / šć ---------------- */

const stsc = (text: string, variety: "serbian" | "bosnian" | "croatian") =>
  findVarietyMismatches(text, variety, null).filter((m) => m.kind === "st-sc").map((m) => [m.found, m.use])

test("št/šć pairs: Serbian takes the first, Bosnian and Croatian the second", () => {
  const bc = "Zakupac koristi stan, a korištenje je opće pravo; izvješće se dostavlja općini."
  assert.deepEqual(stsc(bc, "serbian"), [
    ["korištenje", "korišćenje"],
    ["opće", "opšti / opština"],
    ["izvješće", "izvještaj"],
    ["općini", "opšti / opština"],
  ])
  const sr = "Korišćenje stana je opšte pravo; izvještaj se dostavlja opštini."
  assert.deepEqual(stsc(sr, "croatian"), [
    ["Korišćenje", "korištenje"],
    ["opšte", "opći / općina"],
    ["opštini", "opći / općina"],
  ])
  // Bosnian accepts opšti and izvještaj; only korišćenje is wrong there.
  assert.deepEqual(stsc(sr, "bosnian"), [["Korišćenje", "korištenje"]])
  // "koristi" / "korist" are not the derived noun and never flagged.
  assert.deepEqual(stsc("Zakupac koristi stan u svoju korist.", "serbian"), [])
})

/* ---------------- euro name follows the jurisdiction ---------------- */

test("the euro's name follows the jurisdiction; declension follows the language", () => {
  assert.equal(resolveContractDialect("sr", "montenegro").euroName, "euro")
  assert.equal(resolveContractDialect("sr", "croatia").euroName, "euro")
  assert.equal(resolveContractDialect("bs", "slovenia").euroName, "evro")
  assert.equal(resolveContractDialect("hr", "slovenia").euroName, "evro")
  assert.equal(resolveContractDialect("sr", "serbia").euroName, "evro")
  assert.equal(resolveContractDialect("bs", "bih_fbih").euroName, "euro")
  assert.equal(resolveContractDialect("sl", "croatia").euroName, null)

  const words = (lang: "sr" | "bs" | "hr", j: "montenegro" | "slovenia" | "serbia" | "croatia") => {
    const d = resolveContractDialect(lang, j)
    return amountInWords(125000, "EUR", d.amountLocale, d.amountOptions)
  }
  assert.equal(words("sr", "montenegro"), "hiljadu dvjesta pedeset eura")
  assert.equal(words("sr", "serbia"), "hiljadu dvesta pedeset evra")
  assert.equal(words("hr", "slovenia"), "tisuću dvjesto pedeset evra")
  assert.equal(words("bs", "slovenia"), "hiljadu dvjesta pedeset evra")
  assert.equal(words("hr", "croatia"), "tisuću dvjesto pedeset eura")
  // KM is konvertibilna marka whatever the language.
  for (const lang of ["sr", "bs", "hr"] as const) {
    const d = resolveContractDialect(lang, "bih_rs")
    assert.match(amountInWords(80000, "BAM", d.amountLocale, d.amountOptions) ?? "", /konvertibilnih maraka$/)
  }
})

test("the wrong euro name in prose is caught", () => {
  const m = findVarietyMismatches("Plaćanje se vrši u evrima, iznos u evrima.", "serbian", "euro")
  assert.deepEqual(m.map((x) => [x.found, x.use, x.kind]), [["evrima", "eurima", "euro"]])
  assert.deepEqual(findVarietyMismatches("Plaćanje u eurima.", "bosnian", "evro").map((x) => x.use), ["evrima"])
})

test("one decision: Serbian in RS gets the ijekavian, merged-future and korišćenje rules", () => {
  const d = resolveContractDialect("sr", "bih_rs")
  assert.equal(d.variety, "serbian")
  const rules = d.promptRules.join("\n")
  assert.match(rules, /rješavaće se/)
  assert.match(rules, /Never the split infinitive form \(rješavat će se/)
  assert.match(rules, /korišćenje \(not korištenje\)/)
  const bs = resolveContractDialect("bs", "bih_fbih").promptRules.join("\n")
  assert.match(bs, /Bosnian writes it split — rješavat će se/)
  assert.equal(resolveContractDialect("me", "montenegro").variety, null)
})

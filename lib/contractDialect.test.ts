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
    documentKey: "lease" as const,
    secondaryJurisdiction: null,
    language: "sr" as const,
    documentNumber: "",
    placeOfSigning: "Bijeljina",
    date: "2026-11-24",
    currency: "BAM" as const,
    details: [{ label: "Landlord address", value: "Mjesečeva 4, Bijeljina" }],
    amounts: [{ key: "monthlyRent", label: "Monthly rent", raw: "200" }],
    dates: [],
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

const futures = (text: string, variety: "serbian" | "bosnian" | "croatian" | "montenegrin") =>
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

/* ---------------- euro name follows the LANGUAGE ---------------- */

test("the euro's name follows the language, wherever the contract applies", () => {
  const jurisdictions = ["serbia", "croatia", "bih_fbih", "bih_rs", "bih_brcko", "montenegro", "slovenia"] as const
  for (const j of jurisdictions) {
    assert.equal(resolveContractDialect("sr", j).euroName, "evro", `sr ${j}`)
    assert.equal(resolveContractDialect("hr", j).euroName, "euro", `hr ${j}`)
    assert.equal(resolveContractDialect("bs", j).euroName, "euro", `bs ${j}`)
    assert.equal(resolveContractDialect("me", j).euroName, "euro", `me ${j}`)
    assert.equal(resolveContractDialect("sl", j).euroName, "evro", `sl ${j}`)
    assert.equal(resolveContractDialect("en", j).euroName, null, `en ${j}`)
  }

  const words = (lang: "sr" | "bs" | "hr" | "me" | "sl", j: (typeof jurisdictions)[number]) => {
    const d = resolveContractDialect(lang, j)
    return amountInWords(125000, "EUR", d.amountLocale)
  }
  // The two cases that came out wrong under the jurisdiction rule.
  assert.equal(words("sr", "montenegro"), "hiljadu dvjesta pedeset evra")
  assert.equal(words("hr", "slovenia"), "tisuću dvjesto pedeset eura")
  // And the rest of the language rule.
  assert.equal(words("sr", "serbia"), "hiljadu dvesta pedeset evra")
  assert.equal(words("me", "montenegro"), "hiljadu dvjesta pedeset eura")
  assert.equal(words("bs", "slovenia"), "hiljadu dvjesta pedeset eura")
  assert.equal(words("sl", "croatia"), "tisoč dvesto petdeset evrov")
  assert.equal(words("sl", "slovenia"), "tisoč dvesto petdeset evrov")
  // KM and RSD keep one name in every language.
  for (const lang of ["sr", "bs", "hr", "me"] as const) {
    const d = resolveContractDialect(lang, "bih_rs")
    assert.match(amountInWords(80000, "BAM", d.amountLocale) ?? "", /konvertibilnih maraka$/)
    assert.match(amountInWords(80000, "RSD", d.amountLocale) ?? "", /dinara$/)
  }
})

test("the wrong euro name in prose is caught against the language's name", () => {
  const sr = resolveContractDialect("sr", "montenegro")
  assert.deepEqual(
    findVarietyMismatches("Plaćanje se vrši u eurima, iznos u eurima.", sr.variety, sr.euroName).map((x) => [x.found, x.use, x.kind]),
    [["eurima", "evrima", "euro"]],
  )
  const hr = resolveContractDialect("hr", "slovenia")
  assert.deepEqual(findVarietyMismatches("Plaćanje u evrima.", hr.variety, hr.euroName).map((x) => x.use), ["eurima"])
  const sl = resolveContractDialect("sl", "croatia")
  assert.deepEqual(findVarietyMismatches("Plačilo v eurih.", sl.variety, sl.euroName).map((x) => x.use), ["evrih"])
  assert.deepEqual(findVarietyMismatches("Plačilo v evrih.", sl.variety, sl.euroName), [])
})

test("Montenegrin merges the future and takes korišćenje; opšti and izvještaj are not checked", () => {
  const me = resolveContractDialect("me", "montenegro")
  assert.equal(me.variety, "montenegrin")
  const rules = me.promptRules.join("\n")
  assert.match(rules, /Montenegrin writes it merged — rješavaće se, platiće/)
  assert.match(rules, /Never the split infinitive form \(rješavat će se/)
  assert.match(rules, /korišćenje \(not korištenje\)/)
  assert.doesNotMatch(rules, /opšti|izvještaj/)
  const m = findVarietyMismatches(
    "Korištenje stana je opće pravo; sporovi rješavat će se, a izvješće se šalje.",
    me.variety,
    me.euroName,
  )
  assert.deepEqual(m.map((x) => [x.found, x.use, x.kind]), [
    ["rješavat će se", "rješavaće se", "future"],
    ["Korištenje", "korišćenje", "st-sc"],
  ])
  assert.deepEqual(findVarietyMismatches("Korišćenje stana; sporovi rješavaće se.", me.variety, me.euroName), [])
})

test("Montenegrin: the split future is caught like Serbian, with the same guards", () => {
  assert.deepEqual(
    futures("Zakupac platit će zakupninu i bit ćemo obaviješteni.", "montenegrin").map((m) => m.use),
    ["platiće", "bićemo"],
  )
  assert.deepEqual(futures("Zakupac morat će platiti.", "montenegrin").map((m) => m.use), ["moraće"])
  for (const s of ["Depozit će se vratiti zakupcu.", "Sporovi će se rješavati sporazumno.", "Predmet će biti predat."]) {
    assert.deepEqual(futures(s, "montenegrin"), [], s)
  }
})

test("the validator rejects a split future in a Montenegrin contract and names the merged form", () => {
  const me = resolveContractDialect("me", "montenegro")
  const doc = {
    documentNumber: "",
    place: "Podgorica",
    date: "01.01.2027.",
    legalBasis: "",
    title: "Ugovor o zakupu",
    parties: [
      { role: "Zakupodavac", name: "A", address: "B" },
      { role: "Zakupac", name: "C", address: "D" },
    ],
    recital: "",
    articles: [{ number: 1, rubrika: "Rješavanje sporova", body: "Sporovi rješavat će se sporazumno." }],
    signatories: [
      { role: "Zakupodavac", name: "A" },
      { role: "Zakupac", name: "C" },
    ],
    closing: "",
  }
  const r = validateContractDocument(doc, { requiredAmountKeys: [], reflex: me.reflex, variety: me.variety, euroName: me.euroName })
  assert.ok("errors" in r, "expected a validation failure")
  assert.ok(
    r.errors.some((e) => e.includes(`split future "rješavat će se"; Montenegrin merges it — write "rješavaće se"`)),
    r.errors.join("\n"),
  )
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
})

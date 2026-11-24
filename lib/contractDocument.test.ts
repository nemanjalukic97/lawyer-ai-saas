/**
 * Contract document: headings, rubrika case, and the validator's checks.
 * Run: npx tsx --test lib/contractDocument.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  formatArticleHeading,
  MONEY_PATTERN,
  normaliseRubrika,
  parseContractJson,
  resolvePlaceholders,
  validateContractDocument,
  FILL_IN_LINE,
} from "./contractDocument"

test("article heading follows the output language", () => {
  assert.equal(formatArticleHeading(1, "sr"), "Član 1.")
  assert.equal(formatArticleHeading(1, "bs"), "Član 1.")
  assert.equal(formatArticleHeading(1, "me"), "Član 1.")
  assert.equal(formatArticleHeading(7, "hr"), "Članak 7.")
  assert.equal(formatArticleHeading(3, "sl"), "3. člen")
  assert.match(formatArticleHeading(12, "sl"), /^(\d+)\. člen/)
  assert.equal(formatArticleHeading(2, "en"), "Article 2.")
})

test("rubrikas become sentence case", () => {
  assert.equal(normaliseRubrika("Rešavanje Sporova"), "Rešavanje sporova")
  assert.equal(normaliseRubrika("Viša Sila"), "Viša sila")
  assert.equal(normaliseRubrika("Izmene i Dopune"), "Izmene i dopune")
  assert.equal(normaliseRubrika("VIŠA SILA"), "Viša sila")
  assert.equal(normaliseRubrika("(Predmet ugovora)"), "Predmet ugovora")
  assert.equal(normaliseRubrika("Završne Odredbe."), "Završne odredbe")
  assert.equal(normaliseRubrika("predmet ugovora"), "Predmet ugovora")
  assert.equal(normaliseRubrika("Obračun PDV"), "Obračun PDV")
  assert.equal(normaliseRubrika("Primjena Prava Republike Srpske"), "Primjena prava Republike Srpske")
  assert.equal(normaliseRubrika("Reševanje Sporov"), "Reševanje sporov")
})

test("the money pattern means money, not every number", () => {
  const money = [
    "800 KM", "800,00 KM", "1.250,00 €", "€ 500", "45.000 RSD", "45.000,00 dinara",
    "500 eura", "500 evra", "500 evrov", "100 EUR", "300 konvertibilnih maraka", "20 maraka",
    "1000,- KM", "50 centi", "20 feninga",
  ]
  for (const s of money) {
    assert.ok(new RegExp(MONEY_PATTERN.source, MONEY_PATTERN.flags).test(s), `should match: ${s}`)
  }
  const notMoney = [
    "otkazni rok od 30 dana", "40 časova sedmično", "dva istovjetna primjerka",
    "u 4 primjerka", "Član 12. Zakona", "24.11.2026.", "rok od 8 dni", "40 ur tedensko",
    "1. maja 2026", "stopa od 10%", "u roku od 15 dana od dana prijema", "dvije marke",
  ]
  for (const s of notMoney) {
    assert.ok(!new RegExp(MONEY_PATTERN.source, MONEY_PATTERN.flags).test(s), `should not match: ${s}`)
  }
})

function validDoc() {
  return {
    documentNumber: null,
    place: "Banja Luka",
    date: "2026-11-24",
    legalBasis: null,
    title: "Ugovor o zakupu stana",
    parties: [
      { role: "zakupodavac", name: "Marko Marković", address: "Banja Luka" },
      { role: "zakupac", name: "Ana Anić", address: "Ugljevik", identifiers: ["JMBG 0101990100000"] },
    ],
    recital: "Ugovorne strane zaključuju sljedeći ugovor.",
    articles: [
      { number: 1, rubrika: "Predmet Ugovora", body: "Zakupodavac daje u zakup stan." },
      { number: 2, rubrika: "Zakupnina", body: "Mjesečna zakupnina iznosi {{ amount: monthlyRent }}, plativo do 5. u mjesecu, sa otkaznim rokom od 30 dana." },
      { number: 3, rubrika: "Rešavanje Sporova", body: "Za sporove je nadležan {{courtVenue}}." },
    ],
    signatories: [
      { role: "Zakupodavac", name: "Marko Marković" },
      { role: "Zakupac", name: "Ana Anić" },
    ],
    closing: null,
  }
}

test("a valid document passes and is normalised", () => {
  const r = validateContractDocument(validDoc(), { requiredAmountKeys: ["monthlyRent"] })
  assert.ok(r.ok, "errors" in r ? r.errors.join("; ") : "")
  if (!("document" in r)) return
  assert.equal(r.document.title, "UGOVOR O ZAKUPU STANA")
  assert.equal(r.document.articles[2].rubrika, "Rešavanje sporova")
  assert.match(r.document.articles[1].body, /\{\{amount:monthlyRent\}\}/)
})

test("numbering, missing amount, stray money and a named court are each reported", () => {
  const d = validDoc()
  d.articles[1].number = 3
  d.articles[1].body = "Mjesečna zakupnina iznosi 800 KM."
  d.articles[2].body = "Za sporove je nadležan sud u Ugljeviku."
  const r = validateContractDocument(d, { requiredAmountKeys: ["monthlyRent"] })
  assert.equal(r.ok, false)
  if (!("errors" in r)) return
  const all = r.errors.join("\n")
  assert.match(all, /not numbered 1\.\.3/)
  assert.match(all, /amount appears outside a placeholder in article 3: "800 KM"/)
  assert.match(all, /names a court: "sud u Ugljeviku"/)
  assert.match(all, /\{\{amount:monthlyRent\}\} is missing/)
})

test("court detection: named courts fail, generic and jurisdiction phrases pass", () => {
  const named = ["Osnovni sud u Bijeljini", "Okrajno sodišče v Ljubljani", "Općinski sud Zagreb", "nadležan je sud u Ugljeviku"]
  for (const s of named) {
    const d = validDoc()
    d.articles[2].body = `Za sporove je nadležan ${s}.`
    const r = validateContractDocument(d, { requiredAmountKeys: ["monthlyRent"] })
    assert.equal(r.ok, false, s)
  }
  const fine = ["stvarno nadležni sud", "sud u Republici Srpskoj prema {{courtVenue}}", "osnovni sud nadležan po mjestu"]
  for (const s of fine) {
    const d = validDoc()
    d.articles[2].body = `Za sporove je nadležan ${s}.`
    const r = validateContractDocument(d, { requiredAmountKeys: ["monthlyRent"] })
    assert.ok(r.ok, `${s}: ${"errors" in r ? r.errors.join("; ") : ""}`)
  }
})

test("unknown and malformed placeholders and stray fields fail", () => {
  const d = validDoc() as Record<string, unknown>
  ;(d.articles as Array<{ body: string }>)[0].body = "Iznos {{amount:rent}} i {amount:x}} te {{deposit}}."
  d.extra = 1
  const r = validateContractDocument(d, { requiredAmountKeys: ["monthlyRent"] })
  assert.equal(r.ok, false)
  if (!("errors" in r)) return
  const all = r.errors.join("\n")
  assert.match(all, /unknown placeholder \{\{amount:rent\}\}/)
  assert.match(all, /malformed placeholder/)
  assert.match(all, /unexpected field "extra"/)
})

test("a body that repeats its heading fails", () => {
  const d = validDoc()
  d.articles[0].body = "Član 1. Zakupodavac daje u zakup stan."
  const r = validateContractDocument(d, { requiredAmountKeys: ["monthlyRent"] })
  assert.equal(r.ok, false)
})

test("placeholders resolve; an empty venue becomes a fill-in line", () => {
  const amounts = { monthlyRent: "800,00 KM (osamsto konvertibilnih maraka)" }
  assert.equal(
    resolvePlaceholders("Iznosi {{amount:monthlyRent}}; nadležan je {{courtVenue}}.", amounts, null),
    `Iznosi 800,00 KM (osamsto konvertibilnih maraka); nadležan je ${FILL_IN_LINE}.`,
  )
  assert.equal(resolvePlaceholders("{{courtVenue}}", amounts, "Osnovni sud u Bijeljini"), "Osnovni sud u Bijeljini")
})

test("parseContractJson tolerates a code fence and reports bad JSON", () => {
  assert.deepEqual(parseContractJson('```json\n{"a":1}\n```'), { ok: true, value: { a: 1 } })
  assert.equal(parseContractJson("Član 1.").ok, false)
})

test("law citations by article number fail; internal references and generic wording pass", () => {
  const cited = [
    "u skladu sa članom 12. Zakona o plaćama zaposlenih u oblasti kulture Republike Srpske",
    "prema čl. 5 Pravilnika o radu",
    "v skladu s 12. členom ZDR-1",
    "skladno s členom 12 ZDR-1",
    "kako je propisano članom 40 stav 2 Zakona o radu",
  ]
  for (const s of cited) {
    const d = validDoc()
    d.articles[0].body = `Zakupodavac daje u zakup stan ${s}.`
    const r = validateContractDocument(d, { requiredAmountKeys: ["monthlyRent"] })
    assert.equal(r.ok, false, s)
  }
  const fine = [
    "u skladu sa zakonom",
    "u skladu sa članom 3. ovog ugovora",
    "pod uslovima iz člana 2 ovog ugovora",
    "v skladu z zakonom",
    "u roku od 30 dana",
  ]
  for (const s of fine) {
    const d = validDoc()
    d.articles[0].body = `Zakupodavac daje u zakup stan ${s}.`
    const r = validateContractDocument(d, { requiredAmountKeys: ["monthlyRent"] })
    assert.ok(r.ok, `${s}: ${"errors" in r ? r.errors.join("; ") : ""}`)
  }
})

test("a named rulebook fails even without an article number", () => {
  const d = validDoc()
  d.closing = "Primjenjuje se Pravilnik o obrascima ugovora o radu."
  const r = validateContractDocument(d, { requiredAmountKeys: ["monthlyRent"] })
  assert.equal(r.ok, false)
})

test("{{blank}} is accepted and renders as a fill-in line", () => {
  const d = validDoc()
  d.articles[0].body = "Zakupodavac daje u zakup stan na adresi {{ blank }}."
  const r = validateContractDocument(d, { requiredAmountKeys: ["monthlyRent"] })
  assert.ok(r.ok, "errors" in r ? r.errors.join("; ") : "")
  if (!("document" in r)) return
  assert.match(r.document.articles[0].body, /\{\{blank\}\}/)
  assert.equal(
    resolvePlaceholders(r.document.articles[0].body, {}, "Sud X"),
    `Zakupodavac daje u zakup stan na adresi ${FILL_IN_LINE}.`,
  )
})

test("net pay is rejected when forbidNet is set", () => {
  const d = validDoc()
  d.articles[1].body = "Plata iznosi {{amount:monthlyRent}}, odnosno neto iznos po odbitku poreza."
  const r = validateContractDocument(d, { requiredAmountKeys: ["monthlyRent"], forbidNet: true })
  assert.equal(r.ok, false)
  const ok = validateContractDocument(validDoc(), { requiredAmountKeys: ["monthlyRent"], forbidNet: true })
  assert.ok(ok.ok)
})

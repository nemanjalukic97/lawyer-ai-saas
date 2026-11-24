/**
 * Amounts in figures and words, one table per language and currency.
 * Run: npx tsx --test lib/amountInWords.test.ts
 *
 * NATIVE-SPEAKER REVIEW: the Croatian (hr) and Slovenian (sl) tables are
 * marked for review. They encode the forms below as the intended output;
 * a reviewer should read each expected string, not the code.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  amountInWords,
  formatAmount,
  formatAmountFigure,
  parseAmountToCents,
  type AmountLocale,
  type Currency,
} from "./amountInWords"

type Row = [units: number, expected: string]

function table(lang: AmountLocale, currency: Currency, rows: Row[]) {
  for (const [units, expected] of rows) {
    assert.equal(amountInWords(units * 100, currency, lang), expected, `${lang} ${currency} ${units}`)
  }
}

/* ---------------- the three examples from the brief ---------------- */

test("the brief's examples render exactly", () => {
  assert.equal(formatAmount(80000, "BAM", "bs"), "800,00 KM (osamsto konvertibilnih maraka)")
  assert.equal(formatAmount(125000, "EUR", "me"), "1.250,00 € (hiljadu dvjesta pedeset eura)")
  assert.equal(formatAmount(4500000, "RSD", "sr"), "45.000,00 RSD (četrdeset pet hiljada dinara)")
})

/* ---------------- figures and parsing ---------------- */

test("figures use dot grouping and comma decimals", () => {
  assert.equal(formatAmountFigure(0, "EUR"), "0,00 €")
  assert.equal(formatAmountFigure(5, "EUR"), "0,05 €")
  assert.equal(formatAmountFigure(123456789, "RSD"), "1.234.567,89 RSD")
  assert.equal(formatAmountFigure(100000000, "BAM"), "1.000.000,00 KM")
})

test("parseAmountToCents reads local and plain inputs", () => {
  assert.equal(parseAmountToCents("800"), 80000)
  assert.equal(parseAmountToCents("1.250,00"), 125000)
  assert.equal(parseAmountToCents("1.250"), 125000)
  assert.equal(parseAmountToCents("1250.5"), 125050)
  assert.equal(parseAmountToCents("1,250.50"), 125050)
  assert.equal(parseAmountToCents("45 000"), 4500000)
  assert.equal(parseAmountToCents("1.000.000"), 100000000)
  assert.equal(parseAmountToCents("0,05"), 5)
  assert.equal(parseAmountToCents(""), null)
  assert.equal(parseAmountToCents("800 KM"), null)
  assert.equal(parseAmountToCents("-5"), null)
  assert.equal(parseAmountToCents("abc"), null)
})

/* ---------------- Serbian (ekavian) ---------------- */

test("sr EUR: evro / evra, teens take the plural", () => {
  table("sr", "EUR", [
    [1, "jedan evro"],
    [2, "dva evra"],
    [4, "četiri evra"],
    [5, "pet evra"],
    [11, "jedanaest evra"],
    [12, "dvanaest evra"],
    [14, "četrnaest evra"],
    [21, "dvadeset jedan evro"],
    [22, "dvadeset dva evra"],
    [101, "sto jedan evro"],
    [111, "sto jedanaest evra"],
    [200, "dvesta evra"],
    [800, "osamsto evra"],
    [1250, "hiljadu dvesta pedeset evra"],
  ])
})

test("sr BAM: feminine marka, dve", () => {
  table("sr", "BAM", [
    [1, "jedna konvertibilna marka"],
    [2, "dve konvertibilne marke"],
    [3, "tri konvertibilne marke"],
    [5, "pet konvertibilnih maraka"],
    [12, "dvanaest konvertibilnih maraka"],
    [21, "dvadeset jedna konvertibilna marka"],
    [22, "dvadeset dve konvertibilne marke"],
    [800, "osamsto konvertibilnih maraka"],
  ])
})

test("sr RSD: dinar, thousands agree", () => {
  table("sr", "RSD", [
    [1, "jedan dinar"],
    [2, "dva dinara"],
    [5, "pet dinara"],
    [13, "trinaest dinara"],
    [1000, "hiljadu dinara"],
    [2000, "dve hiljade dinara"],
    [5000, "pet hiljada dinara"],
    [11000, "jedanaest hiljada dinara"],
    [21000, "dvadeset jedna hiljada dinara"],
    [45000, "četrdeset pet hiljada dinara"],
    [300000, "trista hiljada dinara"],
    [1000000, "milion dinara"],
    [2500000, "dva miliona petsto hiljada dinara"],
    [5000000, "pet miliona dinara"],
  ])
})

/* ---------------- Serbian, ijekavian (RS, BiH, Montenegro) ---------------- */

test("sr-ijekavian: dvjesta, dvije, hiljade — and Serbian evro", () => {
  table("sr-ijekavian", "EUR", [
    [1, "jedan evro"],
    [2, "dva evra"],
    [5, "pet evra"],
    [12, "dvanaest evra"],
    [200, "dvjesta evra"],
    [1250, "hiljadu dvjesta pedeset evra"],
    [2000, "dvije hiljade evra"],
  ])
  table("sr-ijekavian", "BAM", [
    [1, "jedna konvertibilna marka"],
    [2, "dvije konvertibilne marke"],
    [5, "pet konvertibilnih maraka"],
    [200, "dvjesta konvertibilnih maraka"],
    [800, "osamsto konvertibilnih maraka"],
    [1600, "hiljadu šeststo konvertibilnih maraka"],
    [2450, "dvije hiljade četiristo pedeset konvertibilnih maraka"],
    [22, "dvadeset dvije konvertibilne marke"],
  ])
  assert.equal(amountInWords(20002, "RSD", "sr-ijekavian"), "dvjesta dinara i dvije pare")
  // The ekavian table is unchanged.
  assert.equal(amountInWords(20002, "RSD", "sr"), "dvesta dinara i dve pare")
})

/* ---------------- Bosnian and Montenegrin (ijekavian) ---------------- */

for (const lang of ["bs", "me"] as const) {
  test(`${lang} EUR: euro / eura, dvjesta`, () => {
    table(lang, "EUR", [
      [1, "jedan euro"],
      [2, "dva eura"],
      [5, "pet eura"],
      [11, "jedanaest eura"],
      [14, "četrnaest eura"],
      [21, "dvadeset jedan euro"],
      [200, "dvjesta eura"],
      [300, "trista eura"],
      [1250, "hiljadu dvjesta pedeset eura"],
      [2000, "dvije hiljade eura"],
    ])
  })

  test(`${lang} BAM: jedna marka / dvije marke / pet maraka`, () => {
    table(lang, "BAM", [
      [1, "jedna konvertibilna marka"],
      [2, "dvije konvertibilne marke"],
      [4, "četiri konvertibilne marke"],
      [5, "pet konvertibilnih maraka"],
      [11, "jedanaest konvertibilnih maraka"],
      [12, "dvanaest konvertibilnih maraka"],
      [22, "dvadeset dvije konvertibilne marke"],
      [800, "osamsto konvertibilnih maraka"],
      [1500, "hiljadu petsto konvertibilnih maraka"],
      [2222, "dvije hiljade dvjesta dvadeset dvije konvertibilne marke"],
    ])
  })

  test(`${lang} RSD`, () => {
    table(lang, "RSD", [
      [1, "jedan dinar"],
      [3, "tri dinara"],
      [45000, "četrdeset pet hiljada dinara"],
    ])
  })
}

/* ---------------- Croatian — NATIVE-SPEAKER REVIEW ---------------- */

test("hr EUR: tisuću, dvjesto, milijun [review]", () => {
  table("hr", "EUR", [
    [1, "jedan euro"],
    [2, "dva eura"],
    [5, "pet eura"],
    [11, "jedanaest eura"],
    [12, "dvanaest eura"],
    [14, "četrnaest eura"],
    [21, "dvadeset jedan euro"],
    [22, "dvadeset dva eura"],
    [200, "dvjesto eura"],
    [300, "tristo eura"],
    [800, "osamsto eura"],
    [1000, "tisuću eura"],
    [1250, "tisuću dvjesto pedeset eura"],
    [2000, "dvije tisuće eura"],
    [5000, "pet tisuća eura"],
    [21000, "dvadeset jedna tisuća eura"],
    [45000, "četrdeset pet tisuća eura"],
    [1000000, "milijun eura"],
    [3000000, "tri milijuna eura"],
  ])
})

test("hr BAM and RSD [review]", () => {
  table("hr", "BAM", [
    [1, "jedna konvertibilna marka"],
    [2, "dvije konvertibilne marke"],
    [5, "pet konvertibilnih maraka"],
    [800, "osamsto konvertibilnih maraka"],
  ])
  table("hr", "RSD", [
    [1, "jedan dinar"],
    [2, "dva dinara"],
    [12, "dvanaest dinara"],
  ])
})

/* ---------------- Slovenian — NATIVE-SPEAKER REVIEW ---------------- */

test("sl EUR: dual, plural, genitive plural by last two digits [review]", () => {
  table("sl", "EUR", [
    [1, "en evro"],
    [2, "dva evra"],
    [3, "trije evri"],
    [4, "štirje evri"],
    [5, "pet evrov"],
    [11, "enajst evrov"],
    [12, "dvanajst evrov"],
    [14, "štirinajst evrov"],
    [21, "enaindvajset evrov"],
    [22, "dvaindvajset evrov"],
    [45, "petinštirideset evrov"],
    [101, "sto en evro"],
    [102, "sto dva evra"],
    [103, "sto trije evri"],
    [111, "sto enajst evrov"],
    [200, "dvesto evrov"],
    [800, "osemsto evrov"],
    [1000, "tisoč evrov"],
    [1250, "tisoč dvesto petdeset evrov"],
    [2000, "dva tisoč evrov"],
    [45000, "petinštirideset tisoč evrov"],
    [1000000, "milijon evrov"],
    [2000000, "dva milijona evrov"],
    [3000000, "trije milijoni evrov"],
    [5000000, "pet milijonov evrov"],
  ])
})

test("sl BAM: feminine marka with dual [review]", () => {
  table("sl", "BAM", [
    [1, "ena konvertibilna marka"],
    [2, "dve konvertibilni marki"],
    [3, "tri konvertibilne marke"],
    [4, "štiri konvertibilne marke"],
    [5, "pet konvertibilnih mark"],
    [800, "osemsto konvertibilnih mark"],
  ])
})

test("sl RSD [review]", () => {
  table("sl", "RSD", [
    [1, "en dinar"],
    [2, "dva dinarja"],
    [3, "trije dinarji"],
    [5, "pet dinarjev"],
  ])
})

/* ---------------- English ---------------- */

test("en", () => {
  table("en", "EUR", [
    [1, "one euro"],
    [1250, "one thousand two hundred fifty euros"],
    [45000, "forty-five thousand euros"],
  ])
  table("en", "BAM", [[800, "eight hundred convertible marks"]])
  table("en", "RSD", [[2, "two dinars"]])
})

/* ---------------- decimals ---------------- */

test("decimals: centi, feninga, para", () => {
  assert.equal(amountInWords(125050, "EUR", "bs"), "hiljadu dvjesta pedeset eura i pedeset centi")
  assert.equal(amountInWords(101, "EUR", "bs"), "jedan euro i jedan cent")
  assert.equal(amountInWords(80002, "BAM", "bs"), "osamsto konvertibilnih maraka i dva feninga")
  assert.equal(amountInWords(80050, "BAM", "me"), "osamsto konvertibilnih maraka i pedeset feninga")
  assert.equal(amountInWords(4500001, "RSD", "sr"), "četrdeset pet hiljada dinara i jedna para")
  assert.equal(amountInWords(4500002, "RSD", "sr"), "četrdeset pet hiljada dinara i dve pare")
  assert.equal(amountInWords(4500050, "RSD", "sr"), "četrdeset pet hiljada dinara i pedeset para")
  assert.equal(amountInWords(50, "EUR", "hr"), "nula eura i pedeset centi")
  assert.equal(amountInWords(125050, "EUR", "sl"), "tisoč dvesto petdeset evrov in petdeset centov")
  assert.equal(amountInWords(102, "EUR", "sl"), "en evro in dva centa")
  assert.equal(amountInWords(250, "EUR", "en"), "two euros and fifty cents")
})

test("out-of-range input yields null, never a malformed number", () => {
  assert.equal(amountInWords(-1, "EUR", "sr"), null)
  assert.equal(amountInWords(1.5, "EUR", "sr"), null)
  assert.equal(amountInWords(100_000_000_000, "EUR", "sr"), null)
})

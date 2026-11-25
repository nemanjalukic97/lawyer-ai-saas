/**
 * Contract dates: long and short forms per language, and the bare-date check.
 * Run: npx tsx --test lib/contractDate.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"

import { findBareDates, formatDateLong, formatDateShort, parseIsoDate } from "./contractDate"
import { FILL_IN_LINE, resolvePlaceholders, validateContractDocument } from "./contractDocument"

/** One date in each month: single- and two-digit days, month ends, a leap-free February. */
const ISO = [
  "2027-01-05", "2027-02-01", "2027-03-15", "2027-04-30", "2027-05-01", "2027-06-21",
  "2027-07-04", "2027-08-31", "2027-09-09", "2027-10-15", "2026-11-24", "2026-12-31",
]

/* ---------------- Serbian and Montenegrin; Bosnian ---------------- */

const SR_LONG = [
  "5. januara 2027. godine", "1. februara 2027. godine", "15. marta 2027. godine",
  "30. aprila 2027. godine", "1. maja 2027. godine", "21. juna 2027. godine",
  "4. jula 2027. godine", "31. avgusta 2027. godine", "9. septembra 2027. godine",
  "15. oktobra 2027. godine", "24. novembra 2026. godine", "31. decembra 2026. godine",
]
const SH_HR_SHORT = [
  "05.01.2027. godine", "01.02.2027. godine", "15.03.2027. godine", "30.04.2027. godine",
  "01.05.2027. godine", "21.06.2027. godine", "04.07.2027. godine", "31.08.2027. godine",
  "09.09.2027. godine", "15.10.2027. godine", "24.11.2026. godine", "31.12.2026. godine",
]

/** Bosnian: the Serbian list with one substitution, augusta for avgusta. */
const BS_LONG = [
  "5. januara 2027. godine", "1. februara 2027. godine", "15. marta 2027. godine",
  "30. aprila 2027. godine", "1. maja 2027. godine", "21. juna 2027. godine",
  "4. jula 2027. godine", "31. augusta 2027. godine", "9. septembra 2027. godine",
  "15. oktobra 2027. godine", "24. novembra 2026. godine", "31. decembra 2026. godine",
]

const LONG_BY_LANG = { sr: SR_LONG, me: SR_LONG, bs: BS_LONG } as const

for (const lang of ["sr", "me", "bs"] as const) {
  test(`${lang}: genitive month names, long and short form, every month`, () => {
    ISO.forEach((iso, i) => {
      assert.equal(formatDateLong(iso, lang), LONG_BY_LANG[lang][i], `${lang} long ${iso}`)
      assert.equal(formatDateShort(iso, lang), SH_HR_SHORT[i], `${lang} short ${iso}`)
    })
  })
}

test("August is the only month where Bosnian differs from Serbian and Montenegrin", () => {
  assert.equal(formatDateLong("2027-08-02", "bs"), "2. augusta 2027. godine")
  assert.equal(formatDateLong("2027-08-02", "sr"), "2. avgusta 2027. godine")
  assert.equal(formatDateLong("2027-08-02", "me"), "2. avgusta 2027. godine")
  const differs = ISO.filter((iso) => formatDateLong(iso, "bs") !== formatDateLong(iso, "sr"))
  assert.deepEqual(differs, ["2027-08-31"])
})

/* ---------------- Croatian ---------------- */

const HR_LONG = [
  "5. siječnja 2027. godine", "1. veljače 2027. godine", "15. ožujka 2027. godine",
  "30. travnja 2027. godine", "1. svibnja 2027. godine", "21. lipnja 2027. godine",
  "4. srpnja 2027. godine", "31. kolovoza 2027. godine", "9. rujna 2027. godine",
  "15. listopada 2027. godine", "24. studenoga 2026. godine", "31. prosinca 2026. godine",
]

test("hr: its own genitive month names, long and short form, every month", () => {
  ISO.forEach((iso, i) => {
    assert.equal(formatDateLong(iso, "hr"), HR_LONG[i], `hr long ${iso}`)
    assert.equal(formatDateShort(iso, "hr"), SH_HR_SHORT[i], `hr short ${iso}`)
  })
})

/* ---------------- Slovenian ---------------- */

const SL_LONG = [
  "5. januarja 2027", "1. februarja 2027", "15. marca 2027", "30. aprila 2027",
  "1. maja 2027", "21. junija 2027", "4. julija 2027", "31. avgusta 2027",
  "9. septembra 2027", "15. oktobra 2027", "24. novembra 2026", "31. decembra 2026",
]
const SL_SHORT = [
  "5. 1. 2027", "1. 2. 2027", "15. 3. 2027", "30. 4. 2027", "1. 5. 2027", "21. 6. 2027",
  "4. 7. 2027", "31. 8. 2027", "9. 9. 2027", "15. 10. 2027", "24. 11. 2026", "31. 12. 2026",
]

test("sl: genitive month names, long and short form, every month", () => {
  ISO.forEach((iso, i) => {
    assert.equal(formatDateLong(iso, "sl"), SL_LONG[i], `sl long ${iso}`)
    assert.equal(formatDateShort(iso, "sl"), SL_SHORT[i], `sl short ${iso}`)
  })
  // The signature line in our corpus: "Ljubljana, dne 5. marca 2013".
  assert.equal(formatDateLong("2013-03-05", "sl"), "5. marca 2013")
})

/* ---------------- The trailing full stop, and bad input ---------------- */

test("the full stop after the year: present in sr, bs, hr, me; absent in sl", () => {
  for (const lang of ["sr", "bs", "hr", "me"] as const) {
    assert.match(formatDateLong("2026-10-15", lang)!, /2026\. godine$/, lang)
    assert.match(formatDateShort("2026-10-15", lang)!, /^15\.10\.2026\. godine$/, lang)
  }
  // Nemanja's own contract: "15. oktobra 2026. godine".
  assert.equal(formatDateLong("2026-10-15", "sr"), "15. oktobra 2026. godine")
  assert.match(formatDateLong("2026-10-15", "sl")!, /2026$/)
  assert.match(formatDateShort("2026-10-15", "sl")!, /2026$/)
})

test("impossible or non-ISO input gives no date at all", () => {
  assert.deepEqual(parseIsoDate("2028-02-29"), { year: 2028, month: 2, day: 29 })
  for (const bad of ["2027-02-29", "2027-02-30", "2027-13-01", "2027-00-10", "01.02.2027", "", "februar"]) {
    assert.equal(parseIsoDate(bad), null, bad)
    assert.equal(formatDateLong(bad, "sr"), null, bad)
    assert.equal(formatDateShort(bad, "sr"), null, bad)
  }
})

/* ---------------- Bare dates ---------------- */

test("bare dates are found in every written form", () => {
  const bare = [
    "počevši od 2027-02-01",
    "od 01.02.2027. godine",
    "od 1. 2. 2027",
    "od 01/02/2027",
    "od 1. februara 2027. godine",
    "od 1. februar 2027",
    "od 1. augusta 2027",
    "od 1. veljače 2027.",
    "od 1. februarja 2027",
    "Ljubljana, dne 5. marca 2013",
    "from 1 February 2027",
    "from February 1, 2027",
  ]
  for (const s of bare) assert.equal(findBareDates(s).length, 1, s)
})

test("a day without a year, a year alone, addresses and numbers are not dates", () => {
  const fine = [
    "plativo do 5. u mjesecu",
    "godišnji odmor do 30. juna naredne godine",
    "u roku od 30 dana",
    "u 2027. godini",
    "Trg slobode 5, stan 7, 81400 Nikšić",
    "Ulica 27. marta 12, Beograd",
    "broj UZ-04/2026",
    "člana 5. stav 2. ovog ugovora",
    "Zakupac morat će platiti 1. u mjesecu",
  ]
  for (const s of fine) assert.deepEqual(findBareDates(s), [], s)
})

/* ---------------- Validator and renderer ---------------- */

function doc(body: string) {
  return {
    documentNumber: null,
    place: "Nikšić",
    date: "IGNORED",
    legalBasis: null,
    title: "Ugovor o zakupu",
    parties: [
      { role: "zakupodavac", name: "Dragan Šćepanović", address: "Njegoševa 30, 81400 Nikšić" },
      { role: "zakupac", name: "Jelena Vukčević", address: "Vuka Karadžića 9, 81000 Podgorica" },
    ],
    recital: null,
    articles: [{ number: 1, rubrika: "Trajanje zakupa", body }],
    signatories: [
      { role: "Zakupodavac", name: "Dragan Šćepanović" },
      { role: "Zakupac", name: "Jelena Vukčević" },
    ],
    closing: null,
  }
}
const ctx = { requiredAmountKeys: [], requiredDateKeys: ["leaseStartDate"], optionalDateKeys: ["contractDate"] }

test("the validator accepts dates only as placeholders", () => {
  const ok = validateContractDocument(doc("Zakup počinje {{ date : leaseStartDate }} i traje 24 mjeseca."), ctx)
  assert.ok("document" in ok, "errors" in ok ? ok.errors.join("; ") : "")
  if ("document" in ok) assert.match(ok.document.articles[0].body, /\{\{date:leaseStartDate\}\}/)

  const errorsFor = (body: string, c = ctx) => {
    const r = validateContractDocument(doc(body), c)
    return "errors" in r ? r.errors.join("\n") : ""
  }
  assert.match(
    errorsFor("Zakup počinje {{date:leaseStartDate}}, odnosno 2027-02-01."),
    /a date appears outside a placeholder in article 1: "2027-02-01".*use \{\{date:leaseStartDate\}\}, \{\{date:contractDate\}\}/,
  )
  assert.match(
    errorsFor("Zakup počinje {{date:leaseStartDate}}, tj. 1. februara 2027. godine."),
    /outside a placeholder in article 1: "1\. februara 2027\."/,
  )
  assert.match(errorsFor("Zakup počinje 1. februara 2027. godine."), /\{\{date:leaseStartDate\}\} is missing/)
  assert.match(errorsFor("Zakup počinje {{date:startDate}}."), /unknown placeholder \{\{date:startDate\}\}; the only date keys are: leaseStartDate, contractDate/)
  assert.match(errorsFor("Zakup počinje {{date:leaseStartDate}} godine."), /writes "godine" after \{\{date:leaseStartDate\}\}/)
  // Anywhere: a rubrika or a party's role is checked too.
  const inRubrika = doc("Zakup počinje {{date:leaseStartDate}}.")
  inRubrika.articles[0].rubrika = "Početak zakupa 01.02.2027."
  const r = validateContractDocument(inRubrika, ctx)
  // (normaliseRubrika drops the rubrika's trailing full stop before the check)
  assert.ok("errors" in r && r.errors.some((e) => /in article 1 rubrika: "01\.02\.2027"/.test(e)), "errors" in r ? r.errors.join("; ") : "")
})

test("date placeholders resolve to the long form; an unknown key is a fill-in line", () => {
  const dates = { leaseStartDate: "1. februara 2027. godine" }
  assert.equal(
    resolvePlaceholders("Zakup počinje {{date:leaseStartDate}}, a ugovor je od {{date:contractDate}}.", {}, null, dates),
    `Zakup počinje 1. februara 2027. godine, a ugovor je od ${FILL_IN_LINE}.`,
  )
})

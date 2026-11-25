/**
 * Dates in a generated contract. A date is a value that is FORMATTED, exactly
 * like an amount: the model never writes one. It writes {{date:<key>}} and the
 * renderer fills in the long form from what the user picked.
 *
 *   Long form (preamble and article text)
 *     sr, bs, me   1. februara 2027. godine   (August: sr, me avgusta; bs augusta)
 *     hr           1. veljače 2027. godine
 *     sl           1. februarja 2027
 *   Short form (the place-and-date line in the header)
 *     sr, bs, hr, me   24.11.2026. godine
 *     sl               24. 11. 2026
 *
 * In a date every one of these languages puts the month in the GENITIVE. The
 * genitive forms are stored as data below, never derived from the nominative.
 * The full stop after the year belongs to the sr/bs/hr/me forms and is absent
 * in Slovenian.
 */

import type { AmountLanguage } from "./amountInWords"

export type DateLanguage = AmountLanguage

/** Serbian and Montenegrin genitive month names, January first. */
const MONTHS_GENITIVE_SR = ["januara", "februara", "marta", "aprila", "maja", "juna", "jula", "avgusta", "septembra", "oktobra", "novembra", "decembra"] as const

/** Genitive month names, January first. */
const MONTHS_GENITIVE = {
  /** Serbian, Montenegrin */
  sr: MONTHS_GENITIVE_SR,
  /** Bosnian: the Serbian list with one substitution — augusta, not avgusta. The other eleven are identical. */
  bs: MONTHS_GENITIVE_SR.map((m) => (m === "avgusta" ? "augusta" : m)),
  /** Croatian: its own month names, not the Latin ones */
  hr: ["siječnja", "veljače", "ožujka", "travnja", "svibnja", "lipnja", "srpnja", "kolovoza", "rujna", "listopada", "studenoga", "prosinca"],
  /** Slovenian ("Ljubljana, dne 5. marca 2013") */
  sl: ["januarja", "februarja", "marca", "aprila", "maja", "junija", "julija", "avgusta", "septembra", "oktobra", "novembra", "decembra"],
} as const

const MONTHS_EN = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]

export type ParsedDate = { year: number; month: number; day: number }

/**
 * A date the user supplied that does not parse. Generation stops with this
 * error: a supplied date must never vanish from the contract, and unlike an
 * unknown court it has no honest blank-line form. Unreachable from a date
 * input; this is a guard.
 */
export class UnparseableDateError extends Error {
  readonly field: string
  readonly value: string
  constructor(field: string, value: string) {
    super(`${field}: "${value}" is not a valid date (expected yyyy-mm-dd), so the contract was not generated.`)
    this.name = "UnparseableDateError"
    this.field = field
    this.value = value
  }
}

/** "2027-02-01" → { 2027, 2, 1 }; null for anything else, including 2027-02-30. */
export function parseIsoDate(raw: string): ParsedDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim())
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  if (month < 1 || month > 12 || day < 1) return null
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (day > daysInMonth) return null
  return { year, month, day }
}

function genitiveMonth(month: number, lang: DateLanguage): string | null {
  switch (lang) {
    case "sr":
    case "me":
      return MONTHS_GENITIVE.sr[month - 1]
    case "bs":
      return MONTHS_GENITIVE.bs[month - 1]
    case "hr":
      return MONTHS_GENITIVE.hr[month - 1]
    case "sl":
      return MONTHS_GENITIVE.sl[month - 1]
    default:
      return null
  }
}

/** Long form for the preamble and article text; null when the input is not an ISO date. */
export function formatDateLong(iso: string, lang: DateLanguage): string | null {
  const d = parseIsoDate(iso)
  if (!d) return null
  if (lang === "en") return `${d.day} ${MONTHS_EN[d.month - 1]} ${d.year}`
  const month = genitiveMonth(d.month, lang)!
  if (lang === "sl") return `${d.day}. ${month} ${d.year}`
  return `${d.day}. ${month} ${d.year}. godine`
}

/** Short form for the header's place-and-date line; null when the input is not an ISO date. */
export function formatDateShort(iso: string, lang: DateLanguage): string | null {
  const d = parseIsoDate(iso)
  if (!d) return null
  if (lang === "en") return `${d.day} ${MONTHS_EN[d.month - 1]} ${d.year}`
  if (lang === "sl") return `${d.day}. ${d.month}. ${d.year}`
  const dd = String(d.day).padStart(2, "0")
  const mm = String(d.month).padStart(2, "0")
  return `${dd}.${mm}.${d.year}. godine`
}

/* ------------------------------------------------------------------ */
/* Bare-date detection (run on text with placeholders removed)         */
/* ------------------------------------------------------------------ */

/**
 * Month-name starts in every form the model might write: the genitives above,
 * the nominatives (januar, siječanj, marec …), Bosnian august/juni/juli and
 * English. Only used together with a day number and a four-digit year.
 */
const MONTH_STEMS = [
  "januar", "februar", "mart", "april", "maj", "jun", "jul", "avgust", "august",
  "septemb", "oktob", "novemb", "decemb",
  "siječ", "siječanj", "veljač", "ožuj", "travanj", "travnj", "svib", "lipanj", "lipnj",
  "srpanj", "srpnj", "kolovoz", "ruj", "listopad", "studen", "prosin",
  "marc", "marec",
  "january", "february", "march", "may", "june", "july", "september", "october", "november", "december",
]

function isMonthWord(word: string): boolean {
  const w = word.toLocaleLowerCase()
  return MONTH_STEMS.some((s) => w.startsWith(s))
}

const NUMERIC_DATE_PATTERNS: RegExp[] = [
  // 2027-02-01
  /(?<!\d)\d{4}-\d{1,2}-\d{1,2}(?!\d)/g,
  // 01.02.2027. / 1. 2. 2027
  /(?<!\d)\d{1,2}\.\s?\d{1,2}\.\s?\d{4}(?!\d)\.?/g,
  // 01/02/2027
  /(?<!\d)\d{1,2}\/\d{1,2}\/\d{4}(?!\d)/g,
]
/** "1. februara 2027", "5. marca 2013", "1 February 2027" */
const DAY_MONTH_YEAR = /(?<!\d)\d{1,2}\.?\s+(\p{L}+)\s+\d{4}(?!\d)\.?/gu
/** "February 1, 2027" */
const MONTH_DAY_YEAR = /(?<!\p{L})(\p{L}+)\s+\d{1,2},?\s+\d{4}(?!\d)/gu

/**
 * Every date written out in the text: digits with a year, or a day and a
 * month name with a year. A day without a year ("do 5. u mjesecu",
 * "do 30. juna naredne godine") is not a date of this contract and passes.
 */
export function findBareDates(text: string): Array<{ match: string; index: number }> {
  const out: Array<{ match: string; index: number }> = []
  for (const re of NUMERIC_DATE_PATTERNS) {
    for (const m of text.matchAll(re)) out.push({ match: m[0], index: m.index ?? 0 })
  }
  for (const m of text.matchAll(DAY_MONTH_YEAR)) {
    if (isMonthWord(m[1])) out.push({ match: m[0], index: m.index ?? 0 })
  }
  for (const m of text.matchAll(MONTH_DAY_YEAR)) {
    if (isMonthWord(m[1])) out.push({ match: m[0], index: m.index ?? 0 })
  }
  return out.sort((a, b) => a.index - b.index)
}

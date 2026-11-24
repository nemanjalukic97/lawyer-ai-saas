/**
 * Monetary amounts in figures and in words.
 *
 *   800,00 KM (osamsto konvertibilnih maraka)
 *   1.250,00 € (hiljadu dvjesta pedeset eura)
 *   45.000,00 RSD (četrdeset pet hiljada dinara)
 *
 * Two rule sets, not one translated:
 *   - the Serbo-Croatian family (sr ekavian, bs/me ijekavian, hr with tisuća /
 *     dvjesto / milijun), agreement by the final digit with 11–14 taking the
 *     genitive plural;
 *   - Slovenian, with the dual, agreement by the final two digits, and units
 *     written before tens in one word (petinštirideset).
 * English is included because the UI can generate in English.
 *
 * Amounts are handled in whole cents to avoid float drift.
 */

export type AmountLanguage = "sr" | "bs" | "me" | "hr" | "sl" | "en"
/**
 * The number-word rule set. Serbian has two: ekavian ("sr": dvesta, dve) and
 * ijekavian ("sr-ijekavian": dvjesta, dvije), chosen together with the
 * jurisdiction in lib/contractDialect.ts.
 */
export type AmountLocale = AmountLanguage | "sr-ijekavian"

/**
 * The euro is one currency that each language names in its own way, so its
 * name follows the LANGUAGE, never the jurisdiction:
 *   sr (both reflexes)  evro, evra      sl  evro, evrov
 *   hr, bs, me          euro, eura      en  euro (not checked)
 * This is the single source; lib/contractDialect.ts reads it from here.
 */
export function euroNameForLocale(locale: AmountLocale): "euro" | "evro" | null {
  switch (locale) {
    case "sr":
    case "sr-ijekavian":
    case "sl":
      return "evro"
    case "bs":
    case "me":
    case "hr":
      return "euro"
    default:
      return null
  }
}
export type Currency = "BAM" | "EUR" | "RSD"

export const CURRENCIES: Currency[] = ["BAM", "EUR", "RSD"]

const CURRENCY_SYMBOL: Record<Currency, string> = {
  BAM: "KM",
  EUR: "€",
  RSD: "RSD",
}

export function currencySymbol(currency: Currency): string {
  return CURRENCY_SYMBOL[currency]
}

/** Largest amount we spell out: just under one billion. */
const MAX_UNITS = 999_999_999

/** Parses "1.250,00", "1250.5", "1 250", "800" into whole cents; null when unusable. */
export function parseAmountToCents(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, "")
  if (!s || !/^[0-9.,]+$/.test(s)) return null
  const lastComma = s.lastIndexOf(",")
  const lastDot = s.lastIndexOf(".")
  let normalised: string
  if (lastComma === -1 && lastDot === -1) {
    normalised = s
  } else {
    const sepIdx = Math.max(lastComma, lastDot)
    const tail = s.slice(sepIdx + 1)
    const sep = s[sepIdx]
    const otherSep = sep === "," ? "." : ","
    const sepCount = s.split(sep).length - 1
    // A single separator followed by 1–2 digits is a decimal point; anything
    // else ("1.250", "1,250,000") is grouping.
    if (sepCount === 1 && tail.length >= 1 && tail.length <= 2) {
      normalised = s.slice(0, sepIdx).split(otherSep).join("") + "." + tail
    } else if (!s.includes(otherSep)) {
      normalised = s.split(sep).join("")
    } else {
      return null
    }
    if (normalised.split(".").length > 2) return null
  }
  const value = Number(normalised)
  if (!Number.isFinite(value) || value < 0) return null
  const cents = Math.round(value * 100)
  if (cents / 100 > MAX_UNITS) return null
  return cents
}

/** "1.250,00 €" — dot grouping, comma decimals, always two decimals. */
export function formatAmountFigure(cents: number, currency: Currency): string {
  const units = Math.floor(cents / 100)
  const sub = cents % 100
  const grouped = String(units).replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  return `${grouped},${String(sub).padStart(2, "0")} ${CURRENCY_SYMBOL[currency]}`
}

/* ------------------------------------------------------------------ */
/* Serbo-Croatian family                                               */
/* ------------------------------------------------------------------ */

type ShVariant = "sr" | "sr-ijekavian" | "bs" | "me" | "hr"
type Gender = "m" | "f"

/** Nominative singular / paucal (2–4) / genitive plural. */
type ShForms = [one: string, few: string, many: string]

function shPluralIndex(n: number): 0 | 1 | 2 {
  const lastTwo = n % 100
  const last = n % 10
  if (lastTwo >= 11 && lastTwo <= 14) return 2
  if (last === 1) return 0
  if (last >= 2 && last <= 4) return 1
  return 2
}

function shIjekavian(v: ShVariant): boolean {
  return v !== "sr"
}

const SH_UNITS_M = ["", "jedan", "dva", "tri", "četiri", "pet", "šest", "sedam", "osam", "devet"]
const SH_TEENS = [
  "deset", "jedanaest", "dvanaest", "trinaest", "četrnaest",
  "petnaest", "šesnaest", "sedamnaest", "osamnaest", "devetnaest",
]
const SH_TENS = ["", "", "dvadeset", "trideset", "četrdeset", "pedeset", "šezdeset", "sedamdeset", "osamdeset", "devedeset"]

function shHundreds(h: number, v: ShVariant): string {
  if (h === 0) return ""
  if (h === 1) return "sto"
  if (h === 2) return v === "hr" ? "dvjesto" : shIjekavian(v) ? "dvjesta" : "dvesta"
  if (h === 3) return v === "hr" ? "tristo" : "trista"
  return ["", "", "", "", "četiristo", "petsto", "šeststo", "sedamsto", "osamsto", "devetsto"][h]
}

function shUnit(u: number, gender: Gender, v: ShVariant): string {
  if (gender === "f") {
    if (u === 1) return "jedna"
    if (u === 2) return shIjekavian(v) ? "dvije" : "dve"
  }
  return SH_UNITS_M[u]
}

/** 1..999 with the final unit agreeing in gender with what is counted. */
function shUnder1000(n: number, gender: Gender, v: ShVariant): string[] {
  const words: string[] = []
  const h = Math.floor(n / 100)
  const rest = n % 100
  if (h) words.push(shHundreds(h, v))
  if (rest >= 10 && rest <= 19) {
    words.push(SH_TEENS[rest - 10])
  } else {
    const t = Math.floor(rest / 10)
    const u = rest % 10
    if (t) words.push(SH_TENS[t])
    if (u) words.push(shUnit(u, gender, v))
  }
  return words
}

function shInteger(n: number, gender: Gender, v: ShVariant): string[] {
  if (n === 0) return ["nula"]
  const words: string[] = []
  const millions = Math.floor(n / 1_000_000)
  const thousands = Math.floor((n % 1_000_000) / 1000)
  const rest = n % 1000

  if (millions) {
    const forms: ShForms =
      v === "hr" ? ["milijun", "milijuna", "milijuna"] : ["milion", "miliona", "miliona"]
    if (millions === 1) words.push(forms[0])
    else words.push(...shUnder1000(millions, "m", v), forms[shPluralIndex(millions)])
  }
  if (thousands) {
    const hr = v === "hr"
    const forms: ShForms = hr ? ["tisuća", "tisuće", "tisuća"] : ["hiljada", "hiljade", "hiljada"]
    if (thousands === 1) words.push(hr ? "tisuću" : "hiljadu")
    else words.push(...shUnder1000(thousands, "f", v), forms[shPluralIndex(thousands)])
  }
  if (rest) words.push(...shUnder1000(rest, gender, v))
  return words
}

type ShNoun = { gender: Gender; forms: ShForms }

function shCurrencyNoun(currency: Currency, v: ShVariant): ShNoun {
  switch (currency) {
    case "BAM":
      return {
        gender: "f",
        forms: ["konvertibilna marka", "konvertibilne marke", "konvertibilnih maraka"],
      }
    case "EUR":
      return euroNameForLocale(v) === "evro"
        ? { gender: "m", forms: ["evro", "evra", "evra"] }
        : { gender: "m", forms: ["euro", "eura", "eura"] }
    case "RSD":
      return { gender: "m", forms: ["dinar", "dinara", "dinara"] }
  }
}

function shSubunitNoun(currency: Currency): ShNoun {
  switch (currency) {
    case "BAM":
      return { gender: "m", forms: ["fening", "feninga", "feninga"] }
    case "EUR":
      return { gender: "m", forms: ["cent", "centa", "centi"] }
    case "RSD":
      return { gender: "f", forms: ["para", "pare", "para"] }
  }
}

function shCounted(n: number, noun: ShNoun, v: ShVariant): string {
  const form = n === 0 ? noun.forms[2] : noun.forms[shPluralIndex(n)]
  return [...shInteger(n, noun.gender, v), form].join(" ")
}

function shWords(cents: number, currency: Currency, v: ShVariant): string {
  const units = Math.floor(cents / 100)
  const sub = cents % 100
  const main = shCounted(units, shCurrencyNoun(currency, v), v)
  if (!sub) return main
  return `${main} i ${shCounted(sub, shSubunitNoun(currency), v)}`
}

/* ------------------------------------------------------------------ */
/* Slovenian                                                           */
/* ------------------------------------------------------------------ */

/** Singular / dual / plural (3–4) / genitive plural (5+ and 0). */
type SlForms = [one: string, two: string, few: string, many: string]

function slPluralIndex(n: number): 0 | 1 | 2 | 3 {
  const lastTwo = n % 100
  if (lastTwo === 1) return 0
  if (lastTwo === 2) return 1
  if (lastTwo === 3 || lastTwo === 4) return 2
  return 3
}

const SL_TEENS = [
  "deset", "enajst", "dvanajst", "trinajst", "štirinajst",
  "petnajst", "šestnajst", "sedemnajst", "osemnajst", "devetnajst",
]
const SL_TENS = ["", "", "dvajset", "trideset", "štirideset", "petdeset", "šestdeset", "sedemdeset", "osemdeset", "devetdeset"]
/** The unit as it appears inside a compound: enaindvajset, dvaindvajset … */
const SL_COMPOUND_UNITS = ["", "ena", "dva", "tri", "štiri", "pet", "šest", "sedem", "osem", "devet"]
const SL_HUNDREDS = ["", "sto", "dvesto", "tristo", "štiristo", "petsto", "šeststo", "sedemsto", "osemsto", "devetsto"]

function slStandaloneUnit(u: number, gender: Gender): string {
  if (u === 1) return gender === "f" ? "ena" : "en"
  if (u === 2) return gender === "f" ? "dve" : "dva"
  if (u === 3) return gender === "f" ? "tri" : "trije"
  if (u === 4) return gender === "f" ? "štiri" : "štirje"
  return SL_COMPOUND_UNITS[u]
}

function slUnder1000(n: number, gender: Gender): string[] {
  const words: string[] = []
  const h = Math.floor(n / 100)
  const rest = n % 100
  if (h) words.push(SL_HUNDREDS[h])
  if (rest >= 10 && rest <= 19) {
    words.push(SL_TEENS[rest - 10])
  } else if (rest >= 20) {
    const t = Math.floor(rest / 10)
    const u = rest % 10
    words.push(u ? `${SL_COMPOUND_UNITS[u]}in${SL_TENS[t]}` : SL_TENS[t])
  } else if (rest > 0) {
    words.push(slStandaloneUnit(rest, gender))
  }
  return words
}

function slInteger(n: number, gender: Gender): string[] {
  if (n === 0) return ["nič"]
  const words: string[] = []
  const millions = Math.floor(n / 1_000_000)
  const thousands = Math.floor((n % 1_000_000) / 1000)
  const rest = n % 1000

  if (millions) {
    const forms: SlForms = ["milijon", "milijona", "milijoni", "milijonov"]
    if (millions === 1) words.push(forms[0])
    else words.push(...slUnder1000(millions, "m"), forms[slPluralIndex(millions)])
  }
  if (thousands) {
    // tisoč does not decline: dva tisoč, pet tisoč. One thousand is bare "tisoč".
    if (thousands === 1) words.push("tisoč")
    else words.push(...slUnder1000(thousands, "m"), "tisoč")
  }
  if (rest) words.push(...slUnder1000(rest, gender))
  return words
}

type SlNoun = { gender: Gender; forms: SlForms }

function slCurrencyNoun(currency: Currency): SlNoun {
  switch (currency) {
    case "BAM":
      return {
        gender: "f",
        forms: ["konvertibilna marka", "konvertibilni marki", "konvertibilne marke", "konvertibilnih mark"],
      }
    case "EUR":
      return { gender: "m", forms: ["evro", "evra", "evri", "evrov"] }
    case "RSD":
      return { gender: "m", forms: ["dinar", "dinarja", "dinarji", "dinarjev"] }
  }
}

function slSubunitNoun(currency: Currency): SlNoun {
  switch (currency) {
    case "BAM":
      return { gender: "m", forms: ["fening", "feninga", "feningi", "feningov"] }
    case "EUR":
      return { gender: "m", forms: ["cent", "centa", "centi", "centov"] }
    case "RSD":
      return { gender: "f", forms: ["para", "pari", "pare", "par"] }
  }
}

function slCounted(n: number, noun: SlNoun): string {
  const form = n === 0 ? noun.forms[3] : noun.forms[slPluralIndex(n)]
  return [...slInteger(n, noun.gender), form].join(" ")
}

function slWords(cents: number, currency: Currency): string {
  const units = Math.floor(cents / 100)
  const sub = cents % 100
  const main = slCounted(units, slCurrencyNoun(currency))
  if (!sub) return main
  return `${main} in ${slCounted(sub, slSubunitNoun(currency))}`
}

/* ------------------------------------------------------------------ */
/* English                                                             */
/* ------------------------------------------------------------------ */

const EN_UNITS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
const EN_TEENS = [
  "ten", "eleven", "twelve", "thirteen", "fourteen",
  "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
]
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]

function enUnder1000(n: number): string[] {
  const words: string[] = []
  const h = Math.floor(n / 100)
  const rest = n % 100
  if (h) words.push(EN_UNITS[h], "hundred")
  if (rest >= 10 && rest <= 19) words.push(EN_TEENS[rest - 10])
  else {
    const t = Math.floor(rest / 10)
    const u = rest % 10
    if (t && u) words.push(`${EN_TENS[t]}-${EN_UNITS[u]}`)
    else if (t) words.push(EN_TENS[t])
    else if (u) words.push(EN_UNITS[u])
  }
  return words
}

function enInteger(n: number): string[] {
  if (n === 0) return ["zero"]
  const words: string[] = []
  const millions = Math.floor(n / 1_000_000)
  const thousands = Math.floor((n % 1_000_000) / 1000)
  const rest = n % 1000
  if (millions) words.push(...enUnder1000(millions), "million")
  if (thousands) words.push(...enUnder1000(thousands), "thousand")
  if (rest) words.push(...enUnder1000(rest))
  return words
}

const EN_NOUNS: Record<Currency, [string, string]> = {
  BAM: ["convertible mark", "convertible marks"],
  EUR: ["euro", "euros"],
  RSD: ["dinar", "dinars"],
}
const EN_SUBNOUNS: Record<Currency, [string, string]> = {
  BAM: ["fening", "feninga"],
  EUR: ["cent", "cents"],
  RSD: ["para", "paras"],
}

function enWords(cents: number, currency: Currency): string {
  const units = Math.floor(cents / 100)
  const sub = cents % 100
  const main = [...enInteger(units), EN_NOUNS[currency][units === 1 ? 0 : 1]].join(" ")
  if (!sub) return main
  return `${main} and ${[...enInteger(sub), EN_SUBNOUNS[currency][sub === 1 ? 0 : 1]].join(" ")}`
}

/* ------------------------------------------------------------------ */

/** The amount and currency spelled out, or null when the language has no rule set. */
export function amountInWords(cents: number, currency: Currency, lang: AmountLocale): string | null {
  if (!Number.isInteger(cents) || cents < 0 || cents / 100 > MAX_UNITS) return null
  switch (lang) {
    case "sr":
    case "sr-ijekavian":
    case "bs":
    case "me":
    case "hr":
      return shWords(cents, currency, lang)
    case "sl":
      return slWords(cents, currency)
    case "en":
      return enWords(cents, currency)
    default:
      return null
  }
}

/** "800,00 KM (osamsto konvertibilnih maraka)"; figures only when there are no words. */
export function formatAmount(cents: number, currency: Currency, lang: AmountLocale): string {
  const figure = formatAmountFigure(cents, currency)
  const words = amountInWords(cents, currency, lang)
  return words ? `${figure} (${words})` : figure
}

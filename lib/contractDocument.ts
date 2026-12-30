/**
 * The typed contract document both generation surfaces share.
 *
 * The model returns this shape as JSON. It never writes a monetary amount, a
 * date or a court name itself: it writes {{amount:<key>}}, {{date:<key>}} and
 * {{courtVenue}} placeholders, and the renderer fills them from what the user
 * typed.
 */

import type { AmountLanguage } from "./amountInWords"
import { findBareDates } from "./contractDate"
import {
  findReflexMismatches,
  findVarietyMismatches,
  type EuroName,
  type Reflex,
  type Variety,
} from "./contractDialect"

export type ContractLanguage = AmountLanguage

export type ContractParty = {
  role: string
  name: string
  address: string
  identifiers?: string[]
}

export type ContractArticle = {
  number: number
  rubrika: string
  body: string
}

export type ContractSignatory = {
  role: string
  name: string
}

export type ContractDocument = {
  /** null renders as a blank fill-in line */
  documentNumber: string | null
  place: string
  date: string
  /** null renders nothing at all */
  legalBasis: string | null
  /** upper case */
  title: string
  parties: ContractParty[]
  recital: string | null
  articles: ContractArticle[]
  signatories: ContractSignatory[]
  closing: string | null
}

/** Stored alongside the document so a saved row can be re-rendered without the form. */
/** Rulings listed under a generated document, for the lawyer only. Never in the document's DOCX or PDF. */
export type CaseLawAppendix = {
  title: string
  note: string
  cases: Array<{ heading: string; text: string }>
  basedOn: string
}

export type StoredContractDocument = {
  version: 1
  language: ContractLanguage
  document: ContractDocument
  /** placeholder key → rendered amount, e.g. monthlyRent → "800,00 KM (osamsto …)" */
  amounts: Record<string, string>
  /** placeholder key → long-form date, e.g. leaseStartDate → "1. februara 2027. godine" */
  dates: Record<string, string>
  /** what the user typed; null renders a blank fill-in line */
  courtVenue: string | null
  /** Generate page only; contracts from the wizard have none. */
  caseLaw?: CaseLawAppendix | null
}

/* ------------------------------------------------------------------ */
/* Headings and labels that follow the OUTPUT LANGUAGE                 */
/* ------------------------------------------------------------------ */

/**
 *   sr, bs, me  Član 1.
 *   hr          Članak 1.
 *   sl          1. člen     (number first — matches the corpus cutter /^(\d+)\. člen/)
 *   en          Article 1.
 */
export function formatArticleHeading(n: number, lang: ContractLanguage): string {
  switch (lang) {
    case "hr":
      return `Članak ${n}.`
    case "sl":
      return `${n}. člen`
    case "en":
      return `Article ${n}.`
    default:
      return `Član ${n}.`
  }
}

export function documentNumberLabel(lang: ContractLanguage): string {
  if (lang === "sl") return "Številka:"
  if (lang === "en") return "No.:"
  return "Broj:"
}

export const FILL_IN_LINE = "______________________"

/* ------------------------------------------------------------------ */
/* Rubrika normalisation                                               */
/* ------------------------------------------------------------------ */

/** Word starts that are proper nouns and keep their capital inside a rubrika. */
const PROPER_NOUN_STEMS =
  /^(Republik|Srpsk|Srbij|Hrvatsk|Crn[aeoi]|Gor[aeiu]j?$|Slovenij|Bosn|Hercegovin|Brčk|Brck|Federacij|Distrikt|Evrop|Europ)/u

function isAcronym(word: string): boolean {
  const letters = word.replace(/[^\p{L}]/gu, "")
  if (letters.length < 2) return false
  // "PDV", "BiH", "EU": any capital after the first letter
  return /\p{Lu}/u.test(letters.slice(1))
}

/**
 * Sentence case for article rubrikas: only the first word is capitalised.
 * "Rešavanje Sporova" → "Rešavanje sporova"; "VIŠA SILA" → "Viša sila";
 * acronyms (PDV, BiH) and proper nouns (Republike Srpske) are kept.
 */
export function normaliseRubrika(raw: string): string {
  let s = raw.trim().replace(/\s+/g, " ")
  // Strip wrapping parentheses and a trailing full stop the model may add.
  s = s.replace(/^\(\s*/, "").replace(/\s*\)$/, "").replace(/\.$/, "").trim()
  if (!s) return s

  const letters = s.replace(/[^\p{L}]/gu, "")
  const allCaps = letters.length > 1 && letters === letters.toLocaleUpperCase() && /\p{Lu}/u.test(letters)
  const words = s.split(" ")

  const out = words.map((word, i) => {
    if (i === 0) {
      const base = allCaps ? word.toLocaleLowerCase() : word
      return base.charAt(0).toLocaleUpperCase() + base.slice(1)
    }
    if (allCaps) return word.toLocaleLowerCase()
    if (isAcronym(word)) return word
    if (PROPER_NOUN_STEMS.test(word)) return word
    const first = word.charAt(0)
    if (first !== first.toLocaleLowerCase()) {
      return first.toLocaleLowerCase() + word.slice(1)
    }
    return word
  })
  return out.join(" ")
}

/* ------------------------------------------------------------------ */
/* Placeholders                                                        */
/* ------------------------------------------------------------------ */

/** Groups: 1 kind (amount | date), 2 key, 3 courtVenue | blank. */
const PLACEHOLDER_RE = /\{\{\s*(?:(amount|date)\s*:\s*([A-Za-z][A-Za-z0-9_]*)|(courtVenue|blank))\s*\}\}/g

/** Rewrites tolerated spacing variants to the canonical {{amount:key}} / {{date:key}} / {{courtVenue}} / {{blank}}. */
function canonicalisePlaceholders(text: string): string {
  return text.replace(PLACEHOLDER_RE, (_m, kind?: string, key?: string, name?: string) =>
    kind ? `{{${kind}:${key}}}` : `{{${name}}}`,
  )
}

export function resolvePlaceholders(
  text: string,
  amounts: Record<string, string>,
  courtVenue: string | null,
  dates: Record<string, string> = {},
): string {
  return text.replace(PLACEHOLDER_RE, (_m, kind?: string, key?: string, name?: string) => {
    if (kind === "amount") return amounts[key!] ?? FILL_IN_LINE
    if (kind === "date") return dates[key!] ?? FILL_IN_LINE
    if (name === "blank") return FILL_IN_LINE
    const venue = courtVenue?.trim()
    return venue ? venue : FILL_IN_LINE
  })
}

/* ------------------------------------------------------------------ */
/* Money and court detectors (run on text with placeholders removed)   */
/* ------------------------------------------------------------------ */

/**
 * A MONETARY amount: digits bound to a currency symbol, code or word, in
 * either order. Bare numbers ("30 dana", "40 časova", "dva primjerka") pass.
 */
const CURRENCY_TOKEN =
  "(?:€|\\$|KM\\b|BAM\\b|EUR\\b|RSD\\b|USD\\b|CHF\\b|din\\.|dinar\\p{L}*|eur[oa]?\\b|euros?\\b|evr[oaie]\\p{L}*|konvertibiln\\p{L}*\\s+mar\\p{L}*|mar(?:ka|ke|aka|ki|k)\\b|cent[aiov]*\\b|fening\\p{L}*)"
const NUMBER_TOKEN = "\\d[\\d.,\\s]*\\d|\\d"
export const MONEY_PATTERN = new RegExp(
  `(?:(?:${NUMBER_TOKEN})\\s*(?:,-\\s*)?${CURRENCY_TOKEN})|(?:${CURRENCY_TOKEN}\\s*(?:${NUMBER_TOKEN}))`,
  "giu",
)

/** A named court: "sud u Ugljeviku", "sodišče v Ljubljani", "Osnovni sud Banja Luka". */
const COURT_TYPE_STEMS = [
  "osnovn", "opštinsk", "općinsk", "okružn", "okrajn", "okrožn", "privredn", "trgovačk",
  "trgovinsk", "gospodarsk", "kantonaln", "višj", "viš", "vrhovn", "apelacion", "županijsk",
]
// No `i` flag: with it, \p{Lu} would also match lower-case letters.
const COURT_TYPE_ALT = COURT_TYPE_STEMS.map((s) => `[${s[0].toUpperCase()}${s[0]}]${s.slice(1)}`).join("|")
const COURT_PATTERNS: RegExp[] = [
  /(?<!\p{L})(?:[Ss]ud|[Ss]uda|[Ss]udu|[Ss]udom|[Ss]odišče|[Ss]odišča|[Ss]odišču|[Cc]ourt)\s+(?:u|v|na|in|of)\s+(?!Republi|Bosn|Federacij|Srbij|Hrvatsk|Crnoj|Sloveniji|BiH)\p{Lu}\p{L}*/gu,
  new RegExp(`(?<!\\p{L})(?:${COURT_TYPE_ALT})\\p{L}*\\s+(?:[Ss]ud|[Ss]odišč|[Cc]ourt)\\p{L}*\\s+(?:u\\s+|v\\s+|in\\s+)?\\p{Lu}\\p{L}*`, "gu"),
]

/**
 * A citation of a law or regulation by article number: "članom 12. Zakona o …",
 * "čl. 5 Pravilnika", "12. člena ZDR-1". Internal references ("članom 3. ovog
 * ugovora") pass. Legal-basis citations come from the corpus in a later task,
 * so the model must not produce them.
 */
const LAW_CITATION_PATTERN =
  /(?<!\p{L})(?:[Čč]lan\p{L}*|[Čč]l\.|[Cc]len\p{L}*|[Čč]len\p{L}*|[Aa]rticle|[Aa]rt\.)\s*\d+[a-z]?\.?\s*(?:(?:stav\p{L}*|odstav\p{L}*|tačk\p{L}*|točk\p{L}*|alineja|paragraph)\s*\d+\.?\s*)*(?:[,\s]*(?:u\s+vezi\s+sa\s+)?)(?!ovog|ove|ovoga|te\s|tega|this)(?:Zakon\p{L}*|zakon\p{L}*|Pravilnik\p{L}*|pravilnik\p{L}*|Uredb\p{L}*|uredb\p{L}*|Odluk\p{L}*|Kolektivn\p{L}*|kolektivn\p{L}*|Law|law|Act|Regulation|[A-ZČŠŽ]{2,}(?:-\d)?)/gu
/** Slovenian puts the number first: "12. členom ZDR-1", "v 5. členu Zakona o …". */
const LAW_CITATION_NUMBER_FIRST =
  /(?<!\p{L})\d+[a-z]?\.\s*[Čč]len\p{L}*\s+(?:(?:odstav\p{L}*|točk\p{L}*|alineja)\s*\d+\.?\s*)*(?!te\s|tega|pogodbe)(?:Zakon\p{L}*|zakon\p{L}*|Pravilnik\p{L}*|pravilnik\p{L}*|Uredb\p{L}*|uredb\p{L}*|Kolektivn\p{L}*|kolektivn\p{L}*|[A-ZČŠŽ]{2,}(?:-\d)?)/gu
/** A named by-law or rulebook, cited or not: "Pravilnik o obrascima ugovora o radu". */
const REGULATION_NAME_PATTERN = /(?<!\p{L})(?:Pravilnik\p{L}*|Uredb\p{L}*|Pravilnik)\s+o\s+\p{L}+/gu

function stripPlaceholders(text: string): string {
  return text.replace(PLACEHOLDER_RE, " ")
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export type ValidationContext = {
  /** Every key here must appear at least once as {{amount:key}}. */
  requiredAmountKeys: string[]
  /** Every key here must appear at least once as {{date:key}}. */
  requiredDateKeys?: string[]
  /** Date keys that may appear but need not (the contract's own date). */
  optionalDateKeys?: string[]
  /** Employment: the salary is gross and net is never mentioned. */
  forbidNet?: boolean
  /** Employment with a content checklist: the employer's work rulebook ("Pravilnik o radu") may be named. */
  allowEmployerActs?: boolean
  /** Jat reflex the whole contract must use (lib/contractDialect.ts); null/absent: no check. */
  reflex?: Reflex | null
  /** Lower-cased words the user typed (names, addresses), exempt from the reflex check. */
  reflexAllow?: string[]
  /** Morphology of the variety (future tense, št/šć); null/absent: no check. */
  variety?: Variety | null
  /** The euro's name where the contract applies; null/absent: no check. */
  euroName?: EuroName | null
}

export type ValidationResult =
  | { ok: true; document: ContractDocument }
  | { ok: false; errors: string[] }

function isStr(v: unknown): v is string {
  return typeof v === "string"
}

function nonEmpty(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0
}

function nullableStr(v: unknown): v is string | null {
  return v === null || typeof v === "string"
}

function snippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 30)
  const end = Math.min(text.length, index + length + 30)
  return `…${text.slice(start, end).replace(/\s+/g, " ").trim()}…`
}

/** Parses the model's reply; tolerates a ```json fence around it. */
export function parseContractJson(raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  let s = raw.trim()
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(s)
  if (fence) s = fence[1]
  try {
    return { ok: true, value: JSON.parse(s) }
  } catch (e) {
    return { ok: false, error: `the reply is not valid JSON (${e instanceof Error ? e.message : String(e)})` }
  }
}

/**
 * Checks the model's output and returns a normalised document: rubrikas in
 * sentence case, title upper case, placeholders canonical. Every failure is
 * named specifically so it can be fed back to the model on the retry.
 */
export function validateContractDocument(input: unknown, ctx: ValidationContext): ValidationResult {
  const errors: string[] = []
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: ["the reply must be a single JSON object"] }
  }
  const o = input as Record<string, unknown>

  const allowed = new Set([
    "documentNumber", "place", "date", "legalBasis", "title",
    "parties", "recital", "articles", "signatories", "closing",
  ])
  for (const key of Object.keys(o)) {
    if (!allowed.has(key)) errors.push(`unexpected field "${key}"`)
  }

  if (!nullableStr(o.documentNumber)) errors.push(`"documentNumber" must be a string or null`)
  if (!isStr(o.place)) errors.push(`"place" must be a string`)
  if (!isStr(o.date)) errors.push(`"date" must be a string`)
  if (!nullableStr(o.legalBasis)) errors.push(`"legalBasis" must be a string or null`)
  if (!nonEmpty(o.title)) errors.push(`"title" must be a non-empty string`)
  if (!nullableStr(o.recital)) errors.push(`"recital" must be a string or null`)
  if (!nullableStr(o.closing)) errors.push(`"closing" must be a string or null`)

  const parties: ContractParty[] = []
  if (!Array.isArray(o.parties) || o.parties.length === 0) {
    errors.push(`"parties" must be a non-empty array`)
  } else {
    o.parties.forEach((p, i) => {
      const r = p as Record<string, unknown>
      if (!r || typeof r !== "object" || !nonEmpty(r.role) || !nonEmpty(r.name) || !isStr(r.address)) {
        errors.push(`parties[${i}] needs non-empty "role" and "name" and a string "address"`)
        return
      }
      let identifiers: string[] | undefined
      if (r.identifiers !== undefined && r.identifiers !== null) {
        if (!Array.isArray(r.identifiers) || !r.identifiers.every(isStr)) {
          errors.push(`parties[${i}].identifiers must be an array of strings`)
        } else {
          identifiers = (r.identifiers as string[]).map((s) => s.trim()).filter(Boolean)
        }
      }
      parties.push({
        role: r.role.trim(),
        name: r.name.trim(),
        address: (r.address as string).trim(),
        ...(identifiers && identifiers.length ? { identifiers } : {}),
      })
    })
  }

  const articles: ContractArticle[] = []
  if (!Array.isArray(o.articles) || o.articles.length === 0) {
    errors.push(`"articles" must be a non-empty array`)
  } else {
    const numbers: unknown[] = []
    o.articles.forEach((a, i) => {
      const r = a as Record<string, unknown>
      if (!r || typeof r !== "object") {
        errors.push(`articles[${i}] must be an object`)
        return
      }
      numbers.push(r.number)
      if (!nonEmpty(r.rubrika)) errors.push(`articles[${i}] needs a non-empty "rubrika"`)
      if (!nonEmpty(r.body)) errors.push(`articles[${i}] needs a non-empty "body"`)
      if (typeof r.number === "number" && nonEmpty(r.rubrika) && nonEmpty(r.body)) {
        articles.push({
          number: r.number,
          rubrika: normaliseRubrika(r.rubrika),
          body: canonicalisePlaceholders(r.body.trim()),
        })
      }
    })
    const sequential = numbers.every((n, i) => n === i + 1)
    if (!sequential) {
      errors.push(
        `articles are not numbered 1..${numbers.length} in order (got ${numbers.map((n) => JSON.stringify(n)).join(", ")}); "number" must be the integer 1, 2, 3 …`,
      )
    }
    articles.forEach((a) => {
      if (/^\s*(član|članak|člen|article)\b/i.test(a.body) || /^\s*\d+\.\s*člen\b/i.test(a.body)) {
        errors.push(`article ${a.number}'s "body" starts with an article heading; the heading is rendered separately — put only the text in "body"`)
      }
    })
  }

  const signatories: ContractSignatory[] = []
  if (!Array.isArray(o.signatories) || o.signatories.length === 0) {
    errors.push(`"signatories" must be a non-empty array`)
  } else {
    o.signatories.forEach((s, i) => {
      const r = s as Record<string, unknown>
      if (!r || typeof r !== "object" || !nonEmpty(r.role) || !isStr(r.name)) {
        errors.push(`signatories[${i}] needs a non-empty "role" and a string "name"`)
        return
      }
      signatories.push({ role: r.role.trim(), name: r.name.trim() })
    })
  }

  // Texts that may carry placeholders or amounts.
  const texts: Array<{ where: string; text: string }> = []
  if (isStr(o.recital)) texts.push({ where: "recital", text: o.recital })
  if (isStr(o.closing)) texts.push({ where: "closing", text: o.closing })
  if (isStr(o.legalBasis)) texts.push({ where: "legalBasis", text: o.legalBasis })
  articles.forEach((a) => texts.push({ where: `article ${a.number}`, text: a.body }))
  parties.forEach((p, i) => texts.push({ where: `parties[${i}]`, text: `${p.name} ${p.address} ${(p.identifiers ?? []).join(" ")}` }))

  const seenKeys = new Set<string>()
  const known = new Set(ctx.requiredAmountKeys)
  const seenDateKeys = new Set<string>()
  const requiredDateKeys = ctx.requiredDateKeys ?? []
  const knownDates = [...new Set([...requiredDateKeys, ...(ctx.optionalDateKeys ?? [])])]
  for (const { where, text } of texts) {
    for (const m of text.matchAll(PLACEHOLDER_RE)) {
      if (m[1] === "amount") {
        seenKeys.add(m[2])
        if (!known.has(m[2])) errors.push(`${where} uses unknown placeholder {{amount:${m[2]}}}; the only amount keys are: ${ctx.requiredAmountKeys.join(", ") || "(none)"}`)
      } else if (m[1] === "date") {
        seenDateKeys.add(m[2])
        if (!knownDates.includes(m[2])) errors.push(`${where} uses unknown placeholder {{date:${m[2]}}}; the only date keys are: ${knownDates.join(", ") || "(none)"}`)
        const after = text.slice((m.index ?? 0) + m[0].length)
        if (/^\s*(?:godine|godina|god\.)(?!\p{L})/u.test(after)) {
          errors.push(`${where} writes "godine" after {{date:${m[2]}}}; the date already ends in "godine" — remove the extra word`)
        }
      }
    }
    const stripped = stripPlaceholders(text)
    const leftover = /\{\{[^}]*\}\}|\{\{|\}\}/.exec(stripped)
    if (leftover) {
      errors.push(`${where} has a malformed placeholder "${snippet(stripped, leftover.index, leftover[0].length)}"; use exactly {{amount:<key>}}, {{date:<key>}}, {{courtVenue}} or {{blank}}`)
    }
    for (const m of stripped.matchAll(MONEY_PATTERN)) {
      errors.push(`an amount appears outside a placeholder in ${where}: "${m[0].trim()}" (${snippet(stripped, m.index ?? 0, m[0].length)}); write {{amount:<key>}} instead`)
    }
    if (ctx.forbidNet) {
      const net = /(?<!\p{L})(?:neto|netto|net salary|net pay|net amount|net wage)(?!\p{L})/iu.exec(stripped)
      if (net) {
        errors.push(`${where} mentions net pay ("${snippet(stripped, net.index, net[0].length)}"); the salary is gross only — never mention net`)
      }
    }
    for (const m of [...stripped.matchAll(LAW_CITATION_PATTERN), ...stripped.matchAll(LAW_CITATION_NUMBER_FIRST)]) {
      errors.push(`${where} cites a law by article number: "${m[0].trim()}"; do not cite any law, regulation or article — refer to the applicable law generically`)
    }
    for (const m of stripped.matchAll(REGULATION_NAME_PATTERN)) {
      if (ctx.allowEmployerActs && /\s+o\s+radu$/iu.test(m[0])) continue
      errors.push(`${where} names a regulation: "${m[0].trim()}"; do not name regulations or rulebooks`)
    }
    for (const re of COURT_PATTERNS) {
      for (const m of stripped.matchAll(re)) {
        errors.push(`${where} names a court: "${m[0].trim()}"; never name a court — write {{courtVenue}} where the court goes`)
      }
    }
  }

  // A date is formatted by the renderer, never written by the model — anywhere.
  const dateTexts = [
    ...texts,
    ...(isStr(o.title) ? [{ where: "title", text: o.title }] : []),
    ...articles.map((a) => ({ where: `article ${a.number} rubrika`, text: a.rubrika })),
    ...signatories.map((sg, i) => ({ where: `signatories[${i}]`, text: `${sg.role} ${sg.name}` })),
  ]
  const dateHint = knownDates.length ? knownDates.map((k) => `{{date:${k}}}`).join(", ") : "no date at all"
  for (const { where, text } of dateTexts) {
    const stripped = stripPlaceholders(text)
    for (const d of findBareDates(stripped)) {
      errors.push(`a date appears outside a placeholder in ${where}: "${d.match.trim()}" (${snippet(stripped, d.index, d.match.length)}); never write a date — use ${dateHint}`)
    }
  }
  if (ctx.reflex || ctx.variety || ctx.euroName) {
    const allow = new Set(ctx.reflexAllow ?? [])
    const prose: Array<{ where: string; text: string }> = []
    if (isStr(o.title)) prose.push({ where: "title", text: o.title })
    if (isStr(o.recital)) prose.push({ where: "recital", text: o.recital })
    if (isStr(o.closing)) prose.push({ where: "closing", text: o.closing })
    articles.forEach((a) => prose.push({ where: `article ${a.number}`, text: `${a.rubrika} ${a.body}` }))
    parties.forEach((p, i) => prose.push({ where: `parties[${i}].role`, text: p.role }))
    signatories.forEach((sg, i) => prose.push({ where: `signatories[${i}].role`, text: sg.role }))
    const other = ctx.reflex === "ijekavian" ? "ekavian" : "ijekavian"
    const varietyName = ctx.variety ? ctx.variety.charAt(0).toUpperCase() + ctx.variety.slice(1) : ""
    for (const { where, text } of prose) {
      const plain = stripPlaceholders(text)
      if (ctx.reflex) {
        for (const m of findReflexMismatches(plain, ctx.reflex, allow)) {
          errors.push(`${where} uses the ${other} form "${m.word}"; the whole contract must be ${ctx.reflex} — write "${m.use}"`)
        }
      }
      for (const m of findVarietyMismatches(plain, ctx.variety ?? null, ctx.euroName ?? null, allow)) {
        if (m.kind === "future") {
          errors.push(`${where} uses the split future "${m.found}"; ${varietyName} merges it — write "${m.use}"`)
        } else if (m.kind === "st-sc") {
          errors.push(`${where} uses "${m.found}", which is not ${varietyName} — write "${m.use}"`)
        } else {
          errors.push(`${where} calls the euro "${m.found}"; in the language of this contract it is "${m.use}"`)
        }
      }
    }
  }

  for (const key of ctx.requiredAmountKeys) {
    if (!seenKeys.has(key)) errors.push(`the placeholder {{amount:${key}}} is missing; every amount the user gave must appear`)
  }
  for (const key of requiredDateKeys) {
    if (!seenDateKeys.has(key)) errors.push(`the placeholder {{date:${key}}} is missing; every date the user gave must appear`)
  }

  if (errors.length) return { ok: false, errors }

  return {
    ok: true,
    document: {
      documentNumber: o.documentNumber as string | null,
      place: (o.place as string).trim(),
      date: (o.date as string).trim(),
      legalBasis: (o.legalBasis as string | null)?.trim() || null,
      title: (o.title as string).trim().toLocaleUpperCase(),
      parties,
      recital: (o.recital as string | null) ? canonicalisePlaceholders((o.recital as string).trim()) || null : null,
      articles,
      signatories,
      closing: (o.closing as string | null) ? canonicalisePlaceholders((o.closing as string).trim()) || null : null,
    },
  }
}

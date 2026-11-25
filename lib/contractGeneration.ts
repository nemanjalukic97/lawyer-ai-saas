/**
 * Prompts and the validate-and-retry loop for typed contract generation.
 * Shared by /dashboard/generate, /dashboard/contracts, /api/ai and
 * scripts/contract-render-smoke.ts so every path runs the same code.
 */

import {
  formatAmount,
  parseAmountToCents,
  type AmountLocale,
  type Currency,
} from "./amountInWords"
import { formatDateLong, formatDateShort, UnparseableDateError } from "./contractDate"
import { reflexAllowList, resolveContractDialect } from "./contractDialect"
import {
  parseContractJson,
  validateContractDocument,
  type ContractDocument,
  type ContractLanguage,
  type StoredContractDocument,
  type ValidationContext,
} from "./contractDocument"

export type ContractJurisdiction =
  | "serbia"
  | "croatia"
  | "bih_fbih"
  | "bih_rs"
  | "bih_brcko"
  | "montenegro"
  | "slovenia"

export const CONTRACT_JURISDICTIONS: ContractJurisdiction[] = [
  "serbia", "croatia", "bih_fbih", "bih_rs", "bih_brcko", "montenegro", "slovenia",
]

/** Default currency follows the JURISDICTION, not the language. The user can change it. */
export const DEFAULT_CURRENCY_BY_JURISDICTION: Record<ContractJurisdiction, Currency> = {
  serbia: "RSD",
  croatia: "EUR",
  bih_fbih: "BAM",
  bih_rs: "BAM",
  bih_brcko: "BAM",
  montenegro: "EUR",
  slovenia: "EUR",
}

const JURISDICTION_NAME: Record<ContractJurisdiction, string> = {
  serbia: "the Republic of Serbia",
  croatia: "the Republic of Croatia",
  bih_fbih: "the Federation of Bosnia and Herzegovina (Bosnia and Herzegovina)",
  bih_rs: "Republika Srpska (Bosnia and Herzegovina)",
  bih_brcko: "Brčko District of Bosnia and Herzegovina",
  montenegro: "Montenegro",
  slovenia: "the Republic of Slovenia",
}

export function jurisdictionNameForPrompt(j: ContractJurisdiction): string {
  return JURISDICTION_NAME[j]
}

const COURT_EXAMPLE: Record<ContractLanguage, string> = {
  sr: "… nadležan je {{courtVenue}}.",
  bs: "… nadležan je {{courtVenue}}.",
  me: "… nadležan je {{courtVenue}}.",
  hr: "… nadležan je {{courtVenue}}.",
  sl: "… je pristojno {{courtVenue}}.",
  en: "… the competent court is {{courtVenue}}.",
}

const GENERIC_LAW_EXAMPLE: Record<ContractLanguage, string> = {
  sr: `"u skladu sa zakonom"`,
  bs: `"u skladu sa zakonom"`,
  me: `"u skladu sa zakonom"`,
  hr: `"u skladu sa zakonom"`,
  sl: `"v skladu z zakonom"`,
  en: `"in accordance with the law"`,
}

const GROSS_WORDING: Record<ContractLanguage, string> = {
  sr: `"bruto zarada"`,
  bs: `"bruto plata"`,
  me: `"bruto zarada"`,
  hr: `"bruto plaća"`,
  sl: `"bruto plača"`,
  en: `"gross salary"`,
}

export type ContractAmountInput = {
  /** placeholder key, e.g. monthlyRent */
  key: string
  /** English description for the model, e.g. "Monthly rent" */
  label: string
  /** what the user typed */
  raw: string
}

export type ContractDateInput = {
  /** placeholder key, e.g. leaseStartDate */
  key: string
  /** English description for the model, e.g. "Lease start date" */
  label: string
  /** what the date input gave: ISO yyyy-mm-dd, or empty */
  iso: string
}

/** The contract's own date, available to the text as {{date:contractDate}}. */
export const CONTRACT_DATE_KEY = "contractDate"

export type ContractGenerationInput = {
  /** English name of the document type, e.g. "Lease Agreement" */
  documentKind: string
  /** stable key, e.g. "lease", "employment" */
  documentKey: string
  jurisdiction: ContractJurisdiction
  secondaryJurisdiction: ContractJurisdiction | null
  language: ContractLanguage
  documentNumber: string | null
  placeOfSigning: string
  /** The contract's own date, ISO yyyy-mm-dd: the header's short form and {{date:contractDate}}. */
  date: string
  currency: Currency
  /** Details that are neither amounts nor dates, English label → value. Empty values become "not given" ({{blank}}). */
  details: Array<{ label: string; value: string }>
  amounts: ContractAmountInput[]
  /** Dates the user picked (start date, delivery date …); the model only ever sees placeholders. */
  dates: ContractDateInput[]
  /** What the user typed; never shown to the model. */
  courtVenue: string | null
  additionalInstructions?: string
}

export type PreparedContractRequest = {
  systemPrompt: string
  userPrompt: string
  validation: ValidationContext
  /** placeholder key → "800,00 KM (osamsto konvertibilnih maraka)" */
  amounts: Record<string, string>
  /** placeholder key → "1. februara 2027. godine" (includes contractDate) */
  dates: Record<string, string>
  /** Fields we own and set after parsing, whatever the model returned. */
  fixed: Pick<ContractDocument, "documentNumber" | "place" | "date" | "legalBasis">
}

export type AmountParseError = { key: string; label: string }

/** Renders every amount; returns the keys whose input is not a number. */
export function renderAmounts(
  amounts: ContractAmountInput[],
  currency: Currency,
  /** From resolveContractDialect(): Serbian words depend on the jurisdiction too. */
  locale: AmountLocale,
): { rendered: Record<string, string>; errors: AmountParseError[] } {
  const rendered: Record<string, string> = {}
  const errors: AmountParseError[] = []
  for (const a of amounts) {
    if (!a.raw.trim()) continue
    const cents = parseAmountToCents(a.raw)
    if (cents === null) {
      errors.push({ key: a.key, label: a.label })
      continue
    }
    rendered[a.key] = formatAmount(cents, currency, locale)
  }
  return { rendered, errors }
}

/**
 * Renders every picked date in the long form. An empty date was not given
 * (→ {{blank}}); a date that was given but does not parse throws
 * UnparseableDateError rather than vanish from the contract.
 */
export function renderDates(dates: ContractDateInput[], language: ContractLanguage): Record<string, string> {
  const rendered: Record<string, string> = {}
  for (const d of dates) {
    if (!d.iso.trim()) continue
    const long = formatDateLong(d.iso, language)
    if (!long) throw new UnparseableDateError(d.label, d.iso)
    rendered[d.key] = long
  }
  return rendered
}

export function prepareContractRequest(input: ContractGenerationInput): PreparedContractRequest {
  // One decision for prompt, amount words and the validator's mixing check.
  const dialect = resolveContractDialect(input.language, input.jurisdiction)
  const lang = dialect.promptLanguage
  const primary = JURISDICTION_NAME[input.jurisdiction]
  const secondary =
    input.secondaryJurisdiction && input.secondaryJurisdiction !== input.jurisdiction
      ? JURISDICTION_NAME[input.secondaryJurisdiction]
      : null
  const isEmployment = input.documentKey === "employment"

  const { rendered } = renderAmounts(input.amounts, input.currency, dialect.amountLocale)
  const amountKeys = Object.keys(rendered)

  // Dates: the user's (required in the text) and the contract's own (optional
  // in the text, always in the header). Either one failing to parse stops here.
  const userDates = renderDates(input.dates, input.language)
  const requiredDateKeys = Object.keys(userDates)
  const contractDateLong = formatDateLong(input.date, input.language)
  const contractDateShort = formatDateShort(input.date, input.language)
  if (!contractDateLong || !contractDateShort) throw new UnparseableDateError("Contract date", input.date)
  const dates: Record<string, string> = { ...userDates, [CONTRACT_DATE_KEY]: contractDateLong }
  const dateLines = [
    ...requiredDateKeys.map((k) => {
      const d = input.dates.find((x) => x.key === k)!
      return `    {{date:${k}}}  — ${d.label}: ${userDates[k]}`
    }),
    `    {{date:${CONTRACT_DATE_KEY}}}  — the date of this contract (optional; only where the text mentions it): ${contractDateLong}`,
  ]
  const exampleKey = requiredDateKeys[0] ?? CONTRACT_DATE_KEY
  const endsInGodine = Object.values(dates).some((v) => v.endsWith(" godine"))

  const fixed = {
    documentNumber: input.documentNumber?.trim() ? input.documentNumber.trim() : null,
    place: input.placeOfSigning.trim(),
    date: contractDateShort,
    legalBasis: null,
  }

  const system: string[] = [
    `You are a legal drafting assistant. You draft a ${input.documentKind} governed by the law of ${primary}.`,
    `Write every string in ${lang}.`,
    ...dialect.promptRules,
    input.currency === "EUR" && dialect.euroName
      ? `CURRENCY NAME: in ${dialect.promptLanguage.split(",")[0]} the euro is called "${dialect.euroName}" (${
          dialect.language === "sl"
            ? "evro, evra, evri, evrov"
            : dialect.euroName === "euro"
            ? "euro, eura, eurima"
            : "evro, evra, evrima"
        }). If you name the currency outside a placeholder, use that name.`
      : "",
    secondary
      ? `JURISDICTIONS: the contract is GOVERNED by the law of ${primary}. The law of ${secondary} is ADDITIONALLY relevant (for example where property is located, registered or used, or where work or performance takes place there). Name both jurisdictions in the contract and refer to the law of each where it applies. They are not interchangeable: the governing-law clause names ${primary}.`
      : "",
    "",
    "OUTPUT: return ONE JSON object and nothing else — no prose, no Markdown, no code fence. It has exactly these fields:",
    `{`,
    `  "documentNumber": string or null   — copy exactly: ${JSON.stringify(fixed.documentNumber)}`,
    `  "place": string                    — copy exactly: ${JSON.stringify(fixed.place)}`,
    `  "date": string                     — copy exactly: ${JSON.stringify(fixed.date)}`,
    `  "legalBasis": null                 — always null`,
    `  "title": string                    — the document title in upper case`,
    `  "parties": [ { "role": string, "name": string, "address": string, "identifiers": [string] } ]`,
    `       — one entry per party, in order; "role" is the party's role in this contract (e.g. the landlord, the employer) in ${lang}; "identifiers" only for ID or registration numbers the user gave, otherwise omit it`,
    `  "recital": string or null          — one short introductory sentence, or null`,
    `  "articles": [ { "number": integer, "rubrika": string, "body": string } ]`,
    `  "signatories": [ { "role": string, "name": string } ] — one per signing party`,
    `  "closing": string or null          — usually null`,
    `}`,
    "",
    "ARTICLES:",
    `- "number" is the integer 1, 2, 3 … in order, with no gaps.`,
    `- "rubrika" is the article's short subject heading, WITHOUT the article number, without the word for "article", without parentheses. Sentence case: capitalise only the first word and proper nouns — ${dialect.rubrikaExample}.`,
    `- "body" is the article text only; never begin it with the article heading. Separate paragraphs with \\n.`,
    "- Cover what the applicable law requires for this document type, then, where the document type calls for them: dispute resolution, amendments, and final provisions (including the number of counterparts).",
    "",
    "AMOUNTS — STRICT:",
    "- Never write a monetary amount, a currency symbol with a number, or an amount in words.",
    amountKeys.length
      ? `- Wherever an amount belongs, write its placeholder exactly as given. Every placeholder below must appear at least once:`
      : `- The user gave no amounts. Do not invent any.`,
    ...amountKeys.map((k) => {
      const a = input.amounts.find((x) => x.key === k)!
      return `    {{amount:${k}}}  — ${a.label}: ${rendered[k]}`
    }),
    "- The placeholder is replaced with the figure and the words, e.g. \"iznosi {{amount:" + (amountKeys[0] ?? "price") + "}}\". Do not repeat the amount in figures or words around it.",
    isEmployment
      ? `- The salary is the GROSS amount. Call it ${GROSS_WORDING[input.language]} (gross). Never mention net pay or a net amount anywhere.`
      : "",
    "",
    "DATES — STRICT:",
    "- Never write a date: no digits in any form (dd.mm.yyyy, yyyy-mm-dd, dd/mm/yyyy), and no day with a month name and a year.",
    "- Wherever a date belongs, write its placeholder exactly as given:",
    ...dateLines,
    requiredDateKeys.length ? "- Every placeholder above that is not marked optional must appear at least once." : "",
    `- The placeholder is replaced with the whole date: "{{date:${exampleKey}}}" becomes "${dates[exampleKey]}". Do not repeat the date around it.${
      endsInGodine ? ` It already ends in "godine": never write "godine" after it.` : ""
    }`,
    "",
    "COURTS — STRICT:",
    `- Never name a court or a town of a court. Where the competent court is named (the dispute-resolution article), write exactly {{courtVenue}} in place of the court's name, e.g. "${COURT_EXAMPLE[input.language]}"`,
    "",
    "MISSING DETAILS — STRICT:",
    "- A detail marked \"not given\" must not be invented or replaced by another value (never reuse a party's address as the property address, for example). Where it belongs, write exactly {{blank}}; it renders as a line to fill in by hand.",
    "",
    "CITATIONS — STRICT:",
    `- Do not cite any law, regulation, rulebook (pravilnik), by-law or article number, and do not name a specific regulation. Refer to the applicable law generically, e.g. ${GENERIC_LAW_EXAMPLE[input.language]}. References to this contract's own articles are allowed.`,
    "- No defined-term parentheticals such as \"(u daljem tekstu: …)\".",
    "- Do not use bracketed placeholders like [NAME]; if information is missing, use a neutral formulation.",
  ]

  const user: string[] = [
    `Document: ${input.documentKind}.`,
    `Governing jurisdiction: ${primary}.`,
    secondary ? `Additionally relevant jurisdiction: ${secondary}.` : "",
    `Output language: ${lang}.`,
    `Place of signing: ${fixed.place}.`,
    `Date of this contract: set in the header; where the text mentions it, use {{date:${CONTRACT_DATE_KEY}}}.`,
    "",
    "Details:",
    ...input.details.map((d) =>
      d.value.trim() ? `- ${d.label}: ${d.value.trim()}` : `- ${d.label}: not given — write {{blank}} where it belongs`,
    ),
    ...amountKeys.map((k) => {
      const a = input.amounts.find((x) => x.key === k)!
      return `- ${a.label}: use {{amount:${k}}}`
    }),
    ...input.dates.map((d) =>
      userDates[d.key]
        ? `- ${d.label}: use {{date:${d.key}}}`
        : `- ${d.label}: not given — write {{blank}} where it belongs`,
    ),
    input.courtVenue?.trim()
      ? "- Competent court: chosen by the user; write {{courtVenue}} where it is named."
      : "- Competent court: not given; write {{courtVenue}} where it is named — it renders as a blank line to fill in.",
  ]
  if (input.additionalInstructions?.trim()) {
    user.push("", "Additional instructions from the lawyer:", input.additionalInstructions.trim())
  }

  return {
    systemPrompt: system.filter((l, i, arr) => l !== "" || arr[i - 1] !== "").join("\n"),
    userPrompt: user.join("\n").replace(/\n{3,}/g, "\n\n"),
    validation: {
      requiredAmountKeys: amountKeys,
      requiredDateKeys,
      optionalDateKeys: [CONTRACT_DATE_KEY],
      forbidNet: isEmployment,
      reflex: dialect.reflex,
      variety: dialect.variety,
      euroName: dialect.euroName,
      // Names and addresses are the user's own spelling and never flagged.
      reflexAllow: reflexAllowList([
        input.placeOfSigning,
        ...input.details.filter((d) => /name|address/i.test(d.label)).map((d) => d.value),
      ]),
    },
    amounts: rendered,
    dates,
    fixed,
  }
}

/**
 * Appended in contract mode instead of buildRagSystemPrompt's Q&A answer
 * format. The knowledge base is supplied for reference only.
 */
export function buildContractRagSystemPrompt(
  basePrompt: string,
  contextBlock: string,
  jurisdiction: string,
): string {
  return (
    basePrompt +
    `\n\n"""\n\n=== LEGAL KNOWLEDGE BASE (${jurisdiction.toUpperCase()}) ===\n\n${contextBlock}\n\n"""\n\n` +
    "Use the knowledge base only to make the contract's terms comply with the law. " +
    "Do not cite it: no law names with article numbers, no regulations, no rulebooks. " +
    "The output format above is unchanged: one JSON object, nothing else."
  )
}

/* ------------------------------------------------------------------ */
/* Validate, retry once with the specific failures, then give up       */
/* ------------------------------------------------------------------ */

export type ContractCall = (
  systemPrompt: string,
  userPrompt: string,
) => Promise<{ content: string; tokensUsed: number; costUsd: number }>

export type ContractAttempt = { attempt: number; ok: boolean; errors: string[] }

export type ContractGenerationResult =
  | {
      ok: true
      document: ContractDocument
      attempts: ContractAttempt[]
      tokensUsed: number
      costUsd: number
    }
  | {
      ok: false
      errors: string[]
      attempts: ContractAttempt[]
      tokensUsed: number
      costUsd: number
    }

function check(raw: string, ctx: ValidationContext): { ok: true; document: ContractDocument } | { ok: false; errors: string[] } {
  const parsed = parseContractJson(raw)
  if ("error" in parsed) return { ok: false, errors: [parsed.error] }
  return validateContractDocument(parsed.value, ctx)
}

export function retryPrompt(userPrompt: string, previousReply: string, errors: string[]): string {
  return [
    userPrompt,
    "",
    "Your previous reply was:",
    previousReply.slice(0, 20000),
    "",
    "It failed these checks:",
    ...errors.map((e) => `- ${e}`),
    "",
    "Return the complete corrected JSON object. Fix every listed problem and keep everything else.",
  ].join("\n")
}

export async function generateContractDocument(opts: {
  call: ContractCall
  systemPrompt: string
  userPrompt: string
  validation: ValidationContext
  fixed: PreparedContractRequest["fixed"]
  log?: (attempt: ContractAttempt) => void
}): Promise<ContractGenerationResult> {
  const attempts: ContractAttempt[] = []
  let tokensUsed = 0
  let costUsd = 0
  let userPrompt = opts.userPrompt
  let lastErrors: string[] = []

  for (let attempt = 1; attempt <= 2; attempt++) {
    const reply = await opts.call(opts.systemPrompt, userPrompt)
    tokensUsed += reply.tokensUsed
    costUsd += reply.costUsd
    const result = check(reply.content, opts.validation)
    const record: ContractAttempt = { attempt, ok: result.ok, errors: "errors" in result ? result.errors : [] }
    attempts.push(record)
    opts.log?.(record)
    if ("document" in result) {
      return {
        ok: true,
        document: { ...result.document, ...opts.fixed },
        attempts,
        tokensUsed,
        costUsd: Number(costUsd.toFixed(6)),
      }
    }
    lastErrors = record.errors
    userPrompt = retryPrompt(opts.userPrompt, reply.content, record.errors)
  }
  return { ok: false, errors: lastErrors, attempts, tokensUsed, costUsd: Number(costUsd.toFixed(6)) }
}

export function toStoredContract(
  document: ContractDocument,
  language: ContractLanguage,
  amounts: Record<string, string>,
  courtVenue: string | null,
  dates: Record<string, string>,
): StoredContractDocument {
  return {
    version: 1,
    language,
    document,
    amounts,
    dates,
    courtVenue: courtVenue?.trim() ? courtVenue.trim() : null,
  }
}

/** Reads a stored document back from a jsonb column; null when absent or not ours. */
export function readStoredContract(value: unknown): StoredContractDocument | null {
  if (!value || typeof value !== "object") return null
  const v = value as Partial<StoredContractDocument>
  if (v.version !== 1 || !v.document || typeof v.language !== "string") return null
  return {
    version: 1,
    language: v.language,
    document: v.document,
    amounts: v.amounts ?? {},
    // Rows saved before dates became placeholders have none.
    dates: v.dates ?? {},
    courtVenue: v.courtVenue ?? null,
  } as StoredContractDocument
}

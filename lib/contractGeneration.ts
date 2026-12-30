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
  buildChecklistPromptBlock,
  buildChecklistReportUserPrompt,
  buildRedraftPrompt,
  CHECKLIST_REPORT_SYSTEM_PROMPT,
  checklistResult,
  decideChecklist,
  draftText,
  employmentChecklist,
  type Checklist,
  type ChecklistDecision,
  type ContractChecklistResult,
} from "./employmentChecklist"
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

/** Every type a page can ask for as a typed contract. The route refuses a request that names none of them. */
export const CONTRACT_DOCUMENT_KEYS = [
  "employment",
  "service",
  "sales",
  "lease",
  "nda",
  "partnership",
  "power_of_attorney",
] as const
export type ContractDocumentKey = (typeof CONTRACT_DOCUMENT_KEYS)[number]

export function isContractDocumentKey(v: unknown): v is ContractDocumentKey {
  return typeof v === "string" && (CONTRACT_DOCUMENT_KEYS as readonly string[]).includes(v)
}

export type ContractGenerationInput = {
  /** English name of the document type, e.g. "Lease Agreement" */
  documentKind: string
  /** Decides the rules: "employment" always brings the content checklist, whichever page asks. */
  documentKey: ContractDocumentKey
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
  /** Sent with the request: the route picks the checks and the search from it. */
  documentKey: ContractDocumentKey
  systemPrompt: string
  userPrompt: string
  validation: ValidationContext
  /** placeholder key → "800,00 KM (osamsto konvertibilnih maraka)" */
  amounts: Record<string, string>
  /** placeholder key → "1. februara 2027. godine" (includes contractDate) */
  dates: Record<string, string>
  /** Fields we own and set after parsing, whatever the model returned. */
  fixed: Pick<ContractDocument, "documentNumber" | "place" | "date" | "legalBasis">
  /** Content checklist only: every detail the user typed, to tell their values from the model's. */
  givenValues?: string[]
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
  // Employment: the labour act's content article, as the list it is (lib/employmentChecklist.ts).
  // By type, never by page: Generate went without it for months because each page had to ask.
  const checklist = isEmployment ? employmentChecklist(input.jurisdiction) : null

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
    checklist ? buildChecklistPromptBlock(checklist) : "",
    "CITATIONS — STRICT:",
    `- Do not cite any law, regulation, rulebook (pravilnik), by-law or article number, and do not name a specific regulation. Refer to the applicable law generically, e.g. ${GENERIC_LAW_EXAMPLE[input.language]}. References to this contract's own articles are allowed.`,
    checklist
      ? `- EXCEPTION for this employment contract: where the REQUIRED CONTENT rules allow an item to be replaced by a reference, you may name, by its kind, the employer's own work rulebook (e.g. "Pravilnik o radu poslodavca") or the collective agreement that applies. Never name any other regulation and never write an article number of a law; where an article of the employer's act or collective agreement must be named, write its number as {{blank}}.`
      : "",
    "- No defined-term parentheticals such as \"(u daljem tekstu: …)\".",
    checklist
      ? // A "neutral formulation" of working time is "full-time": the checklist's first drafts invented
        // terms 7 of 7 (2026-12-12) while this line asked for one. With the checklist, missing is {{blank}}.
        "- Do not use bracketed placeholders like [NAME]; if information is missing, write {{blank}}."
      : "- Do not use bracketed placeholders like [NAME]; if information is missing, use a neutral formulation.",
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
    documentKey: input.documentKey,
    systemPrompt: system.filter((l, i, arr) => l !== "" || arr[i - 1] !== "").join("\n"),
    userPrompt: user.join("\n").replace(/\n{3,}/g, "\n\n"),
    validation: {
      requiredAmountKeys: amountKeys,
      requiredDateKeys,
      optionalDateKeys: [CONTRACT_DATE_KEY],
      forbidNet: isEmployment,
      ...(checklist ? { allowEmployerActs: true } : {}),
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
    ...(checklist ? { givenValues: givenValueList(input.placeOfSigning, input.details, input.additionalInstructions) } : {}),
  }
}

/**
 * The details the user typed, trimmed and bounded, for the checklist's provenance check. The lawyer's
 * additional instructions count too, phrase by phrase ("Probni rad 3 mjeseca, …"): a clause they asked
 * for is theirs, not the model's.
 */
export function givenValueList(
  place: string,
  details: Array<{ label: string; value: string }>,
  additionalInstructions?: string | null,
): string[] {
  const phrases = (additionalInstructions ?? "").split(/[.;,\n]+/)
  return [place, ...details.map((d) => d.value), ...phrases]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((v) => v.length > 0 && !/\{\{/.test(v))
    .map((v) => v.slice(0, 300))
    .slice(0, 60)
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
  /** Aborts the call at the request's deadline (employment checklist). */
  signal?: AbortSignal,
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
  signal?: AbortSignal
  /** 2 by default: one retry with the validation errors. */
  maxAttempts?: number
}): Promise<ContractGenerationResult> {
  const attempts: ContractAttempt[] = []
  let tokensUsed = 0
  let costUsd = 0
  let userPrompt = opts.userPrompt
  let lastErrors: string[] = []

  const maxAttempts = opts.maxAttempts ?? 2
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const reply = await opts.call(opts.systemPrompt, userPrompt, opts.signal)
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

/* ------------------------------------------------------------------ */
/* Employment: draft, report, the program decides, redraft once         */
/* ------------------------------------------------------------------ */

/**
 * How long after the request started the route aborts an employment contract's model calls.
 *
 * From the slowest value of each phase over the 23 employment contracts logged on gpt-6.2-sol,
 * 22 to 24 December 2026: before the first call 4.1 s, draft 18.2 s, check 17.4 s, redraft counted
 * as a full draft 18.2 s, second check 17.4 s. Together 75.3 s; the rest is for retrieval slower
 * than those 23 showed. It was 55 s, set for gpt-4o. A slower model needs it derived again.
 *
 * Only 2 of the 23 needed a redraft, both Slovenian (53.8 and 54.2 s in all), and the case for a
 * longer deadline rests on those two: the other 21 ended within 37.5 s.
 */
export const CONTRACT_DEADLINE_MS = 80_000

export type ChecklistLog = {
  jurisdiction: string
  /** Missing after the first draft, then after the redraft (if any). */
  missing_first: string[]
  missing_final: string[]
  /** Stated values not in the user's details, after the first draft and finally. */
  unverified_first: string[]
  unverified_final: string[]
  outcomes: Record<string, number>
  redrafted: boolean
  /**
   * The redraft was wanted but not used: too little time left to start it, the deadline cut it
   * off, it failed validation, or it was no better.
   */
  redraft_skipped: null | "time_budget" | "deadline" | "validation_failed" | "not_better"
  report_calls: number
  report_failed: boolean
  draft_calls: number
  report_ms: number
  redraft_ms: number
}

export type EmploymentGenerationResult = ContractGenerationResult & {
  checklist: ContractChecklistResult | null
  checklistLog: ChecklistLog | null
}

/**
 * Employment with a content checklist. The draft goes through generateContractDocument as before;
 * then one report call, and the program decides what is missing or unverified
 * (lib/employmentChecklist.ts). Anything flagged: ONE redraft naming the items, a second report, and
 * the better of the two drafts (fewer flagged; a tie goes to the redraft). Whatever is still flagged
 * is returned to be named to the user. The contract is never withheld for a flagged item.
 *
 * Time: every model call gets `signal`, which the route aborts CONTRACT_DEADLINE_MS after the
 * request started, inside its maxDuration. The redraft starts only with `redraftNeedsMs` left before
 * `deadlineAt`, makes ONE attempt (no validation retry), and is dropped if the deadline cuts it or
 * its report off: the first draft stands, its gaps named.
 */
export async function generateEmploymentWithChecklist(opts: {
  call: ContractCall
  /** The report call (JSON mode). */
  reportCall: ContractCall
  systemPrompt: string
  userPrompt: string
  validation: ValidationContext
  fixed: PreparedContractRequest["fixed"]
  checklist: Checklist
  log?: (attempt: ContractAttempt) => void
  /** The details the user typed (PreparedContractRequest.givenValues); omitted, values are not checked. */
  givenValues?: string[]
  /** Aborted by the caller at the deadline; every model call gets it. */
  signal?: AbortSignal
  /** Same clock as `now`: no redraft starts with less than `redraftNeedsMs` left before it. */
  deadlineAt?: number
  /** One draft attempt and one report; observed p90 about 10 s + 14 s. */
  redraftNeedsMs?: number
  now?: () => number
}): Promise<EmploymentGenerationResult> {
  const now = opts.now ?? Date.now
  const deadlineAt = opts.deadlineAt ?? Number.POSITIVE_INFINITY
  const needs = opts.redraftNeedsMs ?? 25_000
  const c = opts.checklist
  const flagged = (d: ChecklistDecision) => d.missing.length + d.unverified.length

  const first = await generateContractDocument(opts)
  if (!first.ok) return { ...first, checklist: null, checklistLog: null }

  let tokensUsed = first.tokensUsed
  let costUsd = first.costUsd
  let reportCalls = 0
  let reportFailed = false
  let reportMs = 0
  let redraftMs = 0
  const attempts = [...first.attempts]

  const report = async (doc: ContractDocument): Promise<ChecklistDecision | null> => {
    const t0 = now()
    reportCalls++
    try {
      const reply = await opts.reportCall(CHECKLIST_REPORT_SYSTEM_PROMPT, buildChecklistReportUserPrompt(c, draftText(doc)), opts.signal)
      tokensUsed += reply.tokensUsed
      costUsd += reply.costUsd
      let parsed: unknown
      try {
        parsed = JSON.parse(reply.content)
      } catch {
        reportFailed = true
        return null
      }
      return decideChecklist(parsed, c, doc, opts.givenValues)
    } catch {
      reportFailed = true
      return null
    } finally {
      reportMs += now() - t0
    }
  }

  let document = first.document
  const firstDecision = await report(document)
  let decision = firstDecision
  let redrafted = false
  let redraftSkipped: ChecklistLog["redraft_skipped"] = null
  let comparedWorse = false

  if (firstDecision && flagged(firstDecision) > 0) {
    if (deadlineAt - now() < needs || opts.signal?.aborted) {
      redraftSkipped = "time_budget"
    } else {
      const t0 = now()
      let second: ContractGenerationResult | null = null
      try {
        second = await generateContractDocument({
          ...opts,
          maxAttempts: 1,
          userPrompt: buildRedraftPrompt(opts.userPrompt, first.document, c, firstDecision.missing, firstDecision.unverified),
        })
      } catch {
        // The deadline (or the API) cut the redraft off: the first draft stands.
        redraftSkipped = "deadline"
      }
      redraftMs = now() - t0
      if (second) {
        tokensUsed += second.tokensUsed
        costUsd += second.costUsd
        attempts.push(...second.attempts.map((a) => ({ ...a, attempt: a.attempt + first.attempts.length })))
        if (!second.ok) {
          redraftSkipped = "validation_failed"
        } else {
          const secondDecision = await report(second.document)
          if (secondDecision && flagged(secondDecision) <= flagged(firstDecision)) {
            document = second.document
            decision = secondDecision
            redrafted = true
          } else {
            comparedWorse = secondDecision !== null
            redraftSkipped = !secondDecision && opts.signal?.aborted ? "deadline" : "not_better"
          }
        }
      }
    }
  }

  const outcomes: Record<string, number> = {}
  for (const i of decision?.items ?? []) outcomes[i.outcome] = (outcomes[i.outcome] ?? 0) + 1

  return {
    ok: true,
    document,
    attempts,
    tokensUsed,
    costUsd: Number(costUsd.toFixed(6)),
    checklist: checklistResult(c, decision, redrafted, redraftSkipped ? (comparedWorse ? "not_better" : "unfinished") : null),
    checklistLog: {
      jurisdiction: c.jurisdiction,
      missing_first: firstDecision?.missing ?? [],
      missing_final: decision?.missing ?? [],
      unverified_first: firstDecision?.unverified ?? [],
      unverified_final: decision?.unverified ?? [],
      outcomes,
      redrafted,
      redraft_skipped: redraftSkipped,
      report_calls: reportCalls,
      report_failed: reportFailed,
      draft_calls: attempts.length,
      report_ms: reportMs,
      redraft_ms: redraftMs,
    },
  }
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
    caseLaw: v.caseLaw && Array.isArray(v.caseLaw.cases) ? v.caseLaw : null,
  } as StoredContractDocument
}

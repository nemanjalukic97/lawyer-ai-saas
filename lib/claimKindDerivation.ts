/**
 * Derives the kind of claim (lib/limitationClaim.ts) from the facts the user typed on the
 * prediction form, so the form can pre-fill the field. The user can change it; the program never
 * sends a derived kind the user has not seen.
 *
 * The model reports facts, the program concludes (decideClaimKind). One short call with a
 * constrained JSON answer: what the claim is, and each party's status, each with a phrase copied
 * from the facts. The model never names "commercial": whether a sale is between businesses is the
 * program's conclusion from two reported statuses, each of which must be quoted.
 *
 * Withheld (the field stays empty, as before):
 *   - the answer is not JSON or uses an unknown category; the claim is "unclear";
 *   - the claim is "special": it has its own limitation period that no kind covers (corruption
 *     damages, a land-register document, building-management charges). Never mapped to the nearest
 *     kind: a wrong kind is a confident wrong article;
 *   - a sale of goods or services, or a utility supply, where a party's status the decision needs
 *     is not stated (or not quoted);
 *   - a sale where the commercial article's parties are not settled for the jurisdiction (decided
 *     2026-12-07): SRB/RS/FBiH 374 and MNE 383 say "pravnih lica" (legal persons), so a sole trader
 *     is withheld; HR 228 names no parties, so a natural person is withheld (lawyer list). SLO 349
 *     covers commercial contracts, which OZ 13 defines as contracts between business entities,
 *     sole traders included.
 *   - a quote the facts do not contain (folded for case, whitespace and quotes).
 *
 * Pure module: the endpoint (app/api/ai/claim-kind/route.ts) makes the call.
 */
import type { LimitationClaimKind } from "./limitationClaim"
import { cmpYmd, fmtDmy, parseDmy, quoteHoldsDate, type DateRole, type Ymd } from "./limitationDates"

export const CLAIM_KIND_MIN_FACTS = 40

export const CLAIM_CATEGORIES = [
  "sale_goods_services",
  "loan",
  "other_debt",
  "periodic",
  "periodic_right",
  "rent",
  "damages",
  "criminal_damages",
  "utility_supply",
  "telecom_subscription",
  "court_established",
  "insurance",
  "special",
  "unclear",
] as const
export type ClaimCategory = (typeof CLAIM_CATEGORIES)[number]
export const PARTY_STATUSES = ["legal_person", "sole_trader", "individual", "not_stated"] as const
export type PartyStatus = (typeof PARTY_STATUSES)[number]

export const CLAIM_KIND_SYSTEM_PROMPT = `You read the facts of a civil money claim under the law of Serbia, Croatia, Bosnia and Herzegovina, Montenegro or Slovenia and report two things: what the claim is, and who the parties are. The facts are written in one of those languages or in English. Report only what the facts state.

1. "claim" — exactly one of:
- "sale_goods_services": payment under a contract for the sale of goods, the performance of works or the provision of services (e.g. an unpaid invoice for goods delivered, for construction work, for a service).
- "loan": repayment of a money loan, including a loan repaid in instalments.
- "other_debt": another contractual money debt that is not a sale of goods, works or services, or unjust enrichment.
- "periodic": interest, maintenance, annuities or other recurring payments falling due yearly or more often under one continuing right, when the claim is for the instalments. Not loan instalments, not rent, not charges for goods or services supplied.
- "periodic_right": the right as a whole from which periodic payments arise (e.g. the claimant asks the court to confirm the right to a lifelong annuity or to future payments itself, not only overdue instalments).
- "rent": rent owed under a lease.
- "damages": compensation for damage caused to the claimant (e.g. a traffic accident, injury, damage to property), when the facts do not state that the damage was caused by a criminal offence.
- "criminal_damages": compensation for damage caused by a criminal offence, when the facts state the offence (a conviction, a criminal charge or proceedings, or an act the facts call a criminal offence).
- "utility_supply": payment for supplied electricity, heat, gas or water, or for chimney-sweeping or waste/cleaning services.
- "telecom_subscription": radio or television fees; post, telephone, mobile, internet, e-mail, web or cable charges; subscriptions to periodicals.
- "court_established": a claim already established by a final decision of a court or other authority, a settlement before a court or other authority, or a notarial act (e.g. collecting a debt awarded by a final judgment).
- "insurance": a claim under an insurance contract (by the insured, a beneficiary, a third party or the insurer).
- "special": compensation for damage caused by corruption; a claim to be given a document for entry in the land register; charges for managing a residential building.
- "unclear": the facts describe several claims of different kinds, no money claim, or a claim that fits two of the categories above.

2. "claimant" and "defendant" — each exactly one of:
- "legal_person": a company or other legal person, including a public enterprise or a public body.
- "sole_trader": a natural person registered to carry on a business in their own name (preduzetnik, poduzetnik, obrtnik, samostalni privrednik, samostojni podjetnik / s.p.), acting in that business.
- "individual": a natural person not acting as a business.
- "not_stated": the facts do not say. Answer this whenever the status is not stated; do not infer it from the goods, the amount or the court.

Every value except "unclear" and "not_stated" needs a basis: the shortest phrase, copied character for character from the facts, that states it. Empty string otherwise. Do not use the case type, the court or the amount.

3. "dates" — four dates, each only if the facts state it as a day (d.m.yyyy). Each is {"date": "d.m.yyyy", "basis": "..."}, where the basis is the shortest phrase, copied character for character from the facts, that contains that date and says what it is. Otherwise {"date": "", "basis": ""}.
- "due": the day the debtor had to pay or perform, from which the creditor could demand it: the due date of an invoice, the agreed repayment date of a loan, the day rent fell due, the day a decision or settlement became enforceable. Not the day a contract was made, an invoice was issued, money was lent or goods were delivered, unless the facts say payment was due that day.
- "damage_known": the day the injured party learned of the damage.
- "tortfeasor_known": the day the injured party learned who caused the damage. If the facts give one day for learning of both, give it for both.
- "damage_arose": the day the damage itself arose or appeared. It is the day of the event that caused it only if the facts say the damage arose then (e.g. a vehicle damaged in an accident on that day); if the damage appeared later, it is that later day.

Answer with one JSON object and nothing else:
{"claim": "...", "claim_basis": "...", "claimant": "...", "claimant_basis": "...", "defendant": "...", "defendant_basis": "...", "dates": {"due": {"date": "", "basis": ""}, "damage_known": {"date": "", "basis": ""}, "tortfeasor_known": {"date": "", "basis": ""}, "damage_arose": {"date": "", "basis": ""}}}`

export function buildClaimKindUserPrompt(facts: string, context: string): string {
  const parts = [`KEY FACTS:\n${facts.trim()}`]
  if (context.trim()) parts.push(`ADDITIONAL CONTEXT:\n${context.trim()}`)
  return parts.join("\n\n")
}

export type ClaimKindWithheld =
  | "invalid_json"
  | "unclear"
  | "unknown_kind"
  | "basis_missing"
  | "basis_not_in_facts"
  | "outside_taxonomy"
  | "party_status_not_stated"
  | "sole_trader"
  | "party_unsettled_hr"
  | "facts_too_short"
  | "call_failed"

/** What the model reported, after the quote checks. Logged by category only (never the quotes). */
export type ClaimKindReport = { claim: ClaimCategory; claimant: PartyStatus; defendant: PartyStatus }

/** A start date the program derived from the reported dates, with the quotes it rests on (d.m.yyyy). */
export type DerivedRoleDate = { date: string; quotes: string[] }
export type DerivedRoleDates = Partial<Record<DateRole, DerivedRoleDate>>

export type ClaimKindDerivation = {
  /** Start dates by role, derived whatever the kind (a kind the user picks can use them); empty when none. */
  dates?: DerivedRoleDates
  kind: LimitationClaimKind | null
  /** The phrases of the facts the kind rests on (joined with " · "); null when withheld. */
  basis: string | null
  /** Why the kind was withheld; null when derived. */
  withheld: null | ClaimKindWithheld
  /** The reported categories; absent when the answer could not be read. */
  report?: ClaimKindReport
}

/** Lowercase, straight quotes removed, whitespace collapsed, edge punctuation stripped. */
export function foldForQuote(s: string): string {
  return s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[“”„«»"'‘’`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\s.,;:!?()\-–—]+|[\s.,;:!?()\-–—]+$/g, "")
}

const isBusiness = (p: PartyStatus) => p === "legal_person" || p === "sole_trader"

/**
 * A sale of goods or services: commercial or general, by the act's commercial article.
 *  - SRB/RS/FBiH/Brčko 374, MNE 383: between legal persons. A natural person → general; a sole
 *    trader → withheld.
 *  - SLO 349 with OZ 13: between business entities, sole traders included. A natural person → general.
 *  - HR 228: no parties named. Both businesses → commercial; a natural person → withheld.
 * An unknown jurisdiction is treated as the BCS acts (the strictest).
 */
function decideSale(r: ClaimKindReport, jurisdiction: string | null | undefined): { kind: LimitationClaimKind } | { withheld: ClaimKindWithheld } {
  const parties = [r.claimant, r.defendant]
  if (jurisdiction === "croatia") {
    if (parties.includes("individual")) return { withheld: "party_unsettled_hr" }
    if (parties.every(isBusiness)) return { kind: "commercial" }
    return { withheld: "party_status_not_stated" }
  }
  if (parties.includes("individual")) return { kind: "general" }
  if (jurisdiction === "slovenia") return parties.every(isBusiness) ? { kind: "commercial" } : { withheld: "party_status_not_stated" }
  if (parties.every((p) => p === "legal_person")) return { kind: "commercial" }
  if (parties.includes("sole_trader")) return { withheld: "sole_trader" }
  return { withheld: "party_status_not_stated" }
}

/** The program's conclusion from the report. Pure; the table in the module comment. */
export function decideClaimKind(r: ClaimKindReport, jurisdiction?: string | null): { kind: LimitationClaimKind } | { withheld: ClaimKindWithheld } {
  switch (r.claim) {
    case "special":
      return { withheld: "outside_taxonomy" }
    case "unclear":
      return { withheld: "unclear" }
    case "loan":
    case "other_debt":
      return { kind: "general" }
    case "periodic":
    case "periodic_right":
    case "rent":
    case "damages":
    case "criminal_damages":
    case "court_established":
    case "insurance":
      return { kind: r.claim }
    case "telecom_subscription":
      return { kind: "utilities" }
    case "utility_supply":
      // The one-year article covers supply to a household; supply to a business is a sale.
      if (r.defendant === "individual") return { kind: "utilities" }
      if (isBusiness(r.defendant)) return decideSale(r, jurisdiction)
      return { withheld: "party_status_not_stated" }
    case "sale_goods_services":
      return decideSale(r, jurisdiction)
  }
}

/**
 * The model reports four dates, each with a quote; the program decides the roles
 * (lib/limitationDates.ts). A date counts only if its quote is in the facts and states that date, and
 * it is not after the filing date. Knowledge is the later of damage_known and tortfeasor_known, and
 * needs both: the 3-year period runs from knowing the damage AND who caused it.
 */
export function deriveRoleDates(raw: unknown, facts: string, context: string, filing?: Ymd | null): DerivedRoleDates {
  const text = `${facts}\n${context}`
  const read =(k: string): { date: Ymd; quote: string } | null => {
    const v = raw && typeof raw === "object" ? (raw as Record<string, unknown>)[k] : null
    if (!v || typeof v !== "object") return null
    const o = v as Record<string, unknown>
    const date = parseDmy(o.date)
    const quote = typeof o.basis === "string" ? o.basis.trim() : ""
    if (!date || !quoteHoldsDate(quote, date, text)) return null
    if (filing && cmpYmd(date, filing) > 0) return null
    return { date, quote }
  }
  const out: DerivedRoleDates = {}
  const due = read("due")
  if (due) out.maturity = { date: fmtDmy(due.date), quotes: [due.quote] }
  const dk = read("damage_known")
  const tk = read("tortfeasor_known")
  if (dk && tk) {
    const later = cmpYmd(dk.date, tk.date) >= 0 ? dk : tk
    out.knowledge = { date: fmtDmy(later.date), quotes: [...new Set([dk.quote, tk.quote])] }
  }
  const arose = read("damage_arose")
  if (arose) out.damageArose = { date: fmtDmy(arose.date), quotes: [arose.quote] }
  return out
}

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v)

export function parseClaimKind(raw: string, facts: string, context: string, jurisdiction?: string | null, filing?: Ymd | null): ClaimKindDerivation {
  let dates: DerivedRoleDates = {}
  const withheld = (w: ClaimKindWithheld, report?: ClaimKindReport): ClaimKindDerivation => ({ kind: null, basis: null, withheld: w, ...(report ? { report } : {}), dates })
  let obj: unknown
  try {
    obj = JSON.parse(raw)
  } catch {
    return withheld("invalid_json")
  }
  if (!obj || typeof obj !== "object") return withheld("invalid_json")
  const o = obj as Record<string, unknown>
  dates = deriveRoleDates(o.dates, facts, context, filing)
  if (!isOneOf(CLAIM_CATEGORIES, o.claim)) return withheld("unknown_kind")
  const haystack = foldForQuote(`${facts}\n${context}`)
  const quoted = (v: unknown): string | null => {
    const q = typeof v === "string" ? foldForQuote(v) : ""
    return q.length >= 3 && haystack.includes(q) ? (v as string).trim() : null
  }
  /** A status counts only with its own quote from the facts; otherwise it is not stated. */
  const party = (status: unknown, basis: unknown): { status: PartyStatus; quote: string | null } => {
    if (!isOneOf(PARTY_STATUSES, status) || status === "not_stated") return { status: "not_stated", quote: null }
    const quote = quoted(basis)
    return quote ? { status, quote } : { status: "not_stated", quote: null }
  }
  const claimant = party(o.claimant, o.claimant_basis)
  const defendant = party(o.defendant, o.defendant_basis)
  const report: ClaimKindReport = { claim: o.claim, claimant: claimant.status, defendant: defendant.status }

  if (o.claim === "unclear") return withheld("unclear", report)
  const claimRaw = typeof o.claim_basis === "string" ? foldForQuote(o.claim_basis) : ""
  if (o.claim !== "special") {
    if (claimRaw.length < 3) return withheld("basis_missing", report)
    if (!haystack.includes(claimRaw)) return withheld("basis_not_in_facts", report)
  }
  const decided = decideClaimKind(report, jurisdiction)
  if ("withheld" in decided) return withheld(decided.withheld, report)

  const quotes = [(o.claim_basis as string).trim()]
  if (o.claim === "sale_goods_services" || (o.claim === "utility_supply" && decided.kind !== "utilities")) {
    // The deciding statuses: both for commercial, the individual one(s) for general.
    for (const p of [claimant, defendant]) if (p.quote && (decided.kind === "commercial" || p.status === "individual")) quotes.push(p.quote)
  } else if (o.claim === "utility_supply" && defendant.quote) {
    quotes.push(defendant.quote) // the household
  }
  const basis = [...new Set(quotes)].join(" · ")
  return { kind: decided.kind, basis, withheld: null, report, dates }
}

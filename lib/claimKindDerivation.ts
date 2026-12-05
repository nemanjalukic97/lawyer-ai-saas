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
 *   - the claim is "special": it has its own limitation period outside the five kinds (the one-year
 *     articles, court-established claims, insurance, criminal-offence damages, ...). Never mapped to
 *     the nearest kind: a wrong kind is a confident wrong article;
 *   - a sale of goods or services where a party's status is not stated (or not quoted);
 *   - a quote the facts do not contain (folded for case, whitespace and quotes).
 *
 * Pure module: the endpoint (app/api/ai/claim-kind/route.ts) makes the call.
 */
import type { LimitationClaimKind } from "./limitationClaim"

export const CLAIM_KIND_MIN_FACTS = 40

export const CLAIM_CATEGORIES = ["sale_goods_services", "loan", "other_debt", "periodic", "rent", "damages", "special", "unclear"] as const
export type ClaimCategory = (typeof CLAIM_CATEGORIES)[number]
export const PARTY_STATUSES = ["business", "individual", "not_stated"] as const
export type PartyStatus = (typeof PARTY_STATUSES)[number]

export const CLAIM_KIND_SYSTEM_PROMPT = `You read the facts of a civil money claim under the law of Serbia, Croatia, Bosnia and Herzegovina, Montenegro or Slovenia and report two things: what the claim is, and who the parties are. The facts are written in one of those languages or in English. Report only what the facts state.

1. "claim" — exactly one of:
- "sale_goods_services": payment under a contract for the sale of goods, the performance of works or the provision of services (e.g. an unpaid invoice for goods delivered, for construction work, for a service).
- "loan": repayment of a money loan, including a loan repaid in instalments.
- "other_debt": another contractual money debt that is not a sale of goods, works or services, or unjust enrichment.
- "periodic": interest, maintenance, annuities or other recurring payments falling due yearly or more often under one continuing right. Not loan instalments, not rent, not charges for goods or services supplied.
- "rent": rent owed under a lease.
- "damages": compensation for damage caused to the claimant (e.g. a traffic accident, injury, damage to property).
- "special": the claim is one of these, which have their own limitation periods: supply of electricity, heat, gas or water, chimney-sweeping or waste/cleaning services to a household; radio or television fees; post, telephone, mobile, internet, e-mail, web or cable charges; subscriptions to periodicals; charges for managing a residential building; a claim already established by a final court or other authority decision, a court settlement or a notarial act; a claim under an insurance contract; compensation for damage caused by a criminal offence or by corruption; the right as a whole from which periodic payments arise; a claim to be given a document for entry in the land register.
- "unclear": the facts describe several claims of different kinds, no money claim, or a claim that fits two of the categories above.

2. "claimant" and "defendant" — each exactly one of:
- "business": a company, other legal person, public enterprise or entrepreneur acting in business.
- "individual": a natural person not acting as a business.
- "not_stated": the facts do not say. Answer this whenever the status is not stated; do not infer it from the goods, the amount or the court.

Every value except "unclear" and "not_stated" needs a basis: the shortest phrase, copied character for character from the facts, that states it. Empty string otherwise. Do not use the case type, the court or the amount.

Answer with one JSON object and nothing else:
{"claim": "...", "claim_basis": "...", "claimant": "...", "claimant_basis": "...", "defendant": "...", "defendant_basis": "..."}`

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
  | "facts_too_short"
  | "call_failed"

/** What the model reported, after the quote checks. Logged by category only (never the quotes). */
export type ClaimKindReport = { claim: ClaimCategory; claimant: PartyStatus; defendant: PartyStatus }

export type ClaimKindDerivation = {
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

/** The program's conclusion from the report. Pure; the table in the module comment. */
export function decideClaimKind(r: ClaimKindReport): { kind: LimitationClaimKind } | { withheld: ClaimKindWithheld } {
  switch (r.claim) {
    case "special":
      return { withheld: "outside_taxonomy" }
    case "unclear":
      return { withheld: "unclear" }
    case "loan":
    case "other_debt":
      return { kind: "general" }
    case "periodic":
    case "rent":
    case "damages":
      return { kind: r.claim }
    case "sale_goods_services":
      if (r.claimant === "individual" || r.defendant === "individual") return { kind: "general" }
      if (r.claimant === "business" && r.defendant === "business") return { kind: "commercial" }
      return { withheld: "party_status_not_stated" }
  }
}

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v)

export function parseClaimKind(raw: string, facts: string, context: string): ClaimKindDerivation {
  const withheld = (w: ClaimKindWithheld, report?: ClaimKindReport): ClaimKindDerivation => ({ kind: null, basis: null, withheld: w, ...(report ? { report } : {}) })
  let obj: unknown
  try {
    obj = JSON.parse(raw)
  } catch {
    return withheld("invalid_json")
  }
  if (!obj || typeof obj !== "object") return withheld("invalid_json")
  const o = obj as Record<string, unknown>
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
  const decided = decideClaimKind(report)
  if ("withheld" in decided) return withheld(decided.withheld, report)

  const quotes = [(o.claim_basis as string).trim()]
  if (o.claim === "sale_goods_services") {
    // The deciding statuses: both for commercial, the individual one(s) for general.
    for (const p of [claimant, defendant]) if (p.quote && (decided.kind === "commercial" || p.status === "individual")) quotes.push(p.quote)
  }
  const basis = [...new Set(quotes)].join(" · ")
  return { kind: decided.kind, basis, withheld: null, report }
}

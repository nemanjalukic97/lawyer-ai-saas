/**
 * Derives the kind of claim (lib/limitationClaim.ts) from the facts the user typed on the
 * prediction form, so the form can pre-fill the field. The user can change it; the program never
 * sends a derived kind the user has not seen.
 *
 * One short model call with a constrained JSON answer. It must answer "unclear" when a deciding
 * fact is missing, and it must quote the phrase of the facts that decides the kind. The program
 * withholds the kind (the field stays empty, as before) when:
 *   - the answer is not JSON, or the kind is "unclear" or not one of the five kinds,
 *   - the quoted phrase is not in the facts (folded for case, whitespace and quotes).
 * The quote check is the program's own guard against a confident reason the facts do not state.
 *
 * Pure module: the endpoint (app/api/ai/claim-kind/route.ts) makes the call.
 */
import { isLimitationClaimKind, type LimitationClaimKind } from "./limitationClaim"

export const CLAIM_KIND_MIN_FACTS = 40

export const CLAIM_KIND_SYSTEM_PROMPT = `You classify a civil money claim for the purpose of choosing its limitation period under the obligations acts of Serbia, Croatia, Bosnia and Herzegovina, Montenegro and Slovenia. The facts are written in one of those languages or in English.

Choose exactly one kind:
- "general": a claim for which no special period applies, e.g. repayment of a loan between natural persons, a contractual debt where at least one party is a natural person (not a company or entrepreneur), unjust enrichment.
- "periodic": recurring payments that fall due yearly or more often (interest, instalments of maintenance, utility or service charges billed periodically). Not rent.
- "commercial": BOTH parties are companies, legal persons or entrepreneurs, AND the claim arises from a contract for the sale of goods, the performance of works or the provision of services (e.g. an unpaid invoice for goods delivered). A money loan is not a sale of goods or services.
- "rent": rent owed under a lease.
- "damages": compensation for damage caused to the claimant (a tort, e.g. a traffic accident, injury, damage to property).
- "unclear": you must answer this when a fact that decides the kind is not stated (e.g. whether both parties are businesses, for a debt from a sale or service), when the facts describe several claims of different kinds, when the claim fits two kinds, or when the facts describe no money claim.

Do not guess. Do not use the case type, the court or the amount; decide from what the facts state.

Answer with one JSON object and nothing else:
{"kind": "general" | "periodic" | "commercial" | "rent" | "damages" | "unclear", "basis": "<the shortest phrase, copied character for character from the facts, that decides the kind; empty string if unclear>"}`

export function buildClaimKindUserPrompt(facts: string, context: string): string {
  const parts = [`KEY FACTS:\n${facts.trim()}`]
  if (context.trim()) parts.push(`ADDITIONAL CONTEXT:\n${context.trim()}`)
  return parts.join("\n\n")
}

export type ClaimKindDerivation = {
  kind: LimitationClaimKind | null
  /** The phrase of the facts the kind rests on; null when withheld. */
  basis: string | null
  /** Why the kind was withheld; null when derived. */
  withheld: null | "invalid_json" | "unclear" | "unknown_kind" | "basis_missing" | "basis_not_in_facts" | "facts_too_short" | "call_failed"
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

export function parseClaimKind(raw: string, facts: string, context: string): ClaimKindDerivation {
  const withheld = (w: NonNullable<ClaimKindDerivation["withheld"]>): ClaimKindDerivation => ({ kind: null, basis: null, withheld: w })
  let obj: unknown
  try {
    obj = JSON.parse(raw)
  } catch {
    return withheld("invalid_json")
  }
  if (!obj || typeof obj !== "object") return withheld("invalid_json")
  const { kind, basis } = obj as { kind?: unknown; basis?: unknown }
  if (kind === "unclear") return withheld("unclear")
  if (!isLimitationClaimKind(kind)) return withheld("unknown_kind")
  const quote = typeof basis === "string" ? foldForQuote(basis) : ""
  if (quote.length < 3) return withheld("basis_missing")
  if (!foldForQuote(`${facts}\n${context}`).includes(quote)) return withheld("basis_not_in_facts")
  return { kind, basis: (basis as string).trim(), withheld: null }
}

/**
 * The kind of claim, as the user states it on the prediction form. Which article governs a claim
 * is a legal classification; measured 2026-12-02 the model got it wrong on loans between two
 * people (čl. 372 periodic claims, čl. 374 commercial goods), so the program maps it instead
 * (lib/limitationAnchor.ts GOVERNING_ARTICLE).
 *
 * Pure module: the prediction page imports it.
 */
export const LIMITATION_CLAIM_KINDS = ["general", "periodic", "commercial", "rent", "damages"] as const
export type LimitationClaimKind = (typeof LIMITATION_CLAIM_KINDS)[number]

export const isLimitationClaimKind = (v: unknown): v is LimitationClaimKind =>
  typeof v === "string" && (LIMITATION_CLAIM_KINDS as readonly string[]).includes(v)

/** The governing article for a claim kind; applied only if the anchor holds it and its heading matches. */
export type GoverningSpec = { claim: LimitationClaimKind; article: string; headingStem: RegExp }

const STEMS: Record<LimitationClaimKind, RegExp> = {
  general: /opšt|opšti|opć|opci|општ|splošn/iu,
  periodic: /povremen|повремен|občasn/iu,
  commercial: /promet|промет|gospodarsk|privred/iu,
  rent: /zakup|закуп|najem/iu,
  damages: /štet|штет|škod/iu,
}

const BCS_371: Record<LimitationClaimKind, string> = { general: "371", periodic: "372", commercial: "374", rent: "375", damages: "376" }

/** Verified against the live anchor headings by scripts/corpus/_tmp-governing-article-check.ts. */
export const GOVERNING_ARTICLE: Record<string, Record<LimitationClaimKind, string> | null> = {
  serbia: BCS_371,
  bih_rs: BCS_371,
  bih_fbih: BCS_371,
  croatia: { general: "225", periodic: "226", commercial: "228", rent: "229", damages: "230" },
  montenegro: { general: "380", periodic: "381", commercial: "383", rent: "384", damages: "385" },
  slovenia: { general: "346", periodic: "347", commercial: "349", rent: "351", damages: "352" },
  bih_brcko: null,
}

export function governingSpec(jurisdiction: string, claim: LimitationClaimKind | null | undefined): GoverningSpec | null {
  if (!claim) return null
  const article = GOVERNING_ARTICLE[jurisdiction]?.[claim]
  return article ? { claim, article, headingStem: STEMS[claim] } : null
}

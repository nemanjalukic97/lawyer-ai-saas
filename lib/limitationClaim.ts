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

/**
 * Does the text the user typed (key facts and additional context) involve limitation? Then the
 * claim kind is required on the form. A regex, no model call. Whole words, case ignored.
 *
 * Matched: the nouns and verbs of limitation in sr/bs/me (ekavian and ijekavian, Latin and
 * Cyrillic), hr and sl, and the English terms. Not matched on purpose: the participles
 * "zastarelo / zastarjela / zastareo", which also mean "obsolete" ("zastarela oprema"), and bare
 * "limitation" ("limitation of liability"). Missed by design: limitation described without the
 * root ("rok je istekao", "prekasno tužio"), English "prescription", typos. There the field stays
 * optional and the guard is the net.
 */
const LIMITATION_WORDS: RegExp[] = [
  /zastarelost\p{L}*/u, // zastarelost, zastarelosti
  /zastarjelost\p{L}*/u,
  /zastar(?:a|e|i|u|om)/u, // zastara (hr noun, sl noun and verb), zastare, zastari, zastaru, zastarom
  /zastaranj\p{L}*/u, // sl zastaranje, zastaranja
  /zastaraln\p{L}*/u, // sl zastaralni rok
  /zastar(?:ij)?evanj\p{L}*/u, // zastarevanje, zastarijevanje
  /zastar(?:ij)?eva\p{L}*/u, // zastareva, zastarijeva
  /zastaruje\p{L}*/u,
  /застар(?:ј)?елост\p{L}*/u,
  /застар(?:а|е|и|у|ом)/u,
  /застар(?:иј)?евањ\p{L}*/u,
  /застар(?:иј)?ева\p{L}*/u,
  /statute\s+of\s+limitations?/u,
  /limitation\s+periods?/u,
  /periods?\s+of\s+limitation/u,
  /time[-\s]barred/u,
]
const LIMITATION_WORD = new RegExp(`(?<!\\p{L})(?:${LIMITATION_WORDS.map((r) => r.source).join("|")})(?!\\p{L})`, "giu")

/** The limitation words found, in order. */
export function limitationMentions(text: string): string[] {
  return [...(text ?? "").matchAll(LIMITATION_WORD)].map((m) => m[0])
}

export const mentionsLimitation = (text: string): boolean => limitationMentions(text).length > 0

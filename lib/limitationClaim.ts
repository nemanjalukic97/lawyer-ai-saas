/**
 * The kind of claim, as the user states it on the prediction form. Which article governs a claim
 * is a legal classification; measured 2026-12-02 the model got it wrong on loans between two
 * people (čl. 372 periodic claims, čl. 374 commercial goods), so the program maps it instead
 * (lib/limitationAnchor.ts GOVERNING_ARTICLE).
 *
 * Pure module: the prediction page imports it.
 */
export const LIMITATION_CLAIM_KINDS = [
  "general",
  "periodic",
  "commercial",
  "rent",
  "damages",
  "periodic_right",
  "utilities",
  "court_established",
  "insurance",
  "criminal_damages",
] as const
export type LimitationClaimKind = (typeof LIMITATION_CLAIM_KINDS)[number]

export const isLimitationClaimKind = (v: unknown): v is LimitationClaimKind =>
  typeof v === "string" && (LIMITATION_CLAIM_KINDS as readonly string[]).includes(v)

/**
 * How the governing article's periods decide a barred conclusion.
 *  - "any": barred when any of the article's periods has run (one period, or damages 3 y / 5 y:
 *    whichever runs out first). Which date starts each period is not known to the program, so a
 *    period counts as run only when it has run from every date in the facts and the answer names
 *    the date it counts from (lib/predictionLimitation.ts PeriodStatus); otherwise undetermined.
 *  - "all": the periods are alternatives by sub-type (insurance: 5 y life, 3 y other), so barred
 *    only when every one has run.
 *  - "none": the article states no period of its own (damages from a criminal offence run for the
 *    prosecution period of the offence, set by the criminal code). Never barred; the answer must say
 *    that the period could not be established.
 */
export type GoverningRule = "any" | "all" | "none"

/** The governing article for a claim kind; applied only if the anchor holds it and its heading matches. */
export type GoverningSpec = {
  claim: LimitationClaimKind
  article: string
  headingStem: RegExp
  rule: GoverningRule
  /** "none" only: the ordinary article whose period the special one extends (čl. 376 for čl. 377). */
  floorArticle?: string
  /**
   * When the period starts, where that is arithmetic the program owns:
   *  - "date": counted from the date in the facts;
   *  - "next_calendar_year": from the first day after the calendar year of that date (insurance:
   *    "računajući od prvog dana posle proteka kalendarske godine u kojoj je potraživanje nastalo",
   *    SRB/RS/FBiH 380, HR 234, MNE 390, SLO 357); Slovenian utilities, from the end of the year in
   *    which the claim fell due (SLO 355(2): "Zastaranje začne teči po poteku leta, v katerem je
   *    terjatev dospela v plačilo").
   */
  start: StartRule
}

export type StartRule = "date" | "next_calendar_year"

const START: Partial<Record<LimitationClaimKind, StartRule>> = { insurance: "next_calendar_year" }
/** Start rules one act states and the others do not. */
const START_BY_JURISDICTION: Record<string, Partial<Record<LimitationClaimKind, StartRule>>> = { slovenia: { utilities: "next_calendar_year" } }

/** Words of an article's own heading. Whole words ("uopšte" is not "opšti"); "odšteta" and "odškodnina" are named. */
const STEMS: Record<LimitationClaimKind, RegExp> = {
  general: /(?<!\p{L})(?:opšt|opšti|opć|opci|општ|splošn)\p{L}*/iu,
  periodic: /(?<!\p{L})(?:povremen|повремен|občasn)\p{L}*/iu,
  commercial: /(?<!\p{L})(?:promet|промет|gospodarsk|privred)\p{L}*/iu,
  rent: /(?<!\p{L})(?:zakup|закуп|najem)\p{L}*/iu,
  damages: /(?<!\p{L})(?:(?:od)?štet|(?:од)?штет|(?:od)?škod)\p{L}*/iu,
  periodic_right: /(?<!\p{L})(?:samog prava|самог права|zastara prava|same pravice)\p{L}*/iu,
  utilities: /(?<!\p{L})(?:jednogodišnj|једногодишњ|dvogodišnj|enoletn)\p{L}*/iu,
  court_established: /(?<!\p{L})(?:utvrđen|утврђен|ugotovljen)\p{L}*/iu,
  insurance: /(?<!\p{L})(?:osiguranj|осигурањ|zavarovaln)\p{L}*/iu,
  criminal_damages: /(?<!\p{L})(?:krivičn|кривичн|kaznen|kazniv)\p{L}*/iu,
}

const RULE: Record<LimitationClaimKind, GoverningRule> = {
  general: "any",
  periodic: "any",
  commercial: "any",
  rent: "any",
  damages: "any",
  periodic_right: "any",
  utilities: "any",
  court_established: "any",
  insurance: "all",
  criminal_damages: "none",
}

const BCS_371: Record<LimitationClaimKind, string> = {
  general: "371",
  periodic: "372",
  periodic_right: "373",
  commercial: "374",
  rent: "375",
  damages: "376",
  criminal_damages: "377",
  utilities: "378",
  court_established: "379",
  insurance: "380",
}

/**
 * Verified against the live anchor headings by scripts/corpus/_tmp-governing-article-check.ts
 * (the five later kinds also by _tmp-new-kind-articles.ts, 2026-12-06). Montenegro's utilities
 * article (čl. 388) is two years, not one.
 */
export const GOVERNING_ARTICLE: Record<string, Record<LimitationClaimKind, string> | null> = {
  serbia: BCS_371,
  bih_rs: BCS_371,
  bih_fbih: BCS_371,
  croatia: {
    general: "225",
    periodic: "226",
    periodic_right: "227",
    commercial: "228",
    rent: "229",
    damages: "230",
    criminal_damages: "231",
    utilities: "232",
    court_established: "233",
    insurance: "234",
  },
  montenegro: {
    general: "380",
    periodic: "381",
    periodic_right: "382",
    commercial: "383",
    rent: "384",
    damages: "385",
    criminal_damages: "386",
    utilities: "388",
    court_established: "389",
    insurance: "390",
  },
  slovenia: {
    general: "346",
    periodic: "347",
    periodic_right: "348",
    commercial: "349",
    rent: "351",
    damages: "352",
    criminal_damages: "353",
    utilities: "355",
    court_established: "356",
    insurance: "357",
  },
  bih_brcko: null,
}

export function governingSpec(jurisdiction: string, claim: LimitationClaimKind | null | undefined): GoverningSpec | null {
  if (!claim) return null
  const map = GOVERNING_ARTICLE[jurisdiction]
  const article = map?.[claim]
  if (!map || !article) return null
  const rule = RULE[claim]
  return { claim, article, headingStem: STEMS[claim], rule, start: START_BY_JURISDICTION[jurisdiction]?.[claim] ?? START[claim] ?? "date", ...(rule === "none" ? { floorArticle: map.damages } : {}) }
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

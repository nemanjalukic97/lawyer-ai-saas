import {
  expandQueryWithLegalSynonyms,
  MAX_SYNONYM_PHRASE_EXPANSIONS,
} from "./legalSynonyms"
import { DIALECT_PAIRS } from "./dialectPairs"
import {
  cyrillicToLatin,
  escapeIlikePattern,
  getScriptVariants,
} from "./serbianTransliteration"

/** Hard cap after original + synonym × exact/stem, counted per script. */
const MAX_ILIKE_PATTERNS_PER_SCRIPT = 16

/**
 * Closed-class function words (prepositions, conjunctions, clitics, copula,
 * pronouns, English articles). Derived from the BCS closed class plus the
 * query tokens that cannot distinguish a statute (za, radi, i, o, u, se, na,
 * od, …). Not length-based: "rok" stays a content token.
 */
const KEYWORD_STOPWORDS_LATIN = [
  "za",
  "radi",
  "i",
  "a",
  "o",
  "u",
  "se",
  "na",
  "od",
  "do",
  "sa",
  "s",
  "iz",
  "po",
  "pri",
  "prema",
  "kod",
  "zbog",
  "bez",
  "kroz",
  "nad",
  "pod",
  "pred",
  "među",
  "medju",
  "uz",
  "protiv",
  "nakon",
  "poslije",
  "posle",
  "prije",
  "pre",
  "tokom",
  "tijekom",
  "ili",
  "ali",
  "pa",
  "te",
  "niti",
  "ni",
  "je",
  "su",
  "li",
  "da",
  "ne",
  "ga",
  "ih",
  "mu",
  "joj",
  "the",
  "of",
  "for",
  "to",
  "in",
  "on",
  "at",
  "by",
  "with",
  "from",
  "as",
  "is",
  "are",
  "was",
  "be",
  "this",
  "that",
  "or",
  "and",
  "not",
  "an",
] as const

const KEYWORD_STOPWORD_SET: Set<string> = (() => {
  const set = new Set<string>()
  for (const word of KEYWORD_STOPWORDS_LATIN) {
    for (const variant of getScriptVariants(word)) {
      set.add(variant.toLowerCase())
    }
  }
  return set
})()

/** ILIKE `%rok%` floods; scoring still counts short content tokens. */
export const MIN_TOKEN_FETCH_LEN = 5
const MAX_TOKEN_FETCH_GROUPS = 8

/** Coverage floor for partial hits. Justified below in scoreKeywordPatternMatch. */
export const KEYWORD_PARTIAL_COVERAGE_FLOOR = 0.5
export const KEYWORD_PARTIAL_MIN_MATCHED = 2

export const KEYWORD_EXACT_PHRASE_SCORE = 0.95
export const KEYWORD_STEM_PHRASE_SCORE = 0.9
export const KEYWORD_PARTIAL_BASE = 0.46
export const KEYWORD_PARTIAL_COVERAGE_SPAN = 0.14

/**
 * Added to the vector cosine in mergeHybridLegalChunks (2026-10-03).
 * These replaced max(vector, band). Change or revert them here.
 * The partial add-on is not a third flat number: it is the coverage
 * term from scoreKeywordPartialFromCoverage, and only when that
 * function accepts the row.
 */
export const KEYWORD_EXACT_COSINE_BONUS = 0.3
export const KEYWORD_STEM_COSINE_BONUS = 0.25
/**
 * Statute keyword rows only (scoreLegalKeywordRows). Measured 2026-11-30 as
 * option (d) on the production stage 1 pool; case law keeps the 0.25 above,
 * because it was never measured.
 */
export const KEYWORD_STATUTE_STEM_COSINE_BONUS = 0.27

export function keywordPartialCosineBonus(partialScore: number): number {
  return partialScore - KEYWORD_PARTIAL_BASE
}

/**
 * Coverage step is span/n. Contiguity is half a step: span/(2n), so it
 * stays strictly smaller than one coverage step for every n.
 * 2026-09-23 window: full contiguous coverage for the gate token counts
 * sits in (0.6006, 0.6360). Base rose from 0.30 and span fell from 0.22
 * because the old contiguity term spread n=2 and n=43 by more than that
 * window. Shape is unchanged: base + span×coverage + contiguity.
 */
export function keywordPartialCoverageStep(tokenCount: number): number {
  if (tokenCount < 1) return 0
  return KEYWORD_PARTIAL_COVERAGE_SPAN / tokenCount
}

export function keywordPartialContiguityBonus(tokenCount: number): number {
  if (tokenCount < 1) return 0
  const coverageStep = keywordPartialCoverageStep(tokenCount)
  const bonus = KEYWORD_PARTIAL_COVERAGE_SPAN / (2 * tokenCount)
  if (!(bonus < coverageStep)) {
    throw new Error(
      `contiguity_bonus (${bonus}) must be < coverage_step (${coverageStep}) for n=${tokenCount}`,
    )
  }
  return bonus
}

export type KeywordContentToken = {
  surface: string
  variants: string[]
  stems: string[]
}

/** Surface long enough to be a stage-2 fetch group. Scoring still uses shorter tokens. */
export function keywordTokenIsFetchLength(token: KeywordContentToken): boolean {
  return Array.from(token.surface).length >= MIN_TOKEN_FETCH_LEN
}

/** Longest first — only one suffix stripped per word. Latin + Cyrillic. */
const INFLECTION_SUFFIXES = [
  "oma",
  "има",
  "ама",
  "ima",
  "ama",
  "ом",
  "ем",
  "og",
  "eg",
  "ог",
  "ег",
  "om",
  "em",
  "im",
  "им",
  "oj",
  "ој",
  "u",
  "у",
  "a",
  "а",
  "e",
  "е",
  "i",
  "и",
] as const

const SHORT_WORD_MAX_LEN = 4
const MIN_STEM_WORD_LEN = 4
const MIN_STEM_PATTERN_CHARS = 8

export type KeywordIlikePatternSet = {
  exactPatterns: string[]
  stemPatterns: string[]
  /** Per content token (length ≥ 5), both-script `%token%` ILIKE needles. */
  tokenFetchGroups: string[][]
  contentTokens: KeywordContentToken[]
}

export type KeywordScoredMatch = {
  score: number
  channel: "keyword_exact" | "keyword_stem" | "keyword_partial"
}

export function isKeywordStopword(token: string): boolean {
  return KEYWORD_STOPWORD_SET.has(token.trim().toLowerCase())
}

function tokenizeQueryWords(query: string): string[] {
  return query
    .trim()
    .replace(/\s+/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean)
}

export function extractKeywordContentTokens(
  query: string,
): KeywordContentToken[] {
  const tokens: KeywordContentToken[] = []
  const seen = new Set<string>()
  for (const raw of tokenizeQueryWords(query)) {
    const lower = raw.toLowerCase()
    if (isKeywordStopword(lower)) continue
    if (seen.has(lower)) continue
    seen.add(lower)
    const variants = [
      ...new Set(getScriptVariants(raw).map((v) => v.toLowerCase())),
    ]
    const stems = [
      ...new Set(
        variants
          .map((v) => stemWord(v))
          .filter((s) => s.length >= 3)
          .map((s) => s.toLowerCase()),
      ),
    ]
    tokens.push({ surface: lower, variants, stems })
  }
  return tokens
}

/**
 * Inflection only (one suffix). nasljeđivanje → nasljeđivanj does not unify
 * with nasljedno / nasljedni / nasljednik; unifying that family was measured
 * and rejected (does not beat FBiH 237; wrongly covers ZPP 7/8).
 */
export function stemWord(word: string): string {
  const lower = word.toLowerCase()
  if (lower.length <= SHORT_WORD_MAX_LEN) return lower

  // Instrumental singular of -ost nouns, before the generic -u strip.
  // dosjelošću → dosjelost, odgovornošću → odgovornost.
  // Not -šću: čašću → čast is a different mutation.
  const ostInstrumental = stemOstInstrumental(lower)
  if (ostInstrumental) return ostInstrumental

  for (const suffix of INFLECTION_SUFFIXES) {
    if (lower.endsWith(suffix) && lower.length - suffix.length >= MIN_STEM_WORD_LEN) {
      return lower.slice(0, -suffix.length)
    }
  }
  return lower
}

/** -ošću → -ost and Cyrillic -ошћу → -ост. Returns null when the rule does not apply. */
function stemOstInstrumental(lower: string): string | null {
  if (lower.endsWith("ošću")) {
    const lemma = lower.slice(0, -"ošću".length) + "ost"
    return lemma.length >= MIN_STEM_WORD_LEN ? lemma : null
  }
  if (lower.endsWith("ошћу")) {
    const lemma = lower.slice(0, -"ошћу".length) + "ост"
    return lemma.length >= MIN_STEM_WORD_LEN ? lemma : null
  }
  return null
}

function buildStemIlikePattern(phrase: string): string | null {
  const words = phrase.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return null

  const parts: string[] = []
  let meaningfulStemChars = 0

  for (const word of words) {
    if (word.length <= SHORT_WORD_MAX_LEN) {
      parts.push(escapeIlikePattern(word.toLowerCase()))
      continue
    }

    const stem = stemWord(word)
    parts.push(`%${escapeIlikePattern(stem)}%`)
    meaningfulStemChars += stem.length
  }

  if (meaningfulStemChars < MIN_STEM_PATTERN_CHARS) {
    return null
  }

  // A pattern that does not end in % is end-anchored by ILIKE and by
  // matchesIlikePattern, so "otkazati ugovor o radu …" misses the stem tier.
  // Short words stay literals; only the whole pattern gains a trailing %.
  const joined = parts.join(" ")
  return joined.endsWith("%") ? joined : `${joined}%`
}

function isCyrillicScript(value: string): boolean {
  return /[А-Яа-яЂђЈјЉљЊњЋћЏџ]/.test(value)
}

export type KeywordFetchScript = "cyrillic" | "latin" | "both"

/**
 * Stage-2 fetch ILIKE (`p_patterns`) keep only this script. Scoring token
 * groups stay both-script: a row found in one script still scores on
 * whatever it contains.
 *
 * Measured 2026-09-28 on text_local letters (Cyrillic U+0400–U+04FF vs
 * Latin A–Za–zČĆŠŽĐ). A row is Cyrillic or Latin if that set is ≥90% of
 * its letters; otherwise mixed.
 *
 *   serbia       94.0% Cyrillic, 1.2% Latin, 4.0% mixed
 *   croatia      99.99% Latin
 *   bih_fbih     99.95% Latin
 *   bih_brcko    100% Latin
 *   montenegro   100% Latin
 *   slovenia     99.82% Latin
 *   bih_rs       84.2% Latin, 15.8% Cyrillic — genuinely mixed
 *
 * Accepted loss, Serbia keyword channel: 1,039 rows (1.2%) written
 * entirely in Latin become unreachable. Those rows are lab-service price
 * lists, magistral formulas, customs classification decisions, and the
 * over-the-counter medicine list. No consumer-protection or obligations
 * act is among them. Mixed rows (3,304) stay reachable through their
 * Cyrillic letters.
 *
 * bih_rs is both because dropping either script makes whole rows
 * unreachable. Unknown jurisdictions stay both so a new corpus is not
 * silently truncated.
 */
export const KEYWORD_FETCH_SCRIPT_BY_JURISDICTION: Record<
  string,
  KeywordFetchScript
> = {
  serbia: "cyrillic",
  croatia: "latin",
  bih_fbih: "latin",
  bih_federation: "latin",
  bih_brcko: "latin",
  montenegro: "latin",
  slovenia: "latin",
  bih_rs: "both",
}

export function keywordFetchScriptForJurisdiction(
  jurisdiction: string,
): KeywordFetchScript {
  return KEYWORD_FETCH_SCRIPT_BY_JURISDICTION[jurisdiction] ?? "both"
}

/** Fetch needles only. Does not touch scoring token groups. */
export function filterKeywordFetchPatterns(
  patterns: string[],
  jurisdiction: string,
): string[] {
  const script = keywordFetchScriptForJurisdiction(jurisdiction)
  if (script === "both") return patterns
  return patterns.filter((pattern) =>
    script === "cyrillic" ? isCyrillicScript(pattern) : !isCyrillicScript(pattern),
  )
}

/** Whole-token sa ↔ s (Cyrillic са ↔ с). Not a synonym pair. */
function withSaSEquivalents(phrase: string): string[] {
  const trimmed = phrase.trim().replace(/\s+/g, " ")
  if (!trimmed) return []
  const tokens = trimmed.split(/\s+/).filter(Boolean)
  const swapped = tokens.map((token) => {
    const lower = token.toLowerCase()
    if (lower === "sa") return "s"
    if (lower === "s") return "sa"
    if (lower === "са") return "с"
    if (lower === "с") return "са"
    return token
  })
  const swappedPhrase = swapped.join(" ")
  if (swappedPhrase === trimmed) return [trimmed]
  return [trimmed, swappedPhrase]
}

type ScriptPatternCounts = { latin: number; cyrillic: number }

function addPatternIfRoom(
  bucket: Set<string>,
  pattern: string,
  counts: ScriptPatternCounts,
): void {
  if (bucket.has(pattern)) return
  const script = isCyrillicScript(pattern) ? "cyrillic" : "latin"
  if (counts[script] >= MAX_ILIKE_PATTERNS_PER_SCRIPT) return
  bucket.add(pattern)
  counts[script] += 1
}

function addPatternsForPhrase(
  phrase: string,
  exactPatterns: Set<string>,
  stemPatterns: Set<string>,
  counts: ScriptPatternCounts,
  /** Synonym expansions: caller sets includeStem for single-word splices only. */
  includeStem: boolean,
): void {
  for (const equivalent of withSaSEquivalents(phrase)) {
    for (const variant of getScriptVariants(equivalent)) {
      addPatternIfRoom(
        exactPatterns,
        `%${escapeIlikePattern(variant)}%`,
        counts,
      )
      if (!includeStem) continue
      const stemPattern = buildStemIlikePattern(variant)
      if (stemPattern) {
        addPatternIfRoom(stemPatterns, stemPattern, counts)
      }
    }
  }
}

export function buildKeywordIlikePatterns(
  query: string,
  options?: { maxSynonymExpansions?: number },
): KeywordIlikePatternSet {
  const trimmed = query.trim().replace(/\s+/g, " ")
  if (!trimmed) {
    return { exactPatterns: [], stemPatterns: [] }
  }

  const exactPatterns = new Set<string>()
  const stemPatterns = new Set<string>()
  const counts: ScriptPatternCounts = { latin: 0, cyrillic: 0 }
  const maxSynonymExpansions =
    options?.maxSynonymExpansions ??
    (process.env.LEGAL_SYNONYMS_DISABLED === "1"
      ? 0
      : MAX_SYNONYM_PHRASE_EXPANSIONS)

  // Original query first (priority under the per-script cap).
  addPatternsForPhrase(
    trimmed,
    exactPatterns,
    stemPatterns,
    counts,
    true,
  )

  // Synonym phrases: keyword channel only. Multi-word replacements stay
  // exact-only (stemming "upis u zemljišne knjige" floods). A single-word
  // splice keeps the query's token count, so stemming it is the original
  // query with one lemma swapped — required for word-order differences
  // (dosjelošću → održaj vs "стиче одржајем право својине").
  if (maxSynonymExpansions > 0) {
    const originalTokens = trimmed.split(/\s+/).filter(Boolean).length
    const synonymPhrases = expandQueryWithLegalSynonyms(
      trimmed,
      maxSynonymExpansions,
      stemWord,
    )
    for (const phrase of synonymPhrases) {
      if (
        counts.latin >= MAX_ILIKE_PATTERNS_PER_SCRIPT &&
        counts.cyrillic >= MAX_ILIKE_PATTERNS_PER_SCRIPT
      ) {
        break
      }
      const splicedSingleWord =
        phrase.trim().split(/\s+/).filter(Boolean).length === originalTokens
      addPatternsForPhrase(
        phrase,
        exactPatterns,
        stemPatterns,
        counts,
        splicedSingleWord,
      )
    }
  }

  const contentTokens = extractKeywordContentTokens(trimmed)
  return {
    exactPatterns: [...exactPatterns],
    stemPatterns: [...stemPatterns],
    tokenFetchGroups: buildTokenFetchGroups(contentTokens),
    contentTokens,
  }
}

function buildTokenFetchGroups(contentTokens: KeywordContentToken[]): string[][] {
  return contentTokens
    .filter((t) => keywordTokenIsFetchLength(t))
    .sort(
      (a, b) =>
        Array.from(b.surface).length - Array.from(a.surface).length ||
        a.surface.localeCompare(b.surface),
    )
    .slice(0, MAX_TOKEN_FETCH_GROUPS)
    .map((t) => [
      ...new Set(
        t.variants.map((v) => `%${escapeIlikePattern(v.toLowerCase())}%`),
      ),
    ])
}

/**
 * ILIKE-style match without RegExp `.*` (which backtracks catastrophically on
 * long legal text when stem patterns contain multiple `%` wildcards).
 */
export function matchesIlikePattern(haystack: string, pattern: string): boolean {
  if (!pattern) return false

  const h = haystack.toLowerCase()
  const p = pattern.toLowerCase()
  const anchoredStart = !p.startsWith("%")
  const anchoredEnd = !p.endsWith("%")
  const segments = p.split("%")

  let pos = 0
  let seenLiteral = false

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]
    if (seg === "") continue

    let matchIndex: number
    let matchLen: number

    if (seg.includes("_")) {
      const reBody = seg
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/_/g, ".")
      const m = h.slice(pos).match(new RegExp(reBody, "i"))
      if (!m || m.index == null) return false
      matchIndex = pos + m.index
      matchLen = m[0].length
    } else {
      matchIndex = h.indexOf(seg, pos)
      if (matchIndex === -1) return false
      matchLen = seg.length
    }

    if (!seenLiteral && anchoredStart && matchIndex !== 0) return false
    seenLiteral = true
    pos = matchIndex + matchLen
  }

  if (anchoredEnd && pos !== h.length) return false
  return true
}

function contentTokenPresent(
  haystackLower: string,
  token: KeywordContentToken,
): boolean {
  for (const needle of [...token.variants, ...token.stems]) {
    if (needle && haystackLower.includes(needle)) return true
  }
  return false
}

/**
 * Coverage-only partial for callers without the statute RPC flag (case-law
 * keyword). Contiguity is SQL-only: never computed here.
 * Exact 0.95 and stem 0.90 always outrank any partial. Full contiguous
 * coverage is base + span + span/(2n). The maximum is n=2. After
 * AREA_MATCH_BOOST (+0.05) that maximum stays below stem 0.90.
 */
function scorePartialCoverage(
  haystack: string,
  contentTokens: KeywordContentToken[],
): KeywordScoredMatch | null {
  if (contentTokens.length === 0) return null

  const h = haystack.toLowerCase()
  const matched = contentTokens.filter((t) => contentTokenPresent(h, t))
  return scoreKeywordPartialFromCoverage(
    matched.length,
    contentTokens.length,
    false,
  )
}

/** ln(N / df). df 0 or N 0 → weight 0 so a missing count cannot dominate. */
export function keywordIdfLnWeight(corpusN: number, df: number): number {
  if (!(corpusN > 0) || !(df > 0)) return 0
  return Math.log(corpusN / Math.min(df, corpusN))
}

export function keywordContentTokensMatched(
  haystack: string,
  tokens: KeywordContentToken[],
): boolean[] {
  const h = haystack.toLowerCase()
  return tokens.map((t) => contentTokenPresent(h, t))
}

/**
 * IDF WEIGHTED PATH is off. See the register note in lib/legalRag.ts.
 * `mjestu` is the ijekavian spelling. Against the ekavian Serbian corpus
 * its document frequency is 4 of 164329, weight 10.623, 59.4% of
 * `diskriminacija na radnom mjestu`. Storing the eight missing frequencies
 * for that query keeps 0 of 274 candidate rows. `опојних` at 78 documents
 * is a real rare term; no frequency floor separates the two. Uniform
 * coverage stays until the dialect key covers the vocabulary, including
 * mjesto/mesto. The writer still stores document frequencies.
 */
export const KEYWORD_IDF_WEIGHTED_PATH = false

/** Weights were not loaded, a complete vector was ignored, or the vector was applied. */
export type KeywordIdfWeightState = "missing" | "gated" | "applied"

/** Same predicate the scorer uses. A complete vector is `gated` while the constant is false. */
export function keywordIdfWeightState(
  idfWeights: number[] | null | undefined,
  tokenCount: number,
): KeywordIdfWeightState {
  const present =
    idfWeights != null && tokenCount > 0 && idfWeights.length === tokenCount
  if (!present) return "missing"
  return KEYWORD_IDF_WEIGHTED_PATH ? "applied" : "gated"
}

/**
 * `idf_fallback` is true unless the weights were applied, so a gated vector
 * is not logged as used. `idf_weights` names which of the three states it was.
 */
export function keywordIdfLogFields(state: KeywordIdfWeightState): {
  idf_weights: KeywordIdfWeightState
  idf_fallback: boolean
} {
  return { idf_weights: state, idf_fallback: state !== "applied" }
}

/** A mixed request stays off `applied`. Missing outranks gated. */
export function aggregateKeywordIdfWeightState(
  states: KeywordIdfWeightState[],
): KeywordIdfWeightState {
  if (states.some((state) => state === "missing")) return "missing"
  if (states.some((state) => state === "gated")) return "gated"
  if (states.length > 0 && states.every((state) => state === "applied")) {
    return "applied"
  }
  return "missing"
}

export function keywordWeightedCoverage(
  matchedFlags: boolean[],
  weights: number[],
): number {
  if (
    matchedFlags.length === 0 ||
    matchedFlags.length !== weights.length
  ) {
    return 0
  }
  let wAll = 0
  let wHit = 0
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i] ?? 0
    wAll += w
    if (matchedFlags[i]) wHit += w
  }
  return wAll > 0 ? wHit / wAll : 0
}

export function scoreKeywordPartialFromCoverage(
  matchedCount: number,
  tokenCount: number,
  contiguous: boolean,
  coverage: number = tokenCount > 0 ? matchedCount / tokenCount : 0,
): KeywordScoredMatch | null {
  if (tokenCount <= 0) return null
  const minMatched =
    tokenCount >= KEYWORD_PARTIAL_MIN_MATCHED
      ? KEYWORD_PARTIAL_MIN_MATCHED
      : 1
  if (
    matchedCount < minMatched ||
    coverage < KEYWORD_PARTIAL_COVERAGE_FLOOR
  ) {
    return null
  }
  const bonus = contiguous ? keywordPartialContiguityBonus(tokenCount) : 0
  return {
    score: KEYWORD_PARTIAL_BASE + KEYWORD_PARTIAL_COVERAGE_SPAN * coverage + bonus,
    channel: "keyword_partial",
  }
}

/**
 * Uniform SQL coverage unless KEYWORD_IDF_WEIGHTED_PATH is on and the
 * weight vector lines up with the content tokens. The gated and missing
 * states both use matched_count / token_count from the keyword RPC.
 */
export function scoreGatedKeywordPartial(args: {
  useSqlPartial: boolean
  idfWeights: number[] | null | undefined
  contentTokens: KeywordContentToken[]
  textLocal: string
  sqlMatchedCount: number
  sqlTokenCount: number
  contiguous: boolean
}): KeywordScoredMatch | null {
  if (!args.useSqlPartial) return null
  if (keywordIdfWeightState(args.idfWeights, args.contentTokens.length) !== "applied") {
    return scoreKeywordPartialFromCoverage(
      args.sqlMatchedCount,
      args.sqlTokenCount,
      args.contiguous,
    )
  }
  const flags = keywordContentTokensMatched(args.textLocal, args.contentTokens)
  const matchedCount = flags.reduce((n, hit) => n + (hit ? 1 : 0), 0)
  return scoreKeywordPartialFromCoverage(
    matchedCount,
    args.contentTokens.length,
    args.contiguous,
    keywordWeightedCoverage(flags, args.idfWeights ?? []),
  )
}

export function scoreKeywordPatternMatch(
  haystack: string,
  patterns: KeywordIlikePatternSet,
): KeywordScoredMatch | null {
  if (!haystack.trim()) return null

  for (const pattern of patterns.exactPatterns) {
    if (matchesIlikePattern(haystack, pattern)) {
      return { score: KEYWORD_EXACT_PHRASE_SCORE, channel: "keyword_exact" }
    }
  }

  for (const pattern of patterns.stemPatterns) {
    if (matchesIlikePattern(haystack, pattern)) {
      return { score: KEYWORD_STEM_PHRASE_SCORE, channel: "keyword_stem" }
    }
  }

  return scorePartialCoverage(haystack, patterns.contentTokens ?? [])
}

type DialectStemHit = {
  pairIndex: number
  side: "ije" | "eka"
  variants: string[]
  stems: string[]
}

const dialectByStem = new Map<string, DialectStemHit>()

function latinStemKey(spelling: string): string {
  return stemWord(cyrillicToLatin(spelling).toLowerCase())
}

function needlesForSpelling(spelling: string): { variants: string[]; stems: string[] } {
  const token = extractKeywordContentTokens(spelling)[0]
  return {
    variants: token?.variants ?? [],
    stems: token?.stems ?? [],
  }
}

function registerDialectStem(
  spelling: string,
  pairIndex: number,
  side: "ije" | "eka",
  counterpart: { variants: string[]; stems: string[] },
): void {
  const key = latinStemKey(spelling)
  const prev = dialectByStem.get(key)
  if (prev) {
    const a = DIALECT_PAIRS[prev.pairIndex]!
    const b = DIALECT_PAIRS[pairIndex]!
    throw new Error(
      `dialect stem collision on "${key}": ${a.ije}/${a.eka} [${prev.pairIndex}] and ${b.ije}/${b.eka} [${pairIndex}]`,
    )
  }
  dialectByStem.set(key, {
    pairIndex,
    side,
    variants: counterpart.variants,
    stems: counterpart.stems,
  })
}

for (let pairIndex = 0; pairIndex < DIALECT_PAIRS.length; pairIndex++) {
  const pair = DIALECT_PAIRS[pairIndex]!
  const ije = needlesForSpelling(pair.ije)
  const eka = needlesForSpelling(pair.eka)
  registerDialectStem(pair.ije, pairIndex, "ije", eka)
  registerDialectStem(pair.eka, pairIndex, "eka", ije)
}

/** Phrase variants including the original. Two roots are the cap; a third stays as written. */
const MAX_DIALECT_PHRASE_VARIANTS = 4

function bareKeywordToken(word: string): string {
  return word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
}

/** Counterpart stem plus the query token's own ending. Not the stored surface. */
function inflectionPreservingCounterpart(word: string): string | null {
  const bare = bareKeywordToken(word)
  if (!bare || isKeywordStopword(bare)) return null
  const latin = cyrillicToLatin(bare).toLowerCase()
  const hit = dialectByStem.get(stemWord(latin))
  if (!hit) return null
  const pair = DIALECT_PAIRS[hit.pairIndex]!
  const fromSurface = hit.side === "ije" ? pair.ije : pair.eka
  const toSurface = hit.side === "ije" ? pair.eka : pair.ije
  const fromStem = latinStemKey(fromSurface)
  const toStem = latinStemKey(toSurface)
  const next = latin.startsWith(fromStem)
    ? toStem + latin.slice(fromStem.length)
    : cyrillicToLatin(toSurface).toLowerCase()
  if (next === latin) return null
  return next
}

function dialectPhraseVariants(query: string): string[] {
  const phrase = query.trim().replace(/\s+/g, " ")
  if (!phrase) return []
  const groups: Array<{ bare: string; next: string }> = []
  const seen = new Set<string>()
  for (const word of phrase.split(/\s+/)) {
    const bare = bareKeywordToken(word)
    const key = bare.toLowerCase()
    if (!bare || seen.has(key)) continue
    const next = inflectionPreservingCounterpart(word)
    if (!next) continue
    seen.add(key)
    groups.push({ bare, next })
  }
  let variants = [phrase]
  for (const group of groups.slice(0, 2)) {
    const nextVariants: string[] = []
    for (const prefix of variants) {
      nextVariants.push(prefix, prefix.replaceAll(group.bare, group.next))
    }
    variants = [...new Set(nextVariants)].slice(0, MAX_DIALECT_PHRASE_VARIANTS)
  }
  return variants
}

function appendDialectPhrasePatterns(
  patterns: KeywordIlikePatternSet,
  query: string,
): void {
  if ((patterns.contentTokens?.length ?? 0) < 2) return
  const exact = new Set(patterns.exactPatterns)
  const stem = new Set(patterns.stemPatterns)
  const phrase = query.trim().replace(/\s+/g, " ").toLowerCase()
  for (const variant of dialectPhraseVariants(query)) {
    if (variant.toLowerCase() === phrase) continue
    for (const equivalent of withSaSEquivalents(variant)) {
      for (const script of getScriptVariants(equivalent)) {
        exact.add(`%${escapeIlikePattern(script)}%`)
        const stemPattern = buildStemIlikePattern(script)
        if (stemPattern) stem.add(stemPattern)
      }
    }
  }
  patterns.exactPatterns = [...exact]
  patterns.stemPatterns = [...stem]
}

/**
 * Slovenia is excluded on a trimmed, case-insensitive jurisdiction string.
 * The route normalizes aliases before this runs, and Slovenia is not one of them.
 * Counterpart variants and stems join the matched token only, then the token
 * fetch groups are rebuilt. A query with two or more content tokens also
 * appends counterpart phrase patterns, capped at four variants including the
 * original and added beside the original query rather than through the
 * synonym cap. One content token leaves the phrase arrays unchanged.
 */
export function mergeDialectNeedles(
  patterns: KeywordIlikePatternSet,
  jurisdiction: string,
  query?: string,
): void {
  if (jurisdiction.trim().toLowerCase() === "slovenia") return
  let changed = false
  for (const token of patterns.contentTokens) {
    const extra = dialectByStem.get(latinStemKey(token.surface))
    if (!extra) continue
    const variants = [...new Set([...token.variants, ...extra.variants])]
    const stems = [...new Set([...token.stems, ...extra.stems])]
    if (variants.length !== token.variants.length || stems.length !== token.stems.length) {
      changed = true
    }
    token.variants = variants
    token.stems = stems
  }
  if (changed) {
    patterns.tokenFetchGroups = buildTokenFetchGroups(patterns.contentTokens)
  }
  if (typeof query === "string" && query.trim() !== "") {
    appendDialectPhrasePatterns(patterns, query)
  }
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 1) return 2
  const prev = new Array<number>(b.length + 1)
  const curr = new Array<number>(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(curr[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost)
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j]!
  }
  return prev[b.length]!
}

/** Stems from two different pairs whose edit distance is one. */
export function dialectStemNearMisses(): Array<{
  a: string
  b: string
  stemA: string
  stemB: string
}> {
  const rows = [...dialectByStem.entries()]
  const out: Array<{ a: string; b: string; stemA: string; stemB: string }> = []
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const [stemA, hitA] = rows[i]!
      const [stemB, hitB] = rows[j]!
      if (hitA.pairIndex === hitB.pairIndex) continue
      if (Math.abs(stemA.length - stemB.length) > 1) continue
      if (levenshtein(stemA, stemB) !== 1) continue
      const pairA = DIALECT_PAIRS[hitA.pairIndex]!
      const pairB = DIALECT_PAIRS[hitB.pairIndex]!
      out.push({
        a: `${pairA.ije}/${pairA.eka} ${hitA.side}`,
        b: `${pairB.ije}/${pairB.eka} ${hitB.side}`,
        stemA,
        stemB,
      })
    }
  }
  return out
}

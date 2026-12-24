import { createHash } from "crypto"
import { classifyActType } from "./actType"
import { normaliseLawName } from "./lawNameDisplay"
import { isApparatusProvision } from "./provisionKind"
import OpenAI from "openai"
import type { AbandonedReason } from "./aiErrorMessage"
import { reportOpenAIFailure } from "./openaiFailure"
import pg from "pg"
import {
  normalizeLegalAreaFilter,
  normalizeResearchCategory,
} from "./normalizeResearchCategory"
import {
  getJurisdictionRpcThresholds,
  storedTextsMatch,
  LOWER_THRESHOLD_JURISDICTIONS,
  LOWER_SIMILARITY_THRESHOLDS,
  SIMILARITY_THRESHOLDS,
} from "./ragThresholds"
import {
  buildKeywordIlikePatterns,
  filterKeywordFetchPatterns,
  mergeDialectNeedles,
  keywordIdfLnWeight,
  keywordIdfLogFields,
  keywordIdfWeightState,
  keywordPartialCosineBonus,
  KEYWORD_EXACT_COSINE_BONUS,
  KEYWORD_STEM_COSINE_BONUS,
  KEYWORD_STATUTE_STEM_COSINE_BONUS,
  scoreGatedKeywordPartial,
  scoreKeywordPatternMatch,
  type KeywordContentToken,
  type KeywordIdfWeightState,
} from "./keywordVariants"
import {
  areasCompatibleWithInference,
  inferLegalAreaFromQuery,
  isStateCourtMatterQuery,
  isVenueJurisdictionQuery,
  lawCategoriesForAreaFilter,
} from "./queryAreaInference"
import { getScriptVariants } from "./serbianTransliteration"
import { supabaseAdmin } from "./supabase/admin"
import { PREDICTION_UNCITED_FACTOR_RULE } from "./predictionPrompts"

export {
  getJurisdictionRpcThresholds,
  LOWER_THRESHOLD_JURISDICTIONS,
  LOWER_SIMILARITY_THRESHOLDS,
  SIMILARITY_THRESHOLDS,
} from "./ragThresholds"

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })

export type MatchChannel =
  | "vector"
  | "keyword_exact"
  | "keyword_stem"
  | "keyword_partial"
  | "both"

export type LegalChunk = {
  id: string
  jurisdiction: string
  law_name: string
  law_name_local: string
  law_category: string
  article_num: string
  paragraph_num: string | null
  /** Null on a consolidated row. A banner row carries the amending act. */
  amending_act?: string | null
  /** Live search returns this boolean. Keyword search returns it too. */
  is_excerpt?: boolean
  text: string
  text_local: string | null
  source_url: string | null
  similarity: number
  matchChannel?: MatchChannel
  /** Which prediction retrieval list this chunk was taken from. */
  retrievalChannel?: "narrative" | "distilled" | "both"
}

export type CitationValidation = {
  valid: boolean
  citedArticles: string[]
  invalidCitations: string[]
  missingCitations: string[]
}

export type DistillSkipReason =
  | "timeout"
  | "parse"
  | "empty"
  | "error"
  | "forced_fail"
  | "no_area"

export type DistillLog = {
  queries: string[]
  inferredArea: string | null
  latencyMs: number
  skippedReason?: DistillSkipReason
}

export type RagResult = {
  chunks: LegalChunk[]
  contextBlock: string
  hasStrongMatch: boolean
  topSimilarity: number
  confidence: "high" | "medium" | "low"
  areaInference?: AreaInferenceLog
  distill?: DistillLog
}

export type CaseLawChunk = {
  id: string
  jurisdiction: string
  court: string
  court_level: string
  case_number: string
  decision_date: string | null
  legal_area: string
  legal_question: string
  court_position: string
  reasoning: string
  headnote: string | null
  outcome: string | null
  keywords: string[] | null
  related_articles: string[] | null
  source_url: string | null
  similarity: number
  matchChannel?: MatchChannel
  /** Which case-law retrieval list this row was taken from (venue 4+4 merge). */
  retrievalChannel?: "primary" | "procedural"
}

export type CaseLawContextResult = {
  cases: CaseLawChunk[]
  confidence: "high" | "medium" | "low" | "none"
  topSimilarity: number
  areaInference?: AreaInferenceLog
}

export type AnswerMode = "extracted" | "analytical" | "auto" | "drafting"

/** "filter" = hard SQL equality (research). "hint" = ranking only (/api/ai). */
export type RagFilterMode = "filter" | "hint"


const RPC_TIMEOUT_MS = 30000
/**
 * Unfiltered statute vector race. Logged vector time never exceeded 6.2s.
 * SET LOCAL statement_timeout inside the function cannot shorten the
 * deadline armed when the command arrived: PostgreSQL measures that
 * timeout from arrival, and a later assignment does not restart the timer.
 * On the PostgREST path the cancel is service_role's 30s, measured at
 * 30,648 ms. The 35s in match_legal_articles and the 30000ms in
 * search_legal_articles_keyword are inert, so this 40s race is never the
 * binding limit on the statute path.
 *
 * Real rungs, in order: the 6s phrase circuit, the 8s case-law keyword,
 * the 12s filtered case-law race, the 20s partial stage, the role's 30s,
 * the 45s route budget, and Vercel's 60s. The 35s and this 40s race are
 * not reachable on the statute path.
 */
const LEGAL_RPC_TIMEOUT_UNFILTERED_MS = 40000
const CASE_LAW_RPC_TIMEOUT_MS = 12000
/**
 * Unfiltered case-law vector race. service_role statement_timeout is 30s
 * and these functions do not override it, so the role fires first. This
 * 40s race is not the cancel.
 */
const CASE_LAW_RPC_TIMEOUT_UNFILTERED_MS = 40000

const LARGE_CORPUS_JURISDICTIONS = new Set([
  "bih_rs",
  "bih_fbih",
  "bih_brcko",
  "serbia",
  "croatia",
  "montenegro",
  "slovenia",
])

/** Entity buckets that also hold parallel state-BiH statutes. */
const BIH_ENTITY_JURISDICTIONS = new Set([
  "bih_fbih",
  "bih_rs",
  "bih_brcko",
])

function includeStateCourtArticles(
  jurisdiction: string,
  query: string,
): boolean {
  if (!BIH_ENTITY_JURISDICTIONS.has(jurisdiction)) return false
  return isStateCourtMatterQuery(query)
}

function getLegalRpcTimeoutMs(
  rpcFilterCategory: string | null,
  jurisdiction: string,
): number {
  if (rpcFilterCategory) return RPC_TIMEOUT_MS
  if (LARGE_CORPUS_JURISDICTIONS.has(jurisdiction)) {
    return LEGAL_RPC_TIMEOUT_UNFILTERED_MS
  }
  return RPC_TIMEOUT_MS
}

function getCaseLawRpcTimeoutMs(
  rpcFilterLegalArea: string | null,
  jurisdiction: string,
): number {
  if (rpcFilterLegalArea) return CASE_LAW_RPC_TIMEOUT_MS
  if (LARGE_CORPUS_JURISDICTIONS.has(jurisdiction)) {
    return CASE_LAW_RPC_TIMEOUT_UNFILTERED_MS
  }
  return CASE_LAW_RPC_TIMEOUT_MS
}

function resolveRagFilterMode(
  mode: RagFilterMode | undefined,
  value: string | null,
): {
  rpcFilter: string | null
  areaHint: string | null
  userFilterActive: boolean
} {
  const resolved: RagFilterMode = mode ?? "filter"
  if (resolved === "hint") {
    return {
      rpcFilter: null,
      areaHint: value,
      userFilterActive: false,
    }
  }
  return {
    rpcFilter: value,
    areaHint: null,
    userFilterActive: value != null,
  }
}

/** Whole legislation block. 12k was sized for English stubs; full local bodies need more. */
export const MAX_CONTEXT_CHARS = 24_000

/**
 * One act and an article range. The range compares the article's leading integer, so a
 * lettered article (20a) is inside 20–34. to null = to the end of the act.
 * Searched by match_legal_articles_in_ranges (lib/contractAnchor.ts).
 */
export type ArticleRange = { law: string; from: number; to: number | null }

/** Procedural slots reserved when the venue case-law channel fires (k=8 → 4+4). */
const CASE_LAW_VENUE_PROCEDURAL_SLOTS = 4

/**
 * Venue-channel vector/keyword queries. A stečaj merits embedding's IVFFlat
 * neighborhood is commercial Pž; filtering that to legal_area=procedural
 * returns nothing. These strings sit in the Gr / venue cluster instead.
 */
const CASE_LAW_VENUE_CHANNEL_EMBED_QUERY =
  "Koji je sud stvarno nadležan? Osnovanost zahtjeva za delegaciju? Osnovanost zahtjeva za izuzeće suca? Sukob nadležnosti."
const CASE_LAW_VENUE_CHANNEL_KEYWORD_QUERY =
  "Koji je sud stvarno nadležan?"

async function embedQueryText(
  text: string,
  signal?: AbortSignal,
): Promise<number[]> {
  try {
    const res = await openai.embeddings.create(
      {
        model: "text-embedding-3-small",
        input: text,
      },
      signal ? { signal } : undefined,
    )

    const embedding = res.data?.[0]?.embedding
    if (!embedding) throw new Error("missing embedding")
    return embedding
  } catch (err) {
    // Only the kind goes on: this message reaches the logs and usage_stats.metadata,
    // and OpenAI's own text can repeat part of the key.
    throw new Error(`Embedding failed: ${reportOpenAIFailure(err, "embedding").kind}`)
  }
}

async function runMatchLegalArticlesRpc(args: {
  embedding: number[]
  jurisdiction: string
  category: string | null
  matchCount: number
  similarityThreshold: number
  timeoutMs?: number
  includeStateCourt?: boolean
  ranges?: ArticleRange[] | null
  signal?: AbortSignal
}): Promise<LegalChunk[]> {
  const rpcArgs: Record<string, unknown> = {
    query_embedding: args.embedding,
    filter_jurisdiction: args.jurisdiction,
    match_count: args.matchCount,
    similarity_threshold: args.similarityThreshold,
    include_state_court: args.includeStateCourt === true,
  }
  const category = normalizeResearchCategory(args.category)
  if (category) {
    rpcArgs.filter_category = category
  }
  const restricted = args.ranges != null && args.ranges.length > 0
  if (restricted) {
    rpcArgs.filter_ranges = args.ranges!.map((r) => ({
      law: r.law,
      from_num: r.from,
      to_num: r.to,
    }))
  }

  const timeoutMs =
    args.timeoutMs ?? getLegalRpcTimeoutMs(category, args.jurisdiction)
  const controller = new AbortController()
  linkParentAbort(args.signal, controller)
  let timer: ReturnType<typeof setTimeout> | undefined
  timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    if (controller.signal.aborted) {
      throw new Error(`RAG RPC timeout after ${timeoutMs}ms`)
    }
    const { data, error } = await supabaseAdmin
      .rpc(
        // The generated types predate match_legal_articles_in_ranges (same columns).
        (restricted ? "match_legal_articles_in_ranges" : "match_legal_articles") as "match_legal_articles",
        rpcArgs,
      )
      .abortSignal(controller.signal)
    if (error) throw new Error(error.message)
    return (data ?? []) as LegalChunk[]
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error(`RAG RPC timeout after ${timeoutMs}ms`)
    }
    throw err instanceof Error ? err : new Error(String(err))
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function scoreKeywordTextMatch(
  haystack: string,
  patterns: ReturnType<typeof buildKeywordIlikePatterns>,
): { score: number; matchChannel: "keyword_exact" | "keyword_stem" | "keyword_partial" } | null {
  const match = scoreKeywordPatternMatch(haystack, patterns)
  if (!match) return null
  // scoreKeywordPatternMatch returns `channel`; callers (and the area-aware
  // reranker) read `matchChannel`. Without this mapping every keyword hit
  // reaches reranking with matchChannel=undefined, so the mismatch penalty
  // never fires (only the boost does).
  return { score: match.score, matchChannel: match.channel }
}

function buildKeywordOrFilter(
  patterns: ReturnType<typeof buildKeywordIlikePatterns>,
  field: string,
): string {
  const allPatterns = [...patterns.exactPatterns, ...patterns.stemPatterns]
  return allPatterns.map((p) => `${field}.ilike.${p}`).join(",")
}

function landRegisterTitleBonus(
  lawName: string,
  patterns: ReturnType<typeof buildKeywordIlikePatterns>,
): number {
  const wantsRegister = patterns.exactPatterns.some((p) =>
    /zemljišn|zemljisn|земљишн/i.test(p),
  )
  if (!wantsRegister) return 0
  if (
    /zemljišn[\s\S]{0,24}knjig|земљишн[\s\S]{0,24}књиг/i.test(lawName)
  ) {
    return 0.03
  }
  return 0
}

const LABOR_KEYWORD_RE = /otkaz|radu|zaposlen|radni|otpremn|ugovor o radu/i

/** Latin pattern, applied to every script variant. A Cyrillic query matches. */
function queryMatchesLaborHeuristic(query: string): boolean {
  return getScriptVariants(query).some((variant) => LABOR_KEYWORD_RE.test(variant))
}

async function fetchLegalKeywordRows(args: {
  jurisdiction: string
  orFilter: string
  limit: number
  includeStateCourt?: boolean
  category: string | null
  skipLaborHeuristic?: boolean
  query: string
}): Promise<Record<string, unknown>[]> {
  if (!args.orFilter || args.limit <= 0) return []

  let request = supabaseAdmin
    .from("legal_articles")
    .select(
      "id, jurisdiction, law_name, law_name_local, law_category, article_num, paragraph_num, amending_act, is_excerpt, text, text_local, source_url",
    )
    .eq("jurisdiction", args.jurisdiction)
    .or(args.orFilter)
    .limit(args.limit)

  if (!args.includeStateCourt) {
    request = request.is("applies_before", null)
  }

  if (args.category) {
    const cats = lawCategoriesForAreaFilter(args.category)
    request =
      cats.length === 1
        ? request.eq("law_category", cats[0]!)
        : request.in("law_category", cats)
  } else if (
    !args.skipLaborHeuristic &&
    queryMatchesLaborHeuristic(args.query)
  ) {
    request = request.eq("law_category", "labor")
  }

  const { data, error } = await request
  if (error) {
    throw new Error(error.message)
  }
  return (data ?? []) as Record<string, unknown>[]
}

function rowToLegalChunk(
  row: Record<string, unknown>,
  similarity: number,
  matchChannel: MatchChannel,
): LegalChunk {
  return {
    id: String(row.id ?? ""),
    jurisdiction: String(row.jurisdiction ?? ""),
    law_name: String(row.law_name ?? ""),
    law_name_local: String(row.law_name_local ?? ""),
    law_category: String(row.law_category ?? ""),
    article_num: String(row.article_num ?? ""),
    paragraph_num:
      row.paragraph_num == null || row.paragraph_num === ""
        ? null
        : String(row.paragraph_num),
    amending_act:
      row.amending_act == null || row.amending_act === ""
        ? null
        : String(row.amending_act),
    is_excerpt: typeof row.is_excerpt === "boolean" ? row.is_excerpt : undefined,
    text: String(row.text ?? ""),
    text_local:
      row.text_local == null || row.text_local === ""
        ? null
        : String(row.text_local),
    source_url:
      row.source_url == null || row.source_url === ""
        ? null
        : String(row.source_url),
    similarity,
    matchChannel,
  }
}

// Stage-2 partial budget. A single global abort, not a per-jurisdiction wait.
// 2026-09-25: set above the worst observed execution of the Serbia paternity
// statement, 5421 ms, not fitted to its median of 1164 ms. Typical runs were
// 1157–1192 ms. Excursions reached 3006 ms, 3007 ms, and 5421 ms with 0
// shared blocks read, contended-to-isolated ratios near 1, the sort under 1%
// of the time, and the index scan at 2%. That variance is shared-core CPU.
// The search log records stage2_ms and stage2_completed so production traffic
// can show how often a query waits near this valve.
// A generous ceiling does not slow a query that already returns: the budget
// aborts, it does not wait. bih_brcko paternity returns at 193 ms and Croatia
// otkazni rok at 91 ms under any ceiling at or above their own time.
// A BitmapOr rewrite that collapsed six heap passes into one was measured and
// rejected: median 2830 ms against 1164 ms for the same Serbia statement.
// hint_labor_prediction measures 2303 ms median and 3328 ms max but does not
// reach stage 2 in production, and the budget is deliberately not fitted to
// it. If the channel is ever enabled for full prediction prompts, that
// statement needs work before the budget is reconsidered.
// 2026-10-05: 8,000 -> 20,000. An aborted partial stage returned a second list.
const DEFAULT_KEYWORD_BUDGET_MS = 20000
const KEYWORD_BUDGET_REASON = "keyword_budget_exceeded"
const KEYWORD_ERROR_REASON = "keyword_search_error"
const KEYWORD_PHRASE_CIRCUIT_REASON = "keyword_phrase_circuit_breaker"
const KEYWORD_CHANNEL_HINT_SKIP_REASON = "keyword_skipped_hint"
// 2026-10-05: 2,500 -> 6,000. Same reason as the partial budget above.
const KEYWORD_PHRASE_CIRCUIT_MS = 6000
// f51e769 ran the case-law keyword channel at 8,000 ms from 3 July to 20 September.
// 2026-10-08: 8,000 -> 15,000 absorbed a plan-cache flip, not a slow index.
// Execution 6 of search_case_law_keyword adopted a generic plan and read all
// 29,995 Croatian rows (14–15 s). The partial trgm plan is ~470 ms.
// 15,000 existed only for that flip, so the budget returns to 8,000.
const KEYWORD_CASE_LAW_BUDGET_MS = 8000

class KeywordBudgetExceededError extends Error {
  readonly keywordBudgetExceeded = true as const

  constructor(label: string, timeoutMs: number) {
    super(`${label} timeout after ${timeoutMs}ms`)
    this.name = "KeywordBudgetExceededError"
  }
}

function keywordErrorLog(err: unknown): {
  name: string
  message: string
  stack: string | undefined
} {
  if (err instanceof Error) {
    return { name: err.name, message: err.message, stack: err.stack }
  }
  return { name: "NonError", message: String(err), stack: undefined }
}

function getKeywordSearchBudgetMs(): number {
  const raw = process.env.LEGAL_KEYWORD_BUDGET_MS
  if (!raw) return DEFAULT_KEYWORD_BUDGET_MS
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_KEYWORD_BUDGET_MS
}

function getKeywordCaseLawBudgetMs(): number {
  const raw = process.env.LEGAL_CASE_LAW_KEYWORD_BUDGET_MS
  if (!raw) return KEYWORD_CASE_LAW_BUDGET_MS
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) && n > 0 ? n : KEYWORD_CASE_LAW_BUDGET_MS
}

function linkParentAbort(
  parent: AbortSignal | undefined,
  child: AbortController,
): void {
  if (!parent) return
  if (parent.aborted) {
    child.abort()
    return
  }
  parent.addEventListener("abort", () => child.abort(), { once: true })
}

/** SQL cancel, the local race, and a bad embedding are not worth a second pass. */
function isTerminalVectorError(message: string, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true
  return /timeout|statement timeout|canceling statement|abort|dimension|^Embedding failed: (auth|quota|model_gone)$/i.test(
    message,
  )
}

/** Why the vector arm is missing, read from its error text. A database error is neither other case. */
export function vectorAbandonedReason(message: string | null | undefined): AbandonedReason {
  const text = message ?? ""
  if (/timeout|canceling statement|abort/i.test(text)) return "timeout"
  return /^Embedding failed: (auth|quota|model_gone|rate_limit|provider)$/.test(text) ? "unavailable" : "failed"
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
  abort?: AbortController,
): Promise<T> {
  if (abort?.signal.aborted) {
    throw new KeywordBudgetExceededError(label, timeoutMs)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let budgetExceeded: KeywordBudgetExceededError | undefined
  let onAbort: (() => void) | undefined
  // A late abort rejects the original promise after the race has settled.
  void promise.then(
    () => undefined,
    () => undefined,
  )
  const timeoutPromise = new Promise<never>((_, reject) => {
    const fail = () => {
      if (budgetExceeded) return
      budgetExceeded = new KeywordBudgetExceededError(label, timeoutMs)
      if (abort && !abort.signal.aborted) abort.abort()
      reject(budgetExceeded)
    }
    onAbort = fail
    timer = setTimeout(fail, timeoutMs)
    abort?.signal.addEventListener("abort", fail)
  })
  try {
    return await Promise.race([promise, timeoutPromise])
  } catch (err) {
    if (budgetExceeded) throw budgetExceeded
    throw err
  } finally {
    if (timer) clearTimeout(timer)
    if (onAbort) abort?.signal.removeEventListener("abort", onAbort)
  }
}

type KeywordSearchResult<T> = {
  rows: T[]
  elapsedMs: number
  timedOut: boolean
  skipReason: string | null
  stage1Ms?: number
  stage2Ms?: number | null
  stage1CircuitBreaker?: boolean
  idfMs?: number
  idfFallback?: boolean
  /** missing, gated, or applied. idfFallback is true unless this is applied. */
  idfWeights?: KeywordIdfWeightState
  partialGroupCount?: number
}

async function runLegalKeywordRpc(args: {
  jurisdiction: string
  patterns: string[]
  tokenGroups: string[][]
  rpcLimit: number
  rpcCategories: string[] | null
  includeStateCourt: boolean
  signal?: AbortSignal
}): Promise<Record<string, unknown>[]> {
  if (args.patterns.length === 0) return []
  let rpcCall = supabaseAdmin.rpc("search_legal_articles_keyword", {
    p_jurisdiction: args.jurisdiction,
    p_patterns: args.patterns,
    p_token_groups: args.tokenGroups,
    p_limit: args.rpcLimit,
    p_categories: args.rpcCategories,
    p_include_state_court: args.includeStateCourt,
  })
  if (args.signal) {
    rpcCall = rpcCall.abortSignal(args.signal)
  }
  const { data, error } = await rpcCall
  if (error) {
    throw new Error(error.message)
  }
  return (data ?? []) as Record<string, unknown>[]
}

const KEYWORD_IDF_COUNT_CONCURRENCY = 4
/** Unit separator inside the persisted needle-set key (variants ∪ stems). */
const KEYWORD_IDF_NEEDLE_SEP = "\u001f"
const KEYWORD_IDF_JURISDICTIONS = [
  "serbia",
  "croatia",
  "bih_fbih",
  "bih_brcko",
  "montenegro",
  "slovenia",
  "bih_rs",
] as const
const keywordIdfNCache = new Map<string, number>()
const keywordIdfDfCache = new Map<string, number>()
let keywordIdfNWarm: Promise<void> | null = null
/** False once PostgREST reports the df table is missing (migration not applied). */
let keywordIdfDfTableAvailable: boolean | null = null

function keywordIdfNeedles(token: KeywordContentToken): string[] {
  return [...new Set([...token.variants, ...token.stems].filter(Boolean))]
}

/** Canonical key for one content token's scoring needle set. */
function keywordIdfNeedleKey(needles: string[]): string {
  return needles.slice().sort().join(KEYWORD_IDF_NEEDLE_SEP)
}

function keywordIdfDfCacheKey(jurisdiction: string, needleKey: string): string {
  return `${jurisdiction}\t${needleKey}`
}

async function readPersistedKeywordDf(
  jurisdiction: string,
  needleKey: string,
): Promise<number | null> {
  if (keywordIdfDfTableAvailable === false) return null
  const { data, error } = await supabaseAdmin
    .from("legal_keyword_token_df" as never)
    .select("df")
    .eq("jurisdiction", jurisdiction)
    .eq("needle", needleKey)
    .maybeSingle()
  if (error) {
    const code = error.code ?? ""
    const msg = error.message ?? ""
    if (
      code === "42P01" ||
      code === "PGRST205" ||
      /legal_keyword_token_df/i.test(msg) ||
      /does not exist/i.test(msg) ||
      /schema cache/i.test(msg)
    ) {
      keywordIdfDfTableAvailable = false
      return null
    }
    throw new Error(error.message || error.code || "idf_df_read_failed")
  }
  keywordIdfDfTableAvailable = true
  if (data == null) return null
  const df = Number((data as { df?: unknown }).df)
  return Number.isFinite(df) && df >= 0 ? df : null
}

async function writePersistedKeywordDf(args: {
  jurisdiction: string
  needleKey: string
  df: number
}): Promise<{ persisted: boolean; error: string | null }> {
  if (keywordIdfDfTableAvailable === false) {
    return { persisted: false, error: "df table unavailable" }
  }
  const { error } = await supabaseAdmin.from("legal_keyword_token_df" as never).upsert(
    {
      jurisdiction: args.jurisdiction,
      needle: args.needleKey,
      df: args.df,
      computed_at: new Date().toISOString(),
    } as never,
    { onConflict: "jurisdiction,needle" },
  )
  if (error) {
    const code = error.code ?? ""
    const msg = error.message ?? ""
    if (
      code === "42P01" ||
      code === "PGRST205" ||
      /legal_keyword_token_df/i.test(msg) ||
      /does not exist/i.test(msg) ||
      /schema cache/i.test(msg)
    ) {
      keywordIdfDfTableAvailable = false
      return { persisted: false, error: "df table unavailable" }
    }
    // eslint-disable-next-line no-console
    console.error("[RAG] keyword idf df persist failed", {
      jurisdiction: args.jurisdiction,
      message: msg,
      code,
    })
    return { persisted: false, error: msg || code || "idf_df_write_failed" }
  }
  keywordIdfDfTableAvailable = true
  return { persisted: true, error: null }
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  async function worker() {
    for (;;) {
      const i = next
      next += 1
      if (i >= items.length) return
      out[i] = await fn(items[i]!)
    }
  }
  const n = Math.max(1, Math.min(concurrency, items.length))
  await Promise.all(Array.from({ length: n }, () => worker()))
  return out
}

function warmKeywordIdfNCache(): Promise<void> {
  if (keywordIdfNWarm) return keywordIdfNWarm
  keywordIdfNWarm = Promise.all(
    KEYWORD_IDF_JURISDICTIONS.map(async (jurisdiction) => {
      if (keywordIdfNCache.has(jurisdiction)) return
      const { count, error } = await supabaseAdmin
        .from("legal_articles")
        .select("id", { count: "exact", head: true })
        .eq("jurisdiction", jurisdiction)
      if (error) throw new Error(error.message)
      keywordIdfNCache.set(jurisdiction, count ?? 0)
    }),
  )
    .then(() => undefined)
    .catch((err: unknown) => {
      keywordIdfNWarm = null
      // eslint-disable-next-line no-console
      console.error("[RAG] keyword idf N warm failed", {
        message: err instanceof Error ? err.message : String(err),
      })
    })
  return keywordIdfNWarm
}

void warmKeywordIdfNCache()

type KeywordIdfLoad = {
  weights: number[] | null
  failed: boolean
  /** A needle was not in memory or legal_keyword_token_df. This request uses uniform coverage. */
  cacheMiss: boolean
}

const keywordIdfFillInflight = new Set<string>()
let keywordDfPool: pg.Pool | null = null

function keywordDfDirectPool(): pg.Pool | null {
  if (keywordDfPool) return keywordDfPool
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) return null
  keywordDfPool = new pg.Pool({
    connectionString,
    max: 2,
    ssl: { rejectUnauthorized: false },
  })
  return keywordDfPool
}

/** ILIKE patterns for one token's scoring needles. Single needle escapes LIKE metacharacters; several strip the characters PostgREST's or-filter cannot carry. */
function keywordDfIlikePatterns(needles: string[]): string[] {
  const unique = [...new Set(needles.filter(Boolean))]
  if (unique.length === 0) return []
  if (unique.length === 1) {
    return [`%${unique[0]!.replace(/[%_\\]/g, "\\$&")}%`]
  }
  return unique.map((n) => `%${n.replace(/[%_,()]/g, "")}%`)
}

async function countKeywordDfDirect(
  jurisdiction: string,
  needles: string[],
): Promise<number> {
  const patterns = keywordDfIlikePatterns(needles)
  if (patterns.length === 0) return 0
  const pool = keywordDfDirectPool()
  if (!pool) throw new Error("DATABASE_URL is missing")
  const client = await pool.connect()
  try {
    await client.query("SELECT set_config('statement_timeout', '120s', false)")
    const result = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n
       FROM public.legal_articles
       WHERE jurisdiction = $1
         AND text_local IS NOT NULL
         AND text_local ILIKE ANY($2::text[])`,
      [jurisdiction, patterns],
    )
    return Number(result.rows[0]?.n ?? 0)
  } finally {
    client.release()
  }
}

function scheduleKeywordDfCompute(
  jurisdiction: string,
  tokens: KeywordContentToken[],
): void {
  // Measurement harness sets this so a cache miss cannot INSERT.
  // Unset in production: a miss still counts and persists, as before.
  if (process.env.LEGAL_IDF_PERSIST_DISABLED === "1") return
  for (const token of tokens) {
    const needles = keywordIdfNeedles(token)
    const needleKey = keywordIdfNeedleKey(needles)
    const inflightKey = keywordIdfDfCacheKey(jurisdiction, needleKey)
    if (keywordIdfFillInflight.has(inflightKey) || keywordIdfDfCache.has(inflightKey)) {
      continue
    }
    keywordIdfFillInflight.add(inflightKey)
    void (async () => {
      try {
        const df = await countKeywordDfDirect(jurisdiction, needles)
        const wrote = await writePersistedKeywordDf({
          jurisdiction,
          needleKey,
          df,
        })
        if (!wrote.persisted) {
          // eslint-disable-next-line no-console
          console.error("[RAG] keyword idf df persist failed", {
            jurisdiction,
            surface: token.surface,
            message: wrote.error,
          })
          return
        }
        keywordIdfDfCache.set(inflightKey, df)
      } catch (err: unknown) {
        // eslint-disable-next-line no-console
        console.error("[RAG] keyword idf df compute failed", {
          jurisdiction,
          surface: token.surface,
          message: err instanceof Error ? err.message : String(err),
        })
      } finally {
        keywordIdfFillInflight.delete(inflightKey)
      }
    })()
  }
}

/**
 * Jurisdiction N and per-token df for ln(N/df) coverage. Every content
 * token is looked up (including scoring-only short surfaces). df is
 * process-cached and, when legal_keyword_token_df exists, persisted by
 * (jurisdiction, needle-set key). A miss uses uniform coverage for this
 * request. The COUNT and insert run after this returns, outside the
 * partial stage's 20,000 ms scan budget, so the next request can hit
 * the table. scoreGatedKeywordPartial ignores a returned vector while
 * KEYWORD_IDF_WEIGHTED_PATH is false and the log records that as gated.
 */
async function loadKeywordIdfWeights(
  jurisdiction: string,
  tokens: KeywordContentToken[],
): Promise<KeywordIdfLoad> {
  if (tokens.length === 0) {
    return { weights: null, failed: false, cacheMiss: false }
  }

  try {
    const nPromise = (async () => {
      let corpusN = keywordIdfNCache.get(jurisdiction)
      if (corpusN == null) {
        const { count, error } = await supabaseAdmin
          .from("legal_articles")
          .select("id", { count: "exact", head: true })
          .eq("jurisdiction", jurisdiction)
        if (error) throw new Error(error.message || error.code || "idf_n_failed")
        corpusN = count ?? 0
        keywordIdfNCache.set(jurisdiction, corpusN)
      }
      return corpusN
    })()

    const indexed = tokens.map((token, index) => ({ token, index }))
    const [n, slots] = await Promise.all([
      nPromise,
      mapPool(indexed, KEYWORD_IDF_COUNT_CONCURRENCY, async ({ token }) => {
        const needles = keywordIdfNeedles(token)
        const needleKey = keywordIdfNeedleKey(needles)
        const memKey = keywordIdfDfCacheKey(jurisdiction, needleKey)
        const cached = keywordIdfDfCache.get(memKey)
        if (cached != null) return { token, df: cached }
        const persisted = await readPersistedKeywordDf(jurisdiction, needleKey)
        if (persisted != null) {
          keywordIdfDfCache.set(memKey, persisted)
          return { token, df: persisted }
        }
        return { token, df: null }
      }),
    ])

    const misses = slots.filter((slot) => slot.df == null).map((slot) => slot.token)
    if (keywordIdfDfTableAvailable !== false && misses.length > 0) {
      // eslint-disable-next-line no-console
      console.error("[RAG] keyword idf cache miss", {
        jurisdiction,
        surfaces: misses.map((token) => token.surface),
      })
      scheduleKeywordDfCompute(jurisdiction, misses)
      return { weights: null, failed: false, cacheMiss: true }
    }
    if (keywordIdfDfTableAvailable === false) {
      return { weights: null, failed: true, cacheMiss: false }
    }
    if (!(n > 0)) return { weights: null, failed: false, cacheMiss: false }
    const weights = slots.map((slot) => keywordIdfLnWeight(n, slot.df ?? 0))
    if (weights.every((w) => w <= 0)) {
      return { weights: null, failed: false, cacheMiss: false }
    }
    return { weights, failed: false, cacheMiss: false }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    // eslint-disable-next-line no-console
    console.error("[RAG] keyword idf lookup failed", {
      jurisdiction,
      message,
    })
    return { weights: null, failed: true, cacheMiss: false }
  }
}

const keywordMergeMeta = new WeakMap<
  LegalChunk,
  { bonus: number; land: number }
>()

function scoreLegalKeywordRows(
  rows: Record<string, unknown>[],
  patterns: ReturnType<typeof buildKeywordIlikePatterns>,
  useSqlPartial: boolean,
  idfWeights?: number[] | null,
): LegalChunk[] {
  const contentTokens = patterns.contentTokens ?? []
  return rows
    .map((row) => {
      const r = row
      const textLocal = String(r.text_local ?? r.text ?? "")
      const phrase = scoreKeywordTextMatch(textLocal, {
        ...patterns,
        contentTokens: [],
      })
      const coverageMatch = scoreGatedKeywordPartial({
        useSqlPartial,
        idfWeights,
        contentTokens,
        textLocal,
        sqlMatchedCount: Number(r.matched_count ?? 0),
        sqlTokenCount: Number(r.token_count ?? 0),
        contiguous: r.contiguous === true,
      })
      const partial = coverageMatch
        ? {
            score: coverageMatch.score,
            matchChannel: coverageMatch.channel,
          }
        : null
      const match =
        phrase?.matchChannel === "keyword_exact" ||
        phrase?.matchChannel === "keyword_stem"
          ? phrase
          : (partial ?? phrase)
      if (!match) return null
      const lawName = String(r.law_name_local ?? r.law_name ?? "")
      const land = landRegisterTitleBonus(lawName, patterns)
      const score = Math.min(0.99, match.score + land)
      const bonus =
        match.matchChannel === "keyword_exact"
          ? KEYWORD_EXACT_COSINE_BONUS
          : match.matchChannel === "keyword_stem"
            ? KEYWORD_STATUTE_STEM_COSINE_BONUS
            : keywordPartialCosineBonus(match.score)
      const chunk = rowToLegalChunk(r, score, match.matchChannel)
      keywordMergeMeta.set(chunk, { bonus, land })
      return chunk
    })
    .filter((c): c is LegalChunk => c != null)
    .sort((a, b) => b.similarity - a.similarity || compareIdAsc(a, b))
}

function mergeKeywordStageRows(
  stage1: LegalChunk[],
  stage2: LegalChunk[],
): LegalChunk[] {
  const byId = new Map<string, LegalChunk>()
  for (const row of [...stage1, ...stage2]) {
    const existing = byId.get(row.id)
    if (!existing || row.similarity > existing.similarity) {
      byId.set(row.id, row)
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => b.similarity - a.similarity || compareIdAsc(a, b),
  )
}

function compareIdAsc(a: { id: string }, b: { id: string }): number {
  if (a.id < b.id) return -1
  if (a.id > b.id) return 1
  return 0
}

async function searchLegalArticlesByKeyword(args: {
  query: string
  jurisdiction: string
  category: string | null
  matchCount: number
  /** Research search only. Clamped at the function ceiling of 100. */
  keywordRpcLimit?: number
  skipLaborHeuristic?: boolean
  includeStateCourt?: boolean
  skipKeywordChannel?: boolean
  signal?: AbortSignal
}): Promise<KeywordSearchResult<LegalChunk>> {
  const started = Date.now()
  const query = args.query.trim()
  if (query.length < 2) {
    const idf = keywordIdfLogFields("missing")
    return {
      rows: [],
      elapsedMs: Date.now() - started,
      timedOut: false,
      skipReason: null,
      stage1Ms: 0,
      stage2Ms: null,
      idfFallback: idf.idf_fallback,
      idfWeights: idf.idf_weights,
    }
  }

  if (args.skipKeywordChannel === true) {
    // eslint-disable-next-line no-console
    console.error("[RAG] keyword channel skipped for hint mode", {
      reason: KEYWORD_CHANNEL_HINT_SKIP_REASON,
      jurisdiction: args.jurisdiction,
      stage: "all",
    })
    const idf = keywordIdfLogFields("missing")
    return {
      rows: [],
      elapsedMs: Date.now() - started,
      timedOut: false,
      skipReason: KEYWORD_CHANNEL_HINT_SKIP_REASON,
      stage1Ms: 0,
      stage2Ms: null,
      idfFallback: idf.idf_fallback,
      idfWeights: idf.idf_weights,
    }
  }

  const patterns = buildKeywordIlikePatterns(query)
  mergeDialectNeedles(patterns, args.jurisdiction, query)
  const phrasePatterns = [
    ...patterns.exactPatterns,
    ...patterns.stemPatterns,
  ]
  const tokenPatterns = filterKeywordFetchPatterns(
    patterns.tokenFetchGroups.flat(),
    args.jurisdiction,
  )
  if (phrasePatterns.length === 0 && tokenPatterns.length === 0) {
    const idf = keywordIdfLogFields("missing")
    return {
      rows: [],
      elapsedMs: Date.now() - started,
      timedOut: false,
      skipReason: null,
      stage1Ms: 0,
      stage2Ms: null,
      idfFallback: idf.idf_fallback,
      idfWeights: idf.idf_weights,
    }
  }

  const category = normalizeResearchCategory(args.category)
  const rpcCategory =
    category ??
    (!args.skipLaborHeuristic &&
    queryMatchesLaborHeuristic(query)
      ? "labor"
      : null)
  const rpcCategories = rpcCategory
    ? lawCategoriesForAreaFilter(rpcCategory)
    : null
  const rpcLimit =
    args.keywordRpcLimit == null
      ? Math.min(100, Math.max(40, args.matchCount * 6))
      : Math.min(100, Math.max(1, Math.floor(args.keywordRpcLimit)))
  const tokenGroups = patterns.contentTokens.map((t) => [
    ...new Set([...t.variants, ...t.stems].filter(Boolean)),
  ])
  const partialGroupCount = tokenGroups.length
  const skipPartial = partialGroupCount > 6
  if (skipPartial) {
    // eslint-disable-next-line no-console
    console.error("[RAG] keyword partial stage skipped", {
      reason: "keyword_partial_skipped_group_count",
      jurisdiction: args.jurisdiction,
      groupCount: partialGroupCount,
      stage: "partial",
    })
  }
  const rpcBase = {
    jurisdiction: args.jurisdiction,
    rpcLimit,
    rpcCategories,
    includeStateCourt: args.includeStateCourt === true,
  }

  const idfStarted = Date.now()
  let idfWeightState: KeywordIdfWeightState = "missing"
  let idfFallback = keywordIdfLogFields(idfWeightState).idf_fallback
  let idfMs = 0
  let idfStateLogged = false
  function recordIdfLoad(loaded: KeywordIdfLoad, afterStageSettle: boolean): void {
    idfWeightState = keywordIdfWeightState(
      loaded.weights,
      patterns.contentTokens.length,
    )
    idfFallback = keywordIdfLogFields(idfWeightState).idf_fallback
    if (idfStateLogged) return
    idfStateLogged = true
    if (idfWeightState === "gated") {
      // eslint-disable-next-line no-console
      console.error("[RAG] keyword idf weights gated", {
        reason: "keyword_idf_weighted_path_off",
        jurisdiction: args.jurisdiction,
        idfMs,
        ...(afterStageSettle ? { afterStageSettle: true } : {}),
      })
      return
    }
    if (loaded.failed || loaded.cacheMiss) {
      // eslint-disable-next-line no-console
      console.error("[RAG] keyword idf fallback to uniform", {
        reason: loaded.cacheMiss
          ? "keyword_idf_cache_miss"
          : "keyword_idf_lookup_failed",
        jurisdiction: args.jurisdiction,
        idfMs,
        ...(afterStageSettle ? { afterStageSettle: true } : {}),
      })
    }
  }
  const idfPromise: Promise<KeywordIdfLoad> =
    tokenPatterns.length === 0 || skipPartial
      ? Promise.resolve({
          weights: null,
          failed: false,
          cacheMiss: false,
        })
      : loadKeywordIdfWeights(args.jurisdiction, patterns.contentTokens)
          .then((loaded) => {
            idfMs = Date.now() - idfStarted
            return loaded
          })
          .catch((err: unknown) => {
            idfMs = Date.now() - idfStarted
            const message = err instanceof Error ? err.message : String(err)
            // eslint-disable-next-line no-console
            console.error("[RAG] keyword idf lookup failed", {
              jurisdiction: args.jurisdiction,
              message,
            })
            return {
              weights: null,
              failed: true,
              cacheMiss: false,
            }
          })

  const stagesStarted = Date.now()
  const stage1Abort = new AbortController()
  const budgetAbort = new AbortController()
  linkParentAbort(args.signal, stage1Abort)
  linkParentAbort(args.signal, budgetAbort)
  const stage1Promise =
    phrasePatterns.length === 0
      ? Promise.resolve([] as LegalChunk[])
      : withTimeout(
          runLegalKeywordRpc({
            ...rpcBase,
            patterns: phrasePatterns,
            tokenGroups: [],
            signal: stage1Abort.signal,
          }).then((rows) => scoreLegalKeywordRows(rows, patterns, false)),
          KEYWORD_PHRASE_CIRCUIT_MS,
          "keyword phrase circuit breaker",
          stage1Abort,
        )

  const budgetMs = getKeywordSearchBudgetMs()
  const stage2Promise =
    tokenPatterns.length === 0 || skipPartial
      ? Promise.resolve([] as LegalChunk[])
      : withTimeout(
          runLegalKeywordRpc({
            ...rpcBase,
            patterns: tokenPatterns,
            tokenGroups,
            signal: budgetAbort.signal,
          }),
          budgetMs,
          "keyword legal search",
          budgetAbort,
        ).then(async (rows) => {
          const loaded = await idfPromise
          recordIdfLoad(loaded, false)
          return scoreLegalKeywordRows(rows, patterns, true, loaded.weights)
        })

  const stage1Settled = stage1Promise.then(
    (rows) => ({
      rows,
      ms: Date.now() - stagesStarted,
      error: null as unknown,
      circuitBreaker: false,
    }),
    (err: unknown) => {
      const error = keywordErrorLog(err)
      const circuitBreaker = err instanceof KeywordBudgetExceededError
      if (circuitBreaker) {
        // eslint-disable-next-line no-console
        console.error("[RAG] keyword phrase circuit breaker", {
          error,
          reason: KEYWORD_PHRASE_CIRCUIT_REASON,
          jurisdiction: args.jurisdiction,
          circuitMs: KEYWORD_PHRASE_CIRCUIT_MS,
          elapsedMs: Date.now() - started,
          stage: "phrase",
          message: error.message,
        })
      }
      return {
        rows: [] as LegalChunk[],
        ms: Date.now() - stagesStarted,
        error: err,
        circuitBreaker,
      }
    },
  )
  const stage2Settled =
    tokenPatterns.length === 0
      ? Promise.resolve({
          rows: [] as LegalChunk[],
          ms: null as number | null,
          timedOut: false,
          skipReason: null as string | null,
        })
      : skipPartial
        ? Promise.resolve({
            rows: [] as LegalChunk[],
            ms: null as number | null,
            timedOut: false,
            skipReason: "keyword_partial_skipped_group_count" as string | null,
          })
        : stage2Promise.then(
          (rows) => ({
            rows,
            ms: Date.now() - stagesStarted,
            timedOut: false,
            skipReason: null as string | null,
          }),
          (err: unknown) => {
            const error = keywordErrorLog(err)
            const timedOut = err instanceof KeywordBudgetExceededError
            const skipReason = timedOut
              ? KEYWORD_BUDGET_REASON
              : KEYWORD_ERROR_REASON
            // eslint-disable-next-line no-console
            console.error(
              timedOut
                ? "[RAG] keyword legal search budget exceeded"
                : "[RAG] keyword legal search failed",
              {
                error,
                reason: skipReason,
                jurisdiction: args.jurisdiction,
                budgetMs,
                elapsedMs: Date.now() - started,
                stage: "partial",
                message: error.message,
              },
            )
            return {
              rows: [] as LegalChunk[],
              ms: Date.now() - stagesStarted,
              timedOut,
              skipReason,
            }
          },
        )

  const [stage1, stage2] = await Promise.all([stage1Settled, stage2Settled])
  // Cache reads only. A miss has already scheduled the COUNT outside this budget.
  if (tokenPatterns.length > 0) {
    const loaded = await idfPromise
    // idfMs is set when idfPromise settles; only fill if empty (no tokens path).
    if (idfMs === 0) idfMs = Date.now() - idfStarted
    recordIdfLoad(loaded, true)
  }
  const stage1Rows = stage1.rows
  const stage1Error = stage1.error
  const stage1Ms = stage1.ms
  const stage1CircuitBreaker = stage1.circuitBreaker
  const stage2Rows = stage2.rows
  const timedOut = stage2.timedOut
  const skipReason = stage2.skipReason
  const stage2Ms = stage2.ms

  if (stage1Error && !stage1CircuitBreaker) {
    const error = keywordErrorLog(stage1Error)
    // eslint-disable-next-line no-console
    console.error("[RAG] keyword legal search failed", {
      error,
      reason: KEYWORD_ERROR_REASON,
      jurisdiction: args.jurisdiction,
      elapsedMs: Date.now() - started,
      stage: "phrase",
      message: error.message,
    })
    if (stage1Rows.length === 0 && stage2Rows.length === 0) {
      return {
        rows: [],
        elapsedMs: Date.now() - started,
        timedOut: false,
        skipReason: skipReason ?? KEYWORD_ERROR_REASON,
        stage1Ms,
        stage2Ms,
        stage1CircuitBreaker: false,
        idfMs,
        idfFallback,
        idfWeights: idfWeightState,
        partialGroupCount: skipPartial ? partialGroupCount : undefined,
      }
    }
  }

  const merged = mergeKeywordStageRows(stage1Rows, stage2Rows)
  // Keep the rows the RPC already returned (rpcLimit), not matchCount.
  // The final yield is still matchCount * 2. The cosine bonus cannot
  // promote a row discarded here. Two stages together can exceed one
  // response, so the cap stays rpcLimit — nothing beyond what one
  // keyword call returns.
  return {
    rows: merged.slice(0, rpcLimit),
    elapsedMs: Date.now() - started,
    timedOut,
    skipReason,
    stage1Ms,
    stage2Ms,
    stage1CircuitBreaker,
    idfMs,
    idfFallback,
    idfWeights: idfWeightState,
    partialGroupCount: skipPartial ? partialGroupCount : undefined,
  }
}

function parseStoredEmbedding(value: unknown): number[] | null {
  if (Array.isArray(value)) {
    const nums = value.map((n) => Number(n))
    return nums.every((n) => Number.isFinite(n)) ? nums : null
  }
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return null
  const nums = trimmed
    .slice(1, -1)
    .split(",")
    .map((part) => Number(part.trim()))
  if (nums.length === 0 || nums.some((n) => !Number.isFinite(n))) return null
  return nums
}

function cosineSimilarity(a: number[], b: number[]): number | null {
  if (a.length === 0 || a.length !== b.length) return null
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    dot += x * y
    na += x * x
    nb += y * y
  }
  if (!(na > 0) || !(nb > 0)) return null
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}

/** Keyword rows the vector overfetch did not return. Missing embedding → no cosine. */
async function loadKeywordOnlyCosines(
  ids: string[],
  queryEmbeddings: number[][],
  table: "legal_articles" | "case_law" = "legal_articles",
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (ids.length === 0) return out
  const { data, error } = await supabaseAdmin
    .from(table as "legal_articles")
    .select("id, embedding")
    .in("id", ids)
  if (error || !data) {
    // eslint-disable-next-line no-console
    console.error("[RAG] keyword cosine lookup failed", {
      message: error?.message ?? "empty",
      ids: ids.length,
      table,
    })
    return out
  }
  for (const row of data as Array<{ id?: unknown; embedding?: unknown }>) {
    const id = String(row.id ?? "")
    const embedding = parseStoredEmbedding(row.embedding)
    if (!id || !embedding) continue
    let best: number | null = null
    for (const queryEmbedding of queryEmbeddings) {
      const cosine = cosineSimilarity(queryEmbedding, embedding)
      if (cosine == null || !Number.isFinite(cosine)) continue
      if (best == null || cosine > best) best = cosine
    }
    if (best == null) continue
    out.set(id, best)
  }
  return out
}

const MAX_RERANK_SCORE = 0.99

function cosinePlusKeywordBonus(
  cosine: number,
  bonus: number,
  land: number,
): number {
  return Math.min(MAX_RERANK_SCORE, cosine + bonus + land)
}

function mergeHybridLegalChunks(
  vectorChunks: LegalChunk[],
  keywordChunks: LegalChunk[],
  cosineByKeywordId: Map<string, number>,
): { chunks: LegalChunk[]; keywordRowsWithoutCosine: number } {
  const byId = new Map<string, LegalChunk>()
  let keywordRowsWithoutCosine = 0

  for (const chunk of vectorChunks) {
    byId.set(chunk.id, { ...chunk, matchChannel: "vector" })
  }

  for (const chunk of keywordChunks) {
    const existing = byId.get(chunk.id)
    const meta = keywordMergeMeta.get(chunk)
    const bonus = meta?.bonus ?? 0
    const land = meta?.land ?? 0
    const cosine = existing
      ? existing.similarity
      : cosineByKeywordId.get(chunk.id)
    if (cosine == null || !Number.isFinite(cosine)) {
      keywordRowsWithoutCosine += 1
      if (!existing) byId.set(chunk.id, { ...chunk })
      continue
    }
    const similarity = cosinePlusKeywordBonus(cosine, bonus, land)
    if (!existing) {
      byId.set(chunk.id, { ...chunk, similarity })
      continue
    }
    byId.set(chunk.id, {
      ...existing,
      amending_act: existing.amending_act ?? chunk.amending_act ?? null,
      is_excerpt:
        typeof existing.is_excerpt === "boolean" ? existing.is_excerpt : chunk.is_excerpt,
      similarity,
      matchChannel: "both",
    })
  }

  const sorted = Array.from(byId.values()).sort(
    (a, b) => b.similarity - a.similarity,
  )
  return {
    chunks: applyPerArticleResultCap(sorted),
    keywordRowsWithoutCosine,
  }
}

/**
 * Same normalisation as unique_article_text:
 * md5(btrim(regexp_replace(text_local, '[[:space:]]+', ' ', 'g'))).
 */
export function normalizedProvisionHash(text: string | null | undefined): string {
  const collapsed = (text ?? "").replace(/[ \t\n\r\f\v]+/g, " ").replace(/^ +| +$/g, "")
  return createHash("md5").update(collapsed, "utf8").digest("hex")
}

function amendingActKey(act: string | null | undefined): string {
  return act == null ? "\u0000" : act
}

/**
 * Cap identity for pieces of one split. The text hash is not part of it:
 * each piece has its own hash, and the cap would stop capping.
 * Whole provisions have a null paragraph_num and are not capped.
 */
export function legalArticleCapKey(chunk: LegalChunk): string {
  const law = chunk.law_name_local || chunk.law_name
  return `${chunk.jurisdiction}\0${law}\0${chunk.article_num}\0${amendingActKey(chunk.amending_act)}`
}

/** Merge identity. Gains amending_act and the normalised text hash. */
export function legalArticleMergeKey(chunk: LegalChunk): string {
  const hash = normalizedProvisionHash(chunk.text_local || chunk.text)
  return `${chunk.jurisdiction}::${chunk.law_name}::${chunk.article_num}::${chunk.paragraph_num ?? ""}::${amendingActKey(chunk.amending_act)}::${hash}`
}

/** Pieces of one article, kept two at a time. Rows with no paragraph_num are not capped. */
const PER_ARTICLE_RESULT_CAP = 2

function applyPerArticleResultCap(sorted: LegalChunk[]): LegalChunk[] {
  const seen = new Map<string, number>()
  const kept: LegalChunk[] = []
  const excluded: Array<{
    law_name_local: string
    article_num: string
    paragraph_num: string | null
    similarity: number
  }> = []
  for (const chunk of sorted) {
    if (chunk.paragraph_num == null || chunk.paragraph_num === "") {
      kept.push(chunk)
      continue
    }
    const law = chunk.law_name_local || chunk.law_name
    const key = legalArticleCapKey(chunk)
    const count = seen.get(key) ?? 0
    if (count >= PER_ARTICLE_RESULT_CAP) {
      excluded.push({
        law_name_local: law,
        article_num: chunk.article_num,
        paragraph_num: chunk.paragraph_num,
        similarity: Math.round(chunk.similarity * 1000) / 1000,
      })
      continue
    }
    seen.set(key, count + 1)
    kept.push(chunk)
  }
  if (excluded.length > 0) {
    // eslint-disable-next-line no-console
    console.error("[RAG] per-article cap", {
      kept: kept.length,
      excluded: excluded.length,
      dropped: excluded,
    })
  }
  return kept
}

function summarizeMatchChannels(chunks: Array<{ matchChannel?: MatchChannel }>) {
  const counts = {
    vector: 0,
    keyword_exact: 0,
    keyword_stem: 0,
    keyword_partial: 0,
    both: 0,
  }
  for (const chunk of chunks) {
    const ch = chunk.matchChannel ?? "vector"
    if (ch in counts) {
      counts[ch as keyof typeof counts] += 1
    }
  }
  return counts
}

export function summarizeMatchChannelsForLog(
  chunks: Array<{ matchChannel?: MatchChannel; id: string; similarity: number }>,
) {
  return {
    channels: summarizeMatchChannels(chunks),
    top: chunks.slice(0, 8).map((c) => ({
      id: c.id,
      similarity: Math.round(c.similarity * 1000) / 1000,
      matchChannel: c.matchChannel ?? "vector",
    })),
  }
}

const AREA_MATCH_BOOST = 0.05
const KEYWORD_MISMATCH_MULTIPLIER = 0.75

/**
 * Statute and neutral subtract 0.
 * 0.10 is measured on sixteen queries.
 * 0.15 is a judgement with no measurement behind it.
 */
const ACT_TYPE_SUBORDINATE_PENALTY = 0.1
const ACT_TYPE_NON_NORMATIVE_PENALTY = 0.15

/** Jurisdictions whose article rows are split finely enough for the apparatus penalty. */
const APPARATUS_PENALTY_JURISDICTIONS = new Set<string>(["montenegro", "serbia", "bih_fbih", "bih_rs", "bih_brcko"])

/**
 * Same shape as an area mismatch: multiply, do not subtract.
 * Applied to the yielded rows. A commencement that shares the article
 * number stays in the yield and sorts after the operative text.
 * A jurisdiction not in the set keeps every score and the existing order.
 */
function applyApparatusPenalty(chunks: LegalChunk[], jurisdiction: string): LegalChunk[] {
  if (!APPARATUS_PENALTY_JURISDICTIONS.has(jurisdiction)) return chunks
  let penalised = false
  const next = chunks.map((chunk) => {
    if (!isApparatusProvision(legislationChunkText(chunk))) return chunk
    penalised = true
    return { ...chunk, similarity: chunk.similarity * KEYWORD_MISMATCH_MULTIPLIER }
  })
  if (!penalised) return chunks
  return next.sort(compareLegalChunks)
}

/** After apparatus, on the yielded rows. No second cap. Floor at 0. */
function applyActTypePenalty(chunks: LegalChunk[]): LegalChunk[] {
  const next = chunks.map((chunk) => {
    const { tier } = classifyActType(chunk.law_name_local)
    const penalty =
      tier === "subordinate"
        ? ACT_TYPE_SUBORDINATE_PENALTY
        : tier === "non-normative"
          ? ACT_TYPE_NON_NORMATIVE_PENALTY
          : 0
    if (penalty === 0) return chunk
    return { ...chunk, similarity: Math.max(0, chunk.similarity - penalty) }
  })
  return next.sort(compareLegalChunks)
}

/**
 * Known issues after shipping the split keyword channel and the 0.22/(2n)
 * contiguity band. Do not reopen the stemmer or add a nasljeđivanje synonym
 * pair — measured: unifying the root still leaves FBiH art. 30 at 0.640
 * under art. 237's 0.677 and wrongly covers ZPP 7/8.
 *
 * FBiH "nasljeđivanje nužni dio": when the keyword channel runs, art. 237
 * outranks art. 30 because 237 has higher lexical coverage. Art. 30 is
 * the correct article on legal grounds. The partial band tops out at
 * 0.5475 raw. Vector scores on the gate queries run 0.586 / 0.672 /
 * 0.784 / 0.931, so a mid-strength lexical hit interleaves with a strong
 * semantic one. Do not paper over that with a curated-article constant.
 *
 * Displayed match % (corpus audit item 1, labelling only — do not fix now):
 * the figure is the vector cosine plus the keyword bonus (exact +0.30,
 * stem +0.25, partial coverage term), after area rerank, capped at
 * MAX_RERANK_SCORE. A keyword row with no cosine still shows the old
 * band. Equal percentages can mean different things, and everything
 * that clears the ceiling prints 99. The UI label is podudarnost/match,
 * not pouzdanost.
 *
 * DECISION 2026-09-23 — CURATED_ARTICLE_BOOST (+0.12) is removed.
 * Do not re-add an additive curated constant from first principles.
 * Inside the returned yield the 2026-09-23 inventory was 9 GOOD against
 * 69 BAD and 13 UNCLEAR. Across the full inventory (361 flips: 30 GOOD /
 * 173 BAD / 158 UNCLEAR) BAD led GOOD in every gap band, including
 * 0–0.01. Largest GOOD gap 0.1123, smallest BAD gap 0.0001, largest
 * flip in the set BAD at 0.12. All 30 GOOD flips were one article
 * (Закон о раду чл. 179) on one query, and that query's rank 1 was a
 * phrase hit the boost did not create. The same +0.12 lifted чл. 179
 * (the employer's grounds) and чл. 178 (the worker's own resignation),
 * and lifted чл. 28 (documents a candidate hands over at hiring) up
 * against the answer to a dismissal-grounds query. There is no gap
 * threshold at which the boost was net positive.
 * isCuratedLegalChunk stays. The Član / Odlomak label and the excerpt
 * notice use that distinction (a scraped excerpt is not a curated
 * article). It no longer changes a score.
 * AREA_MATCH_BOOST (+0.05) and KEYWORD_MISMATCH_MULTIPLIER (×0.75)
 * are a separate question and were not measured here. Leave them.
 * Phrase scores (0.95 / 0.90) and the hint-mode keyword skip are untouched.
 *
 * SHIPPED TOGETHER 2026-09-23 — the boost removal and the partial-band
 * move are one change. The removal is right on the inventory (9 GOOD
 * against 69 BAD inside the yield) and it depended on the partial band:
 * without +0.12, latin paternity's full-coverage articles scored 0.52
 * under a vector cluster at 0.58–0.60 and left the yield. The band is
 * now base 0.46 + span 0.14×coverage + contiguity span/(2n). Full
 * contiguous coverage for the token counts in this 15-query set lands
 * strictly above 0.6006 and strictly below 0.6360.
 * The window is 0.035 wide. It is the gap between two measured scores
 * on these 15 queries (latin paternity's rank 1 at 0.6006, and Zakon o
 * radu чл. 192 at 0.6360), not a principled constant. A different query
 * can fall inside it.
 * This does not fix razlozi za otkaz. Чл. 179 has to beat чл. 175, and
 * чл. 175 is a stem hit at 0.95. No partial band can or should do that.
 * A keyword phrase hit assigns 0.90/0.95 as a decision while coverage
 * is measured. That is the next round.
 *
 * ACCEPTED 2026-09-23 — latin rank 1 missed the letter of criterion (a)
 * by 0.0006. Gate n=30: Породични закон чл. 143, 141а and 142 are in the
 * yield 30/30, and three of the top five are family law (чл. 156, 143,
 * 157). Rank 1 stayed a bulk criminal-procedure excerpt at 0.6006.
 * Those family-law articles are 4/4 and not contiguous, so they score
 * 0.6000. A contiguous 4/4 would be 0.6175 and would clear 0.6006.
 * Accepted deliberately. The gap is a tie, and the substance is the
 * yield: latin paternity went from zero family-law articles to three of
 * the top five. Do not nudge a constant to cross six ten-thousandths.
 *
 * COST 2026-09-23 — otkazni rok, Zakon o radu. Rank 1 held: чл. 192
 * «Отказни рок». Raising the band put чл. 265 (misdemeanor fines) and
 * чл. 37 (probation) at ranks 3 and 4. They displaced чл. 190 (the
 * one-year rehire ban) and чл. 184 (the preclusion for giving the
 * dismissal), which are the more relevant articles. The band bought
 * latin paternity and cost this.
 *
 * SATURATION — standing defect of the scoring, same shape as the
 * contiguity saturation and the 0.99 rerank ceiling. On that query four
 * rows sit at exactly 0.650: чл. 192, the form bylaw чл. 3, чл. 265 and
 * чл. 37. Equal scores mean the order among them is arbitrary. Several
 * distinct signals collapse onto identical values. Do not treat the
 * order inside a tied score as a ranking.
 *
 * PARTIAL STAGE — recorded 2026-09-23, do not act. The partial stage
 * still died at 600 ms on 8 of 13 queries (latin paternity, nužni dio,
 * dosjelost, ostavinski, zaštita povjerenja u zemljišne knjige, park,
 * rok za tužbu u upravnom sporu, opšti upravni postupak rok za žalbu).
 * That inventory's gate file had 13 specs: those eight, plus the two
 * otkazni rok searches, labor prediction, the employment contract, and
 * Ivana. The count 15 did not name two further specs, and none were
 * removed. Hint-mode is fixed. Research is not. This inventory, like the
 * 2026-09-21 one, saw the keyword channel on fewer than half the
 * queries. The removed boost applied to curated rows on any channel,
 * so wider keyword coverage should produce more flips of both kinds
 * rather than reverse the GOOD/BAD ratio. That is reasoning, not a
 * measurement. Do not treat it as a reason to put the constant back.
 * 2026-09-25 — the gate is 17 specs. Four research specs were added, one
 * paternity query each for serbia, slovenia, montenegro, and bih_brcko,
 * the jurisdictions that had no research spec. The set now covers all
 * seven jurisdictions with at least one research spec.
 *
 * LAW CATEGORY LABELS — recorded 2026-09-25. law_category is wrong
 * for some laws, and any boost keyed on it inherits the error. Do not
 * retune the area boost, the phrase list, or the category filter to
 * compensate for a mislabeled statute.
 *
 * Approved corrections are owner-run UPDATEs in
 * scripts/law-category-updates.sql. 87 laws, 6,321 rows. Slovenian
 * Zakon o kazenskem postopku moves from labor to criminal. Zakon o
 * upravnim sporovima (Republika Srpska) moves from general to
 * administrative. The 39-row FBiH prečišćeni text of Zakon o
 * vanparničnom postupku stays inheritance: probate is conducted as
 * non-contentious procedure, and moving it to procedural would drop
 * the inheritance boost on those rows.
 *
 * GENERAL BUCKET — recorded 2026-09-28, do not act. general holds
 * 173,608 of 229,028 rows and 9,425 of 10,419 law names.
 * lawCategoriesForAreaFilter keeps only the chosen category plus
 * constitutional, so an explicit category filter searches roughly
 * 2–5% of the corpus and says nothing about it. Correcting these 88
 * laws does not change that. It is its own task.
 *
 * SLOVENIA LABOR — recorded 2026-09-28, do not act. Slovenia carries
 * 27,694 rows under labor. The name rules account for 4,376. The
 * remaining 23,318 — energy, pensions, foreigners, the maritime code,
 * insurance, tax procedure — are not labor law. That is an ingest
 * defect specific to Slovenia and is its own task.
 *
 * TEMPORAL VALIDITY — recorded 2026-09-28, do not act. First concrete
 * instance. Закон о заштити потрошача, „Службени гласник РС”, број
 * 88/21, governed consumer relations until 1 August 2026, the
 * application date of the replacement act, „Службени гласник РС”,
 * број 35 of 23 April 2026. 88/21 is absent from legal_articles in
 * every form. The 138 bulk rows of ЗАКОН о заштити потрошача are
 * excerpts of 35/2026, not of 88/21. A matter that arose before
 * 1 August 2026 is decided under 88/21, and the product would hand
 * that lawyer the current statute with no warning. Do not ingest
 * 88/21 until a row can carry the validity window. effective_date
 * on the 35/2026 articles is the application date (1 May 2026 for
 * чл. 4 and чл. 6, 1 August 2026 for the other 218), not entry into
 * force, and it is not a validity window for the repealed act.
 * Do not retrofit effective_date on other laws.
 *
 * NAME QUALITY — recorded 2026-09-28, do not act. law_name_local is
 * not the name of an act for a measurable slice, and those strings are
 * what the product shows a lawyer as the source. Six titles account
 * for 2,348 rows, all serbia: katalog 751; 088-2010-zakonodavni 708
 * (a filename); број блока 274 (a fragment); На основу члана 3 234
 * (the opening formula of a decree); Untitled 1 227 (an empty
 * document title); ПРАВИЛНИ о утврђивању водних тела површинских и
 * подземних вода 154 (the final к of правилник is missing). Do not
 * rename them and do not delete them here.
 * Separately, real statutes are stored with a missing space, the same
 * defect as ZAKONO RADU: KRIVIČNI ZAKONIKREPUBLIKE SRPSKE 166
 * (bih_rs); IZBORNI ZAKONBOSNE I HERCEGOVINE 145 (bih_fbih); KRIVIČNI
 * ZAKONFEDERACIJE BOSNE I HERCEGOVINE 144 (bih_fbih). Name quality
 * is its own measurement. Do not change the ingest.
 *
 * SORT SPILL — recorded 2026-09-23, do not act. EXPLAIN of the stage-2
 * statement showed an external merge on disk (Sort Space Type: Disk)
 * for seven queries: fbih_dosjelost, fbih_ostavinski, park_prvokup,
 * hr_zvdsp, rs_opsti_upravni, hint_labor_prediction, and
 * ivana_civil_suvlasnistvo. Those are the slow plans. The corpus
 * re-chunk will change the sort footprint. Measure the spill again
 * after re-chunking, against the corpus we will actually have. The
 * 32 MB work_mem migration stays unapplied.
 *
 * HEADING SIGNAL — recorded 2026-09-23, do not act. A future ingest
 * change, not a scoring change. The article heading is a separate line
 * from the body where the line exists, and on the two harm pairs it
 * prefers the lawyer's article (Закон о раду чл. 179 over чл. 175;
 * FBiH nasljeđivanje čl. 30 over čl. 237). The corpora do not carry it
 * uniformly. Census of text_local, curated rows only:
 * Croatia 7,107 rows across 23 laws (kazneni postupak and prekršaji
 * are 0 rows): title before the number 5,546; short line after the
 * number 25; body starts at the number 1,332; number line unmatched
 * 204, including lettered articles written "Članak 358.a".
 * FBiH 651 rows, two statutes (ZOPD 81/15 is 0 rows): title before 303,
 * title after the number 328 (Zakon o stvarnim pravima keeps the title
 * on the line after Član), absent 20.
 * RS, four statutes, 1,162 rows: Породични закон 346/350 title before;
 * Закон о стварним правима 333/357 title before; Закон о насљеђивању
 * 149/173 title after the number; Закон о раду 96 title before and
 * 180 of 282 with no heading. On Закон о раду the heading belongs to
 * a section — «2.1 Разлози за отказ уговора о раду» stands above a
 * group — and ingest attaches it only to the first article under it.
 * Propagating that section heading onto every article beneath it at
 * ingest would make the signal present on those articles. Do not do
 * it in this round.
 *
 * FIX B (token-selectivity fetch cutoff) — accepted, stopped. 2026-09-21
 * measurement: the high-share fetch tokens (prava, postupak, samouprave)
 * are exactly the ones carrying the floor-passing singletons. No share
 * cutoff is sound; do not retry a "drop ILIKE above X% of the jurisdiction"
 * rule.
 *
 * IDF TOKEN WEIGHTING — variant A shipped 2026-09-29. Partial coverage
 * is sum(ln(N/df) for matched tokens) / sum(ln(N/df) for all tokens).
 * N is jurisdiction row count, df is ILIKE document frequency of the
 * scoring needles (variants + stems) in that jurisdiction. Base 0.46,
 * span 0.14, contiguity, phrase 0.95/0.90, area +0.05, mismatch ×0.75
 * and the budgets are unchanged. B_sqrt was not shipped (it drops ЗЗП
 * чл. 4 from `saobraznost`). C was not shipped (rarest-token exclusion).
 * FBiH чл. 30 moving 15→19 is not a user-visible cost.
 *
 * REGRESSION — `nepoštena trgovačka praksa prema potrošaču`. Variant A
 * costs ЗЗП чл. 18, 20, 21 and 22 from the top 10. What replaces them
 * is ЗАКОН о трговачким праксама, the B2B supply-chain statute for
 * trader-to-supplier relations, including enforcement and limitation
 * chunks (чл. 25 and 30). The query says "prema potrošaču". That is
 * the wrong statute, not a lex-specialis substitution. Gold 16, 17,
 * 209 and 5 remain at ranks 2, 3, 4 and 6. Accepted because the gain
 * on `reklamacija` (чл. 63 from absent to rank 3) is larger, not
 * because the loss is harmless.
 *
 * IDF WEIGHTED PATH — gated 2026-11-18. KEYWORD_IDF_WEIGHTED_PATH is
 * false in lib/keywordVariants.ts. The scorer keeps uniform coverage
 * (matched_count / token_count) even when every token has a stored df.
 * `mjestu` df 4 of 164329, weight 10.623, 59.4% of `diskriminacija na
 * radnom mjestu`; storing the eight missing frequencies keeps 0 of 274
 * rows. `опојних` at 78 is a real rare term. No frequency floor. The
 * writer still fills legal_keyword_token_df. The search log records
 * idf_weights as missing, gated, or applied. idf_fallback is true
 * unless the state is applied, so a gated vector is not logged as
 * used. Nothing in the app reads either field back. They are written
 * on legal_search_logs.results.keyword and, when more than one
 * jurisdiction ran, on each keyword_by_jurisdiction entry. The
 * aggregate prefers missing, then gated, then applied. Turn the
 * constant on only when the dialect key covers the vocabulary,
 * including mjesto/mesto.
 *
 * df is process-cached and, when present, persisted in
 * legal_keyword_token_df keyed by (jurisdiction, needle) where needle is
 * the canonical sorted scoring-needle set (variants ∪ stems) for one
 * content token. Every content token is looked up, including short
 * scoring-only surfaces. On a miss this request uses uniform coverage.
 * The COUNT and insert run outside the partial stage's 20,000 ms scan
 * budget (direct SQL, not the HTTP count) so the next request
 * can hit the table. No cap, no fixed short-token weight. N is warmed
 * for the seven jurisdictions at process start. A lookup error also
 * falls back to uniform, logged as `keyword_idf_lookup_failed`. A cache
 * miss is logged as `keyword_idf_cache_miss`. A complete vector while
 * the constant is false is logged as `keyword_idf_weighted_path_off`
 * and persisted as idf_weights `gated`. Invalidation is manual. df goes stale the moment the corpus
 * changes. After any ingest that writes legal_articles, refresh:
 *   DELETE FROM public.legal_keyword_token_df WHERE jurisdiction = $1;
 * or TRUNCATE public.legal_keyword_token_df;
 * The next corpus change is the re-chunk of 23,966 bulk rows in
 * bih_rs, bih_fbih, bih_brcko and montenegro — truncate or delete those
 * jurisdictions before the first post-rechunk search, or IDF ranks on
 * stale counts. Same landmine class as the disarmed write path and the
 * mislabelled categories: correct today, quietly wrong later.
 * The same ingest also parses the opening chunk into legal_act_parent
 * (linkIngestedActs in lib/legalActParent.ts). That table is a follow-on
 * read for the research response. It is not an input to scoring.
 *
 * ARTICLE REWRITE — recorded 2026-10-02. Updates to legal_articles must
 * batch at 800 rows or fewer, because each row carries a 1536-dimension
 * embedding that is rewritten with it; 2000 approached the statement
 * timeout. The statement timeout on the direct postgres connection is 2
 * minutes. On the PostgREST path the ceiling is service_role's 30s,
 * measured at 30,648 ms; a repair that fits here can still be far too
 * slow for a request.
 *
 * GATE SCORE DRIFT — recorded 2026-10-03, cause not found. Four
 * consecutive --compare-baseline runs showed the same nine score-only
 * differences, with identical values each time: hint_otkazni_serbia
 * (about 2e-5) and rs_opsti_upravni (about 3e-4). Order, membership,
 * and the channel_not_run set did not move. Ruled out: IDF scale (N
 * and df are both per-jurisdiction row counts), embedding
 * nondeterminism (three fetches of the same query text were
 * bit-identical), and a Serbia-only name repair (bih_rs moved too).
 * The baseline was re-anchored on those scores. If order ever moves,
 * decompose the score the way rs_opsti_upravni čl. 58 was decomposed
 * — vector similarity, keyword band, IDF coverage, and the area bonus
 * — before changing ranking.
 *
 * COSINE ADDITIVE KEYWORD SCORE — shipped 2026-10-03. Replaced
 * max(vector, band) inside mergeHybridLegalChunks, before the yield
 * cut. The band is a bonus on the cosine, capped at 0.99: exact
 * + KEYWORD_EXACT_COSINE_BONUS (0.30), stem + KEYWORD_STEM_COSINE_BONUS
 * (0.25), partial + the coverage term from scoreKeywordPartialFromCoverage
 * (IDF-weighted coverage, contiguity, the 0.5 floor, the 2-token
 * minimum). A row that function rejects keeps its cosine. A keyword
 * row with no embedding keeps the old band. Unchanged: the 0.99 cap,
 * area +0.05, mismatch ×0.75, the land-register bonus, compareLegalChunks,
 * the keyword cap, and the yield size.
 * Fixed: a flat 0.95 / 0.90 / partial band collapsed a top 10 onto
 * one number, and the yield cut then kept the tied rows that sorted
 * first by law name. That was selection, not only order. ЗАКОН о
 * облигационим односима чл. 455 was a stem hit at cosine 0.555, inside
 * both the phrase window and the vector overfetch, and the 20-row
 * yield dropped it.
 * Cost: Zakon o vlasništvu i drugim stvarnim pravima čl. 388 is no
 * longer rank 1 on the zemljišne knjige query. ZAKON O OPŠTEM
 * UPRAVNOM POSTUPKU чл. 64 leaves the top 10 of "opšti upravni
 * postupak rok za žalbu". Ten of the 17 gate specs change their
 * top-10 set, and the Croatia and Serbia otkazni-rok filters change
 * order only. A phrase window that fills the keyword cap still
 * crowds the partial window out before this score runs.
 *
 * FETCH VS SCORING NEEDLES — recorded 2026-09-29, do not act. Stage 2
 * fetches on the inflected surface (`купљени`) while scoring uses the
 * stem (`купљен`). ЗЗП чл. 63 contains "роба купљена", which the
 * scoring stem matches and the fetch surface does not. A row matching
 * 1 of 3 tokens gets no keyword score: coverage 0.333 is below the
 * 0.5 floor and KEYWORD_PARTIAL_MIN_MATCHED is 2. The ungated band
 * formula 0.46 + 0.14×(1/3) = 0.5067 is not a score production assigns.
 *
 * SLOVENIA UPB stacking — recorded 2026-09-22, do not act. 75 CODE families
 * hold more than one official consolidation (210 titles, 8,558 rows), so a
 * search can return a superseded UPB. law_name / law_name_local are 1:1;
 * newest in a family is max N in (CODE-UPBn). Fixing it properly needs three
 * things we do not have: a widened applies_before (text CHECK'd to
 * 'state_court' only), a real commencement date (effective_date is a
 * 1 January year stamp on 96,964/96,968 rows), and the PISRS supersession
 * graph (each edition has its own ZAKO id; 1,096 lettered amendments such
 * as (ZKP-A) and 3,441 titles with no -UPBn cannot be joined from held
 * columns). Do not DELETE. Do not retune the Slovenia IVFFlat for this.
 * Families (CODE: UPB list, newest last):
 * ZSPJS 1-7,13; ZKP 1-4,8,16; ZPol 1,2,4-7; ZTro 1-3,6-8; ZZelP 1-4,6,8;
 * ZDT 1-5; ZOFVI 1-5; ZDCOPMD 1,2,5,7; ZIZ 1-4; ZS 1-4; ZSS 1-4;
 * ZUT 1-3,5; ZViS 1-3,7; ZVVJTO 1-4; PZ 1,2,5; ZASP 1-3; ZFPPIPP 7,8,17;
 * ZJU 1-3; ZJZ 1,2,5; ZLV 1-3; ZN 1-3; ZOsn 1-3; ZOUTI 1-3; ZOZP 1-3;
 * ZPlaP 1-3; ZPP 1-3; ZRPJN 1,4,5; ZT 1,3,4; ZZavar 1,2,7; ZZdrS 1-3;
 * ZZVZZ 1-3; ZZZiv 1-3; EZ 1,2; ZDD 1,3; ZDIJZ 1,2; ZDIP 1,2; ZDMV 1,2;
 * ZDPra 1,2; ZDRS 1,2; ZEC 1,2; ZFZ 1,2; ZGos 1,2; ZIS 1,3; ZJSRS 1,2;
 * ZKZ 1,2; ZLet 1,4; ZLS 1,2; ZMatR 1,2; ZNPK 1,2; ZNSVS 1,2; ZON 1,2;
 * ZPILDR 1,2; ZPKri 1,2; ZPos 1,2; ZPrCP 2,7; ZPRPGDT 1,2; ZPZRTH 1,2;
 * ZRLI 1,2; ZSOVA 1,2; ZSReg 1,2; ZSŠP 1,4; ZSV 1,2; ZTP 1,2; ZUP 1,2;
 * ZVISJV 1,2; ZVPot 1,2; ZVrt 1,2; ZVTPPV 1,2; ZVV 1,2; ZVZelP 1,3;
 * ZZad 1,2; ZZDej 1,2; ZZdrI 1,2; ZZRZI 1,2; ZZSDT 2,4.
 */
const VECTOR_OVERFETCH_FACTOR = 4
const VECTOR_OVERFETCH_MAX = 60
/** Final statute yield is matchCount * 2. Keyword candidates kept for
 * reranking are the RPC limit, not matchCount. The generator keeps
 * 6× matchCount, floor 40, cap 100. Research search passes 100.
 * Vector candidates are matchCount * 4, capped at 60. */
const FINAL_YIELD_FACTOR = 2

function vectorOverfetchCount(matchCount: number): number {
  return Math.min(VECTOR_OVERFETCH_MAX, matchCount * VECTOR_OVERFETCH_FACTOR)
}

function finalYieldLimit(matchCount: number): number {
  return matchCount * FINAL_YIELD_FACTOR
}

/** Scraped excerpts are Odlomak. Curated articles are Član. Not a score. */
export function isCuratedLegalChunk(chunk: LegalChunk): boolean {
  return !storedTextsMatch(chunk.text, chunk.text_local)
}

const SCORE_TIE_EPS = 1e-9

/** Leading integer, then the leftover suffix. No leading integer sorts last. */
function compareArticleOrdinal(a: string, b: string): number {
  const parse = (value: string) => {
    const match = /^(\d+)(.*)$/u.exec(value.trim())
    if (!match) return null
    return { n: Number(match[1]), suffix: match[2] ?? "" }
  }
  const pa = parse(a)
  const pb = parse(b)
  if (pa && pb) {
    if (pa.n !== pb.n) return pa.n - pb.n
    if (pa.suffix < pb.suffix) return -1
    if (pa.suffix > pb.suffix) return 1
    return 0
  }
  if (pa && !pb) return -1
  if (!pa && pb) return 1
  return 0
}

/**
 * Final statute order. Bulk excerpt ordinals live in article_num
 * (ingest-downloaded-laws writes String(i + 1) there).
 * Score, then curated, then law, then article ordinal, then id.
 */
export function compareLegalChunks(a: LegalChunk, b: LegalChunk): number {
  const ds = b.similarity - a.similarity
  if (Math.abs(ds) >= SCORE_TIE_EPS) return ds
  const ac = isCuratedLegalChunk(a) ? 0 : 1
  const bc = isCuratedLegalChunk(b) ? 0 : 1
  if (ac !== bc) return ac - bc
  if (a.law_name_local < b.law_name_local) return -1
  if (a.law_name_local > b.law_name_local) return 1
  const art = compareArticleOrdinal(a.article_num, b.article_num)
  if (art !== 0) return art
  return compareIdAsc(a, b)
}

export type AreaInferenceLog = {
  inferredArea: string | null
  applied: boolean
  skippedReason?: "explicit_filter" | "no_signal"
  /** "hint" = caller category; "query" = inferLegalAreaFromQuery. */
  source?: "hint" | "query"
  results: Array<{
    id: string
    area: string
    areaMatch: boolean
    scoreBefore: number
    scoreAfter: number
    matchChannel?: MatchChannel
  }>
}

/** Per-stage timings for research/RAG latency diagnosis (ms). */
export type RagStageTiming = {
  embedMs: number
  vectorRpcMs: number
  keywordMs: number
  keywordTimedOut: boolean
  keywordSkipReason?: string | null
  keywordStage1Ms?: number
  keywordStage2Ms?: number | null
  keywordPhraseCircuitBreaker?: boolean
  keywordIdfMs?: number
  keywordIdfFallback?: boolean
  /** missing: no vector. gated: vector ignored. applied: weighted coverage. */
  keywordIdfWeights?: KeywordIdfWeightState
  /** Set when the partial stage is not called because the query has more than six token groups. */
  keywordPartialGroupCount?: number
  /** Keyword rows that kept the old band because they had no cosine. */
  keywordRowsWithoutCosine?: number
  mergeRerankMs: number
  totalMs: number
  vectorRetried: boolean
  /** Vector RPC threw, timed out, or was aborted. Keyword rows are still merged. */
  vectorFailed?: boolean
  vectorError?: string | null
  distillMs?: number
  distilledRetrieveMs?: number
}

export type ResearchAbandonedArm =
  | "statute_vector"
  | "statute_keyword"
  | "case_vector"
  | "case_keyword"
  | "case_retry"
  | "implementing_acts"

export function abandonedArmsForTiming(
  scope: "statute" | "case",
  timing: RagStageTiming | undefined,
): ResearchAbandonedArm[] {
  if (!timing) return []
  const arms: ResearchAbandonedArm[] = []
  if (timing.vectorFailed) {
    arms.push(scope === "statute" ? "statute_vector" : "case_vector")
  }
  if (timing.keywordTimedOut) {
    arms.push(scope === "statute" ? "statute_keyword" : "case_keyword")
  }
  return arms
}

function applyAreaAwareReranking<T extends {
  id: string
  similarity: number
  matchChannel?: MatchChannel
}>(
  items: T[],
  getArea: (item: T) => string,
  query: string,
  userFilterActive: boolean,
  areaHint?: string | null,
  compare?: (a: T, b: T) => number,
): { items: T[]; log: AreaInferenceLog } {
  const order = (list: T[]) => (compare ? [...list].sort(compare) : list)
  if (userFilterActive) {
    return {
      items: order(items),
      log: {
        inferredArea: null,
        applied: false,
        skippedReason: "explicit_filter",
        results: [],
      },
    }
  }

  const hint = areaHint?.trim() ? areaHint.trim() : null
  const inferredArea = hint ?? inferLegalAreaFromQuery(query)
  if (!inferredArea) {
    return {
      items: order(items),
      log: {
        inferredArea: null,
        applied: false,
        skippedReason: "no_signal",
        results: [],
      },
    }
  }

  const results: AreaInferenceLog["results"] = []
  const reranked = items.map((item) => {
    const rawArea = getArea(item)
    const area =
      typeof rawArea === "string" ? rawArea.trim().toLowerCase() : ""
    const areaMatch = areasCompatibleWithInference(
      inferredArea,
      typeof rawArea === "string" ? rawArea : null,
    )
    const scoreBefore = item.similarity
    let scoreAfter = scoreBefore

    if (areaMatch) {
      scoreAfter = Math.min(MAX_RERANK_SCORE, scoreBefore + AREA_MATCH_BOOST)
    } else {
      scoreAfter = scoreBefore * KEYWORD_MISMATCH_MULTIPLIER
    }

    results.push({
      id: item.id,
      area,
      areaMatch,
      scoreBefore,
      scoreAfter,
      matchChannel: item.matchChannel,
    })

    return { ...item, similarity: scoreAfter }
  })

  reranked.sort(compare ?? ((a, b) => b.similarity - a.similarity))

  return {
    items: reranked,
    log: {
      inferredArea,
      applied: true,
      source: hint ? "hint" : "query",
      results,
    },
  }
}

export function summarizeAreaInferenceForLog(
  log: AreaInferenceLog | undefined | null,
) {
  if (!log) return undefined
  return {
    inferredArea: log.inferredArea,
    applied: log.applied,
    skippedReason: log.skippedReason,
    source: log.source,
    top: log.results.slice(0, 8).map((r) => ({
      id: r.id,
      area: r.area,
      areaMatch: r.areaMatch,
      scoreBefore: Math.round(r.scoreBefore * 1000) / 1000,
      scoreAfter: Math.round(r.scoreAfter * 1000) / 1000,
      matchChannel: r.matchChannel ?? "vector",
    })),
  }
}

async function searchCaseLawByKeyword(args: {
  query: string
  jurisdiction: string
  legalArea: string | null
  matchCount: number
  signal?: AbortSignal
}): Promise<KeywordSearchResult<CaseLawChunk>> {
  const started = Date.now()
  const controller = new AbortController()
  linkParentAbort(args.signal, controller)
  try {
    const rows = await withTimeout(
      searchCaseLawByKeywordInner({ ...args, signal: controller.signal }),
      getKeywordCaseLawBudgetMs(),
      "keyword case law search",
      controller,
    )
    return { rows, elapsedMs: Date.now() - started, timedOut: false, skipReason: null }
  } catch (err) {
    const error = keywordErrorLog(err)
    const timedOut = err instanceof KeywordBudgetExceededError
    const skipReason = timedOut ? KEYWORD_BUDGET_REASON : KEYWORD_ERROR_REASON
    // eslint-disable-next-line no-console
    console.error(
      timedOut
        ? "[RAG] keyword case law search budget exceeded"
        : "[RAG] keyword case law search failed",
      {
        error,
        reason: skipReason,
        jurisdiction: args.jurisdiction,
        message: error.message,
        elapsedMs: Date.now() - started,
      },
    )
    return {
      rows: [],
      elapsedMs: Date.now() - started,
      timedOut,
      skipReason,
    }
  }
}

async function searchCaseLawByKeywordInner(args: {
  query: string
  jurisdiction: string
  legalArea: string | null
  matchCount: number
  signal?: AbortSignal
}): Promise<CaseLawChunk[]> {
  const query = args.query.trim()
  if (query.length < 2) return []

  const patterns = buildKeywordIlikePatterns(query)
  const allPatterns = [...patterns.exactPatterns, ...patterns.stemPatterns]
  if (allPatterns.length === 0) {
    return []
  }

  const legalArea = normalizeLegalAreaFilter(args.legalArea)
  // RPC targets the indexed expression (question + position + headnote +
  // left(reasoning, 8000) — see migration 20260710170000). PostgREST
  // .or(ilike) across columns cannot use that expression GIN.
  // No labor-area heuristic here: case_law never had one (unlike statutes'
  // law_category pre-filter); partial indexes make an extra filter unnecessary
  // for latency, and legalArea is only applied when the caller passes it.
  let rpcCall = supabaseAdmin.rpc("search_case_law_keyword", {
    p_jurisdiction: args.jurisdiction,
    p_patterns: allPatterns,
    p_limit: Math.max(args.matchCount * 3, 15),
    p_legal_area: legalArea,
  })
  if (args.signal) rpcCall = rpcCall.abortSignal(args.signal)
  const { data, error } = await rpcCall
  if (error) {
    throw new Error(error.message)
  }

  const scored = (data ?? [])
    .map((raw) => {
      const r = raw as Record<string, unknown>
      // Score against the same fields the SQL expression searched
      // (bounded reasoning prefix — keep in sync with RPC/index).
      const reasoningPrefix = String(r.reasoning ?? "").slice(0, 8000)
      const combined = [
        r.legal_question,
        r.court_position,
        r.headnote,
        reasoningPrefix,
      ]
        .map((v) => String(v ?? ""))
        .join("\n")
      const match = scoreKeywordTextMatch(combined, patterns)
      if (!match) return null
      const chunk = normalizeCaseLawChunks([raw])[0]
      const scoredChunk = {
        ...chunk,
        similarity: match.score,
        matchChannel: match.matchChannel,
      }
      const bonus =
        match.matchChannel === "keyword_exact"
          ? KEYWORD_EXACT_COSINE_BONUS
          : match.matchChannel === "keyword_stem"
            ? KEYWORD_STEM_COSINE_BONUS
            : keywordPartialCosineBonus(match.score)
      caseLawKeywordMergeMeta.set(scoredChunk, { bonus })
      return scoredChunk
    })
    .filter((c): c is CaseLawChunk => c != null)
    .sort((a, b) => b.similarity - a.similarity)

  // Yield cut is after cosine + bonus, in the caller. Slicing here
  // would keep the flat band's ties and drop a higher cosine.
  return scored
}

const caseLawKeywordMergeMeta = new WeakMap<CaseLawChunk, { bonus: number }>()

/**
 * Same shape as mergeHybridLegalChunks. Exact +0.30, stem +0.25, partial
 * the coverage term, cap 0.99, added to the cosine before truncation.
 * A row already in the vector set uses that similarity as its cosine.
 * A keyword-only row uses the id lookup. No embedding keeps the band.
 */
function mergeHybridCaseChunks(
  vectorCases: CaseLawChunk[],
  keywordCases: CaseLawChunk[],
  cosineByKeywordId: Map<string, number>,
): { cases: CaseLawChunk[]; keywordRowsWithoutCosine: number } {
  const byId = new Map<string, CaseLawChunk>()
  let keywordRowsWithoutCosine = 0

  for (const item of vectorCases) {
    byId.set(item.id, { ...item, matchChannel: "vector" })
  }

  for (const item of keywordCases) {
    const existing = byId.get(item.id)
    const bonus = caseLawKeywordMergeMeta.get(item)?.bonus ?? 0
    const cosine = existing
      ? existing.similarity
      : cosineByKeywordId.get(item.id)
    if (cosine == null || !Number.isFinite(cosine)) {
      keywordRowsWithoutCosine += 1
      if (!existing) byId.set(item.id, { ...item })
      continue
    }
    const similarity = cosinePlusKeywordBonus(cosine, bonus, 0)
    if (!existing) {
      byId.set(item.id, { ...item, similarity })
      continue
    }
    byId.set(item.id, {
      ...existing,
      similarity,
      matchChannel: "both",
    })
  }

  return {
    cases: Array.from(byId.values()).sort((a, b) => b.similarity - a.similarity),
    keywordRowsWithoutCosine,
  }
}

async function runMatchCaseLawRpc(args: {
  embedding: number[]
  jurisdiction: string
  legalArea: string | null
  courtLevel: string | null
  matchCount: number
  similarityThreshold: number
  timeoutMs?: number
  signal?: AbortSignal
}): Promise<CaseLawChunk[]> {
  const rpcArgs: Record<string, unknown> = {
    query_embedding: args.embedding,
    filter_jurisdiction: args.jurisdiction,
    match_count: args.matchCount,
    similarity_threshold: args.similarityThreshold,
  }
  const legalArea = normalizeLegalAreaFilter(args.legalArea)
  if (legalArea) {
    rpcArgs.filter_legal_area = legalArea
  }
  if (args.courtLevel != null && args.courtLevel !== "") {
    rpcArgs.filter_court_level = args.courtLevel
  }

  const timeoutMs =
    args.timeoutMs ?? getCaseLawRpcTimeoutMs(legalArea, args.jurisdiction)
  const controller = new AbortController()
  linkParentAbort(args.signal, controller)
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    if (controller.signal.aborted) {
      throw new Error(`RAG case law RPC timeout after ${timeoutMs}ms`)
    }
    const { data, error } = await supabaseAdmin
      .rpc("match_case_law", rpcArgs)
      .abortSignal(controller.signal)
    if (error) throw new Error(error.message)
    return normalizeCaseLawChunks(data ?? [])
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error(`RAG case law RPC timeout after ${timeoutMs}ms`)
    }
    throw err instanceof Error ? err : new Error(String(err))
  } finally {
    clearTimeout(timer)
  }
}

function asStringArray(v: unknown): string[] | null {
  if (v == null) return null
  if (Array.isArray(v)) return v.map((x) => String(x))
  return null
}

function normalizeCaseLawChunks(rows: unknown[]): CaseLawChunk[] {
  return rows.map((raw) => {
    const r = raw as Record<string, unknown>
    return {
      id: String(r.id ?? ""),
      jurisdiction: String(r.jurisdiction ?? ""),
      court: String(r.court ?? ""),
      court_level: String(r.court_level ?? ""),
      case_number: String(r.case_number ?? ""),
      decision_date:
        r.decision_date == null || r.decision_date === ""
          ? null
          : String(r.decision_date),
      legal_area: String(r.legal_area ?? ""),
      legal_question: String(r.legal_question ?? ""),
      court_position: String(r.court_position ?? ""),
      reasoning: String(r.reasoning ?? ""),
      headnote:
        r.headnote == null || r.headnote === ""
          ? null
          : String(r.headnote),
      outcome:
        r.outcome == null || r.outcome === ""
          ? null
          : String(r.outcome),
      keywords: asStringArray(r.keywords),
      related_articles: asStringArray(r.related_articles),
      source_url:
        r.source_url == null || r.source_url === ""
          ? null
          : String(r.source_url),
      similarity:
        typeof r.similarity === "number"
          ? r.similarity
          : Number(r.similarity ?? 0),
    }
  })
}

function deduplicateCaseChunks(chunks: CaseLawChunk[]): CaseLawChunk[] {
  const map = new Map<string, CaseLawChunk>()
  for (const chunk of chunks) {
    const key = `${chunk.jurisdiction}|${chunk.court}|${chunk.case_number}`
    const existing = map.get(key)
    if (!existing || chunk.similarity > existing.similarity) {
      map.set(key, chunk)
    }
  }
  return Array.from(map.values()).sort((a, b) => b.similarity - a.similarity)
}

async function matchCaseLawWithEmbedding(args: {
  embedding: number[]
  query?: string
  jurisdiction: string
  legalArea?: string | null
  legalAreaMode?: RagFilterMode
  courtLevel?: string | null
  matchCount?: number
  similarityThreshold?: number
  retryIfEmpty?: boolean
  rpcTimeoutMs?: number
  signal?: AbortSignal
  /** Why `embedding` is empty, when the call for it failed. */
  embedError?: string | null
  /** When set, embedMs is attributed to a shared upstream embedding call. */
  embedMs?: number
  /** false: vector search only. See lib/caseLawKeywordArm.ts. */
  keywordArm?: boolean
}): Promise<{
  cases: CaseLawChunk[]
  usedThreshold: number
  retried: boolean
  areaInference: AreaInferenceLog
  timing: RagStageTiming
}> {
  const totalStarted = Date.now()
  const thresholds = getJurisdictionRpcThresholds(args.jurisdiction)

  const initialThreshold =
    args.similarityThreshold ?? thresholds.defaultThreshold
  const shouldRetry =
    args.retryIfEmpty !== false && initialThreshold > thresholds.lowRetry

  let usedThreshold = initialThreshold
  let retried = false

  const normalizedLegalArea = normalizeLegalAreaFilter(args.legalArea ?? null)
  const { rpcFilter, areaHint, userFilterActive } = resolveRagFilterMode(
    args.legalAreaMode,
    normalizedLegalArea,
  )
  const rpcTimeoutMs =
    args.rpcTimeoutMs ??
    getCaseLawRpcTimeoutMs(rpcFilter, args.jurisdiction)
  const matchCount = args.matchCount ?? 6

  const keywordPromise =
    args.keywordArm !== false && args.query && args.query.trim().length >= 2
      ? searchCaseLawByKeyword({
          query: args.query,
          jurisdiction: args.jurisdiction,
          legalArea: rpcFilter,
          matchCount,
          signal: args.signal,
        })
      : Promise.resolve({
          rows: [] as CaseLawChunk[],
          elapsedMs: 0,
          timedOut: false,
        })

  const vectorStarted = Date.now()
  let data: CaseLawChunk[] = []
  let vectorError: string | null = null
  if (args.embedding.length > 0 && !args.signal?.aborted) {
    try {
      data = await runMatchCaseLawRpc({
        embedding: args.embedding,
        jurisdiction: args.jurisdiction,
        legalArea: rpcFilter,
        courtLevel: args.courtLevel ?? null,
        matchCount: args.matchCount ?? 6,
        similarityThreshold: initialThreshold,
        timeoutMs: rpcTimeoutMs,
        signal: args.signal,
      })
    } catch (err) {
      vectorError = err instanceof Error ? err.message : String(err)
    }
  } else if (args.signal?.aborted) {
    vectorError = "RAG case law RPC aborted"
  } else {
    vectorError = args.embedError ?? "embedding failed"
  }

  if (data.length === 0 && shouldRetry && !vectorError && !args.signal?.aborted) {
    // eslint-disable-next-line no-console
    console.log(
      `[RAG case law] no results at threshold ${initialThreshold}, retrying with ${thresholds.lowRetry}`,
    )
    retried = true
    usedThreshold = thresholds.lowRetry
    try {
      data = await runMatchCaseLawRpc({
        embedding: args.embedding,
        jurisdiction: args.jurisdiction,
        legalArea: rpcFilter,
        courtLevel: args.courtLevel ?? null,
        matchCount: args.matchCount ?? 6,
        similarityThreshold: thresholds.lowRetry,
        timeoutMs: rpcTimeoutMs,
        signal: args.signal,
      })
    } catch (err) {
      vectorError = err instanceof Error ? err.message : String(err)
    }
  }
  const vectorRpcMs = Date.now() - vectorStarted

  const keywordResult = await keywordPromise
  const mergeStarted = Date.now()
  const vectorIds = new Set(data.map((item) => item.id))
  const keywordOnlyIds = keywordResult.rows
    .filter((item) => !vectorIds.has(item.id))
    .map((item) => item.id)
  const cosineByKeywordId = await loadKeywordOnlyCosines(
    keywordOnlyIds,
    [args.embedding],
    "case_law",
  )
  const { cases: merged, keywordRowsWithoutCosine } = mergeHybridCaseChunks(
    data,
    keywordResult.rows,
    cosineByKeywordId,
  )
  const { items: reranked, log: areaInference } = applyAreaAwareReranking(
    merged,
    (c) => c.legal_area,
    args.query?.trim() ?? "",
    userFilterActive,
    areaHint,
  )
  const mergeRerankMs = Date.now() - mergeStarted

  const timing: RagStageTiming = {
    embedMs: args.embedMs ?? 0,
    vectorRpcMs,
    keywordMs: keywordResult.elapsedMs,
    keywordTimedOut: keywordResult.timedOut,
    keywordSkipReason: keywordResult.skipReason,
    keywordRowsWithoutCosine,
    mergeRerankMs,
    totalMs: Date.now() - totalStarted + (args.embedMs ?? 0),
    vectorRetried: retried,
    vectorFailed: vectorError != null,
    vectorError,
  }

  return { cases: reranked, usedThreshold, retried, areaInference, timing }
}

async function matchCaseLaw(args: {
  query: string
  jurisdiction: string
  legalArea?: string | null
  legalAreaMode?: RagFilterMode
  courtLevel?: string | null
  matchCount?: number
  similarityThreshold?: number
  retryIfEmpty?: boolean
  rpcTimeoutMs?: number
}): Promise<{
  cases: CaseLawChunk[]
  usedThreshold: number
  retried: boolean
  areaInference: AreaInferenceLog
  timing: RagStageTiming
}> {
  const embedStarted = Date.now()
  const embedding = await embedQueryText(args.query)
  const embedMs = Date.now() - embedStarted
  return matchCaseLawWithEmbedding({
    embedding,
    query: args.query,
    jurisdiction: args.jurisdiction,
    legalArea: args.legalArea,
    legalAreaMode: args.legalAreaMode,
    courtLevel: args.courtLevel,
    matchCount: args.matchCount,
    similarityThreshold: args.similarityThreshold,
    retryIfEmpty: args.retryIfEmpty,
    rpcTimeoutMs: args.rpcTimeoutMs,
    embedMs,
  })
}

function buildCaseLawContextResult(
  rawCases: CaseLawChunk[],
  jurisdiction: string,
): CaseLawContextResult {
  const cases = deduplicateCaseChunks(rawCases)
  const topSimilarity = cases[0]?.similarity ?? 0
  const { lowRetry } = getJurisdictionRpcThresholds(jurisdiction)

  let confidence: CaseLawContextResult["confidence"]
  if (cases.length === 0 || topSimilarity < lowRetry) {
    confidence = "none"
  } else if (topSimilarity >= SIMILARITY_THRESHOLDS.HIGH) {
    confidence = "high"
  } else if (topSimilarity >= SIMILARITY_THRESHOLDS.MEDIUM) {
    confidence = "medium"
  } else {
    confidence = "low"
  }

  return { cases, confidence, topSimilarity }
}

function caseLawDedupeKey(
  c: Pick<CaseLawChunk, "jurisdiction" | "court" | "case_number">,
): string {
  return `${c.jurisdiction}|${c.court}|${c.case_number}`
}

function isProceduralCaseLawRow(c: CaseLawChunk): boolean {
  if (c.legal_area.trim().toLowerCase() === "procedural") return true
  return (
    c.jurisdiction.trim().toLowerCase() === "croatia" &&
    /^Gr[\s\d-]/i.test(c.case_number.trim())
  )
}

function venueSlotCounts(k: number): { procedural: number; primary: number } {
  const procedural = Math.min(
    CASE_LAW_VENUE_PROCEDURAL_SLOTS,
    Math.floor(k / 2),
  )
  return { procedural, primary: Math.max(0, k - procedural) }
}

function mergeVenueFixedSlots(
  primary: CaseLawChunk[],
  procedural: CaseLawChunk[],
  k: number,
): CaseLawChunk[] {
  const { procedural: procSlots, primary: primSlots } = venueSlotCounts(k)
  const taggedPrimary = primary.map((c) => ({
    ...c,
    retrievalChannel: "primary" as const,
  }))
  const taggedProcedural = procedural.map((c) => ({
    ...c,
    retrievalChannel: "procedural" as const,
  }))

  const seen = new Set<string>()
  const take = (items: CaseLawChunk[], n: number): CaseLawChunk[] => {
    const out: CaseLawChunk[] = []
    for (const item of items) {
      if (out.length >= n) break
      const key = caseLawDedupeKey(item)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(item)
    }
    return out
  }

  const procTaken = take(taggedProcedural, procSlots)
  const primTaken = take(taggedPrimary, primSlots)
  const remainder = k - procTaken.length - primTaken.length
  const fill =
    remainder > 0 ? take([...taggedPrimary, ...taggedProcedural], remainder) : []

  return [...primTaken, ...procTaken, ...fill].sort(
    (a, b) => b.similarity - a.similarity,
  )
}

type CaseLawRetrievalArgs = {
  query: string
  jurisdiction: string
  embedding: number[]
  legalArea?: string | null
  legalAreaMode?: RagFilterMode
  courtLevel?: string | null
  k: number
  similarityThreshold?: number
  rpcTimeoutMs?: number
  embedMs: number
  embedError?: string | null
  signal?: AbortSignal
  keywordArm?: boolean
}

async function retrieveCaseLawForJurisdiction(
  args: CaseLawRetrievalArgs,
): Promise<CaseLawContextResult & { timing?: RagStageTiming }> {
  const totalStarted = Date.now()
  const k = args.k
  const normalizedLegalArea = normalizeLegalAreaFilter(args.legalArea ?? null)
  const { rpcFilter, userFilterActive } = resolveRagFilterMode(
    args.legalAreaMode,
    normalizedLegalArea,
  )
  const explicitProceduralFilter =
    userFilterActive && rpcFilter === "procedural"
  const venueQuery = isVenueJurisdictionQuery(args.query)
  const dropProceduralFromPrimary = !explicitProceduralFilter
  const runVenueChannel = venueQuery && !userFilterActive

  const { procedural: procSlots } = venueSlotCounts(k)
  const primaryMatchCount = dropProceduralFromPrimary
    ? Math.max(k * 2, k + 4)
    : k
  const venueMatchCount = Math.max(procSlots * 2, 8)

  const primaryTimeout =
    args.rpcTimeoutMs ??
    getCaseLawRpcTimeoutMs(rpcFilter, args.jurisdiction)

  const primaryPromise = matchCaseLawWithEmbedding({
    embedding: args.embedding,
    query: args.query,
    jurisdiction: args.jurisdiction,
    legalArea: normalizedLegalArea,
    legalAreaMode: args.legalAreaMode,
    courtLevel: args.courtLevel ?? null,
    matchCount: primaryMatchCount,
    similarityThreshold: args.similarityThreshold,
    retryIfEmpty: true,
    rpcTimeoutMs: primaryTimeout,
    embedMs: 0,
    embedError: args.embedError,
    signal: args.signal,
    keywordArm: args.keywordArm,
  })

  const venuePromise = runVenueChannel
    ? (async () => {
        const withUserQuery = await matchCaseLawWithEmbedding({
          embedding: args.embedding,
          query: args.query,
          jurisdiction: args.jurisdiction,
          legalArea: "procedural",
          legalAreaMode: "filter",
          courtLevel: args.courtLevel ?? null,
          matchCount: Math.max(venueMatchCount, 24),
          similarityThreshold: args.similarityThreshold,
          retryIfEmpty: true,
          rpcTimeoutMs: getCaseLawRpcTimeoutMs(
            "procedural",
            args.jurisdiction,
          ),
          embedMs: 0,
          embedError: args.embedError,
          signal: args.signal,
          keywordArm: args.keywordArm,
        })
        // Without the first embedding a second one fails too, and its throw would
        // drop the keyword rows of both channels.
        if (
          withUserQuery.cases.length >= procSlots ||
          args.signal?.aborted ||
          args.embedError
        ) {
          return withUserQuery
        }
        const venueEmbedding = await embedQueryText(
          CASE_LAW_VENUE_CHANNEL_EMBED_QUERY,
          args.signal,
        )
        return matchCaseLawWithEmbedding({
          embedding: venueEmbedding,
          query: CASE_LAW_VENUE_CHANNEL_KEYWORD_QUERY,
          jurisdiction: args.jurisdiction,
          legalArea: "procedural",
          legalAreaMode: "filter",
          courtLevel: args.courtLevel ?? null,
          matchCount: venueMatchCount,
          similarityThreshold: args.similarityThreshold,
          retryIfEmpty: true,
          rpcTimeoutMs: getCaseLawRpcTimeoutMs(
            "procedural",
            args.jurisdiction,
          ),
          embedMs: 0,
          signal: args.signal,
          keywordArm: args.keywordArm,
        })
      })()
    : null

  const [primary, venue] = await Promise.all([
    primaryPromise,
    venuePromise ?? Promise.resolve(null),
  ])

  let primaryCases = primary.cases
  if (dropProceduralFromPrimary) {
    primaryCases = primaryCases.filter((c) => !isProceduralCaseLawRow(c))
  }

  const mergedCases = venue
    ? mergeVenueFixedSlots(primaryCases, venue.cases, k)
    : primaryCases.slice(0, k)

  if (runVenueChannel) {
    const proceduralSlots = mergedCases.filter(
      (c) => c.retrievalChannel === "procedural",
    ).length
    const primarySlots = mergedCases.filter(
      (c) => c.retrievalChannel === "primary",
    ).length
    // eslint-disable-next-line no-console
    console.log("[RAG case law] venue 4+4 merge", {
      jurisdiction: args.jurisdiction,
      k,
      primarySlots,
      proceduralSlots,
    })
  }

  const result = buildCaseLawContextResult(mergedCases, args.jurisdiction)
  const timing: RagStageTiming = {
    embedMs: args.embedMs,
    vectorRpcMs: Math.max(
      primary.timing.vectorRpcMs,
      venue?.timing.vectorRpcMs ?? 0,
    ),
    keywordMs:
      primary.timing.keywordMs + (venue?.timing.keywordMs ?? 0),
    keywordTimedOut:
      primary.timing.keywordTimedOut ||
      (venue?.timing.keywordTimedOut ?? false),
    keywordSkipReason: primary.timing.keywordTimedOut
      ? primary.timing.keywordSkipReason ?? null
      : venue?.timing.keywordTimedOut
        ? venue.timing.keywordSkipReason ?? null
        : primary.timing.keywordSkipReason ??
          venue?.timing.keywordSkipReason ??
          null,
    keywordRowsWithoutCosine:
      (primary.timing.keywordRowsWithoutCosine ?? 0) +
      (venue?.timing.keywordRowsWithoutCosine ?? 0),
    mergeRerankMs:
      primary.timing.mergeRerankMs + (venue?.timing.mergeRerankMs ?? 0),
    totalMs: Date.now() - totalStarted + args.embedMs,
    vectorRetried:
      primary.timing.vectorRetried || (venue?.timing.vectorRetried ?? false),
    vectorFailed:
      primary.timing.vectorFailed === true ||
      venue?.timing.vectorFailed === true,
    vectorError: primary.timing.vectorError ?? venue?.timing.vectorError ?? null,
  }

  return { ...result, areaInference: primary.areaInference, timing }
}

export async function retrieveCaseLawContextsBatch(
  query: string,
  jurisdictions: string[],
  options?: {
    legalArea?: string | null
    courtLevel?: string | null
    k?: number
  },
): Promise<CaseLawContextResult[]> {
  if (jurisdictions.length === 0) return []

  const embedStarted = Date.now()
  const embedding = await embedQueryText(query)
  const embedMs = Date.now() - embedStarted
  const k = options?.k ?? 6

  return Promise.all(
    jurisdictions.map(async (jurisdiction) => {
      try {
        const thresholds = getJurisdictionRpcThresholds(jurisdiction)
        const similarityThreshold = LOWER_THRESHOLD_JURISDICTIONS.has(jurisdiction)
          ? thresholds.defaultThreshold
          : undefined

        const result = await retrieveCaseLawForJurisdiction({
          query,
          jurisdiction,
          embedding,
          legalArea: normalizeLegalAreaFilter(options?.legalArea ?? null),
          courtLevel:
            options?.courtLevel != null && options.courtLevel !== ""
              ? options.courtLevel
              : null,
          k,
          similarityThreshold,
          embedMs,
        })
        // eslint-disable-next-line no-console
        console.error("[RAG case law] batch jurisdiction ok", {
          jurisdiction,
          cases: result.cases.length,
          confidence: result.confidence,
        })
        return result
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        const stack = err instanceof Error ? err.stack : undefined
        // eslint-disable-next-line no-console
        console.error("[RAG case law] jurisdiction search failed", {
          jurisdiction,
          message,
          stack,
        })
        return {
          cases: [] as CaseLawChunk[],
          confidence: "none" as const,
          topSimilarity: 0,
        }
      }
    }),
  )
}

function unionByMaxSimilarity(groups: LegalChunk[][]): LegalChunk[] {
  const byId = new Map<string, LegalChunk>()
  for (const group of groups) {
    for (const chunk of group) {
      const prev = byId.get(chunk.id)
      if (!prev || chunk.similarity > prev.similarity) byId.set(chunk.id, chunk)
    }
  }
  return [...byId.values()]
}

type StatuteVectorPass = {
  data: LegalChunk[]
  embedMs: number
  vectorRpcMs: number
  retried: boolean
  usedThreshold: number
  queryEmbeddings: number[][]
  vectorError: string | null
}

async function runSingleScriptVector(args: {
  query: string
  jurisdiction: string
  category: string | null
  matchCount: number
  initialThreshold: number
  lowRetry: number
  shouldRetry: boolean
  timeoutMs: number
  includeStateCourt: boolean
  reuseEmbedding: number[] | null
  embedMsAlready: number
  vectorMsAlready: number
  ranges?: ArticleRange[] | null
  signal?: AbortSignal
}): Promise<StatuteVectorPass> {
  const embedStarted = Date.now()
  let embedding = args.reuseEmbedding
  try {
    if (!embedding) embedding = await embedQueryText(args.query, args.signal)
  } catch (err) {
    return {
      data: [],
      embedMs: args.embedMsAlready + (Date.now() - embedStarted),
      vectorRpcMs: args.vectorMsAlready,
      retried: false,
      usedThreshold: args.initialThreshold,
      queryEmbeddings: [],
      vectorError: err instanceof Error ? err.message : String(err),
    }
  }
  if (!embedding) {
    return {
      data: [],
      embedMs: args.embedMsAlready + (Date.now() - embedStarted),
      vectorRpcMs: args.vectorMsAlready,
      retried: false,
      usedThreshold: args.initialThreshold,
      queryEmbeddings: [],
      vectorError: "missing embedding",
    }
  }
  const embedMs =
    args.embedMsAlready + (args.reuseEmbedding ? 0 : Date.now() - embedStarted)
  const vectorStarted = Date.now()
  const rpcBase = {
    embedding,
    jurisdiction: args.jurisdiction,
    category: args.category,
    matchCount: args.matchCount,
    timeoutMs: args.timeoutMs,
    includeStateCourt: args.includeStateCourt,
    ranges: args.ranges ?? null,
    signal: args.signal,
  }
  let data: LegalChunk[] = []
  let vectorError: string | null = null
  try {
    data = await runMatchLegalArticlesRpc({
      ...rpcBase,
      similarityThreshold: args.initialThreshold,
    })
  } catch (err) {
    vectorError = err instanceof Error ? err.message : String(err)
  }
  let retried = false
  let usedThreshold = args.initialThreshold
  if (
    data.length === 0 &&
    args.shouldRetry &&
    !vectorError &&
    !args.signal?.aborted
  ) {
    // eslint-disable-next-line no-console
    console.log(
      `[RAG] no results at threshold ${args.initialThreshold}, retrying with ${args.lowRetry}`,
    )
    retried = true
    usedThreshold = args.lowRetry
    try {
      data = await runMatchLegalArticlesRpc({
        ...rpcBase,
        similarityThreshold: args.lowRetry,
      })
    } catch (err) {
      vectorError = err instanceof Error ? err.message : String(err)
    }
  }
  return {
    data: vectorError ? [] : data,
    embedMs,
    vectorRpcMs: args.vectorMsAlready + (Date.now() - vectorStarted),
    retried,
    usedThreshold,
    queryEmbeddings: [embedding],
    vectorError,
  }
}

async function rpcRows(
  embedding: number[],
  args: {
    jurisdiction: string
    category: string | null
    matchCount: number
    similarityThreshold: number
    timeoutMs: number
    includeStateCourt: boolean
    ranges?: ArticleRange[] | null
    signal?: AbortSignal
  },
): Promise<{ rows: LegalChunk[] | null; error: string | null }> {
  try {
    const rows = await runMatchLegalArticlesRpc({
      embedding,
      jurisdiction: args.jurisdiction,
      category: args.category,
      matchCount: args.matchCount,
      similarityThreshold: args.similarityThreshold,
      timeoutMs: args.timeoutMs,
      includeStateCourt: args.includeStateCourt,
      ranges: args.ranges ?? null,
      signal: args.signal,
    })
    return { rows, error: null }
  } catch (err) {
    return {
      rows: null,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/** Both scripts, higher cosine per row. A failed embed or RPC uses one script. */
async function runMaxCosineVector(args: {
  query: string
  jurisdiction: string
  category: string | null
  matchCount: number
  initialThreshold: number
  lowRetry: number
  shouldRetry: boolean
  timeoutMs: number
  includeStateCourt: boolean
  ranges?: ArticleRange[] | null
  signal?: AbortSignal
}): Promise<StatuteVectorPass> {
  const normalized = args.query.trim().replace(/\s+/g, " ")
  const variants = [...new Set(getScriptVariants(normalized))]
  if (variants.length < 2) {
    return runSingleScriptVector({
      ...args,
      query: normalized,
      reuseEmbedding: null,
      embedMsAlready: 0,
      vectorMsAlready: 0,
    })
  }

  const embedStarted = Date.now()
  const embedded = await Promise.all(
    variants.map(async (text) => {
      try {
        return {
          text,
          embedding: await embedQueryText(text, args.signal),
          error: null as string | null,
        }
      } catch (err) {
        return {
          text,
          embedding: null as number[] | null,
          error: err instanceof Error ? err.message : String(err),
        }
      }
    }),
  )
  const embedMs = Date.now() - embedStarted
  const failedEmbed = embedded.find((item) => item.error)
  const original = embedded.find((item) => item.text === normalized)
  if (failedEmbed) {
    if (isTerminalVectorError(failedEmbed.error ?? "", args.signal)) {
      return {
        data: [],
        embedMs,
        vectorRpcMs: 0,
        retried: false,
        usedThreshold: args.initialThreshold,
        queryEmbeddings: original?.embedding ? [original.embedding] : [],
        vectorError: failedEmbed.error,
      }
    }
    // eslint-disable-next-line no-console
    console.error("[RAG] dual-script vector fallback", {
      jurisdiction: args.jurisdiction,
      stage: "embed",
      script: failedEmbed.text === normalized ? "query" : "twin",
      message: failedEmbed.error,
    })
    return runSingleScriptVector({
      ...args,
      query: normalized,
      reuseEmbedding: original?.embedding ?? null,
      embedMsAlready: embedMs,
      vectorMsAlready: 0,
    })
  }

  const embeddings = embedded.map((item) => item.embedding as number[])
  const rpcBase = {
    jurisdiction: args.jurisdiction,
    category: args.category,
    matchCount: args.matchCount,
    timeoutMs: args.timeoutMs,
    includeStateCourt: args.includeStateCourt,
    ranges: args.ranges ?? null,
    signal: args.signal,
  }
  const vectorStarted = Date.now()
  const first = await Promise.all(
    embeddings.map((embedding) =>
      rpcRows(embedding, {
        ...rpcBase,
        similarityThreshold: args.initialThreshold,
      }),
    ),
  )
  const firstError = first.find((item) => item.error)
  if (firstError) {
    if (isTerminalVectorError(firstError.error ?? "", args.signal)) {
      return {
        data: [],
        embedMs,
        vectorRpcMs: Date.now() - vectorStarted,
        retried: false,
        usedThreshold: args.initialThreshold,
        queryEmbeddings: embeddings,
        vectorError: firstError.error,
      }
    }
    // eslint-disable-next-line no-console
    console.error("[RAG] dual-script vector fallback", {
      jurisdiction: args.jurisdiction,
      stage: "rpc",
      message: firstError.error,
    })
    return runSingleScriptVector({
      ...args,
      query: normalized,
      reuseEmbedding: original?.embedding ?? null,
      embedMsAlready: embedMs,
      vectorMsAlready: Date.now() - vectorStarted,
    })
  }

  let data = unionByMaxSimilarity(first.map((item) => item.rows ?? []))
  let retried = false
  let usedThreshold = args.initialThreshold
  if (data.length === 0 && args.shouldRetry && !args.signal?.aborted) {
    // eslint-disable-next-line no-console
    console.log(
      `[RAG] no results at threshold ${args.initialThreshold}, retrying with ${args.lowRetry}`,
    )
    retried = true
    usedThreshold = args.lowRetry
    const second = await Promise.all(
      embeddings.map((embedding) =>
        rpcRows(embedding, { ...rpcBase, similarityThreshold: args.lowRetry }),
      ),
    )
    const secondError = second.find((item) => item.error)
    if (secondError) {
      if (isTerminalVectorError(secondError.error ?? "", args.signal)) {
        return {
          data: [],
          embedMs,
          vectorRpcMs: Date.now() - vectorStarted,
          retried: true,
          usedThreshold,
          queryEmbeddings: embeddings,
          vectorError: secondError.error,
        }
      }
      // eslint-disable-next-line no-console
      console.error("[RAG] dual-script vector fallback", {
        jurisdiction: args.jurisdiction,
        stage: "rpc-retry",
        message: secondError.error,
      })
      return runSingleScriptVector({
        ...args,
        query: normalized,
        reuseEmbedding: original?.embedding ?? null,
        embedMsAlready: embedMs,
        vectorMsAlready: Date.now() - vectorStarted,
      })
    }
    data = unionByMaxSimilarity(second.map((item) => item.rows ?? []))
  }

  return {
    data,
    embedMs,
    vectorRpcMs: Date.now() - vectorStarted,
    retried,
    usedThreshold,
    queryEmbeddings: embeddings,
    vectorError: null,
  }
}


export async function matchLegalArticles(args: {
  query: string
  jurisdiction: string
  category?: string | null
  categoryMode?: RagFilterMode
  matchCount?: number
  similarityThreshold?: number
  retryIfEmpty?: boolean
  rpcTimeoutMs?: number
  /** Hint mode skips the keyword channel unless the caller opts in. */
  runKeywordChannel?: boolean
  /**
   * Research search only. Default false: a caller that omits this does not
   * get the penalty. retrieveLegalContext passes false.
   */
  applyActTypePenalty?: boolean
  /**
   * Research search only. Replaces the 6× keyword pool. Clamped at 100,
   * the function ceiling. Omit it and the generator's formula stays.
   */
  keywordRpcLimit?: number
  /**
   * Contract anchor (lib/contractAnchor.ts): only rows of these acts and article ranges can be
   * returned. The vector channel searches them exactly; the keyword channel does not run.
   */
  restrictTo?: ArticleRange[] | null
  signal?: AbortSignal
}): Promise<{
  chunks: LegalChunk[]
  usedThreshold: number
  retried: boolean
  areaInference: AreaInferenceLog
  timing: RagStageTiming
}> {
  const totalStarted = Date.now()
  const normalizedCategory = normalizeResearchCategory(args.category ?? null)
  const { rpcFilter, areaHint, userFilterActive } = resolveRagFilterMode(
    args.categoryMode,
    normalizedCategory,
  )
  const matchCount = args.matchCount ?? 6
  const restrictTo =
    args.restrictTo != null && args.restrictTo.length > 0 ? args.restrictTo : null
  const includeStateCourt = includeStateCourtArticles(
    args.jurisdiction,
    args.query,
  )

  const keywordPromise = searchLegalArticlesByKeyword({
    query: args.query,
    jurisdiction: args.jurisdiction,
    category: rpcFilter,
    matchCount,
    keywordRpcLimit: args.keywordRpcLimit,
    skipLaborHeuristic: args.categoryMode === "hint" && normalizedCategory != null,
    includeStateCourt,
    skipKeywordChannel:
      restrictTo != null ||
      (args.categoryMode === "hint" && args.runKeywordChannel !== true),
    signal: args.signal,
  })

  const thresholds = getJurisdictionRpcThresholds(args.jurisdiction)
  const initialThreshold =
    args.similarityThreshold ?? thresholds.defaultThreshold
  const shouldRetry =
    args.retryIfEmpty !== false && initialThreshold > thresholds.lowRetry
  const rpcTimeoutMs =
    args.rpcTimeoutMs ??
    getLegalRpcTimeoutMs(rpcFilter, args.jurisdiction)

  let vectorPass: StatuteVectorPass
  try {
    vectorPass = await runMaxCosineVector({
      query: args.query,
      jurisdiction: args.jurisdiction,
      category: rpcFilter,
      matchCount: vectorOverfetchCount(matchCount),
      initialThreshold,
      lowRetry: thresholds.lowRetry,
      shouldRetry,
      timeoutMs: rpcTimeoutMs,
      includeStateCourt,
      ranges: restrictTo,
      signal: args.signal,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    vectorPass = {
      data: [],
      embedMs: 0,
      vectorRpcMs: Date.now() - totalStarted,
      retried: false,
      usedThreshold: initialThreshold,
      queryEmbeddings: [],
      vectorError: message,
    }
  }
  if (vectorPass.vectorError) {
    // eslint-disable-next-line no-console
    console.error("[RAG] statute vector abandoned", {
      jurisdiction: args.jurisdiction,
      message: vectorPass.vectorError,
    })
  }
  const data = vectorPass.data
  const embedMs = vectorPass.embedMs
  const vectorRpcMs = vectorPass.vectorRpcMs
  const retried = vectorPass.retried
  const usedThreshold = vectorPass.usedThreshold

  const keywordResult = await keywordPromise
  const mergeStarted = Date.now()
  const vectorIds = new Set(data.map((chunk) => chunk.id))
  const keywordOnlyIds = keywordResult.rows
    .filter((chunk) => !vectorIds.has(chunk.id))
    .map((chunk) => chunk.id)
  const cosineByKeywordId = await loadKeywordOnlyCosines(
    keywordOnlyIds,
    vectorPass.queryEmbeddings,
  )
  const { chunks: merged, keywordRowsWithoutCosine } = mergeHybridLegalChunks(
    data,
    keywordResult.rows,
    cosineByKeywordId,
  )
  const { items: reranked, log: areaInference } = applyAreaAwareReranking(
    merged,
    (c) => c.law_category,
    args.query,
    userFilterActive,
    areaHint,
    compareLegalChunks,
  )
  const yielded = applyApparatusPenalty(
    reranked.slice(0, finalYieldLimit(matchCount)),
    args.jurisdiction,
  )
  const chunks =
    args.applyActTypePenalty === true ? applyActTypePenalty(yielded) : yielded
  const mergeRerankMs = Date.now() - mergeStarted

  const timing: RagStageTiming = {
    embedMs,
    vectorRpcMs,
    keywordMs: keywordResult.elapsedMs,
    keywordTimedOut: keywordResult.timedOut,
    keywordSkipReason: keywordResult.skipReason,
    keywordStage1Ms: keywordResult.stage1Ms,
    keywordStage2Ms: keywordResult.stage2Ms,
    keywordPhraseCircuitBreaker: keywordResult.stage1CircuitBreaker === true,
    keywordIdfMs: keywordResult.idfMs,
    keywordIdfWeights: keywordResult.idfWeights ?? "missing",
    keywordIdfFallback: keywordIdfLogFields(keywordResult.idfWeights ?? "missing")
      .idf_fallback,
    ...(keywordResult.partialGroupCount != null
      ? { keywordPartialGroupCount: keywordResult.partialGroupCount }
      : {}),
    keywordRowsWithoutCosine,
    mergeRerankMs,
    totalMs: Date.now() - totalStarted,
    vectorRetried: retried,
    vectorFailed: vectorPass.vectorError != null,
    vectorError: vectorPass.vectorError,
  }

  return { chunks, usedThreshold, retried, areaInference, timing }
}

function deduplicateChunks(chunks: LegalChunk[]): LegalChunk[] {
  const map = new Map<string, LegalChunk>()

  for (const chunk of chunks) {
    const key = `${chunk.law_name}-${chunk.article_num}`
    const existing = map.get(key)
    if (!existing || chunk.similarity > existing.similarity) {
      map.set(key, chunk)
    }
  }

  return Array.from(map.values()).sort(compareLegalChunks)
}

function truncateContextBlock(text: string): string {
  if (text.length > MAX_CONTEXT_CHARS) {
    return (
      text.slice(0, MAX_CONTEXT_CHARS) +
      "\n\n[Context truncated to fit token limits. \n    Additional provisions may exist in the database.]"
    )
  }
  return text
}

/** Statutory body for the prompt: local text when it is a real article, else `text`. */
export function legislationChunkText(
  chunk: Pick<LegalChunk, "text" | "text_local">,
): string {
  const local = (chunk.text_local ?? "").trim()
  const en = (chunk.text ?? "").trim()
  if (local && local !== en) return local
  return en
}

/** UI preview of a statute chunk. Same body as the prompt; flags native `text_local`. */
export function legislationChunkPreview(
  chunk: Pick<LegalChunk, "text" | "text_local">,
  maxLen = 200,
): { preview: string; fromLocal: boolean } {
  const local = (chunk.text_local ?? "").trim()
  const fromLocal = local.length > 0
  const body = legislationChunkText(chunk)
  if (body.length <= maxLen) return { preview: body, fromLocal }
  return { preview: body.slice(0, maxLen) + "...", fromLocal }
}

export function joinLegalChunksRaw(chunks: LegalChunk[]): string {
  const formattedChunks = chunks.map((chunk, index) => {
    const body = legislationChunkText(chunk)
    const law = normaliseLawName(chunk.law_name_local)
    if (chunk.is_excerpt === true) {
      return `RANK ${index + 1} — [LAW: ${law} | EXCERPT: no article number]\n${body}`
    }
    const paragraphSuffix = chunk.paragraph_num ? " §" + chunk.paragraph_num : ""
    return `RANK ${index + 1} — [LAW: ${law} | ARTICLE: ${chunk.article_num}${paragraphSuffix}]\n${body}`
  })
  return formattedChunks.join("\n\n---\n\n")
}

export function formatLegalChunksBody(chunks: LegalChunk[]): string {
  return truncateContextBlock(joinLegalChunksRaw(chunks))
}

export function formatContextBlock(chunks: LegalChunk[]): string {
  const jurisdiction = (chunks[0]?.jurisdiction ?? "").toUpperCase()
  const body = joinLegalChunksRaw(chunks)
  return truncateContextBlock(
    `LEGAL PROVISIONS (${jurisdiction}):\n\n${body}`,
  )
}

/**
 * A lettered article ("Članak 133.c", "čl. 133c", "Члан 180а") is a distinct
 * article: the letter is kept. One letter, glued to the number or after one
 * dot, and not followed by another letter or digit. "133. c" (dot, space) is
 * read as 133: it cannot be told from "čl. 133. i 134.".
 *
 * The article word is matched as a whole word in its inflected forms too
 * ("prema članu 376", "člena 352", "u skladu sa članom 376", "члану 26"): the
 * word must be followed by a space and a number, so "članova", "članci" or the
 * word alone never match. "čl. 387–393" also captures the range end (group 2).
 */
const ARTICLE_REFERENCE =
  /(?<![\p{L}\p{N}])(?:Članak|Članka|Članku|Člankom|Članu|Člana|Članom|Član|Členu|Člena|Člen|Čl\.|Члану|Члана|Чланом|Члан|Чл\.|Art\.|Article|Artikkel)\s+(\d+(?:\.?\p{L}(?![\p{L}\p{N}]))?)(?:\.?\s*[–—-]\s*(\d+)(?![\p{L}\p{N}]))?/giu

/**
 * Slovenian writes the number first: "352. člen", "v 352. členu", "7.a člen"
 * (articleCitationLabel prints this form, so it can arrive through a quoted
 * source). Not after a digit or dot, so "15.11.2022. člen" is no citation; not
 * before a number, so in a numbered list "1. Člen 3" only 3 is read (by
 * ARTICLE_REFERENCE).
 */
const ARTICLE_REFERENCE_NUMBER_FIRST =
  /(?<![\p{L}\p{N}.])(\d+(?:\.\p{L}(?!\p{L})|\p{L}?\.))\s*(?:člen|člena|členu)(?![\p{L}\p{N}])(?!\s+\d)/giu

/** Serbian Cyrillic → Latin for a single article letter, so "180в" and "180v" compare equal. */
const CYRILLIC_ARTICLE_LETTER: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", ђ: "đ", е: "e", ж: "ž", з: "z", и: "i",
  ј: "j", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t",
  ћ: "ć", у: "u", ф: "f", х: "h", ц: "c", ч: "č", ш: "š",
}

/**
 * Article numbers cited in an answer. A range "čl. 387–393" asserts every
 * article in it and reads 387 through 393 (both ends plain numbers, end above
 * start); expandRanges: false reads only its first number, for measurement.
 */
export function extractArticleReferences(
  text: string,
  options: { expandRanges?: boolean } = {},
): string[] {
  const expandRanges = options.expandRanges ?? true
  const matches: string[] = []
  for (const match of text.matchAll(ARTICLE_REFERENCE)) {
    const value = (match[1] ?? "").trim()
    if (!value) continue
    matches.push(value)
    const end = match[2]
    if (expandRanges && end && /^\d+$/.test(value) && Number(end) > Number(value)) {
      for (let n = Number(value) + 1; n <= Number(end); n++) matches.push(String(n))
    }
  }
  for (const match of text.matchAll(ARTICLE_REFERENCE_NUMBER_FIRST)) {
    const value = (match[1] ?? "").trim().replace(/\.$/, "")
    if (value) matches.push(value)
  }

  return Array.from(new Set(matches)).sort((a, b) => a.localeCompare(b))
}

function normalizeArticleNumber(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  const normalized = trimmed
    .replace(/^0+(\d)/, "$1")
    .replace(/^(\d+)\.(\p{L})$/u, "$1$2")
    .replace(/^(\d+)(\p{L})$/u, (_m, num: string, letter: string) => num + (CYRILLIC_ARTICLE_LETTER[letter] ?? letter))
  return normalized === "" ? trimmed : normalized
}

export function validateCitations(
  aiResponse: string,
  chunks: LegalChunk[],
  mode?: string,
): CitationValidation {
  if (mode === "drafting") {
    return {
      valid: true,
      citedArticles: [],
      invalidCitations: [],
      missingCitations: [],
    }
  }
  if (chunks.length === 0) {
    return {
      valid: true,
      citedArticles: [],
      invalidCitations: [],
      missingCitations: [],
    }
  }

  const citedArticles = extractArticleReferences(aiResponse)

  const validArticleNumbers = new Set<string>()
  const excerptChunks: LegalChunk[] = []
  for (const chunk of chunks) {
    if (chunk.is_excerpt === true) excerptChunks.push(chunk)
    else validArticleNumbers.add(normalizeArticleNumber(chunk.article_num))
  }

  const normalizedCited = citedArticles.map((c) => normalizeArticleNumber(c))

  const invalidCitations = citedArticles.filter(
    (_cited, idx) => !validArticleNumbers.has(normalizedCited[idx] ?? ""),
  )

  const aiLower = aiResponse.toLowerCase()
  const missingCitations = chunks
    .map((c) => c.article_num)
    .filter((articleNum) => !aiLower.includes(articleNum.toLowerCase()))

  const excerptsCitedByLawName =
    excerptChunks.length > 0 &&
    excerptChunks.every((chunk) => {
      const name = normaliseLawName(chunk.law_name_local.trim())
      return name.length >= 3 && aiLower.includes(name.toLowerCase())
    })
  const realChunks = chunks.length - excerptChunks.length
  const valid =
    invalidCitations.length === 0 &&
    (realChunks > 0
      ? citedArticles.length > 0
      : excerptsCitedByLawName && citedArticles.length === 0)

  return {
    valid,
    citedArticles,
    invalidCitations,
    missingCitations,
  }
}

export async function retrieveLegalContext(
  query: string,
  jurisdiction: string,
  options?: {
    category?: string
    categoryMode?: RagFilterMode
    k?: number
    similarityThreshold?: number
    /** Hint mode skips the keyword channel unless this is set. */
    runKeywordChannel?: boolean
    /**
     * Contract anchor: search only these acts and ranges. If that returns nothing, the search
     * runs again unrestricted on fallbackQuery (default: query), so it never returns less than
     * the unrestricted search would.
     */
    restrictTo?: ArticleRange[] | null
    fallbackQuery?: string
  },
): Promise<RagResult & { timing?: RagStageTiming; restrictedFellBack?: boolean }> {
  const thresholds = getJurisdictionRpcThresholds(jurisdiction)
  const similarityThreshold =
    options?.similarityThreshold ??
    (LOWER_THRESHOLD_JURISDICTIONS.has(jurisdiction)
      ? thresholds.defaultThreshold
      : undefined)

  const restrictTo =
    options?.restrictTo != null && options.restrictTo.length > 0
      ? options.restrictTo
      : null
  const matchArgs = {
    jurisdiction,
    category: normalizeResearchCategory(options?.category ?? null),
    categoryMode: options?.categoryMode,
    matchCount: options?.k ?? 6,
    similarityThreshold,
    retryIfEmpty: true,
    runKeywordChannel: options?.runKeywordChannel,
    applyActTypePenalty: false,
  }
  let matched = await matchLegalArticles({ ...matchArgs, query, restrictTo })
  let restrictedFellBack: boolean | undefined
  if (restrictTo) {
    restrictedFellBack = matched.chunks.length === 0
    if (restrictedFellBack) {
      matched = await matchLegalArticles({
        ...matchArgs,
        query: options?.fallbackQuery ?? query,
      })
    }
  }
  const { chunks: rawChunks, areaInference, timing } = matched

  const chunks = deduplicateChunks(rawChunks)

  const topSimilarity = chunks[0]?.similarity ?? 0
  const hasStrongMatch = topSimilarity >= SIMILARITY_THRESHOLDS.HIGH

  const confidence: RagResult["confidence"] =
    topSimilarity >= SIMILARITY_THRESHOLDS.HIGH
      ? "high"
      : topSimilarity >= SIMILARITY_THRESHOLDS.MEDIUM
      ? "medium"
      : "low"

  const contextBlock = formatContextBlock(chunks)

  return {
    chunks,
    contextBlock,
    hasStrongMatch,
    topSimilarity,
    confidence,
    areaInference,
    timing,
    ...(restrictedFellBack === undefined ? {} : { restrictedFellBack }),
  }
}

export async function retrieveCaseLawContext(
  query: string,
  jurisdiction: string,
  options?: {
    legalArea?: string
    legalAreaMode?: RagFilterMode
    courtLevel?: string
    k?: number
    similarityThreshold?: number
    rpcTimeoutMs?: number
    signal?: AbortSignal
    /** false: vector search only. Default is both. See lib/caseLawKeywordArm.ts. */
    keywordArm?: boolean
  },
): Promise<CaseLawContextResult & { timing?: RagStageTiming }> {
  const thresholds = getJurisdictionRpcThresholds(jurisdiction)
  const similarityThreshold =
    options?.similarityThreshold ??
    (LOWER_THRESHOLD_JURISDICTIONS.has(jurisdiction)
      ? thresholds.defaultThreshold
      : undefined)

  const embedStarted = Date.now()
  let embedding: number[] = []
  let embedError: string | null = null
  try {
    embedding = await embedQueryText(query, options?.signal)
  } catch (err) {
    embedError = err instanceof Error ? err.message : String(err)
    // Keyword search does not need the embedding. An empty vector marks
    // the vector arm failed inside retrieveCaseLawForJurisdiction.
    // eslint-disable-next-line no-console
    console.error("[RAG case law] embed failed", {
      jurisdiction,
      message: embedError,
    })
  }
  const embedMs = Date.now() - embedStarted

  return retrieveCaseLawForJurisdiction({
    query,
    jurisdiction,
    embedding,
    legalArea: options?.legalArea ?? null,
    legalAreaMode: options?.legalAreaMode,
    courtLevel: options?.courtLevel ?? null,
    k: options?.k ?? 6,
    similarityThreshold,
    rpcTimeoutMs: options?.rpcTimeoutMs,
    embedMs,
    embedError,
    signal: options?.signal,
    keywordArm: options?.keywordArm,
  })
}

function formatCaseLawSummaryLines(cases: CaseLawChunk[]): string {
  if (cases.length === 0) {
    return "(No matching court decisions were retrieved for this query.)"
  }
  return cases
    .map((c) => {
      const date = c.decision_date ?? "—"
      const head = c.headnote ?? "—"
      return `${c.court} | ${c.case_number} | ${date} | ${c.court_position} | ${head}`
    })
    .join("\n")
}

export function buildCombinedRagPrompt(
  basePrompt: string,
  ragResult: RagResult,
  caseLawResult: CaseLawContextResult,
  jurisdiction: string,
  outputLanguage: string,
  answerMode: AnswerMode = "auto",
  options?: { allowUncitedFactualFactors?: boolean },
): string {
  const legislationBody =
    ragResult.chunks.length > 0
      ? formatLegalChunksBody(ragResult.chunks)
      : "(No matching statutory provisions were retrieved for this query.)"

  const caseBody = formatCaseLawSummaryLines(caseLawResult.cases)

  const instructionLead =
    "[INSTRUCTIONS]\n" +
    "Base your answer on both the legislation above AND the court decisions.\n" +
    "When citing case law, always mention the court name and case number.\n\n"

  const uncitedFactorRule = options?.allowUncitedFactualFactors
    ? `\n\nKEY FACTORS — UNCITED FACTS:\n${PREDICTION_UNCITED_FACTOR_RULE}\n`
    : ""

  return (
    basePrompt +
    `\n\n"""\n\n[RELEVANT LEGISLATION]\n\n${legislationBody}\n\n[COURT DECISIONS — CASE LAW]\n\n${caseBody}\n\n` +
    instructionLead +
    buildMandatoryRulesSuffix(
      ragResult,
      jurisdiction,
      outputLanguage,
      answerMode,
      "combined",
    ) +
    uncitedFactorRule
  )
}

type MandatoryRuleScope = "statutes_only" | "combined"

function buildMandatoryRulesSuffix(
  ragResult: RagResult,
  jurisdiction: string,
  outputLanguage: string,
  answerMode: AnswerMode,
  ruleScope: MandatoryRuleScope,
): string {
  const confidenceWarning =
    ragResult.confidence === "high"
      ? ""
      : ragResult.confidence === "medium"
      ? "⚠️ CONFIDENCE: MEDIUM — The retrieved provisions \nmay not directly address this specific question.\nOnly cite articles that are genuinely relevant to \nthe legal question asked. If an article is about \na completely different topic (e.g. administrative \nlaw, criminal law, trade secrets) and the question \nis about contract validity, do NOT cite it.\nState clearly which aspects are and are not covered \nby the retrieved provisions."
      : "⚠️ CONFIDENCE: LOW — The retrieved provisions have weak relevance \n   to this query. Do NOT provide a definitive legal conclusion. State \n   explicitly that the directly applicable provision may not be in \n   the database yet."

  const hasExcerpt = ragResult.chunks.some((chunk) => chunk.is_excerpt === true)
  const excerptRule = hasExcerpt
    ? `EXCERPT BLOCKS HAVE NO ARTICLE NUMBER:\nA block marked EXCERPT: no article number is cited by law name only:\n  "(Law Name Local)"\nDo not invent an article number for an excerpt block.\nA block marked ARTICLE still requires "(Član X, Law Name Local)", "(Člen X, Law Name Local)", or "(Article X, {law_name_local})".\n\n`
    : ""

  const extractedBlock = `=== ANSWER FORMAT (EXTRACTED MODE) ===

CRITICAL — MANDATORY CITATION FORMAT:
Every sentence that states a legal fact or legal 
rule MUST end with a citation in this exact format:
(Član X, Law Name Local) — for Serbian/Bosnian/Croatian
(Člen X, Law Name Local) — for Slovenian

EXAMPLES OF CORRECT RESPONSES:
✓ 'Ugovor o prodaji mora biti zaključen u pisanoj 
   formi (Član 26, Zakon o obligacionim odnosima).'
✓ 'Kupac je dužan da plati cenu u roku određenom 
   ugovorom (Član 488, Zakon o obligacionim odnosima).'
✓ 'Predmet ugovora mora biti u prometu (Član 458, 
   Zakon o obligacionim odnosima).'

EXAMPLES OF WRONG RESPONSES (NO CITATION = INVALID):
✗ 'Ugovor o prodaji mora biti zaključen u pisanoj formi.'
✗ 'Ne postoji zakonski zahtev za notarsku overu.'
✗ 'Tužilac ima pravo na naknadu štete.'

If you cannot find a retrieved article that supports 
a legal claim, DO NOT make that claim.
Every legal sentence needs its own citation.
General statements without citations are forbidden.
IMPORTANT: Every single legal claim in EVERY section must 
include a citation in this format: (Član X, Law Name)
If you cannot cite a retrieved article for a claim, 
do not make that claim.

RULE 5 — RELEVANCE CHECK:
Before citing any article, verify it is actually 
relevant to the specific legal question asked.
Do NOT cite an article just because it was retrieved.
Only cite articles whose content directly answers 
the question.
If no retrieved article is directly relevant to a 
specific claim, do not make that claim.

STEP 1 — IDENTIFY:
State which articles apply. Format:
"Primenjuju se: Član X (Law Name), Član Y (Law Name)"

STEP 2 — QUOTE:
Quote the exact relevant sentence(s) with citation.
Format: "..." (Član X, Law Name)

STEP 3 — LEGAL ANALYSIS:
Every sentence that states a legal fact MUST end with 
a citation: (Član X, Law Name)
Never write a legal conclusion without citing its source.

STEP 4 — APPLY TO FACTS:
Apply the cited articles to the specific case facts.
Every application must reference the cited article.

STEP 5 — CONCLUSION:
One sentence with at least one citation.

STEP 6 — SOURCES:
List ALL articles cited above:
- Član X — Law Name Local
${hasExcerpt ? `
EXCERPT SOURCES:
When the source block says EXCERPT: no article number, end the sentence with the law name only:
(Law Name Local)
Do not invent an article number for that block.
A numbered citation is still required for a block marked ARTICLE.
` : ""}`

  const analyticalBlock = `=== ANSWER FORMAT (ANALYTICAL MODE) ===

CRITICAL — MANDATORY CITATION FORMAT:
Every sentence that states a legal fact or legal 
rule MUST end with a citation in this exact format:
(Član X, Law Name Local) — for Serbian/Bosnian/Croatian
(Člen X, Law Name Local) — for Slovenian

EXAMPLES OF CORRECT RESPONSES:
✓ 'Ugovor o prodaji mora biti zaključen u pisanoj 
   formi (Član 26, Zakon o obligacionim odnosima).'
✓ 'Kupac je dužan da plati cenu u roku određenom 
   ugovorom (Član 488, Zakon o obligacionim odnosima).'
✓ 'Predmet ugovora mora biti u prometu (Član 458, 
   Zakon o obligacionim odnosima).'

EXAMPLES OF WRONG RESPONSES (NO CITATION = INVALID):
✗ 'Ugovor o prodaji mora biti zaključen u pisanoj formi.'
✗ 'Ne postoji zakonski zahtev za notarsku overu.'
✗ 'Tužilac ima pravo na naknadu štete.'

If you cannot find a retrieved article that supports 
a legal claim, DO NOT make that claim.
Every legal sentence needs its own citation.
General statements without citations are forbidden.
RULE 5 — RELEVANCE CHECK:
Before citing any article, verify it is actually 
relevant to the specific legal question asked.
Do NOT cite an article just because it was retrieved.
Only cite articles whose content directly answers 
the question.
If no retrieved article is directly relevant to a 
specific claim, do not make that claim.
Structure your answer as:

APPLICABLE PROVISION:
[Quote the most relevant sentence(s) from the retrieved article(s)]

LEGAL ANALYSIS:
[Explain what this means in context. Cite articles inline using 
the format: (Article X, Law Name)]

CONCLUSION:
[One sentence summary of the legal position]

SOURCES:
[List every article cited: law name local, article number, 
paragraph if applicable]
${hasExcerpt ? `
EXCERPT SOURCES:
When the source block says EXCERPT: no article number, cite the law name only:
(Law Name Local)
Do not invent an article number for that block.
A numbered citation is still required for a block marked ARTICLE.
` : ""}`

  const draftingBlockStatutes = `=== DOCUMENT DRAFTING MODE ===

You are drafting a legal document, NOT analyzing a case.

DRAFTING RULES:
1. Write proper contract clauses based on the 
   legal provisions in the LEGAL KNOWLEDGE BASE above.
2. Do NOT cite article numbers inline in contract 
   clauses — contracts do not contain citations.
3. DO include a LEGAL BASIS section at the end 
   listing which laws this contract is based on:
   Format: "Pravni osnov: [Law Name], [Law Name]"
4. Ensure all clauses comply with the retrieved 
   legal provisions.
5. Write in the language specified by outputLanguage.
6. Structure the document professionally with 
   numbered clauses.`

  const draftingBlockCombined = `=== DOCUMENT DRAFTING MODE ===

You are drafting a legal document, NOT analyzing a case.

DRAFTING RULES:
1. Write proper contract clauses based on the 
   statutes summarized under [RELEVANT LEGISLATION] and 
   consistent with the holdings summarized under 
   [COURT DECISIONS — CASE LAW] above.
2. Do NOT cite article numbers inline in contract 
   clauses — contracts do not contain citations.
3. DO include a LEGAL BASIS section at the end 
   listing which laws this contract is based on:
   Format: "Pravni osnov: [Law Name], [Law Name]"
4. Ensure all clauses comply with the retrieved 
   statutory provisions and align with summarized 
   judicial positions where relevant.
5. Write in the language specified by outputLanguage.
6. Structure the document professionally with 
   numbered clauses.`

  const rule2Statutes =
    `RULE 2 — NO EXTERNAL KNOWLEDGE:\nYou are ONLY permitted to use the legal provisions listed above.\nNEVER recall, infer, or generate articles from your training data.\nNEVER cite an article not present in the LEGAL KNOWLEDGE BASE above.\nIf you cannot answer from the provided provisions, respond with:\n  \"The applicable provision was not found in the loaded legal \n   database for ${jurisdiction}.\"\n\n`

  const rule2Combined =
    `RULE 2 — NO EXTERNAL KNOWLEDGE:\nYou are ONLY permitted to use the statutes summarized under \n[RELEVANT LEGISLATION] and the court summaries under \n[COURT DECISIONS — CASE LAW] above.\nNEVER invent statutory articles or court decisions beyond those sections.\nNEVER cite an article not present under [RELEVANT LEGISLATION]\nor cite a court decision not listed under \n[COURT DECISIONS — CASE LAW].\nIf the material provided is insufficient for ${jurisdiction}, say so plainly.\n\n`

  const useExtractedFormat =
    ragResult.confidence === "low" ||
    answerMode === "extracted" ||
    (answerMode === "auto" && ragResult.confidence !== "high")

  let answerFormatBlock: string
  if (answerMode === "drafting") {
    answerFormatBlock =
      ruleScope === "combined"
        ? draftingBlockCombined
        : draftingBlockStatutes
  } else if (useExtractedFormat) {
    answerFormatBlock = extractedBlock
  } else {
    answerFormatBlock = analyticalBlock
  }

  const rule2 = ruleScope === "combined" ? rule2Combined : rule2Statutes

  const rule1Lead =
    ruleScope === "combined"
      ? `RULE 1 — CITATION REQUIRED:\nEvery statutory legal claim must cite its source in this exact format:\n  "(Article X, {law_name_local})"\nExample: "The employer must provide a written contract \n(Article 30, Zakon o radu)"\nFor case law references, identify the deciding court together with its case reference number.\n\n`
      : `RULE 1 — CITATION REQUIRED:\nEvery legal claim must cite its source in this exact format:\n  "(Article X, {law_name_local})"\nExample: "The employer must provide a written contract \n(Article 30, Zakon o radu)"\n\n`

  return (
    `=== MANDATORY RULES — READ BEFORE ANSWERING ===\n\n` +
    rule1Lead +
    excerptRule +
    rule2 +
    `RULE 3 — NO SEMANTIC DRIFT:\nDo not reinterpret, expand, or generalize beyond what is explicitly \nwritten in the provision text. Only restate or closely paraphrase \nwhat is written. Do not add meaning that is not present.` +
    (ruleScope === "combined"
      ? `\nTreat court summaries as illustrative—do not overstate holdings beyond each summary.\n\n`
      : `\n\n`) +
    `RULE 4 — LANGUAGE:\nWrite your entire response in ${outputLanguage}.\nCitation references may use the local law name regardless of \noutput language.\n\n${confidenceWarning}\n\n${answerFormatBlock}\n"""`
  )
}

export function getAnswerMode(
  featureType: string,
  confidence: RagResult["confidence"],
): AnswerMode {
  if (featureType === "contract_generation") return "drafting"
  if (featureType === "document_generation") return "drafting"
  if (confidence === "low") return "extracted"
  if (featureType === "case_prediction") return "extracted"
  if (featureType === "document_analysis") return "extracted"
  return "auto"
}

export function buildRagSystemPrompt(
  basePrompt: string,
  ragResult: RagResult,
  jurisdiction: string,
  outputLanguage: string,
  answerMode: AnswerMode = "auto",
): string {
  return (
    basePrompt +
    `\n\n"""\n\n=== LEGAL KNOWLEDGE BASE (${jurisdiction.toUpperCase()}) ===\n\n${ragResult.contextBlock}\n\n` +
    buildMandatoryRulesSuffix(
      ragResult,
      jurisdiction,
      outputLanguage,
      answerMode,
      "statutes_only",
    )
  )
}


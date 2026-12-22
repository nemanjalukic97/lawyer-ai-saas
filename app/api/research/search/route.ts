import { NextRequest } from "next/server"

export const maxDuration = 60

import { createClient } from "@/lib/supabase/server"
import { getSubscriptionContextForUser } from "@/app/(app)/dashboard/lib/getEntitlementPlan"
import { PLAN_ENTITLEMENTS } from "@/app/(app)/dashboard/lib/entitlements"
import {
  abandonedArmsForTiming,
  compareLegalChunks,
  legalArticleMergeKey,
  matchLegalArticles,
  retrieveCaseLawContext,
  summarizeAreaInferenceForLog,
  summarizeMatchChannelsForLog,
  type AreaInferenceLog,
  type CaseLawChunk,
  type CaseLawContextResult,
  type LegalChunk,
  type MatchChannel,
  type RagStageTiming,
  type ResearchAbandonedArm,
  vectorAbandonedReason,
} from "@/lib/legalRag"
import type { AbandonedReason } from "@/lib/aiErrorMessage"
import { parseSearchTokens } from "@/lib/highlightSearchTerms"
import { normalizeJurisdiction } from "@/lib/normalizeJurisdiction"
import {
  inferLegalAreasFromLawChunks,
  normalizeResearchCategory,
} from "@/lib/normalizeResearchCategory"
import { storedTextsMatch, splitByRelevanceTier } from "@/lib/ragThresholds"
import { lookupImplementingActs } from "@/lib/legalActParent"
import { logLegalSearch } from "@/lib/research/logLegalSearch"
import type { TablesInsert } from "@/lib/supabase/types"

type ResearchSearchScope = "laws" | "caselaw" | "both"

type ResearchSearchBody = {
  query?: string
  jurisdiction?: string | null
  category?: string | null
  page?: number
  limit?: number
  scope?: ResearchSearchScope
}

type ResearchResultItem = {
  id: string
  jurisdiction: string
  category: string
  law_name: string
  law_name_local: string
  article_num: string
  paragraph_num: string | null
  text: string
  text_local: string | null
  similarity: number
  confidencePct: number
  excerpt: string
  isExcerpt: boolean
  /** Column value. The card treats a row as an excerpt only when this is not false and text equals text_local. */
  is_excerpt?: boolean
  matchChannel?: MatchChannel
}

type ResearchCaseLawResultItem = {
  id: string
  jurisdiction: string
  court: string
  case_number: string
  decision_date: string | null
  legal_question: string
  court_position: string
  reasoning: string
  outcome: string | null
  keywords: string[] | null
  related_articles: string[] | null
  similarity: number
  confidencePct: number
  excerpt: string
  matchChannel?: MatchChannel
}

const PER_JURIS_CAP = 50
const DEFAULT_LIMIT = 10
/**
 * Under the 60s platform limit. The route budget is 45s. The statute SQL
 * cancel is service_role's 30s, measured at 30,648 ms. The 35s in
 * match_legal_articles and the 40s vector race do not bind: a SET LOCAL
 * inside the function cannot shorten the timeout armed when the command
 * arrived.
 */
const RESEARCH_ROUTE_BUDGET_MS = 45000
/** Longest the route waits on the legal_search_logs insert before writing usage_stats. */
const LEGAL_SEARCH_LOG_WAIT_MS = 5000

type AbandonedEntry = {
  arm: ResearchAbandonedArm
  jurisdiction: string | null
  reason: AbandonedReason
}

/** A keyword arm is only ever abandoned on its time budget; a vector arm has its own reason. */
function abandonedReason(arm: ResearchAbandonedArm, timing: RagStageTiming | undefined): AbandonedReason {
  return arm === "statute_vector" || arm === "case_vector"
    ? vectorAbandonedReason(timing?.vectorError)
    : "timeout"
}

function normalizeQuery(input: string): string {
  return input.trim().replace(/\s+/g, " ").trim()
}

function parsePage(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(n) || n < 1) return fallback
  return Math.floor(n)
}

function parseLimit(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(50, Math.max(1, Math.floor(n)))
}

function parseScope(value: unknown): ResearchSearchScope {
  if (value === "laws" || value === "caselaw" || value === "both") return value
  return "both"
}

async function fetchCaseLawForJurisdictions(
  query: string,
  jurisdictions: string[],
  category: string | null,
  matchCount: number,
  signal?: AbortSignal,
): Promise<Array<CaseLawContextResult & { timing?: RagStageTiming }>> {
  const caseLawOpts = {
    k: Math.max(10, matchCount),
    ...(category ? { legalArea: category } : {}),
  }

  return Promise.all(
    jurisdictions.map((j) => {
      const started = Date.now()
      return retrieveCaseLawContext(query, j, { ...caseLawOpts, signal }).catch(
        (err) => {
          const message = err instanceof Error ? err.message : String(err)
          const elapsed = Date.now() - started
          // eslint-disable-next-line no-console
          console.error("[research/search] case law failed", j, message, err)
          const timing: RagStageTiming = {
            embedMs: 0,
            vectorRpcMs: elapsed,
            keywordMs: 0,
            keywordTimedOut: signal?.aborted === true,
            vectorFailed: true,
            vectorError: message,
            mergeRerankMs: 0,
            totalMs: elapsed,
            vectorRetried: false,
          }
          return {
            cases: [] as CaseLawChunk[],
            confidence: "none" as const,
            topSimilarity: 0,
            timing,
          }
        },
      )
    }),
  )
}

function excerptAround(
  haystack: string,
  needle: string,
  radius = 140,
): string | null {
  const h = haystack ?? ""
  const n = needle?.trim()
  if (!h || !n) return null
  const idx = h.toLowerCase().indexOf(n.toLowerCase())
  if (idx === -1) return null
  const start = Math.max(0, idx - radius)
  const end = Math.min(h.length, idx + n.length + radius)
  const prefix = start > 0 ? "…" : ""
  const suffix = end < h.length ? "…" : ""
  return `${prefix}${h.slice(start, end).trim()}${suffix}`
}

/** Try full query, then individual query tokens (more hits on long natural-language searches). */
function excerptAroundQuery(haystack: string, query: string, radius = 160): string | null {
  const h = haystack?.trim() ?? ""
  const q = query?.trim() ?? ""
  if (!h || !q) return null
  const attempts = [q, ...parseSearchTokens(q, 3, 10)]
  for (const needle of attempts) {
    const ex = excerptAround(h, needle, radius)
    if (ex) return ex
  }
  return null
}

function buildExcerpt(chunk: LegalChunk, query: string): string {
  const s =
    (chunk.text_local && chunk.text_local.trim() ? chunk.text_local : chunk.text) ??
    ""
  const trimmed = s.trim()
  if (!trimmed) return ""
  const primary = excerptAroundQuery(trimmed, query)
  if (primary) return primary
  if (trimmed.length <= 260) return trimmed
  return `${trimmed.slice(0, 260).trim()}…`
}

function buildCaseExcerpt(chunk: CaseLawChunk, query: string): string {
  const headnote = chunk.headnote ?? ""
  const position = chunk.court_position ?? ""
  const primary =
    excerptAroundQuery(headnote, query) ??
    excerptAroundQuery(position, query) ??
    excerptAroundQuery(chunk.legal_question ?? "", query)
  if (primary) return primary
  const fallback = (headnote.trim() || position.trim() || chunk.legal_question.trim())
  if (!fallback) return ""
  if (fallback.length <= 260) return fallback
  return `${fallback.slice(0, 260).trim()}…`
}

function toCaseLawResultItem(
  chunk: CaseLawChunk,
  query: string,
): ResearchCaseLawResultItem {
  const similarity = typeof chunk.similarity === "number" ? chunk.similarity : 0
  return {
    id: chunk.id,
    jurisdiction: chunk.jurisdiction,
    court: chunk.court,
    case_number: chunk.case_number,
    decision_date: chunk.decision_date,
    legal_question: chunk.legal_question,
    court_position: chunk.court_position,
    reasoning: chunk.reasoning,
    outcome: chunk.outcome,
    keywords: chunk.keywords,
    related_articles: chunk.related_articles,
    similarity,
    confidencePct: Math.max(0, Math.min(100, Math.round(similarity * 100))),
    excerpt: buildCaseExcerpt(chunk, query),
    matchChannel: chunk.matchChannel,
  }
}

function toResultItem(chunk: LegalChunk, query: string): ResearchResultItem {
  const similarity = typeof chunk.similarity === "number" ? chunk.similarity : 0
  return {
    id: chunk.id,
    jurisdiction: chunk.jurisdiction,
    category: chunk.law_category,
    law_name: chunk.law_name,
    law_name_local: chunk.law_name_local,
    article_num: chunk.article_num,
    paragraph_num: chunk.paragraph_num,
    text: chunk.text,
    text_local: chunk.text_local,
    similarity,
    confidencePct: Math.max(0, Math.min(100, Math.round(similarity * 100))),
    excerpt: buildExcerpt(chunk, query),
    isExcerpt: storedTextsMatch(chunk.text, chunk.text_local),
    is_excerpt: chunk.is_excerpt,
    matchChannel: chunk.matchChannel,
  }
}

function mergeLegalChunks(searches: Array<{ chunks?: LegalChunk[] }>): LegalChunk[] {
  const merged = searches.flatMap((s) => s.chunks ?? [])
  const bestByKey = new Map<string, LegalChunk>()
  for (const c of merged) {
    const key = legalArticleMergeKey(c)
    const existing = bestByKey.get(key)
    if (!existing || c.similarity > existing.similarity) bestByKey.set(key, c)
  }
  return Array.from(bestByKey.values()).sort(compareLegalChunks)
}

function mergeCaseLawChunks(
  caseLawSearches: Array<{ cases?: CaseLawChunk[] }>,
): CaseLawChunk[] {
  const mergedCases = caseLawSearches.flatMap((s) => s.cases ?? [])
  const bestCaseByKey = new Map<string, CaseLawChunk>()
  for (const c of mergedCases) {
    const key = `${c.jurisdiction}::${c.case_number}`
    const existing = bestCaseByKey.get(key)
    if (!existing || c.similarity > existing.similarity) bestCaseByKey.set(key, c)
  }
  return Array.from(bestCaseByKey.values()).sort(
    (a, b) => (b.similarity ?? 0) - (a.similarity ?? 0),
  )
}

export async function POST(req: NextRequest) {
  const requestStarted = Date.now()
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return Response.json({ error: "Unauthorized", code: "sign_in" }, { status: 401 })

  const body = (await req.json().catch(() => null)) as ResearchSearchBody | null
  const url = req.nextUrl.searchParams

  const rawQuery = (body?.query ?? "").toString()
  const query = normalizeQuery(rawQuery)
  if (!query) {
    return Response.json({ error: "Missing search query" }, { status: 400 })
  }
  if (query.length > 800) {
    return Response.json({ error: "Query is too long" }, { status: 400 })
  }

  const jurisdiction =
    typeof body?.jurisdiction === "string" && body.jurisdiction.trim()
      ? body.jurisdiction.trim()
      : null
  const category = normalizeResearchCategory(body?.category)
  const normalizedJurisdiction = normalizeJurisdiction(jurisdiction)

  const page = parsePage(body?.page ?? url.get("page"), 1)
  const limit = parseLimit(body?.limit ?? url.get("limit"), DEFAULT_LIMIT)
  const scope = parseScope(body?.scope)
  const offset = (page - 1) * limit
  const fetchCount = offset + limit + 1
  const matchCount = Math.min(PER_JURIS_CAP, fetchCount)

  const fetchLaws = scope === "laws" || scope === "both"
  const fetchCaseLaw = scope === "caselaw" || scope === "both"

  const routeAbort = new AbortController()
  const budgetTimer = setTimeout(
    () => routeAbort.abort(),
    RESEARCH_ROUTE_BUDGET_MS,
  )
  try {
    const { planId, lawFirmId } = await getSubscriptionContextForUser(
      supabase,
      user.id,
    )

    const dailyLimit = PLAN_ENTITLEMENTS[planId].aiCallsPerDay
    const today = new Date().toISOString().split("T")[0]

    const { count } = await supabase
      .from("usage_stats")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("usage_date", today)
      .eq("feature_type", "legal_research")

    if ((count ?? 0) >= dailyLimit) {
      return Response.json(
        {
          error: "Daily AI limit reached. Please upgrade your plan.",
          code: "daily_limit",
          limit: dailyLimit,
          used: count,
        },
        { status: 429 },
      )
    }

    const ALL_JURISDICTIONS = [
      "serbia",
      "croatia",
      "bih_federation",
      "bih_rs",
      "bih_brcko",
      "montenegro",
      "slovenia",
    ]

    const jurisdictions: string[] = normalizedJurisdiction
      ? [normalizedJurisdiction]
      : ALL_JURISDICTIONS.map((j) => normalizeJurisdiction(j)!)

    if (fetchCaseLaw) {
      // eslint-disable-next-line no-console
      console.error("[research/search] case law fetch start", {
        jurisdictions,
        category,
        normalizedJurisdiction,
        scope,
        matchCount,
        fetchCaseLaw,
      })
    }

    const lawStarted = jurisdictions.map(() => Date.now())
    const [searches, caseLawSearches] = await Promise.all([
      fetchLaws
        ? Promise.all(
            jurisdictions.map((j, index) =>
              matchLegalArticles({
                query,
                jurisdiction: j,
                category,
                matchCount,
                keywordRpcLimit: 100,
                similarityThreshold: 0.25,
                retryIfEmpty: true,
                applyActTypePenalty: true,
                signal: routeAbort.signal,
              })
                .then((result) => {
                  // eslint-disable-next-line no-console
                  console.error("[research/search] laws ok", {
                    jurisdiction: j,
                    chunks: result.chunks.length,
                    usedThreshold: result.usedThreshold,
                    retried: result.retried,
                    timing: result.timing,
                  })
                  return result
                })
                .catch((err) => {
                  const message = err instanceof Error ? err.message : String(err)
                  const elapsed = Date.now() - lawStarted[index]!
                  // eslint-disable-next-line no-console
                  console.error("[research/search] laws failed", j, message, err)
                  const timing: RagStageTiming = {
                    embedMs: 0,
                    vectorRpcMs: elapsed,
                    keywordMs: 0,
                    keywordTimedOut: routeAbort.signal.aborted,
                    vectorFailed: true,
                    vectorError: message,
                    mergeRerankMs: 0,
                    totalMs: elapsed,
                    vectorRetried: false,
                  }
                  return {
                    chunks: [] as LegalChunk[],
                    usedThreshold: 0.25,
                    retried: false,
                    areaInference: {
                      inferredArea: null,
                      applied: false,
                      results: [],
                    } satisfies AreaInferenceLog,
                    failed: true as const,
                    timing,
                  }
                }),
            ),
          )
        : Promise.resolve([]),
      fetchCaseLaw
        ? fetchCaseLawForJurisdictions(
            query,
            jurisdictions,
            category,
            matchCount,
            routeAbort.signal,
          )
        : Promise.resolve([] as Array<CaseLawContextResult & { timing?: RagStageTiming }>),
    ])

    const lawTimings = searches
      .map((s, i) =>
        s.timing
          ? { jurisdiction: jurisdictions[i], ...s.timing }
          : null,
      )
      .filter(Boolean)

    const caseLawTimings = caseLawSearches
      .map((s, i) => {
        const timing = (s as CaseLawContextResult & { timing?: typeof searches[0]["timing"] })
          .timing
        return timing
          ? { jurisdiction: jurisdictions[i], ...timing }
          : null
      })
      .filter(Boolean)

    const lawAreaInference =
      searches.find((s) => s.areaInference?.applied)?.areaInference ??
      searches[0]?.areaInference

    const sorted = fetchLaws ? mergeLegalChunks(searches) : []
    const { primary: primaryLaws, lowConfidence: lowConfidenceLaws } =
      splitByRelevanceTier(sorted)
    const totalResults = sorted.length
    const lawPage = primaryLaws.slice(offset, offset + limit)
    const lowLawPage = lowConfidenceLaws.slice(offset, offset + limit)
    const results = lawPage.map((c) => toResultItem(c, query))
    const lowConfidenceResults = lowLawPage.map((c) => toResultItem(c, query))
    const hasHighlyRelevantLaws = primaryLaws.length > 0
    const hasMoreLaws = fetchLaws && primaryLaws.length > offset + limit
    const hasMoreLowConfidenceLaws =
      fetchLaws && lowConfidenceLaws.length > offset + limit

    const lawMatchLog = fetchLaws
      ? summarizeMatchChannelsForLog(sorted.slice(0, 20))
      : null

    let caseLawSearchRuns: Array<CaseLawContextResult & { timing?: RagStageTiming }> =
      caseLawSearches
    let sortedCases = fetchCaseLaw ? mergeCaseLawChunks(caseLawSearchRuns) : []

    let caseRetrySkipped = false
    if (
      fetchCaseLaw &&
      category == null &&
      page === 1 &&
      sortedCases.length === 0 &&
      sorted.length > 0
    ) {
      const inferredAreas = inferLegalAreasFromLawChunks(sorted)
      if (inferredAreas.length > 0 && routeAbort.signal.aborted) {
        caseRetrySkipped = true
      } else if (inferredAreas.length > 0) {
        // eslint-disable-next-line no-console
        console.error("[research/search] case law retry by inferred areas", {
          inferredAreas,
          jurisdictions,
        })
        const retries = await Promise.all(
          inferredAreas.map((area) =>
            fetchCaseLawForJurisdictions(
              query,
              jurisdictions,
              area,
              matchCount,
              routeAbort.signal,
            ),
          ),
        )
        caseLawSearchRuns = [...caseLawSearchRuns, ...retries.flat()]
        sortedCases = mergeCaseLawChunks(caseLawSearchRuns)
      }
    }
    const totalCaseLawResults = sortedCases.length
    const { primary: primaryCases, lowConfidence: lowConfidenceCases } =
      splitByRelevanceTier(sortedCases)
    const casePage = primaryCases.slice(offset, offset + limit)
    const lowCasePage = lowConfidenceCases.slice(offset, offset + limit)
    const caseLawResults = casePage.map((c) => toCaseLawResultItem(c, query))
    const lowConfidenceCaseLawResults = lowCasePage.map((c) =>
      toCaseLawResultItem(c, query),
    )
    const hasHighlyRelevantCaseLaw = primaryCases.length > 0
    const hasMoreCaseLaw = fetchCaseLaw && primaryCases.length > offset + limit
    const hasMoreLowConfidenceCaseLaw =
      fetchCaseLaw && lowConfidenceCases.length > offset + limit

    const caseLawMatchLog = fetchCaseLaw
      ? summarizeMatchChannelsForLog(sortedCases.slice(0, 20))
      : null

    const pageCaseCards =
      caseLawResults.length + lowConfidenceCaseLawResults.length
    for (const timing of caseLawTimings) {
      if (!timing?.keywordTimedOut) continue
      // eslint-disable-next-line no-console
      console.error("[RAG] case law keyword budget trip", {
        jurisdiction: timing.jurisdiction,
        elapsedMs: timing.keywordMs,
        cards: pageCaseCards,
      })
    }

    const caseLawAreaInference =
      caseLawSearchRuns.find((r) => r.areaInference?.applied)?.areaInference ??
      caseLawSearchRuns[0]?.areaInference

    if (fetchCaseLaw) {
      // eslint-disable-next-line no-console
      console.error("[research/search] case law fetch done", {
        jurisdiction: normalizedJurisdiction ?? "all",
        categoryFilter: category,
        scope,
        perJurisdiction: jurisdictions.map((j) => {
          const runs = caseLawSearchRuns.filter((r) =>
            (r.cases ?? []).some((c) => c.jurisdiction === j),
          )
          const cases = runs.flatMap((r) => r.cases ?? []).filter(
            (c) => c.jurisdiction === j,
          ).length
          let confidence: CaseLawContextResult["confidence"] = "none"
          const rank = { none: 0, low: 1, medium: 2, high: 3 }
          for (const r of runs) {
            if (rank[r.confidence] > rank[confidence]) confidence = r.confidence
          }
          return { jurisdiction: j, cases, confidence }
        }),
        sortedCases: sortedCases.length,
        caseLawResultsPage: caseLawResults.length,
      })
    }

    let caseLawConfidence: "high" | "medium" | "low" | "none" = "none"
    if (fetchCaseLaw && caseLawSearchRuns.length > 0) {
      const rank = { none: 0, low: 1, medium: 2, high: 3 }
      for (const s of caseLawSearchRuns) {
        if (rank[s.confidence] > rank[caseLawConfidence]) {
          caseLawConfidence = s.confidence
        }
      }
    }
    if (!fetchCaseLaw || caseLawResults.length === 0) caseLawConfidence = "none"

    let implementingActs: Awaited<ReturnType<typeof lookupImplementingActs>> = []
    let implementingActsSkipped = false
    if (fetchLaws && (lawPage.length > 0 || lowLawPage.length > 0)) {
      if (routeAbort.signal.aborted) {
        implementingActsSkipped = true
      } else {
        try {
          implementingActs = await lookupImplementingActs([
            ...lawPage.map((chunk) => ({
              jurisdiction: chunk.jurisdiction,
              law_name_local: chunk.law_name_local,
            })),
            ...lowLawPage.map((chunk) => ({
              jurisdiction: chunk.jurisdiction,
              law_name_local: chunk.law_name_local,
            })),
          ])
        } catch (err) {
          // The citation table is not an input to ranking. A read failure
          // leaves the field empty and the result list unchanged.
          // eslint-disable-next-line no-console
          console.error(
            "[research/search] implementing acts lookup failed",
            err instanceof Error ? err.message : String(err),
          )
        }
      }
    }

    const abandoned: AbandonedEntry[] = []
    if (fetchLaws) {
      searches.forEach((run, index) => {
        for (const arm of abandonedArmsForTiming("statute", run.timing)) {
          abandoned.push({
            arm,
            jurisdiction: jurisdictions[index] ?? null,
            reason: abandonedReason(arm, run.timing),
          })
        }
      })
    }
    if (fetchCaseLaw) {
      const firstPass = caseLawSearches.length
      caseLawSearchRuns.forEach((run, index) => {
        const jurisdiction =
          index < firstPass
            ? jurisdictions[index] ?? null
            : run.cases[0]?.jurisdiction ?? normalizedJurisdiction
        for (const arm of abandonedArmsForTiming("case", run.timing)) {
          abandoned.push({ arm, jurisdiction, reason: abandonedReason(arm, run.timing) })
        }
      })
    }
    if (caseRetrySkipped) {
      abandoned.push({
        arm: "case_retry",
        jurisdiction: normalizedJurisdiction,
        reason: "timeout",
      })
    }
    if (implementingActsSkipped) {
      abandoned.push({ arm: "implementing_acts", jurisdiction: null, reason: "timeout" })
    }
    const incomplete = abandoned.length > 0
    const loggedCaseLawTimings = caseLawSearchRuns
      .map((run, index) => {
        if (!run.timing) return null
        const jurisdiction =
          index < caseLawSearches.length
            ? jurisdictions[index] ?? null
            : run.cases[0]?.jurisdiction ?? normalizedJurisdiction
        return { jurisdiction, ...run.timing }
      })
      .filter(Boolean)

    // legal_search_logs is written first so that request_ms in usage_stats
    // covers it. Only the usage_stats insert itself falls outside request_ms.
    // Guarded here as well as inside logLegalSearch: the arguments are built
    // outside its try, and nothing in this write may stop the usage_stats
    // write below, the richer of the two logs. That includes a hang: the
    // insert has no timeout of its own, so the wait for it is capped and
    // usage_stats goes ahead (legal_search_log_ms null) if it is exceeded.
    let legalSearchLogMs: number | null = null
    if (page === 1 && fetchLaws) {
      let capTimer: ReturnType<typeof setTimeout> | undefined
      try {
        const write = logLegalSearch({
          supabase,
          userId: user.id,
          lawFirmId,
          query,
          jurisdictionFilter: jurisdiction,
          categoryFilter: category,
          mode: "research",
          chunks: sorted,
          keywordRuns: searches.map((run, index) => ({
            jurisdiction: jurisdictions[index] ?? null,
            timing: run.timing,
            failed: "failed" in run && run.failed === true,
          })),
          incomplete,
          abandoned,
        })
        const capped = new Promise<null>((resolve) => {
          capTimer = setTimeout(() => resolve(null), LEGAL_SEARCH_LOG_WAIT_MS)
        })
        legalSearchLogMs = await Promise.race([write, capped])
        // eslint-disable-next-line no-console
        console.error("[research/search] legal_search_logs insert", {
          ms: legalSearchLogMs,
          waitCapped: legalSearchLogMs === null,
        })
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(
          "[research/search] legal_search_logs logging threw",
          err instanceof Error ? err.message : String(err),
        )
      } finally {
        clearTimeout(capTimer)
      }
    }

    const shouldLogUsage = page === 1 && scope === "both"
    if (shouldLogUsage) {
      try {
        const usageRow: TablesInsert<"usage_stats"> = {
          user_id: user.id,
          law_firm_id: lawFirmId,
          feature_type: "legal_research" as any,
          tokens_used: null,
          cost_usd: null,
          entity_type: null,
          entity_id: null,
          model_used: "text-embedding-3-small",
          // usage_date is a GENERATED ALWAYS column ((created_at)::date).
          // Passing it explicitly raises 428C9 and silently killed all
          // usage_stats logging; let Postgres derive it.
          metadata: {
            jurisdiction: jurisdiction ?? "all",
            category: category ?? "all",
            match_count: matchCount,
            similarity_threshold: 0.25,
            page,
            limit,
            law_match_channels: lawMatchLog,
            case_law_match_channels: caseLawMatchLog,
            law_area_inference: summarizeAreaInferenceForLog(lawAreaInference),
            case_law_area_inference: summarizeAreaInferenceForLog(
              caseLawAreaInference,
            ),
            has_highly_relevant_laws: hasHighlyRelevantLaws,
            has_highly_relevant_case_law: hasHighlyRelevantCaseLaw,
            incomplete,
            abandoned,
            route_budget_ms: RESEARCH_ROUTE_BUDGET_MS,
            timing: {
              // Whole request, from the top of POST (auth included) to just
              // before this insert. The arms run in parallel, so the slowest
              // arm's totalMs is only a lower bound on this.
              request_ms: Date.now() - requestStarted,
              legal_search_log_ms: legalSearchLogMs,
              laws: lawTimings,
              case_law: loggedCaseLawTimings,
            },
          } as any,
        }
        const { error: usageError } = await supabase
          .from("usage_stats")
          .insert(usageRow as never)
        if (usageError) {
          // eslint-disable-next-line no-console
          console.error("[research/search] usage_stats insert failed", {
            code: (usageError as { code?: string }).code,
            message: usageError.message,
            details: (usageError as { details?: string }).details,
          })
        }
      } catch (err) {
        // never block response on logging, but surface it loudly
        // eslint-disable-next-line no-console
        console.error(
          "[research/search] usage_stats logging threw",
          err instanceof Error ? err.message : String(err),
        )
      }
    }

    return Response.json({
      query,
      filters: { jurisdiction, category },
      results,
      lowConfidenceResults,
      implementingActs,
      hasHighlyRelevantLaws,
      caseLawResults,
      lowConfidenceCaseLawResults,
      hasHighlyRelevantCaseLaw,
      caseLawConfidence,
      page,
      limit,
      totalResults,
      totalCaseLawResults,
      hasMoreLaws,
      hasMoreLowConfidenceLaws,
      hasMoreCaseLaw,
      hasMoreLowConfidenceCaseLaw,
      incomplete,
      abandoned,
    })
  } catch (err) {
    // The class only: the message is not ours and could quote the query.
    // eslint-disable-next-line no-console
    console.error("[research/search] failed", { errorClass: err instanceof Error ? err.name : typeof err })
    return Response.json({ error: "Internal server error" }, { status: 500 })
  } finally {
    clearTimeout(budgetTimer)
  }
}

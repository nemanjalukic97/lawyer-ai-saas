import {
  retrieveLegalContext,
  retrieveCaseLawContext,
  buildRagSystemPrompt,
  buildCombinedRagPrompt,
  validateCitations,
  getAnswerMode,
  summarizeAreaInferenceForLog,
  summarizeMatchChannelsForLog,
  legislationChunkPreview,
  extractArticleReferences,
  type LegalChunk,
  type CaseLawContextResult,
  type RagStageTiming,
} from "@/lib/legalRag"
import { runsCaseLawKeywordArm } from "@/lib/caseLawKeywordArm"
import { isUnofficialConsolidation } from "@/lib/unofficialConsolidation"
import { statuteDisplayBody } from "@/lib/excerptTrim"
import { showsExcerptCard } from "@/lib/researchExcerptFlags"
import { retrievePredictionLegalContext } from "@/lib/predictionRag"
import {
  buildLimitationFacts,
  formatLimitationFactsBlock,
  generatePredictionWithGuard,
  summarizeLimitationFacts,
  type LimitationFacts,
} from "@/lib/predictionLimitation"
import { fetchLimitationAnchor, fetchLimitationTermChunks, governingSpec, isLimitationClaimKind } from "@/lib/limitationAnchor"
import { contractRetrievalPlan, type ContractRetrievalPlan } from "@/lib/contractAnchor"
import { employmentChecklist } from "@/lib/employmentChecklist"
import { readWireRoleDates } from "@/lib/limitationDates"
import { NextRequest } from "next/server"

import { callAI, CHAT_MODEL, OpenAIConfigError, OpenAICallError } from "@/lib/openai"
import {
  buildContractRagSystemPrompt,
  CONTRACT_DEADLINE_MS,
  generateContractDocument,
  generateEmploymentWithChecklist,
  isContractDocumentKey,
  type ContractDocumentKey,
  type ContractGenerationResult,
  type EmploymentGenerationResult,
} from "@/lib/contractGeneration"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import type { TablesInsert } from "@/lib/supabase/types"
import type { RagMetadata } from "@/types/rag"
import { PLAN_ENTITLEMENTS } from "@/app/(app)/dashboard/lib/entitlements"
import { getSubscriptionContextForUser } from "@/app/(app)/dashboard/lib/getEntitlementPlan"
import { normalizeJurisdiction } from "@/lib/normalizeJurisdiction"
import { normalizeResearchCategory } from "@/lib/normalizeResearchCategory"
import { logLegalSearch } from "@/lib/research/logLegalSearch"
import { LANGUAGE_CODE_TO_DISPLAY } from "@/lib/i18n/normalizeLanguage"
import { resolveRequestUiLanguage } from "@/lib/resolve-request-language"
import { UI_LANGUAGE_CHOSEN_COOKIE, UI_LANGUAGE_COOKIE } from "@/lib/resolve-initial-language"

/**
 * For every feature on this route, not only contracts. CONTRACT_DEADLINE_MS plus 5 s for the
 * response and the log write; a test holds the two together. Vercel allows 300 on this plan.
 */
export const maxDuration = 85

type FeatureType =
  | "contract_generation"
  | "document_generation"
  | "case_prediction"
  | "document_analysis"
  | "template_generation"
  | "legal_research"

const JURISDICTION_FEATURES = new Set([
  "case_prediction",
  "document_analysis",
  "contract_generation",
  "document_generation",
])

const CASE_LAW_FEATURES = new Set([
  "case_prediction",
  "document_analysis",
  "contract_generation",
  "document_generation",
  "legal_research",
])

const FEATURE_K: Record<string, number> = {
  case_prediction: 8,
  document_analysis: 8,
  contract_generation: 7,
  document_generation: 6,
  legal_research: 8,
}

interface AiRequestBody {
  systemPrompt: string
  userPrompt: string
  featureType: FeatureType
  entityType?: string
  entityId?: string
  jurisdiction?: string
  category?: string
  outputLanguage?: string
  /** case_prediction only: the kind of claim, which fixes the governing limitation article. */
  limitationClaim?: string
  /** case_prediction only: "derived" when the form filled the kind in from the facts and the user left it. */
  limitationClaimSource?: string
  /**
   * case_prediction only: the dates that start the periods, by role (lib/limitationDates.ts WireRoleDates).
   * A "derived" date stands only if its quote is in the case text and states it; a "user" date as typed.
   */
  limitationDates?: unknown
  /** Document generation only. Embedded and keyword-searched in place of userPrompt. */
  retrievalQuery?: string
  /**
   * "contract_document": the reply is a typed contract (lib/contractDocument.ts).
   * The model is asked for JSON, the reply is validated, and one retry is made
   * with the specific failures before a 422 is returned.
   */
  responseFormat?: "contract_document"
  contract?: {
    /**
     * The contract type (employment, sales, …). Required: it alone selects the content checklist and
     * the search in the governing act, whichever page sent the request.
     */
    documentKey: ContractDocumentKey
    requiredAmountKeys: string[]
    requiredDateKeys?: string[]
    optionalDateKeys?: string[]
    forbidNet?: boolean
    /** Content checklist: the details the user typed, to tell their values from the model's. */
    givenValues?: string[]
    reflex?: "ekavian" | "ijekavian" | null
    reflexAllow?: string[]
    variety?: "serbian" | "bosnian" | "croatian" | "montenegrin" | null
    euroName?: "euro" | "evro" | null
    fixed: {
      documentNumber: string | null
      place: string
      date: string
      legalBasis: null
    }
  }
}

function readContractSpec(body: AiRequestBody): AiRequestBody["contract"] | null {
  const c = body.contract
  if (!c || typeof c !== "object") return null
  if (!isContractDocumentKey(c.documentKey)) return null
  if (!Array.isArray(c.requiredAmountKeys) || !c.requiredAmountKeys.every((k) => typeof k === "string")) return null
  const f = c.fixed
  if (!f || typeof f !== "object" || typeof f.place !== "string" || typeof f.date !== "string") return null
  if (f.documentNumber !== null && typeof f.documentNumber !== "string") return null
  const keyList = (v: unknown): string[] | null =>
    v === undefined ? [] : Array.isArray(v) && v.every((k) => typeof k === "string") ? (v as string[]) : null
  const requiredDateKeys = keyList(c.requiredDateKeys)
  const optionalDateKeys = keyList(c.optionalDateKeys)
  if (!requiredDateKeys || !optionalDateKeys) return null
  return {
    documentKey: c.documentKey,
    requiredAmountKeys: c.requiredAmountKeys,
    requiredDateKeys,
    optionalDateKeys,
    forbidNet: c.forbidNet === true,
    givenValues: Array.isArray(c.givenValues)
      ? c.givenValues.filter((v): v is string => typeof v === "string").map((v) => v.slice(0, 300)).slice(0, 60)
      : [],
    reflex: c.reflex === "ekavian" || c.reflex === "ijekavian" ? c.reflex : null,
    reflexAllow: Array.isArray(c.reflexAllow)
      ? c.reflexAllow.filter((w): w is string => typeof w === "string").slice(0, 500)
      : [],
    variety:
      c.variety === "serbian" || c.variety === "bosnian" || c.variety === "croatian" || c.variety === "montenegrin"
        ? c.variety
        : null,
    euroName: c.euroName === "euro" || c.euroName === "evro" ? c.euroName : null,
    fixed: { documentNumber: f.documentNumber, place: f.place, date: f.date, legalBasis: null },
  }
}

/**
 * Arm times for rag_query_logs.metadata.timing. For case_prediction the
 * embed, vector and keyword fields are the narrative pass only; the second,
 * distilled pass is distilled_retrieve_ms as a whole.
 */
function statuteTimingForLog(timing: RagStageTiming | undefined) {
  if (!timing) return null
  return {
    embed_ms: timing.embedMs,
    vector_rpc_ms: timing.vectorRpcMs,
    keyword_ms: timing.keywordMs,
    keyword_timed_out: timing.keywordTimedOut,
    merge_rerank_ms: timing.mergeRerankMs,
    total_ms: timing.totalMs,
    vector_retried: timing.vectorRetried,
    vector_failed: timing.vectorFailed === true,
    distill_ms: timing.distillMs ?? null,
    distilled_retrieve_ms: timing.distilledRetrieveMs ?? null,
  }
}

/**
 * Adds limitation anchor rows whose article is in `articles` to the sources, once per
 * law and article, so the answer may cite them and validation accepts them.
 */
function pushAnchorSources(sources: RagMetadata["sources"], chunks: LegalChunk[], articles: Set<string>) {
  const have = new Set(sources.map((s) => `${s.law_name_local}\u0000${s.article_num}`))
  for (const c of chunks) {
    const key = `${c.law_name_local}\u0000${c.article_num}`
    if (!articles.has(c.article_num) || have.has(key)) continue
    have.add(key)
    const sliced = legislationChunkPreview(c)
    sources.push({
      law_name_local: c.law_name_local,
      jurisdiction: c.jurisdiction,
      article_num: c.article_num,
      paragraph_num: c.paragraph_num,
      excerpt: false,
      is_excerpt: c.is_excerpt,
      text_preview: sliced.preview,
      previewIsLocal: sliced.fromLocal,
      unofficialConsolidation: isUnofficialConsolidation(c.jurisdiction, c.law_name_local),
      similarity: 0,
      retrievalChannel: "anchor",
    })
  }
}

export async function POST(req: NextRequest) {
  const requestStarted = Date.now()
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return Response.json({ error: "Unauthorized", code: "sign_in" }, { status: 401 })
  }

  let body: AiRequestBody

  try {
    body = (await req.json()) as AiRequestBody
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const { systemPrompt, userPrompt, featureType, entityType, entityId } = body

  const uiLanguage = await resolveRequestUiLanguage({
    languageCookie: req.cookies.get(UI_LANGUAGE_COOKIE)?.value,
    chosenCookie: req.cookies.get(UI_LANGUAGE_CHOSEN_COOKIE)?.value,
    acceptLanguage: req.headers.get("accept-language"),
  })
  const outputLanguageFromUi = LANGUAGE_CODE_TO_DISPLAY[uiLanguage]

  const resolvedOutputLanguage =
    typeof body.outputLanguage === "string" && body.outputLanguage.trim()
      ? body.outputLanguage.trim()
      : outputLanguageFromUi

  const validFeatureTypes: FeatureType[] = [
    "contract_generation",
    "document_generation",
    "case_prediction",
    "document_analysis",
    "template_generation",
  ]

  if (
    typeof systemPrompt !== "string" ||
    !systemPrompt.trim() ||
    typeof userPrompt !== "string" ||
    !userPrompt.trim() ||
    typeof featureType !== "string" ||
    !validFeatureTypes.includes(featureType as FeatureType)
  ) {
    return Response.json({ error: "Invalid request body" }, { status: 400 })
  }

  const contractMode = body.responseFormat === "contract_document"
  const contractSpec = contractMode ? readContractSpec(body) : null
  if (contractMode && !contractSpec) {
    return Response.json({ error: "Invalid contract specification" }, { status: 400 })
  }

  try {
    const { planId, lawFirmId } = await getSubscriptionContextForUser(
      supabase,
      user.id
    )

    if (
      planId === "free" &&
      featureType !== "document_generation"
    ) {
      return Response.json(
        {
          error:
            "This feature requires a paid plan. Upgrade from Billing to continue.",
          code: "plan_required",
        },
        { status: 403 }
      )
    }

    const limit = PLAN_ENTITLEMENTS[planId].aiCallsPerDay

    const today = new Date().toISOString().split("T")[0]

    const { count } = await supabase
      .from("usage_stats")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("usage_date", today)
      // Logged for cost, not charged: the prediction form derives the claim kind on a debounce.
      .neq("feature_type", "claim_kind_derivation")

    if ((count ?? 0) >= limit) {
      return Response.json(
        {
          error: "Daily AI limit reached. Please upgrade your plan.",
          code: "daily_limit",
          limit,
          used: count,
        },
        { status: 429 }
      )
    }

    let finalSystemPrompt = systemPrompt
    let ragMetadata: RagMetadata = {
      confidence: "none",
      topSimilarity: 0,
      hasStrongMatch: false,
      chunksRetrieved: 0,
      answerMode: "none",
      validation: null,
      sources: [],
      caseLawSources: [],
      caseLawConfidence: "none",
    }

    const ragJurisdiction = normalizeJurisdiction(body.jurisdiction ?? null)
    const categoryFilter = normalizeResearchCategory(body.category)
    let ragQueryLogMetadata: Record<string, unknown> | null = null
    let statuteMs: number | null = null
    let statuteTiming: ReturnType<typeof statuteTimingForLog> = null
    let caseLawMs: number | null = null
    // case_prediction only: dates, elapsed time and limitation periods computed by the program.
    let limitationFacts: LimitationFacts | null = null
    let limitationAnchorMs: number | null = null
    // case_prediction only: the invocation, waiver, suspension and interruption articles the program's limitation sentence cites.
    let limitationTermChunks: LegalChunk[] = []

    if (JURISDICTION_FEATURES.has(featureType) && ragJurisdiction) {
      try {
        // Typed contract: the type as the act names it, searched only inside the governing act and
        // range (lib/contractAnchor.ts), whichever page asks. No anchor for the pair (Brčko except
        // employment, power of attorney): the page's own search, unchanged.
        const contractPlan: ContractRetrievalPlan | null =
          contractMode && contractSpec
            ? contractRetrievalPlan(contractSpec.documentKey, ragJurisdiction, userPrompt)
            : null
        const k = FEATURE_K[contractPlan?.anchored ? "contract_generation" : featureType] ?? 6
        const documentRetrievalQuery =
          !contractPlan?.anchored &&
          featureType === "document_generation" &&
          typeof body.retrievalQuery === "string" &&
          body.retrievalQuery.trim()
            ? body.retrievalQuery.trim()
            : null
        const statuteQuery = documentRetrievalQuery ?? contractPlan?.query ?? userPrompt
        const statuteStarted = Date.now()
        const ragResult =
          featureType === "case_prediction"
            ? await retrievePredictionLegalContext(userPrompt, ragJurisdiction, {
                category: categoryFilter ?? undefined,
                categoryMode: "hint",
                k,
              })
            : await retrieveLegalContext(statuteQuery, ragJurisdiction, {
                category: categoryFilter ?? undefined,
                categoryMode: "hint",
                k,
                ...(documentRetrievalQuery
                  ? { runKeywordChannel: true }
                  : {}),
                ...(contractPlan?.restrictTo
                  ? { restrictTo: contractPlan.restrictTo, fallbackQuery: userPrompt }
                  : {}),
              })
        statuteMs = Date.now() - statuteStarted
        statuteTiming = statuteTimingForLog(ragResult.timing)

        await logLegalSearch({
          supabase,
          userId: user.id,
          lawFirmId,
          query: statuteQuery,
          jurisdictionFilter: ragJurisdiction,
          categoryFilter,
          mode: "hint",
          chunks: ragResult.chunks,
          keywordRuns: [{ timing: ragResult.timing }],
        })

        let caseLawResult: CaseLawContextResult = {
          cases: [],
          confidence: "none",
          topSimilarity: 0,
        }

        if (CASE_LAW_FEATURES.has(featureType)) {
          const caseLawOpts: {
            k: number
            legalArea?: string
            legalAreaMode: "hint"
            keywordArm: boolean
          } = {
            k,
            legalAreaMode: "hint",
            keywordArm: runsCaseLawKeywordArm(featureType),
          }
          if (categoryFilter) caseLawOpts.legalArea = categoryFilter
          const caseLawStarted = Date.now()
          caseLawResult = await retrieveCaseLawContext(
            userPrompt,
            ragJurisdiction,
            caseLawOpts,
          )
          caseLawMs = Date.now() - caseLawStarted
        }

        const hasStatutes = ragResult.chunks.length > 0
        const hasCases = caseLawResult.cases.length > 0

        if (hasStatutes || hasCases) {
          const answerMode = getAnswerMode(featureType, ragResult.confidence)

          // Contract mode: the knowledge base without the Q&A answer format,
          // which would otherwise force "STEP 1 … SOURCES" into a contract.
          finalSystemPrompt = contractMode
            ? buildContractRagSystemPrompt(
                systemPrompt,
                hasStatutes ? ragResult.contextBlock : "(no provisions retrieved)",
                ragJurisdiction,
              )
            : CASE_LAW_FEATURES.has(featureType)
            ? buildCombinedRagPrompt(
                systemPrompt,
                ragResult,
                caseLawResult,
                ragJurisdiction,
                resolvedOutputLanguage,
                answerMode,
                featureType === "case_prediction"
                  ? { allowUncitedFactualFactors: true }
                  : undefined,
              )
            : buildRagSystemPrompt(
                systemPrompt,
                ragResult,
                ragJurisdiction,
                resolvedOutputLanguage,
                answerMode,
              )

          ragMetadata = {
            confidence: hasStatutes ? ragResult.confidence : "none",
            topSimilarity: hasStatutes ? ragResult.topSimilarity : 0,
            hasStrongMatch: hasStatutes && ragResult.hasStrongMatch,
            chunksRetrieved: ragResult.chunks.length,
            answerMode,
            validation: null,
            sources: hasStatutes
              ? ragResult.chunks.map((c) => {
                  const excerpt = showsExcerptCard({
                    is_excerpt: c.is_excerpt,
                    text: c.text,
                    text_local: c.text_local,
                  })
                  const sliced = excerpt ? null : legislationChunkPreview(c)
                  const preview = excerpt ? statuteDisplayBody(c) : sliced.preview
                  const fromLocal = excerpt
                    ? (c.text_local ?? "").trim().length > 0
                    : sliced.fromLocal
                  return {
                    law_name_local: c.law_name_local,
                    jurisdiction: c.jurisdiction,
                    article_num: c.article_num,
                    paragraph_num: c.paragraph_num,
                    excerpt,
                    is_excerpt: c.is_excerpt,
                    text_preview: preview,
                    previewIsLocal: fromLocal,
                    unofficialConsolidation: isUnofficialConsolidation(
                      c.jurisdiction,
                      c.law_name_local,
                    ),
                    similarity: Math.round(c.similarity * 1000) / 1000,
                    retrievalChannel: c.retrievalChannel ?? null,
                  }
                })
              : [],
            caseLawSources: caseLawResult.cases.map((c) => ({
              court: c.court,
              case_number: c.case_number,
              decision_date: c.decision_date,
              legal_question: c.legal_question,
              court_position: c.court_position,
              reasoning: c.reasoning,
              headnote: c.headnote,
              outcome: c.outcome,
              keywords: c.keywords,
              related_articles: c.related_articles,
              similarity: Math.round(c.similarity * 1000) / 1000,
            })),
            caseLawConfidence: caseLawResult.confidence,
          }

          ragQueryLogMetadata = {
            ...(contractPlan
              ? {
                  contract_anchor: {
                    type: contractSpec?.documentKey ?? null,
                    anchored: contractPlan.anchored,
                    query: contractPlan.anchored ? contractPlan.query : null,
                    ranges: contractPlan.restrictTo?.length ?? 0,
                    fell_back:
                      "restrictedFellBack" in ragResult
                        ? ragResult.restrictedFellBack === true
                        : false,
                  },
                }
              : {}),
            law_match_channels: summarizeMatchChannelsForLog(ragResult.chunks),
            case_law_match_channels: summarizeMatchChannelsForLog(
              caseLawResult.cases,
            ),
            law_area_inference: summarizeAreaInferenceForLog(
              ragResult.areaInference,
            ),
            case_law_area_inference: summarizeAreaInferenceForLog(
              caseLawResult.areaInference,
            ),
            distill: ragResult.distill ?? null,
          }

          if (featureType === "case_prediction") {
            // Periods come from the obligations act's limitation section, not from retrieval.
            const anchorStarted = Date.now()
            const [anchor, termChunks] = await Promise.all([
              fetchLimitationAnchor(ragJurisdiction),
              fetchLimitationTermChunks(ragJurisdiction),
            ])
            limitationAnchorMs = Date.now() - anchorStarted
            limitationTermChunks = termChunks
            // The user's claim kind, when given, fixes the governing article; anything else is ignored.
            const claim = isLimitationClaimKind(body.limitationClaim) ? body.limitationClaim : null
            limitationFacts = buildLimitationFacts(userPrompt, anchor, new Date(), governingSpec(ragJurisdiction ?? "", claim), ragJurisdiction ?? null, readWireRoleDates(body.limitationDates, userPrompt))
            finalSystemPrompt += `\n\n${formatLimitationFactsBlock(limitationFacts)}`
            // The anchor articles the facts list are sources the answer may cite.
            const periodArticles = new Set(limitationFacts.periods.map((p) => p.article))
            pushAnchorSources(ragMetadata.sources, anchor?.chunks ?? [], periodArticles)
          }

          if (process.env.NODE_ENV !== "production") {
            console.log(
              `[RAG] ${ragJurisdiction} | statute chunks: ${ragResult.chunks.length}` +
                ` | case law: ${caseLawResult.cases.length}` +
                ` | statute conf: ${hasStatutes ? ragResult.confidence : "none"}` +
                ` | case-law conf: ${caseLawResult.confidence}` +
                ` | statute top: ${hasStatutes ? ragResult.topSimilarity.toFixed(3) : "n/a"}` +
                ` | mode: ${answerMode}`,
            )
          }
        }
      } catch (ragError) {
        // In production too: the answer goes out without its legal basis. The class only,
        // because the message can quote the query, which holds client facts.
        console.error("[RAG] retrieval failed (non-blocking)", {
          errorClass: ragError instanceof Error ? ragError.name : typeof ragError,
        })
        // RAG failure is non-blocking. Continue with base prompt.
      }
    }

    let content: string
    let tokensUsed: number
    let costUsd: number
    let contractResult: ContractGenerationResult | null = null
    let contractChecklist: EmploymentGenerationResult["checklist"] = null

    // Covers both branches below, including every contract retry.
    const aiStarted = Date.now()
    if (contractMode && contractSpec) {
      // Employment, from any page: the labour act's content article as a checklist the program
      // checks (lib/employmentChecklist.ts): draft, report, redraft once, name what is still missing.
      const checklist =
        contractSpec.documentKey === "employment" ? employmentChecklist(ragJurisdiction) : null
      const contractOpts = {
        call: (s: string, u: string) => callAI({ systemPrompt: s, userPrompt: u, maxTokens: 8000, jsonMode: true }),
        systemPrompt: finalSystemPrompt,
        userPrompt,
        validation: {
          requiredAmountKeys: contractSpec.requiredAmountKeys,
          requiredDateKeys: contractSpec.requiredDateKeys,
          optionalDateKeys: contractSpec.optionalDateKeys,
          forbidNet: contractSpec.forbidNet,
          // The checklist lets some items be covered by naming the employer's rulebook.
          allowEmployerActs: checklist !== null,
          reflex: contractSpec.reflex,
          reflexAllow: contractSpec.reflexAllow,
          variety: contractSpec.variety,
          euroName: contractSpec.euroName,
        },
        fixed: contractSpec.fixed,
        log: (a: { attempt: number; ok: boolean; errors: string[] }) => {
          if (!a.ok) {
            // Logged in production too: we want to learn which checks trip.
            console.warn(
              `[contract] ${featureType} attempt ${a.attempt} failed validation:`,
              JSON.stringify(a.errors),
            )
          }
        },
      }
      let checklistLog: EmploymentGenerationResult["checklistLog"] = null
      if (checklist) {
        // Every model call is cut CONTRACT_DEADLINE_MS after the request started; what is left of
        // maxDuration covers the response, the log write and a cold start. The redraft starts only
        // with enough time left for one attempt and its report.
        const deadlineAt = requestStarted + CONTRACT_DEADLINE_MS
        const signal = AbortSignal.timeout(Math.max(1, deadlineAt - Date.now()))
        const employment = await generateEmploymentWithChecklist({
          ...contractOpts,
          call: (s, u, sig) => callAI({ systemPrompt: s, userPrompt: u, maxTokens: 8000, jsonMode: true, signal: sig }),
          reportCall: (s, u, sig) => callAI({ systemPrompt: s, userPrompt: u, maxTokens: 4000, jsonMode: true, signal: sig }),
          checklist,
          givenValues: contractSpec.givenValues ?? [],
          signal,
          deadlineAt,
        })
        contractResult = employment
        contractChecklist = employment.checklist
        checklistLog = employment.checklistLog
      } else {
        contractResult = await generateContractDocument(contractOpts)
      }
      content = "document" in contractResult ? JSON.stringify(contractResult.document) : ""
      tokensUsed = contractResult.tokensUsed
      costUsd = contractResult.costUsd
      ragQueryLogMetadata = {
        ...(ragQueryLogMetadata ?? {}),
        contract_validation: contractResult.attempts,
        ...(checklistLog ? { contract_checklist: checklistLog } : {}),
      }
    } else if (featureType === "case_prediction" && limitationFacts) {
      const guarded = await generatePredictionWithGuard({
        call: (s, u) => callAI({ systemPrompt: s, userPrompt: u }),
        systemPrompt: finalSystemPrompt,
        userPrompt,
        facts: limitationFacts,
        outputLanguage: resolvedOutputLanguage,
      })
      content = guarded.content
      tokensUsed = guarded.tokensUsed
      costUsd = guarded.costUsd
      const summary = summarizeLimitationFacts(limitationFacts, guarded.attempts, {
        fallback: guarded.fallback,
        fallbackKinds: guarded.fallbackKinds,
        fallbackRemoved: guarded.fallbackRemoved,
        anchorMs: limitationAnchorMs,
        claimSource: body.limitationClaimSource === "derived" ? "derived" : "user",
      })
      ragMetadata.limitationGuard = summary
      ragQueryLogMetadata = { ...(ragQueryLogMetadata ?? {}), limitation_guard: summary }
      if (guarded.attempts.some((a) => a.errors.length)) {
        // Logged in production too: we want to learn which rules the model breaks.
        console.warn(`[prediction] limitation guard: ${JSON.stringify(guarded.attempts)}`)
      }
    } else {
      const reply = await callAI({
        systemPrompt: finalSystemPrompt,
        userPrompt,
      })
      content = reply.content
      tokensUsed = reply.tokensUsed
      costUsd = reply.costUsd
    }
    const aiMs = Date.now() - aiStarted

    const cleanedContent = contractMode
      ? content
      : content
      // Remove redundant defined-term repetition like: Sporazum ("Sporazum") / Sporazum (“Sporazum”)
      .replace(
        /\b(\p{L}{2,})\s*\(\s*(["“”'])\1\2\s*\)/gu,
        "$1"
      )
      // Remove defined-term parentheticals like: (dalje u tekstu: Ugovor) / (u daljem tekstu: Ugovor) / (v nadaljevanju: ...)
      .replace(
        /\s*\(\s*(dalje u tekstu|u daljem tekstu|u daljnjem tekstu|u nastavku|u daljem delu|v nadaljevanju)\s*:\s*[^)]*\)/giu,
        ""
      )
      // Strip Markdown emphasis and headings (AI should output plain text)
      .replace(/\*\*(.*?)\*\*/gs, "$1")
      .replace(/\*(.*?)\*/gs, "$1")
      .replace(/(^|\n)#{1,6}\s+/g, "$1")

    if (featureType === "case_prediction" && limitationTermChunks.length > 0 && content) {
      // The program's limitation sentence cites the invocation article ("čl. 360 st. 3"), the
      // waiver ("čl. 366") and suspension and interruption as ranges ("čl. 387–393"): the ones
      // the answer cites are sources, like the period articles.
      pushAnchorSources(ragMetadata.sources, limitationTermChunks, new Set(extractArticleReferences(content)))
    }

    if (ragMetadata.chunksRetrieved > 0 && content) {
      const chunksForValidation: LegalChunk[] = ragMetadata.sources.map((s) => ({
        id: "",
        jurisdiction: body.jurisdiction ?? "",
        law_name: s.law_name_local,
        law_name_local: s.law_name_local,
        law_category: "",
        article_num: s.article_num,
        paragraph_num: s.paragraph_num,
        text: s.text_preview,
        text_local: null,
        is_excerpt: s.is_excerpt,
        source_url: null,
        similarity: s.similarity,
      }))

      ragMetadata.validation = validateCitations(
        content,
        chunksForValidation,
        ragMetadata.answerMode
      )

      if (process.env.NODE_ENV !== "production") {
        console.log(
          `[RAG] validation: valid=${ragMetadata.validation.valid}` +
          ` | invalid: [${ragMetadata.validation.invalidCitations.join(", ")}]` +
          ` | missing: [${ragMetadata.validation.missingCitations.join(", ")}]`
        )
      }
    }

    if (ragMetadata.chunksRetrieved > 0) {
      try {
        await supabaseAdmin.from("rag_query_logs").insert({
          user_id: user.id,
          jurisdiction: body.jurisdiction ?? null,
          feature_type: featureType,
          query_preview: userPrompt.slice(0, 200),
          top_similarity: ragMetadata.topSimilarity,
          confidence: ragMetadata.confidence,
          answer_mode: ragMetadata.answerMode,
          chunks_retrieved: ragMetadata.chunksRetrieved,
          valid_citations: ragMetadata.validation?.valid ?? null,
          invalid_citations:
            ragMetadata.validation?.invalidCitations ?? [],
          // From the start of the request, through retrieval and the AI call,
          // to this insert: the time measured against maxDuration.
          response_time_ms: Date.now() - requestStarted,
          metadata: {
            ...(ragQueryLogMetadata ?? {}),
            // An answer may cite nothing and still be valid; this tells the two apart.
            cited_articles: ragMetadata.validation?.citedArticles.length ?? null,
            timing: {
              statute_ms: statuteMs,
              case_law_ms: caseLawMs,
              ai_ms: aiMs,
              statute: statuteTiming,
            },
          },
        } as never)
      } catch (logError) {
        if (process.env.NODE_ENV !== "production") {
          console.error("[RAG] log write failed:", logError)
        }
      }
    }

    try {
      const usageRow: TablesInsert<"usage_stats"> = {
        user_id: user.id,
        law_firm_id: lawFirmId,
        feature_type: featureType,
        tokens_used: tokensUsed,
        cost_usd: costUsd,
        entity_type: entityType ?? null,
        entity_id: entityId ?? null,
        model_used: CHAT_MODEL,
        // usage_date is GENERATED ALWAYS ((created_at)::date); passing it
        // explicitly raises 428C9 and silently broke all usage tracking
        // (including daily-limit enforcement). Let Postgres derive it.
      }
      // Insert is allowed at runtime; generated Insert typing can resolve to `never` for this table.
      const { error: usageError } = await supabase
        .from("usage_stats")
        .insert(usageRow as never)
      if (usageError) {
        // eslint-disable-next-line no-console
        console.error("[ai] usage_stats insert failed", {
          code: (usageError as { code?: string }).code,
          message: usageError.message,
          details: (usageError as { details?: string }).details,
        })
      }
    } catch (err) {
      // Never block the response on logging, but surface it loudly.
      // eslint-disable-next-line no-console
      console.error(
        "[ai] usage_stats logging threw",
        err instanceof Error ? err.message : String(err),
      )
    }

    if (contractResult && !contractResult.ok) {
      return Response.json(
        {
          error: "contract_validation_failed",
          details: "errors" in contractResult ? contractResult.errors : [],
          rag: ragMetadata,
        },
        { status: 422 },
      )
    }

    return Response.json(
      {
        content: cleanedContent,
        ...(contractResult && "document" in contractResult ? { document: contractResult.document } : {}),
        ...(contractChecklist ? { checklist: contractChecklist } : {}),
        tokensUsed,
        costUsd,
        rag: ragMetadata,
      },
      { status: 200 }
    )
  } catch (error) {
    if (error instanceof OpenAIConfigError) {
      return Response.json(
        { error: "AI configuration error", code: "ai_unavailable" },
        { status: 503 }
      )
    }

    if (error instanceof OpenAICallError) {
      // lib/openai.ts has logged the cause. The page translates the code.
      if (error.kind === "timeout") {
        return Response.json({ error: "AI service error", code: "ai_timeout" }, { status: 504 })
      }
      return error.kind === "bad_request" || error.kind === "other"
        ? Response.json({ error: "AI service error", code: "ai_failed" }, { status: 500 })
        : Response.json({ error: "AI service error", code: "ai_unavailable" }, { status: 503 })
    }

    console.error("[ai] unexpected error", {
      errorClass: error instanceof Error ? error.name : typeof error,
    })

    return Response.json(
      { error: "Internal server error" },
      { status: 500 }
    )
  }
}


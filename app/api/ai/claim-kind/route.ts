/**
 * POST { facts, context, jurisdiction } -> { kind, basis, withheld, dates, ms }
 *
 * `dates`: the start dates by role (maturity, knowledge, damage arising), each with the quotes it rests
 * on, for the form's start-date fields (lib/limitationDates.ts). Logged by role only, never the dates.
 *
 * Derives the kind of claim for the prediction form's pre-fill (lib/claimKindDerivation.ts).
 * Same sign-in and paid-plan rule as /api/ai case_prediction. Every model call is logged in
 * usage_stats as feature "claim_kind_derivation" (model, tokens, cost, outcome, latency), so its
 * cost is visible; /api/ai leaves that feature out of the daily cap, because the form fires on a
 * debounce. The facts are never logged.
 */
import { NextRequest } from "next/server"
import { callAI } from "@/lib/openai"
import { createClient } from "@/lib/supabase/server"
import { getSubscriptionContextForUser } from "@/app/(app)/dashboard/lib/getEntitlementPlan"
import type { TablesInsert } from "@/lib/supabase/types"
import {
  CLAIM_KIND_MIN_FACTS,
  CLAIM_KIND_SYSTEM_PROMPT,
  buildClaimKindUserPrompt,
  parseClaimKind,
  type ClaimKindDerivation,
} from "@/lib/claimKindDerivation"
import { parseCaseDates } from "@/lib/predictionLimitation"

export const maxDuration = 20

const MODEL = "gpt-4o" // lib/openai.ts callAI

const MAX_CHARS = 8000

export async function POST(req: NextRequest) {
  const started = Date.now()
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 })

  let body: { facts?: unknown; context?: unknown; jurisdiction?: unknown }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  const facts = typeof body.facts === "string" ? body.facts.slice(0, MAX_CHARS) : ""
  const context = typeof body.context === "string" ? body.context.slice(0, MAX_CHARS) : ""
  // The commercial article's parties differ by act (lib/claimKindDerivation.ts decideSale).
  const jurisdiction = typeof body.jurisdiction === "string" ? body.jurisdiction.slice(0, 40) : null

  const { planId, lawFirmId } = await getSubscriptionContextForUser(supabase, user.id)
  if (planId === "free") {
    return Response.json({ error: "This feature requires a paid plan." }, { status: 403 })
  }

  let result: ClaimKindDerivation
  let usage: { tokensUsed: number; costUsd: number } | null = null
  if (facts.trim().length < CLAIM_KIND_MIN_FACTS) {
    result = { kind: null, basis: null, withheld: "facts_too_short" }
  } else {
    try {
      const { content, tokensUsed, costUsd } = await callAI({
        systemPrompt: CLAIM_KIND_SYSTEM_PROMPT,
        userPrompt: buildClaimKindUserPrompt(facts, context),
        maxTokens: 450,
        jsonMode: true,
        temperature: 0,
      })
      usage = { tokensUsed, costUsd }
      // A start date after the filing date is not a start date.
      const filings = parseCaseDates(`${facts}\n${context}`).dates.filter((d) => d.filing)
      const filing = filings.length ? filings[filings.length - 1]! : null
      result = parseClaimKind(content, facts, context, jurisdiction, filing)
    } catch {
      result = { kind: null, basis: null, withheld: "call_failed" }
    }
  }
  const ms = Date.now() - started
  const modelCalled = result.withheld !== "facts_too_short"
  if (modelCalled) {
    try {
      const row: TablesInsert<"usage_stats"> = {
        user_id: user.id,
        law_firm_id: lawFirmId,
        feature_type: "claim_kind_derivation",
        tokens_used: usage?.tokensUsed ?? null,
        cost_usd: usage?.costUsd ?? null,
        entity_type: null,
        entity_id: null,
        model_used: MODEL,
        // usage_date is GENERATED ALWAYS ((created_at)::date): do not pass it.
        metadata: { outcome: result.kind ?? "withheld", withheld: result.withheld, ms, jurisdiction, ...(result.report ?? {}), dateRoles: Object.keys(result.dates ?? {}) },
      }
      // Same cast as /api/ai: the generated Insert type can resolve to never for this table.
      const { error } = await supabase.from("usage_stats").insert(row as never)
      if (error) console.error("[claim-kind] usage_stats insert failed", { code: (error as { code?: string }).code, message: error.message })
    } catch (err) {
      console.error("[claim-kind] usage_stats logging threw", err instanceof Error ? err.message : String(err))
    }
  }
  console.info(`[prediction] claim kind ${result.kind ?? `withheld:${result.withheld}`} ${ms}ms`)
  return Response.json({ ...result, ms })
}

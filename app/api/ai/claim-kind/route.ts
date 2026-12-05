/**
 * POST { facts, context } -> { kind, basis, withheld, ms }
 *
 * Derives the kind of claim for the prediction form's pre-fill (lib/claimKindDerivation.ts).
 * Same sign-in and paid-plan rule as /api/ai case_prediction. Not counted in usage_stats: a
 * prediction still costs one daily call. Logs the outcome and timing, never the facts.
 */
import { NextRequest } from "next/server"
import { callAI } from "@/lib/openai"
import { createClient } from "@/lib/supabase/server"
import { getSubscriptionContextForUser } from "@/app/dashboard/lib/getEntitlementPlan"
import {
  CLAIM_KIND_MIN_FACTS,
  CLAIM_KIND_SYSTEM_PROMPT,
  buildClaimKindUserPrompt,
  parseClaimKind,
  type ClaimKindDerivation,
} from "@/lib/claimKindDerivation"

export const maxDuration = 20

const MAX_CHARS = 8000

export async function POST(req: NextRequest) {
  const started = Date.now()
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 })

  let body: { facts?: unknown; context?: unknown }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  const facts = typeof body.facts === "string" ? body.facts.slice(0, MAX_CHARS) : ""
  const context = typeof body.context === "string" ? body.context.slice(0, MAX_CHARS) : ""

  const { planId } = await getSubscriptionContextForUser(supabase, user.id)
  if (planId === "free") {
    return Response.json({ error: "This feature requires a paid plan." }, { status: 403 })
  }

  let result: ClaimKindDerivation
  if (facts.trim().length < CLAIM_KIND_MIN_FACTS) {
    result = { kind: null, basis: null, withheld: "facts_too_short" }
  } else {
    try {
      const { content } = await callAI({
        systemPrompt: CLAIM_KIND_SYSTEM_PROMPT,
        userPrompt: buildClaimKindUserPrompt(facts, context),
        maxTokens: 120,
        jsonMode: true,
        temperature: 0,
      })
      result = parseClaimKind(content, facts, context)
    } catch {
      result = { kind: null, basis: null, withheld: "call_failed" }
    }
  }
  const ms = Date.now() - started
  console.info(`[prediction] claim kind ${result.kind ?? `withheld:${result.withheld}`} ${ms}ms`)
  return Response.json({ ...result, ms })
}

import { NextRequest } from "next/server"

import { getEntitlementPlanForUser } from "@/app/(app)/dashboard/lib/getEntitlementPlan"
import {
  matchClients,
  matchContracts,
  matchPredictions,
  type ClientRow,
  type ConflictCheckResults,
  type ConflictSource,
  type ContractRow,
  type PredictionRow,
} from "@/lib/conflictCheck"
import { parseNameQuery } from "@/lib/nameMatch"
import { createClient } from "@/lib/supabase/server"

type Db = Awaited<ReturnType<typeof createClient>>

const PAGE = 1000

/**
 * Every row the lawyer can see, not the first page. Matching runs here and not in the database, because
 * the database compares letter by letter. A short read must fail: it would look like "no matches".
 */
async function readAll<Row>(
  supabase: Db,
  table: ConflictSource,
  columns: string,
  scopeOr: string
): Promise<Row[]> {
  const rows: Row[] = []
  let total = 0
  do {
    const { data, count, error } = await supabase
      .from(table)
      .select(columns, { count: "exact" })
      .is("deleted_at", null)
      .or(scopeOr)
      .order("created_at", { ascending: false })
      .order("id")
      .range(rows.length, rows.length + PAGE - 1)
    if (error) throw new Error(`${table}: ${error.message}`)
    total = count ?? 0
    if (!data?.length) break
    rows.push(...(data as unknown as Row[]))
  } while (rows.length < total)
  if (rows.length < total) throw new Error(`${table}: read ${rows.length} of ${total}`)
  return rows
}

function buildSummary(results: ConflictCheckResults): string {
  const c = results.matches.clients.length
  const k = results.matches.contracts.length
  const p = results.matches.case_predictions.length
  if (c + k + p === 0) return "No matches found."
  const parts = [
    c ? `${c} client match${c === 1 ? "" : "es"}` : null,
    k ? `${k} contract match${k === 1 ? "" : "es"}` : null,
    p ? `${p} case match${p === 1 ? "" : "es"}` : null,
  ].filter(Boolean)
  return `Matches to review: ${parts.join(", ")}.`
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 })

  const body = (await req.json().catch(() => null)) as
    | {
        query?: string
        details?: Record<string, unknown> | null
        override?: boolean
        overrideConfirmed?: boolean
        overrideReason?: string | null
      }
    | null

  const rawQuery = (body?.query ?? "").toString()
  const query = parseNameQuery(rawQuery)
  const normalized = query.email ?? query.words.join(" ")
  if (!normalized) {
    return Response.json({ error: "Missing search query" }, { status: 400 })
  }

  const { data: profileRaw, error: profileErr } = await supabase
    .from("user_profiles")
    .select("law_firm_id")
    .eq("id", user.id)
    .is("deleted_at", null)
    .maybeSingle()

  if (profileErr) {
    return Response.json({ error: "Failed to resolve scope" }, { status: 500 })
  }

  const lawFirmId =
    profileRaw && typeof (profileRaw as any).law_firm_id === "string"
      ? ((profileRaw as any).law_firm_id as string)
      : null

  const scopeOr = lawFirmId
    ? `user_id.eq.${user.id},law_firm_id.eq.${lawFirmId}`
    : `user_id.eq.${user.id}`

  let clients: ClientRow[]
  let contracts: ContractRow[]
  let predictions: PredictionRow[]
  try {
    ;[clients, contracts, predictions] = await Promise.all([
      readAll<ClientRow>(supabase, "clients", "id, name, company_name, email, created_at", scopeOr),
      readAll<ContractRow>(
        supabase,
        "contracts",
        "id, title, contract_type, created_at, party_names",
        scopeOr
      ),
      readAll<PredictionRow>(
        supabase,
        "case_predictions",
        "id, case_name, case_type, jurisdiction, created_at, case_facts",
        scopeOr
      ),
    ])
  } catch (err) {
    console.error("[conflict-check] read failed", err instanceof Error ? err.message : String(err))
    return Response.json({ error: "Search failed" }, { status: 500 })
  }

  const clientMatches = matchClients(clients, query)
  const contractMatches = matchContracts(contracts, query)
  const predictionMatches = matchPredictions(predictions, query)

  const results: ConflictCheckResults = {
    status:
      clientMatches.length || contractMatches.length || predictionMatches.length
        ? "conflict"
        : "clear",
    query: { raw: rawQuery, normalized },
    searched: {
      clients: clients.length,
      contracts: contracts.length,
      case_predictions: predictions.length,
    },
    matches: {
      clients: clientMatches,
      contracts: contractMatches,
      case_predictions: predictionMatches,
    },
  }

  const resultsSummary = buildSummary(results)
  const hasConflict = results.status === "conflict"

  const override = Boolean(body?.override)
  const overrideConfirmed = Boolean(body?.overrideConfirmed)
  const overrideReason =
    typeof body?.overrideReason === "string" && body.overrideReason.trim()
      ? body.overrideReason.trim()
      : null

  const { data: logRow, error: logErr } = await supabase
    .from("conflict_checks")
    .insert({
      user_id: user.id,
      law_firm_id: lawFirmId,
      search_query: rawQuery,
      normalized_query: normalized,
      search_details: body?.details ?? null,
      results: results as unknown as never,
      results_summary: resultsSummary,
      has_conflict: hasConflict,
      override,
      override_confirmed: overrideConfirmed,
      override_reason: overrideReason,
    } as never)
    .select("id, created_at")
    .maybeSingle()

  if (logErr) {
    return Response.json(
      { error: "Failed to log conflict check", details: logErr.message },
      { status: 500 }
    )
  }

  return Response.json({
    results,
    log: logRow ? { id: (logRow as any).id, created_at: (logRow as any).created_at } : null,
  })
}

export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 })

  const planId = await getEntitlementPlanForUser(supabase, user.id)
  const canViewHistory = planId === "professional" || planId === "firm"
  if (!canViewHistory) {
    return Response.json({ error: "History is not enabled on your plan" }, { status: 403 })
  }

  const { data: profileRaw } = await supabase
    .from("user_profiles")
    .select("law_firm_id")
    .eq("id", user.id)
    .is("deleted_at", null)
    .maybeSingle()

  const lawFirmId =
    profileRaw && typeof (profileRaw as any).law_firm_id === "string"
      ? ((profileRaw as any).law_firm_id as string)
      : null

  const base = supabase
    .from("conflict_checks")
    .select(
      // The stored results_summary is not sent: in checks from before December 2026 it is a verdict.
      "id, created_at, search_query, has_conflict, override, searched:results->searched"
    )
    .order("created_at", { ascending: false })
    .limit(120)

  const scoped = lawFirmId
    ? base.or(`law_firm_id.eq.${lawFirmId},user_id.eq.${user.id}`)
    : base.eq("user_id", user.id)

  const { data, error } = await scoped
  if (error) {
    return Response.json({ error: "Failed to load history" }, { status: 500 })
  }

  return Response.json({ items: data ?? [] })
}


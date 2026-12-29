import { NextRequest } from "next/server"

import { getEntitlementPlanForUser } from "@/app/(app)/dashboard/lib/getEntitlementPlan"
import {
  CONFLICT_SOURCES,
  formerClients,
  matchClients,
  matchContracts,
  matchDocuments,
  matchIntake,
  matchPredictions,
  matchTitled,
  type ClientLogRow,
  type ClientRow,
  type ConflictCheckResults,
  type ContractRow,
  type DocumentRow,
  type IntakeRow,
  type PredictionRow,
  type TitledRow,
} from "@/lib/conflictCheck"
import { parseNameQuery } from "@/lib/nameMatch"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

type Db = Awaited<ReturnType<typeof createClient>>

const PAGE = 1000

type Read = {
  table: string
  columns: string
  scope: string
  /** Which side of deleted_at to read. Left out: both, or the table has no such column. */
  deleted?: boolean
  actions?: string[]
  newestBy?: string
}

/**
 * Every row in scope, not the first page. Matching runs here and not in the database, because the
 * database compares letter by letter. A short read must fail: it would look like "no matches".
 */
async function readAll<Row>(db: Db, read: Read): Promise<Row[]> {
  const rows: Row[] = []
  let total = 0
  do {
    let q = db
      .from(read.table as "clients")
      .select(read.columns, { count: "exact" })
      .or(read.scope)
    if (read.deleted === false) q = q.is("deleted_at", null)
    if (read.deleted === true) q = q.not("deleted_at", "is", null)
    if (read.actions) q = q.in("action" as "id", read.actions)
    const { data, count, error } = await q
      .order((read.newestBy ?? "created_at") as "created_at", { ascending: false })
      .order("id")
      .range(rows.length, rows.length + PAGE - 1)
    if (error) throw new Error(`${read.table}: ${error.message}`)
    total = count ?? 0
    if (!data?.length) break
    rows.push(...(data as unknown as Row[]))
  } while (rows.length < total)
  if (rows.length < total) throw new Error(`${read.table}: read ${rows.length} of ${total}`)
  return rows
}

/**
 * Live rows as the lawyer, under the access rules. Deleted rows are hidden from everyone by those rules,
 * so they are read with the service key, within the same user and firm.
 */
async function readWithDeleted<Row>(supabase: Db, table: string, columns: string, scope: string): Promise<Row[]> {
  const read = { table, columns: `${columns}, deleted_at`, scope }
  const [live, deleted] = await Promise.all([
    readAll<Row>(supabase, { ...read, deleted: false }),
    readAll<Row>(supabaseAdmin as unknown as Db, { ...read, deleted: true }),
  ])
  return [...live, ...deleted]
}

function buildSummary(results: ConflictCheckResults): string {
  const parts = CONFLICT_SOURCES.filter((s) => results.matches[s].length).map(
    (s) => `${s} ${results.matches[s].length}`
  )
  return parts.length ? `Matches to review: ${parts.join(", ")}.` : "No matches found."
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

  // Read with the service key so that a deleted account is told apart from one without a profile.
  const { data: profileRaw, error: profileErr } = await supabaseAdmin
    .from("user_profiles")
    .select("law_firm_id, deleted_at")
    .eq("id", user.id)
    .maybeSingle()

  if (profileErr) {
    return Response.json({ error: "Failed to resolve scope" }, { status: 500 })
  }
  // The privacy page promises deletion once the account is deleted: from then on nothing is searched.
  if (profileRaw && (profileRaw as { deleted_at: string | null }).deleted_at) {
    return Response.json({ error: "Account deleted" }, { status: 403 })
  }

  const lawFirmId =
    profileRaw && typeof (profileRaw as any).law_firm_id === "string"
      ? ((profileRaw as any).law_firm_id as string)
      : null

  const scopeOr = lawFirmId
    ? `user_id.eq.${user.id},law_firm_id.eq.${lawFirmId}`
    : `user_id.eq.${user.id}`

  const ownOnly = `user_id.eq.${user.id}`

  let clients: ClientRow[]
  let clientLog: ClientLogRow[]
  let intake: IntakeRow[]
  let matters: TitledRow[]
  let contracts: ContractRow[]
  let documents: DocumentRow[]
  let deadlines: TitledRow[]
  let predictions: PredictionRow[]
  try {
    ;[clients, clientLog, intake, matters, contracts, documents, deadlines, predictions] = await Promise.all([
      readWithDeleted<ClientRow>(supabase, "clients", "id, name, company_name, email, created_at", scopeOr),
      readAll<ClientLogRow>(supabaseAdmin as unknown as Db, {
        table: "audit_logs",
        columns: "id, action, entity_id, description, metadata, created_at",
        scope: scopeOr,
        actions: ["client.created", "client.deleted"],
      }),
      // Intake answers and deadlines belong to one lawyer, not to the firm, on their own pages too.
      readAll<IntakeRow>(supabase, {
        table: "intake_submissions",
        columns: "id, submitted_at, data",
        scope: ownOnly,
        newestBy: "submitted_at",
      }),
      readWithDeleted<TitledRow>(supabase, "matters", "id, title, description, created_at", scopeOr),
      readWithDeleted<ContractRow>(
        supabase,
        "contracts",
        "id, title, contract_type, created_at, party_names",
        scopeOr
      ),
      readWithDeleted<DocumentRow>(
        supabase,
        "documents",
        "id, title, document_type, created_at, form:generation_params->formValues",
        scopeOr
      ),
      readAll<TitledRow>(supabase, {
        table: "deadlines",
        columns: "id, title, description, created_at, deleted_at",
        scope: ownOnly,
      }),
      readWithDeleted<PredictionRow>(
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

  const allClients = [...clients, ...formerClients(clientLog, clients)]
  const matches: ConflictCheckResults["matches"] = {
    clients: matchClients(allClients, query),
    intake_submissions: matchIntake(intake, query),
    matters: matchTitled("matters", matters, query),
    contracts: matchContracts(contracts, query),
    documents: matchDocuments(documents, query),
    deadlines: matchTitled("deadlines", deadlines, query),
    case_predictions: matchPredictions(predictions, query),
  }

  const results: ConflictCheckResults = {
    status: CONFLICT_SOURCES.some((source) => matches[source].length) ? "conflict" : "clear",
    query: { raw: rawQuery, normalized },
    searched: {
      clients: allClients.length,
      intake_submissions: intake.length,
      matters: matters.length,
      contracts: contracts.length,
      documents: documents.length,
      deadlines: deadlines.length,
      case_predictions: predictions.length,
    },
    searchedDeleted: [allClients, matters, contracts, documents, deadlines, predictions]
      .flat()
      .filter((row) => row.deleted_at).length,
    matches,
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


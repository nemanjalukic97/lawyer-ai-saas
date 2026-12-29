import { findInProse, matchesEmail, matchesName, type NameQuery, type ProseMatch } from "./nameMatch"

/** In the order the page shows them. An intake answer comes second: that person may appear nowhere else. */
export const CONFLICT_SOURCES = [
  "clients",
  "intake_submissions",
  "matters",
  "contracts",
  "documents",
  "deadlines",
  "case_predictions",
] as const

export type ConflictSource = (typeof CONFLICT_SOURCES)[number]

export type ConflictMatch = {
  source: ConflictSource
  id: string
  title: string
  subtitle?: string | null
  /** Translation keys for the kind of record, so the page can name it in the lawyer's language. */
  labels?: string[]
  createdAt?: string | null
  /** Set when the lawyer deleted the record: a former client, a deleted contract. */
  deletedAt?: string | null
  context?: string | null
}

export type ConflictCheckResults = {
  status: "clear" | "conflict"
  query: { raw: string; normalized: string }
  /** How many records of each kind the name was compared with, deleted ones included. Absent in the oldest checks. */
  searched?: Record<ConflictSource, number>
  /** How many of those were deleted records. */
  searchedDeleted?: number
  matches: Record<ConflictSource, ConflictMatch[]>
}

export type ClientRow = {
  id: string
  name: string | null
  company_name: string | null
  email: string | null
  created_at: string | null
  deleted_at: string | null
}

export type ContractRow = {
  id: string
  title: string | null
  contract_type: string | null
  created_at: string | null
  deleted_at: string | null
  party_names: unknown
}

export type PredictionRow = {
  id: string
  case_name: string | null
  case_type: string | null
  jurisdiction: string | null
  created_at: string | null
  deleted_at: string | null
  case_facts: string | null
}

/** A matter or a deadline. */
export type TitledRow = {
  id: string
  title: string | null
  description: string | null
  created_at: string | null
  deleted_at: string | null
}

export type DocumentRow = {
  id: string
  title: string | null
  document_type: string | null
  created_at: string | null
  deleted_at: string | null
  /** generation_params.formValues: what the lawyer typed into the Generate form. */
  form: unknown
}

export type IntakeRow = {
  id: string
  submitted_at: string | null
  data: unknown
}

/** An activity-log entry about a client. */
export type ClientLogRow = {
  action: string
  entity_id: string | null
  description: string | null
  metadata: unknown
  created_at: string | null
}

function excerpt(text: string, { start, end }: ProseMatch, radius = 80): string {
  const from = Math.max(0, start - radius)
  const to = Math.min(text.length, end + radius)
  return `${from > 0 ? "…" : ""}${text.slice(from, to).trim()}${to < text.length ? "…" : ""}`
}

function labels(group: string, value: string | null): string[] {
  return value ? [`${group}.${value}`] : []
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null
}

/**
 * Deleting a client erases the row, so a former client is read from the activity log: the name from the
 * entry about the deletion, the company and e-mail from there or from the entry about the creation.
 */
export function formerClients(log: ClientLogRow[], clients: ClientRow[]): ClientRow[] {
  const known = new Set(clients.map((r) => r.id))
  const created = new Map(log.filter((r) => r.action === "client.created").map((r) => [r.entity_id, r]))
  return log.flatMap((r) => {
    if (r.action !== "client.deleted" || !r.entity_id || known.has(r.entity_id)) return []
    known.add(r.entity_id)
    const before = created.get(r.entity_id)
    const now = record(r.metadata)
    const then = record(before?.metadata)
    return [
      {
        id: r.entity_id,
        name: r.description,
        company_name: text(now.company_name) ?? text(then.company_name),
        email: text(now.email) ?? text(then.email),
        created_at: before?.created_at ?? null,
        deleted_at: r.created_at,
      },
    ]
  })
}

/** Generate has named its party fields party1, party1FullName, employerName… over time; never the addresses. */
const PARTY_FIELD = /^party\d+(FullName)?$|Name$/

function partyNames(value: unknown): string[] {
  if (typeof value === "string") return [value]
  if (!value || typeof value !== "object") return []
  return Object.values(value).flatMap(partyNames)
}

export function matchClients(rows: ClientRow[], query: NameQuery): ConflictMatch[] {
  return rows
    .filter((r) => matchesName(r.name, query) || matchesName(r.company_name, query) || matchesEmail(r.email, query))
    .map((r) => ({
      source: "clients",
      id: r.id,
      title: r.name ?? r.company_name ?? "",
      subtitle: r.company_name || r.email,
      createdAt: r.created_at,
      deletedAt: r.deleted_at,
    }))
}

export function matchContracts(rows: ContractRow[], query: NameQuery): ConflictMatch[] {
  return rows.flatMap((r) => {
    const parties = partyNames(r.party_names).filter((name) => matchesName(name, query))
    if (parties.length === 0 && !findInProse(r.title, query)) return []
    return [
      {
        source: "contracts" as const,
        id: r.id,
        title: r.title ?? "",
        labels: labels("contracts.contractTypes", r.contract_type),
        createdAt: r.created_at,
        deletedAt: r.deleted_at,
        context: parties.join(", ") || null,
      },
    ]
  })
}

export function matchPredictions(rows: PredictionRow[], query: NameQuery): ConflictMatch[] {
  return rows.flatMap((r) => {
    const inFacts = findInProse(r.case_facts, query)
    if (!inFacts && !findInProse(r.case_name, query)) return []
    return [
      {
        source: "case_predictions" as const,
        id: r.id,
        title: r.case_name ?? "",
        labels: [
          ...labels("predictions.caseTypes", r.case_type),
          ...labels("predictions.jurisdictions", r.jurisdiction),
        ],
        createdAt: r.created_at,
        deletedAt: r.deleted_at,
        context: inFacts && r.case_facts ? excerpt(r.case_facts, inFacts) : null,
      },
    ]
  })
}

export function matchTitled(source: "matters" | "deadlines", rows: TitledRow[], query: NameQuery): ConflictMatch[] {
  return rows.flatMap((r) => {
    const inDescription = findInProse(r.description, query)
    if (!inDescription && !matchesName(r.title, query) && !findInProse(r.title, query)) return []
    return [
      {
        source,
        id: r.id,
        title: r.title ?? "",
        createdAt: r.created_at,
        deletedAt: r.deleted_at,
        context: inDescription && r.description ? excerpt(r.description, inDescription) : null,
      },
    ]
  })
}

/** Party fields and title only: the text of a generated document is not read. */
export function matchDocuments(rows: DocumentRow[], query: NameQuery): ConflictMatch[] {
  return rows.flatMap((r) => {
    const parties = [
      ...new Set(
        Object.entries(record(r.form))
          .filter(([key, value]) => PARTY_FIELD.test(key) && matchesName(text(value), query))
          .map(([, value]) => String(value).trim())
      ),
    ]
    if (parties.length === 0 && !findInProse(r.title, query)) return []
    return [
      {
        source: "documents" as const,
        id: r.id,
        title: r.title ?? "",
        labels: labels("generate.documentTypes", r.document_type),
        createdAt: r.created_at,
        deletedAt: r.deleted_at,
        context: parties.join(", ") || null,
      },
    ]
  })
}

export function matchIntake(rows: IntakeRow[], query: NameQuery): ConflictMatch[] {
  return rows.flatMap((r) => {
    const data = record(r.data)
    const name = text(data.full_name) ?? text(data.name)
    const company = text(data.company)
    const email = text(data.email)
    // The other side is named in the description of the matter.
    const prose = [text(data.matter_description), text(data.notes)].filter((v) => v !== null)
    const at = prose.flatMap((value) => {
      const hit = findInProse(value, query)
      return hit ? [excerpt(value, hit)] : []
    })
    if (at.length === 0 && !matchesName(name, query) && !matchesName(company, query) && !matchesEmail(email, query)) {
      return []
    }
    return [
      {
        source: "intake_submissions" as const,
        id: r.id,
        title: name ?? email ?? "",
        subtitle: company ?? email,
        createdAt: r.submitted_at,
        context: at.join(" ") || null,
      },
    ]
  })
}

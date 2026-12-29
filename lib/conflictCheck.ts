import { findInProse, matchesEmail, matchesName, type NameQuery, type ProseMatch } from "./nameMatch"

export type ConflictSource = "clients" | "contracts" | "case_predictions"

export type ConflictMatch = {
  source: ConflictSource
  id: string
  title: string
  subtitle?: string | null
  /** Translation keys for the kind of record, so the page can name it in the lawyer's language. */
  labels?: string[]
  createdAt?: string | null
  context?: string | null
}

export type ConflictCheckResults = {
  status: "clear" | "conflict"
  query: { raw: string; normalized: string }
  /** How many records of each kind the name was compared with. Absent in checks logged before this existed. */
  searched?: Record<ConflictSource, number>
  matches: Record<ConflictSource, ConflictMatch[]>
}

export type ClientRow = {
  id: string
  name: string | null
  company_name: string | null
  email: string | null
  created_at: string | null
}

export type ContractRow = {
  id: string
  title: string | null
  contract_type: string | null
  created_at: string | null
  party_names: unknown
}

export type PredictionRow = {
  id: string
  case_name: string | null
  case_type: string | null
  jurisdiction: string | null
  created_at: string | null
  case_facts: string | null
}

function excerpt(text: string, { start, end }: ProseMatch, radius = 80): string {
  const from = Math.max(0, start - radius)
  const to = Math.min(text.length, end + radius)
  return `${from > 0 ? "…" : ""}${text.slice(from, to).trim()}${to < text.length ? "…" : ""}`
}

function labels(group: string, value: string | null): string[] {
  return value ? [`${group}.${value}`] : []
}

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
        context: inFacts && r.case_facts ? excerpt(r.case_facts, inFacts) : null,
      },
    ]
  })
}

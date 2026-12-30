import type { CaseLawAppendix } from "@/lib/contractDocument"
import type { CaseLawSource } from "@/types/rag"

const MIN_SIMILARITY = 0.25
const MAX_CASES = 5
const COURT_POSITION_MAX = 500

export function formatDecisionDateDDMMYYYY(value: string | null): string {
  if (!value) return "—"
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  const day = String(d.getDate()).padStart(2, "0")
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const year = d.getFullYear()
  return `${day}.${month}.${year}`
}

export function truncateCourtPosition(
  text: string,
  maxLen = COURT_POSITION_MAX,
): string {
  const trimmed = text.trim()
  if (trimmed.length <= maxLen) return trimmed
  return `${trimmed.slice(0, maxLen)}...`
}

/** The rulings shown under a generated document. Null when none is similar enough. */
export function buildCaseLawAppendix(
  sources: CaseLawSource[],
  options: { title: string; note: string; basedOn: string },
): CaseLawAppendix | null {
  const cases = sources
    .filter((c) => c.similarity >= MIN_SIMILARITY)
    .slice(0, MAX_CASES)

  if (cases.length === 0) return null

  return {
    title: options.title,
    note: options.note,
    cases: cases.map((c) => ({
      heading: `${c.court} | ${c.case_number} | ${formatDecisionDateDDMMYYYY(c.decision_date)}`,
      text: truncateCourtPosition(c.court_position ?? ""),
    })),
    basedOn: options.basedOn.replace("{count}", String(cases.length)),
  }
}

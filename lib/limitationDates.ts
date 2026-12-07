/**
 * The dates that start limitation periods, by role (decided 2026-12-07; acceptance
 * docs/prediction-start-dates-acceptance-2026-12-07.md).
 *
 * Read from the stored acts (2026-12-06):
 *  - maturity: the general start rule, the day after the creditor could first demand performance
 *    (SRB/RS/FBiH 361, HR 215, MNE 370, SLO 336). It starts the general, rent, court-established and
 *    commercial periods.
 *  - knowledge: damages, 3 years from when the injured party learned of the damage AND of who caused
 *    it (376 / 230 / 385 / 352 st. 1). Both facts are needed: the later of the two dates.
 *  - damageArose: damages, 5 years from when the damage arose (same articles, st. 1) — not the event
 *    that caused it, when the damage appears later.
 *
 * Each period runs only from its own role's date. The model reports dates with a quoted phrase, the
 * program decides which date fills which role, the user sees and can correct them on the form.
 * Out of scope (keep the every-date rule): insurance, utilities, periodic, periodic_right,
 * criminal_damages; per-delivery and per-instalment schedules.
 *
 * Pure module: the prediction page imports it.
 */
import type { LimitationClaimKind } from "./limitationClaim"

export const DATE_ROLES = ["maturity", "knowledge", "damageArose"] as const
export type DateRole = (typeof DATE_ROLES)[number]
export type Ymd = { day: number; month: number; year: number }
export type RoleDateSource = "derived" | "user"
export type RoleDate = { date: Ymd; source: RoleDateSource; quotes: string[] }
export type RoleDates = Partial<Record<DateRole, RoleDate>>

/** The roles a kind's periods start from, in the order the form shows them. */
export const ROLES_BY_KIND: Partial<Record<LimitationClaimKind, DateRole[]>> = {
  general: ["maturity"],
  rent: ["maturity"],
  court_established: ["maturity"],
  commercial: ["maturity"],
  damages: ["knowledge", "damageArose"],
}

export const usesRoleDates = (kind: LimitationClaimKind | null | undefined): boolean => !!kind && !!ROLES_BY_KIND[kind]

/**
 * The role that starts one period of a kind's governing article, or null when the kind is out of
 * scope or the period is not one the article was read to have. Damages: 3 years from knowledge,
 * 5 years from the damage arising (the same two periods in all six acts).
 */
export function roleForPeriod(kind: LimitationClaimKind, period: { value: number; unit: string }): DateRole | null {
  const roles = ROLES_BY_KIND[kind]
  if (!roles) return null
  if (kind === "damages") {
    if (period.unit !== "year") return null
    return period.value === 3 ? "knowledge" : period.value === 5 ? "damageArose" : null
  }
  return roles[0]!
}

const DMY = /^\s*(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\.?\s*$/
export function validYmd(d: Ymd): boolean {
  const { day, month, year } = d
  if (month < 1 || month > 12 || day < 1 || year < 1900 || year > 2100) return false
  const t = new Date(Date.UTC(year, month - 1, day))
  return t.getUTCFullYear() === year && t.getUTCMonth() === month - 1 && t.getUTCDate() === day
}
/** "15.11.2020" or "15.11.2020." -> Ymd; null if not a valid day-precise date. */
export function parseDmy(s: unknown): Ymd | null {
  if (typeof s !== "string") return null
  const m = DMY.exec(s)
  if (!m) return null
  const d = { day: Number(m[1]), month: Number(m[2]), year: Number(m[3]) }
  return validYmd(d) ? d : null
}
export const fmtDmy = (d: Ymd) => `${d.day}.${d.month}.${d.year}.`
export const sameYmd = (a: Ymd, b: Ymd) => a.day === b.day && a.month === b.month && a.year === b.year
export const cmpYmd = (a: Ymd, b: Ymd) => Date.UTC(a.year, a.month - 1, a.day) - Date.UTC(b.year, b.month - 1, b.day)
/** yyyy-mm-dd (an <input type="date"> value) <-> Ymd. */
export const ymdToIso = (d: Ymd) => `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`
export function isoToYmd(s: string): Ymd | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return null
  const d = { day: Number(m[3]), month: Number(m[2]), year: Number(m[1]) }
  return validYmd(d) ? d : null
}

/** Day-precise dates in a text (the same d.m.yyyy form lib/predictionLimitation.ts parseCaseDates reads). */
export function dayDatesIn(text: string): Ymd[] {
  const out: Ymd[] = []
  for (const m of text.matchAll(/(?<![\d.])(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\.?(?!\d)/g)) {
    const d = { day: Number(m[1]), month: Number(m[2]), year: Number(m[3]) }
    if (validYmd(d)) out.push(d)
  }
  return out
}

/** Lowercase, quotes removed, whitespace collapsed, edge punctuation stripped (as claimKindDerivation folds quotes). */
export function foldText(s: string): string {
  return s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[“”„«»"'‘’`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\s.,;:!?()\-–—]+|[\s.,;:!?()\-–—]+$/g, "")
}

/**
 * A derived date stands only if its quote is in the text and states that very date. The model may
 * shorten a quote with "..." (measured 2026-12-07: "15.11.2020 izvodio građevinske radove ... oštetio
 * temelje kuće"): then every piece must be in the text verbatim, in that order.
 */
export function quoteHoldsDate(quote: string, date: Ymd, text: string): boolean {
  const pieces = quote.split(/\s*(?:\.{3}|…)\s*/).map(foldText).filter((p) => p.length > 0)
  if (!pieces.length || pieces.some((p) => p.length < 3)) return false
  const t = foldText(text)
  let at = 0
  for (const p of pieces) {
    const i = t.indexOf(p, at)
    if (i < 0) return false
    at = i + p.length
  }
  return dayDatesIn(quote).some((d) => sameYmd(d, date))
}

/** On the wire (form -> /api/ai): { maturity?: { date: "d.m.yyyy", source, quotes? }, ... }. */
export type WireRoleDates = Partial<Record<DateRole, { date: string; source: RoleDateSource; quotes?: string[] }>>
export const toWire = (r: RoleDates): WireRoleDates =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { date: fmtDmy(v!.date), source: v!.source, quotes: v!.quotes }])) as WireRoleDates

/**
 * The route's check of what the form sent. A "user" date is taken as typed (the user entered or
 * corrected it). A "derived" date stands only if one of its quotes is in the case text and states the
 * date; otherwise it is dropped, never trusted.
 */
export function readWireRoleDates(raw: unknown, caseText: string): RoleDates {
  const out: RoleDates = {}
  if (!raw || typeof raw !== "object") return out
  for (const role of DATE_ROLES) {
    const v = (raw as Record<string, unknown>)[role]
    if (!v || typeof v !== "object") continue
    const o = v as Record<string, unknown>
    const date = parseDmy(o.date)
    if (!date) continue
    if (o.source === "user") {
      out[role] = { date, source: "user", quotes: [] }
      continue
    }
    if (o.source !== "derived") continue
    const quotes = Array.isArray(o.quotes) ? o.quotes.filter((q): q is string => typeof q === "string").slice(0, 3) : []
    if (quotes.some((q) => quoteHoldsDate(q, date, caseText))) out[role] = { date, source: "derived", quotes }
  }
  return out
}

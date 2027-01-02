/**
 * Limitation facts for case prediction. The program computes them; the model
 * reasons from them and may not invent them.
 *
 * Measured 2026-12-02 on 21 dated cases: every answer predicted "barred", 11
 * wrongly; 6 of 20 stated elapsed times were wrong; FBiH, RS and Brčko stated
 * limitation periods no retrieved article contained. So:
 *  - dates are parsed from the case text and elapsed time is computed here;
 *  - a period may be stated only if a retrieved article's text states it;
 *  - "barred" needs both, and the date arithmetic is done here too.
 * The model still decides which retrieved period governs the claim.
 *
 * Pure module. No database, no network.
 */
import { cyrillicToLatin } from "./serbianTransliteration"
import type { LegalChunk } from "./legalRag"
import { normaliseLawName } from "./lawNameDisplay"
import type { GoverningRule, GoverningSpec, StartRule } from "./limitationClaim"
import type { LimitationClaimKind } from "./limitationClaim"
import { LIMITATION_ARTICLES, conditionsOnInvocation, defenceRaised as factsRaiseDefence, establishedBarredText, singleDelivery } from "./limitationTerms"
import { roleForPeriod, usesRoleDates, type DateRole, type RoleDateSource, type RoleDates } from "./limitationDates"

/** Same body as legalRag.legislationChunkText (the prompt's statute text). Local so this module stays import-free. */
function legislationChunkText(chunk: Pick<LegalChunk, "text" | "text_local">): string {
  const local = (chunk.text_local ?? "").trim()
  const en = (chunk.text ?? "").trim()
  if (local && local !== en) return local
  return en
}

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

export type CaseDate = { day: number; month: number; year: number; at: number; text: string; filing: boolean }
export type ImpreciseDate = { text: string; at: number }

const DATE_RE = /(?<![\d.])(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\.?(?!\d)/g
const DATE_ONCE = new RegExp(DATE_RE.source)
/**
 * Month names as whole words, with their case endings: "majke 1990", "student 2020" and "junaka 2019" are not
 * months. `\b` and `\w` know no Cyrillic, so "марта 2020" was never read before 2027-01-02.
 */
const MONTHS: Array<[string, number]> = [
  ["januar(?:ja?|ju|jem|[aeiu]|om|sk\\p{L}*)?|january|siječ(?:anj|nj\\p{L}*)|јануар(?:[аеиу]|ом|ск\\p{L}*)?", 1],
  ["februar(?:ja?|ju|jem|[aeiu]|om|sk\\p{L}*)?|february|veljač\\p{L}*|фебруар(?:[аеиу]|ом|ск\\p{L}*)?", 2],
  ["mart(?:[aeiu]|om|ovsk\\p{L}*)?|marec|marc(?:[aeiu]|em)|march|ožuj(?:ak|k\\p{L}*)|март(?:[аеиу]|ом|овск\\p{L}*)?", 3],
  ["april(?:[aeiu]|om|sk\\p{L}*)?|trav(?:anj|nj\\p{L}*)|април(?:[аеиу]|ом|ск\\p{L}*)?", 4],
  ["maj(?:[aeiu]|em|om|sk\\p{L}*)?|may|svib(?:anj|nj\\p{L}*)|мај(?:[аеиу]|ем|ом|ск\\p{L}*)?", 5],
  ["jun(?:[aeiu]|om|ij(?:[aeiu]|em)?|sk\\p{L}*)?|lip(?:anj|nj\\p{L}*)|јун(?:[аеиу]|ом|ск\\p{L}*)?", 6],
  ["jul(?:[aeiuy]|om|ij(?:[aeiu]|em)?|sk\\p{L}*)?|srp(?:anj|nj\\p{L}*)|јул(?:[аеиу]|ом|ск\\p{L}*)?", 7],
  ["avgust(?:[aeiu]|om|ovsk\\p{L}*)?|august(?:[aeiu]|om)?|kolovoz(?:[aeiu]|om)?|август(?:[аеиу]|ом|овск\\p{L}*)?", 8],
  ["septemb(?:ar|er|r\\p{L}*)|ruj(?:an|n\\p{L}*)|септемб(?:ар|р\\p{L}*)", 9],
  ["o[kc]tob(?:ar|er|r\\p{L}*)|listopad(?:[aeiu]|om)?|октоб(?:ар|р\\p{L}*)", 10],
  ["novemb(?:ar|er|r\\p{L}*)|studen(?:i|og|oga|om|ome|omu)|новемб(?:ар|р\\p{L}*)", 11],
  ["decemb(?:ar|er|r\\p{L}*)|prosin(?:ac|c\\p{L}*)|децемб(?:ар|р\\p{L}*)", 12],
]
const MONTH_RE = new RegExp(`(?<!\\d\\.\\s?)(?<!\\p{L})(?:${MONTHS.map(([m]) => m).join("|")})\\s+(\\d{4})(?![\\p{L}\\d])`, "giu")
/**
 * A filing phrase near the date: "tužba je podneta", "podnesena tužba", "tožba je bila vložena". Whole words:
 * a "pritožba" (appeal) is not the "tožba" and a "podnesak" (submission) is not "podneta" (2027-01-02).
 */
const CLAIM_PAPER = "(?<!\\p{L})(?:tužb|тужб|tožb)\\p{L}*"
const FILED = "(?<!\\p{L})(?:podnio|поднио|podne(?:o|la|le|li|lo|t\\p{L}*|ti|se|sen\\p{L}*)|podnije\\p{L}*|podnes(?:e|en\\p{L}*)|podnij\\p{L}*|подне(?:о|ла|ло|т\\p{L}*|ти|се|сен\\p{L}*)|поднес(?:е|ен\\p{L}*)|подније\\p{L}*|predat\\p{L}*|vlož(?:en|i)\\p{L}*)(?!\\p{L})"
const FILING_RE = new RegExp(`${CLAIM_PAPER}[^.\\d]{0,60}${FILED}|${FILED}[^.\\d]{0,40}${CLAIM_PAPER}`, "iu")

function validDate(d: number, m: number, y: number): boolean {
  if (m < 1 || m > 12 || d < 1 || y < 1900 || y > 2100) return false
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
}

/** A window into the text must not open inside a word: the tail of "pritožba" would read as "tožba". */
export function wordStart(text: string, at: number): number {
  let i = at
  if (i > 0 && /\p{L}/u.test(text[i - 1]!)) while (i < text.length && /\p{L}/u.test(text[i]!)) i++
  return i
}

export function parseCaseDates(text: string): { dates: CaseDate[]; imprecise: ImpreciseDate[] } {
  const dates: CaseDate[] = []
  let prevEnd = 0
  for (const m of text.matchAll(DATE_RE)) {
    const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3])
    const at = m.index ?? 0
    if (!validDate(d, mo, y)) continue
    const before = text.slice(wordStart(text, Math.max(prevEnd, at - 100)), at)
    const after = text.slice(at + m[0].length, at + m[0].length + 30).split(/[.!?]\s/)[0] ?? ""
    const clause = before.split(/[!?]\s|\.\s+(?=\p{Lu})/u).pop() ?? before
    dates.push({ day: d, month: mo, year: y, at, text: m[0], filing: FILING_RE.test(clause) || FILING_RE.test(clause + " " + after) })
    prevEnd = at + m[0].length
  }
  const imprecise: ImpreciseDate[] = []
  for (const m of text.matchAll(MONTH_RE)) imprecise.push({ text: m[0], at: m.index ?? 0 })
  return { dates, imprecise }
}

const utc = (d: { day: number; month: number; year: number }) => new Date(Date.UTC(d.year, d.month - 1, d.day))
export const fmtDate = (d: { day: number; month: number; year: number }) => `${d.day}.${d.month}.${d.year}.`

export type Elapsed = { years: number; months: number; days: number; totalDays: number }

/** Calendar difference: whole years, then whole months, then days. */
export function elapsed(from: { day: number; month: number; year: number }, to: { day: number; month: number; year: number }): Elapsed {
  // Whole months stepped from `from` (clamped at month end), then the days left over.
  const s = utc(from), e = utc(to)
  let months = (to.year - from.year) * 12 + (to.month - from.month)
  if (utc(addPeriod(from, months, "month")).getTime() > e.getTime()) months -= 1
  const anchor = utc(addPeriod(from, months, "month"))
  return {
    years: Math.floor(months / 12),
    months: months % 12,
    days: Math.round((e.getTime() - anchor.getTime()) / 86_400_000),
    totalDays: Math.round((e.getTime() - s.getTime()) / 86_400_000),
  }
}

/** The calendar date N units after `from`; 29 February moves to 28 February. */
export function addPeriod(from: { day: number; month: number; year: number }, value: number, unit: PeriodUnit) {
  if (unit === "day") {
    const t = new Date(utc(from).getTime() + value * 86_400_000)
    return { day: t.getUTCDate(), month: t.getUTCMonth() + 1, year: t.getUTCFullYear() }
  }
  const months = unit === "year" ? value * 12 : value
  const total = from.month - 1 + months
  const year = from.year + Math.floor(total / 12)
  const month = (total % 12) + 1
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return { day: Math.min(from.day, last), month, year }
}

/* ------------------------------------------------------------------ */
/* Periods                                                             */
/* ------------------------------------------------------------------ */

export type PeriodUnit = "year" | "month" | "day"
export type Period = { value: number; unit: PeriodUnit }
export type ArticlePeriod = Period & { law: string; article: string; sentence: string; heading: string }

const NUM_WORDS: Array<[RegExp, number]> = [
  [/^(jedan|jedna|jednu|jedne|jednog|jednoj|једна|једну|једне|једног|једној|eno|enem|enega|eni|ene)$/u, 1],
  [/^(dva|dvije|dve|dvaju|dvjema|dvema|два|двије|две|dveh|dvema|dvah)$/u, 2],
  [/^(tri|triju|три|трију|treh|tremi)$/u, 3],
  [/^(četiri|четири|štirih|štiri)$/u, 4],
  [/^(pet|пет|petih|pet)$/u, 5],
  [/^(šest|шест|šestih)$/u, 6],
  [/^(deset|десет|desetih)$/u, 10],
  [/^(petnaest|петнаест|petnajstih)$/u, 15],
  [/^(dvadeset|двадесет|dvajsetih)$/u, 20],
  [/^(trideset|тридесет|tridesetih)$/u, 30],
]
/** The whole number word before "-godišnji / -letni": "petnaesto" is 15, not "peto" with something after it. */
const ADJ_PREFIX: Array<[RegExp, number]> = [
  [/^(?:jedno|једно|eno)$/u, 1],
  [/^(?:dvo|дво|dve|две)$/u, 2],
  [/^(?:tro|тро|tri|три)$/u, 3],
  [/^(?:peto|пето|pet)$/u, 5],
  [/^(?:deseto|десето|deset)$/u, 10],
  [/^(?:petnaesto|петнаесто|petnajst)$/u, 15],
  [/^(?:dvadeseto|двадесето|dvajset)$/u, 20],
  [/^(?:trideseto|тридесето|trideset)$/u, 30],
]
/** An adjective that names a period. "maloletni", "dugogodišnja" and "prošlogodišnji" name none. */
const PERIOD_ADJ = "(?<!\\p{L})(?:\\p{L}*(?:jedn|dv[aoe]|tr[oi]|[čs]etir|[čc]etvor|[čc]etver|štiri|pet|šest|sed(?:a)?m|os(?:a)?m|devet|deset|en|једн|дв[аое]|тр[ои]|четвор|пет|шест|седам|осам|девет|десет)[oaiоаи]?)(?:godišnj|годишњ|letn)\\p{L}*"
const UNIT_YEAR = /^(godin\p{L}*|годин\p{L}*|let|leta|letih|letu|leti)$/u
const UNIT_MONTH = /^(mjesec\p{L}*|mesec\p{L}*|месец\p{L}*|мјесец\p{L}*)$/u
const UNIT_DAY = /^(dan|dana|dni|dneh|дан|дана)$/u
const ADJ_YEAR = /^(\p{L}+?)(godišnj\p{L}*|годишњ\p{L}*|letn\p{L}*)$/u

/** "zastarelost" and its family, and the negated form "nezastarivo": both are about limitation. */
const LIMITATION_STEM = /(?<!\p{L})(?:ne|не)?(?:zastar|застар)\p{L}*/iu
/**
 * A period counted from the victim's majority is not an ordinary period of its article: MNE 385(4)
 * and SLO 352(4) give damage from the sexual abuse of a minor fifteen years from majority. Its start
 * is never a date in the facts, and it was offered as a third ordinary damages period (measured
 * 2026-12-06). Not offered for any kind; whether it gets its own kind is a later decision.
 */
const MAJORITY_START = /(?<!\p{L})(?:punoljet|polnolet|пунолет|пунољет|punolet)\p{L}*/iu

/** "rok" in its cases, not "Rokić"; "zastaralni rok". */
const LIMIT_WORD = /(?<!\p{L})(?:rok(?:[aeiu]|ih|om|ov|ovi|ova|ove|ovima)?|рок(?:[аеиу]|ом|ови|ова|ове|овима)?|zastaraln\p{L}*)(?!\p{L})/iu

function wordValue(w: string): number | null {
  if (/^\d+$/.test(w)) return Number(w)
  for (const [re, n] of NUM_WORDS) if (re.test(w)) return n
  return null
}

/** Periods written as "<number> <unit>", "<n>-godišnji / triletni", "godinu dana". */
export function extractPeriods(text: string): Array<Period & { surface: string; at: number }> {
  const out: Array<Period & { surface: string; at: number }> = []
  const clean = text.replace(/\*/g, "")
  const toks = [...clean.matchAll(/[\p{L}\d]+/gu)].map((m) => ({ w: m[0].toLowerCase(), at: m.index ?? 0, end: (m.index ?? 0) + m[0].length }))
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!
    const adj = ADJ_YEAR.exec(t.w)
    if (adj) {
      for (const [re, n] of ADJ_PREFIX) if (re.test(adj[1]!)) { out.push({ value: n, unit: "year", surface: clean.slice(t.at, t.end), at: t.at }); break }
      continue
    }
    const unit: PeriodUnit | null = UNIT_YEAR.test(t.w) ? "year" : UNIT_MONTH.test(t.w) ? "month" : UNIT_DAY.test(t.w) ? "day" : null
    if (!unit || i === 0) continue
    const prev = toks[i - 1]!
    // "godinu dana" / "годину дана": one year
    if (unit === "day" && /^(godinu|годину)$/u.test(prev.w)) {
      out.push({ value: 1, unit: "year", surface: clean.slice(prev.at, t.end), at: prev.at })
      continue
    }
    const v = wordValue(prev.w)
    if (v == null || v > 400) continue
    // "1.6.2022. godine", "2023. godina": a date or a calendar year, not a period
    if (/^\d+$/.test(prev.w) && (clean[prev.end] === "." || v >= 1900)) continue
    out.push({ value: v, unit, surface: clean.slice(prev.at, t.end), at: prev.at })
  }
  return out
}

/** Article text: stored rows break lines mid-sentence ("za tri\ngodine"), so collapse first. */
function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.;:])\s+(?=[\p{Lu}(\d])/u)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** Answer text: lines first (section headings sit on their own line), then sentences. */
function splitAnswerSentences(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((line) => splitSentences(line))
}

/** The article's rubrika: the text before its own "Član N" / "Члан N" / "Članak N" / "N. člen". */
export function articleHeading(body: string, article: string): string {
  const marker = new RegExp(`(?:Član|Члан|Članak|Чланак)\\s+${article}(?![\\p{L}\\d])|(?:^|\\s)${article}\\.\\s*člen`, "u")
  const m = marker.exec(body)
  const head = (m ? body.slice(0, m.index) : "").replace(/\s+/g, " ").trim()
  return head.slice(-140)
}

/** Limitation periods stated in the retrieved articles, with the sentence that states each one. */
export function limitationPeriods(chunks: LegalChunk[]): ArticlePeriod[] {
  const out: ArticlePeriod[] = []
  const seen = new Set<string>()
  for (const chunk of chunks) {
    const body = legislationChunkText(chunk)
    if (!LIMITATION_STEM.test(body)) continue
    const heading = articleHeading(body, chunk.article_num)
    for (const sentence of splitSentences(body)) {
      if (!LIMITATION_STEM.test(sentence) || MAJORITY_START.test(sentence)) continue
      for (const p of extractPeriods(sentence)) {
        const key = `${chunk.law_name_local}\u0000${chunk.article_num}\u0000${p.value}\u0000${p.unit}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push({ law: chunk.law_name_local, article: chunk.article_num, value: p.value, unit: p.unit, sentence: sentence.slice(0, 320), heading })
      }
    }
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Facts                                                               */
/* ------------------------------------------------------------------ */

export type ElapsedRow = { from: CaseDate; to: { day: number; month: number; year: number }; toIsFiling: boolean; elapsed: Elapsed }
type Ymd = { day: number; month: number; year: number }
/** `start` is set when the period does not count from `from` itself (insurance: 1 January of the next year). */
export type Comparison = { from: CaseDate; start?: Ymd; period: Period; ends: Ymd; filing: Ymd; relation: "before" | "on" | "after"; articles: string[] }

/**
 * Whether a period has run, counted from each date in the facts, to the filing date (or today).
 * The program cannot tell which date starts which period (event, knowledge, due date), so a period
 * is established as run only when it has run from every one of them ("run_all") and no date in the
 * facts is month-only (Governing.startKnown). Measured 2026-12-06: an any-date comparison let
 * "barred" through where neither damages period had run.
 */
export type PeriodStatus = { period: Period; status: "run_all" | "run_some" | "run_none" | "start_missing"; runFrom: CaseDate[]; notRunFrom: CaseDate[] }

/**
 * A period of the governing article with the date its own rule starts it from (lib/limitationDates.ts):
 * damages 3 y from knowledge, 5 y from the damage arising; general, rent, court-established and
 * commercial from maturity. `start` is null when neither the facts (as derived) nor the user gave it:
 * that period is then "start_missing", never counted from another date.
 */
export type RoleStart = { period: Period; role: DateRole | null; start: CaseDate | null; source: RoleDateSource | null }

export type LimitationFacts = {
  dates: CaseDate[]
  imprecise: ImpreciseDate[]
  filing: CaseDate | null
  elapsedRows: ElapsedRow[]
  periods: ArticlePeriod[]
  comparisons: Comparison[]
  gaps: string[]
  today: { day: number; month: number; year: number }
  /** The anchor act the periods come from; null when the jurisdiction has none. */
  law: string | null
  /** The same gaps as codes, for text the program writes in the user's language. */
  gapCodes: GapCode[]
  /** The article the user's claim kind maps to, when the anchor holds it under the expected heading. */
  governing: Governing | null
  /** A claim kind was given but its article was missing from the anchor or carried another heading. */
  governingMiss: { claim: LimitationClaimKind; article: string } | null
  /** The jurisdiction the anchor belongs to; null when not given. Picks the act's article numbers and terms. */
  jurisdiction: string | null
  /**
   * The case facts state that the defendant has raised the limitation defence. The court does not
   * apply limitation of its own motion (SRB/RS/FBiH 360(3), HR 214(3), MNE 369(3), SLO 335(3)), so
   * without it a barred conclusion must be conditioned on the defendant invoking it.
   */
  defenceRaised: boolean
  /** Terms the case facts give for something other than limitation ("otkazni rok od 30 dana"), as value+unit. */
  factTerms: string[]
}

export type Governing = {
  claim: LimitationClaimKind
  article: string
  heading: string
  periods: ArticlePeriod[]
  comparisons: Comparison[]
  /** How the periods decide a barred conclusion (lib/limitationClaim.ts GoverningRule). */
  rule: GoverningRule
  /** When the article's periods start, where that is arithmetic (lib/limitationClaim.ts StartRule). */
  start: StartRule
  /** The dates a period could start from: every date in the facts before the filing date (or today). */
  starts: CaseDate[]
  /** False when the facts hold a month-only date: the true start may be that one, so nothing is established. */
  startKnown: boolean
  /** Per distinct period of the article: run from every start date, from some, or from none. */
  status: PeriodStatus[]
  /** rule "none": the ordinary article the special one extends, with its periods and arithmetic. */
  floor: { article: string; heading: string; periods: ArticlePeriod[]; comparisons: Comparison[]; status: PeriodStatus[] } | null
  /**
   * False for a commercial claim whose facts do not show a single delivery: its period runs
   * separately for each delivery (SRB/RS/FBiH 374(2), HR 228(2), MNE 383(2), SLO 349(2)), so one
   * date cannot establish the whole claim as barred. True for every other kind.
   */
  deliveriesKnown: boolean
  /** Kinds whose periods start from a role date: each period with its own start; null for the other kinds (every-date rule). */
  roles: RoleStart[] | null
}

/** A period counts as run for a barred conclusion only when it has run from every possible start date. */
export const isEstablished = (g: Pick<Governing, "startKnown">, s: PeriodStatus) => g.startKnown && s.status === "run_all"

/**
 * The facts establish a barred claim under the governing article: rule "all" needs every period run,
 * otherwise one; a commercial claim also needs a single delivery.
 */
export const barredEstablished = (g: Pick<Governing, "startKnown" | "status" | "rule"> & Partial<Pick<Governing, "deliveriesKnown">>) =>
  g.deliveriesKnown !== false &&
  g.status.length > 0 &&
  (g.rule === "all" ? g.status.every((s) => isEstablished(g, s)) : g.status.some((s) => isEstablished(g, s)))

export type GapCode =
  | { code: "no_dates" }
  | { code: "no_filing"; today: string }
  | { code: "imprecise"; text: string }
  | { code: "no_act" }
  | { code: "no_periods" }

const unitWord = (p: Period) => `${p.value} ${p.unit}${p.value === 1 ? "" : "s"}`
const cmp = (a: { day: number; month: number; year: number }, b: { day: number; month: number; year: number }) => utc(a).getTime() - utc(b).getTime()

/** The limitation-period section of the jurisdiction's obligations act (lib/limitationAnchor.ts), or null. */
export type LimitationAnchorInput = { law: string; chunks: LegalChunk[] } | null

/**
 * The terms in the case facts that are not limitation periods: a notice, delivery or warranty term. One that
 * the facts also give in a sentence about limitation is left out.
 */
function factTermsOf(caseText: string): string[] {
  const keys = (about: boolean) =>
    caseText.split(/\n+/).flatMap(splitSentences).filter((s) => LIMITATION_STEM.test(s) === about).flatMap((s) => extractPeriods(s).map((p) => `${p.value}${p.unit}`))
  const limitation = new Set(keys(true))
  return [...new Set(keys(false))].filter((k) => !limitation.has(k))
}

const OTHER_TERM = /(?<!\p{L})(?:otkazn|отказн|odpovedn|garantn|гарантн|garancijsk|notice)\p{L}*\s+(?:rok|рок|period)\p{L}*\s+(?:(?:od|од|of)\s+)?$/iu
/**
 * The answer repeats a term from the case facts (2027-01-02: "otkazni rok od 30 dana", read as a limitation
 * period of 30 days). Only in a sentence that says nothing of limitation and cites no limitation article, or
 * where the term carries its own name. "Rok zastarelosti od 30 dana" stays an unlisted limitation period.
 */
function isFactTerm(p: Period & { at: number }, sentence: string, f: LimitationFacts): boolean {
  if (!f.factTerms.includes(`${p.value}${p.unit}`)) return false
  const s = sentence.replace(/\*/g, "")
  if (OTHER_TERM.test(s.slice(0, p.at))) return true
  const articles = new Set(f.periods.map((x) => x.article))
  return !LIMITATION_STEM.test(s) && ![...s.matchAll(CITED_ARTICLE)].some((m) => articles.has((m[1] ?? m[2] ?? "").toLowerCase()))
}

export function buildLimitationFacts(
  caseText: string,
  anchor: LimitationAnchorInput,
  now: Date,
  spec?: GoverningSpec | null,
  jurisdiction?: string | null,
  roleDates?: RoleDates | null,
): LimitationFacts {
  const today = { day: now.getUTCDate(), month: now.getUTCMonth() + 1, year: now.getUTCFullYear() }
  const { dates, imprecise } = parseCaseDates(caseText)
  const filings = dates.filter((d) => d.filing)
  const filing = filings.length ? filings.reduce((a, b) => (cmp(a, b) >= 0 ? a : b)) : null
  const end = filing ?? today
  const starts = dates.filter((d) => d !== filing && cmp(d, end) < 0)
  const elapsedRows: ElapsedRow[] = starts.map((d) => ({ from: d, to: { day: end.day, month: end.month, year: end.year }, toIsFiling: !!filing, elapsed: elapsed(d, end) }))
  const periods = anchor ? limitationPeriods(anchor.chunks) : []
  const distinct = new Map<string, { period: Period; articles: string[] }>()
  for (const p of periods) {
    const k = `${p.value}${p.unit}`
    const e = distinct.get(k) ?? { period: { value: p.value, unit: p.unit }, articles: [] }
    const label = `čl. ${p.article}`
    if (!e.articles.includes(label)) e.articles.push(label)
    distinct.set(k, e)
  }
  const comparisons: Comparison[] = []
  if (filing) {
    for (const row of elapsedRows) {
      for (const { period, articles } of distinct.values()) {
        const ends = addPeriod(row.from, period.value, period.unit)
        const c = cmp(filing, ends)
        comparisons.push({ from: row.from, period, ends, filing: { day: filing.day, month: filing.month, year: filing.year }, relation: c < 0 ? "before" : c === 0 ? "on" : "after", articles })
      }
    }
  }
  const gaps: string[] = []
  if (!dates.length) gaps.push("No day-precise date (d.m.yyyy) could be read from the case facts, so no elapsed time is computed.")
  if (dates.length && !filing) gaps.push(`No filing date could be identified in the case facts; elapsed times are measured to today, ${fmtDate(today)}`)
  for (const i of imprecise) gaps.push(`"${i.text}" gives only a month and year; it is not used for any computation.`)
  if (!anchor) gaps.push("No obligations act for this jurisdiction is in the database, so the governing limitation period cannot be established from the sources.")
  else if (!periods.length) gaps.push("The limitation section of the obligations act could not be read, so the governing period cannot be established from the sources.")
  const gapCodes: GapCode[] = []
  if (!dates.length) gapCodes.push({ code: "no_dates" })
  if (dates.length && !filing) gapCodes.push({ code: "no_filing", today: fmtDate(today) })
  for (const i of imprecise) gapCodes.push({ code: "imprecise", text: i.text })
  if (!anchor) gapCodes.push({ code: "no_act" })
  else if (!periods.length) gapCodes.push({ code: "no_periods" })
  let governing: Governing | null = null
  let governingMiss: LimitationFacts["governingMiss"] = null
  const startRule: StartRule = spec?.start ?? "date"
  const startOf = (d: Ymd, rule: StartRule): Ymd => (rule === "next_calendar_year" ? { day: 1, month: 1, year: d.year + 1 } : { day: d.day, month: d.month, year: d.year })
  const compare = (ps: ArticlePeriod[], article: string, rule: StartRule): Comparison[] => {
    const out: Comparison[] = []
    if (!filing) return out
    for (const row of elapsedRows) {
      for (const p of ps) {
        const from = startOf(row.from, rule)
        const ends = addPeriod(from, p.value, p.unit)
        const c = cmp(filing, ends)
        out.push({ from: row.from, ...(rule === "date" ? {} : { start: from }), period: { value: p.value, unit: p.unit }, ends, filing: { day: filing.day, month: filing.month, year: filing.year }, relation: c < 0 ? "before" : c === 0 ? "on" : "after", articles: [`čl. ${article}`] })
      }
    }
    return out
  }
  /** Counted to the filing date, or to today when there is none (the elapsed rows' end). */
  const statusOf = (ps: Period[], rule: StartRule): PeriodStatus[] => {
    const out: PeriodStatus[] = []
    for (const p of ps) {
      if (out.some((s) => s.period.value === p.value && s.period.unit === p.unit)) continue
      const runFrom: CaseDate[] = []
      const notRunFrom: CaseDate[] = []
      for (const row of elapsedRows) (cmp(row.to, addPeriod(startOf(row.from, rule), p.value, p.unit)) > 0 ? runFrom : notRunFrom).push(row.from)
      const status = runFrom.length && !notRunFrom.length ? "run_all" : runFrom.length ? "run_some" : "run_none"
      out.push({ period: { value: p.value, unit: p.unit }, status, runFrom, notRunFrom })
    }
    return out
  }
  // `starts` (above): every date before the filing date (or today), the elapsed rows' start dates.
  const startKnown = starts.length > 0 && imprecise.length === 0
  const deliveriesKnown = spec?.claim !== "commercial" || singleDelivery(caseText)
  if (spec && spec.rule === "none") {
    // The article states no period (damages from a criminal offence): name it from its own rubrika.
    const body = (anchor?.chunks ?? []).filter((c) => c.article_num === spec.article).map((c) => legislationChunkText(c)).join(" ")
    const heading = body ? articleRubrika(articleHeading(body, spec.article)) : ""
    if (heading && spec.headingStem.test(heading)) {
      const fps = spec.floorArticle ? periods.filter((p) => p.article === spec.floorArticle) : []
      const floor = spec.floorArticle && fps.length ? { article: spec.floorArticle, heading: articleRubrika(fps[0]!.heading), periods: fps, comparisons: compare(fps, spec.floorArticle, "date"), status: statusOf(fps, "date") } : null
      governing = { claim: spec.claim, article: spec.article, heading, periods: [], comparisons: [], rule: "none", start: startRule, starts, startKnown, status: [], floor, deliveriesKnown, roles: null }
    } else {
      governingMiss = { claim: spec.claim, article: spec.article }
    }
  } else if (spec) {
    const ps = periods.filter((p) => p.article === spec.article)
    if (ps.length && spec.headingStem.test(ps[0]!.heading) && usesRoleDates(spec.claim)) {
      // Each period from its own role date only (lib/limitationDates.ts); a missing one is never
      // replaced by another date of the facts.
      const asCaseDate = (d: Ymd): CaseDate => dates.find((x) => cmp(x, d) === 0 && !x.filing) ?? { ...d, at: -1, text: fmtDate(d), filing: false }
      const roles: RoleStart[] = []
      for (const p of ps) {
        if (roles.some((r) => r.period.value === p.value && r.period.unit === p.unit)) continue
        const role = roleForPeriod(spec.claim, p)
        const rd = role ? roleDates?.[role] : undefined
        roles.push({ period: { value: p.value, unit: p.unit }, role, start: rd ? asCaseDate(rd.date) : null, source: rd?.source ?? null })
      }
      const comparisons: Comparison[] = []
      if (filing)
        for (const r of roles) {
          if (!r.start) continue
          const ends = addPeriod(r.start, r.period.value, r.period.unit)
          const c = cmp(filing, ends)
          comparisons.push({ from: r.start, period: r.period, ends, filing: { day: filing.day, month: filing.month, year: filing.year }, relation: c < 0 ? "before" : c === 0 ? "on" : "after", articles: [`čl. ${spec.article}`] })
        }
      const status: PeriodStatus[] = roles.map((r) =>
        !r.start
          ? { period: r.period, status: "start_missing", runFrom: [], notRunFrom: [] }
          : cmp(end, addPeriod(r.start, r.period.value, r.period.unit)) > 0
            ? { period: r.period, status: "run_all", runFrom: [r.start], notRunFrom: [] }
            : { period: r.period, status: "run_none", runFrom: [], notRunFrom: [r.start] },
      )
      const roleStarts = roles.flatMap((r) => (r.start ? [r.start] : [])).filter((d, i, a) => a.findIndex((x) => cmp(x, d) === 0) === i)
      governing = {
        claim: spec.claim,
        article: spec.article,
        heading: articleRubrika(ps[0]!.heading),
        periods: ps,
        comparisons,
        rule: spec.rule,
        start: "date",
        starts: roleStarts,
        startKnown: true,
        status,
        floor: null,
        deliveriesKnown,
        roles,
      }
    } else if (ps.length && spec.headingStem.test(ps[0]!.heading)) {
      governing = {
        claim: spec.claim,
        article: spec.article,
        heading: articleRubrika(ps[0]!.heading),
        periods: ps,
        comparisons: compare(ps, spec.article, startRule),
        rule: spec.rule,
        start: startRule,
        starts,
        startKnown,
        status: statusOf(ps, startRule),
        floor: null,
        deliveriesKnown,
        roles: null,
      }
    } else {
      governingMiss = { claim: spec.claim, article: spec.article }
    }
  }
  return {
    dates,
    imprecise,
    filing,
    elapsedRows,
    periods,
    comparisons,
    gaps,
    today,
    law: anchor?.law ?? null,
    gapCodes,
    governing,
    governingMiss,
    jurisdiction: jurisdiction ?? null,
    defenceRaised: factsRaiseDefence(caseText),
    factTerms: factTermsOf(caseText),
  }
}

const CLAIM_LABEL_EN: Record<LimitationClaimKind, string> = {
  general: "a general claim (a loan or other contractual debt not covered by a special period)",
  periodic: "periodic claims (recurring payments)",
  commercial: "a claim between businesses from a contract for the sale of goods or services",
  rent: "a claim for rent",
  damages: "a claim for compensation of damage",
  periodic_right: "the right itself from which periodic claims arise (not the individual instalments)",
  utilities: "a claim for household supply of electricity, heat, gas or water, for chimney or cleaning services, or for telecom, broadcasting or subscription charges",
  court_established:
    "a claim established by a final decision of a court or other authority, or by a settlement before one (periodic instalments under such a decision that fall due later run under the periodic-claims period instead)",
  insurance: "a claim from an insurance contract",
  criminal_damages: "a claim for compensation of damage caused by a criminal offence",
}

/**
 * The commercial article's parties, per act: SRB/RS/FBiH 374 and MNE 383 say "pravnih lica" (legal
 * persons); SLO 349 covers commercial contracts, which OZ 13 defines as contracts between business
 * entities (companies, other legal persons in gainful activity, sole traders); HR 228 names no parties.
 */
function claimLabel(claim: LimitationClaimKind, jurisdiction: string | null): string {
  if (claim !== "commercial") return CLAIM_LABEL_EN[claim]
  if (jurisdiction === "slovenia")
    return "a claim from a commercial contract between business entities (companies, other legal persons carrying on a gainful activity, and sole traders) for the sale of goods or services"
  if (jurisdiction === "croatia") return "a claim from a contract for the sale of goods or services between businesses"
  return "a claim between legal persons from a contract for the sale of goods or services"
}

const fmtElapsed = (e: Elapsed) => `${e.years} years, ${e.months} months and ${e.days} days (${e.totalDays} days)`

const ARITH_HEAD = "Calendar arithmetic for each date in the case facts (it does not say which date starts which period):"
const REL = (r: Comparison["relation"]) => (r === "before" ? "BEFORE" : r === "on" ? "ON" : "AFTER")
function compLine(c: Comparison, tag: string): string {
  const from = c.start ? `${fmtDate(c.start)} (the first day after the calendar year of ${fmtDate(c.from)})` : fmtDate(c.from)
  return `- ${unitWord(c.period)} after ${from} is ${fmtDate(c.ends)}; the filing date ${fmtDate(c.filing)} is ${REL(c.relation)} that date. (${tag})`
}
/** What starts each role's period, for the model and for guard messages (English). */
export const ROLE_LABEL_EN: Record<DateRole, string> = {
  maturity: "the day the claim fell due (the day the creditor could first demand performance)",
  knowledge: "the day the injured party learned of the damage and of who caused it",
  damageArose: "the day the damage arose",
}
const roleLabelEn = (r: RoleStart) => (r.role ? ROLE_LABEL_EN[r.role] : "the day its article sets")

/** Role mode: one line per period, from its own start date only. */
function roleLines(g: Governing, f: LimitationFacts): string[] {
  const to = f.filing ? "the filing date" : `today (${fmtDate(f.today)})`
  const out = ["", `START DATES (čl. ${g.article}): each period runs only from its own start date. Never count a period from any other date in the case facts.`]
  for (const r of g.roles ?? []) {
    const src = r.source === "user" ? "entered by the user on the form" : "read from the case facts and shown to the user on the form"
    if (!r.start) {
      out.push(`- ${unitWord(r.period)}: runs from ${roleLabelEn(r)}. That date is NOT in the case facts and was not given on the form, so whether this period has run cannot be determined.`)
      continue
    }
    const ends = addPeriod(r.start, r.period.value, r.period.unit)
    const run = cmp(f.filing ?? f.today, ends) > 0
    out.push(`- ${unitWord(r.period)}: runs from ${roleLabelEn(r)}, ${fmtDate(r.start)} (${src}); it ends on ${fmtDate(ends)}; ${run ? `it HAS RUN by ${to}` : `it has NOT run by ${to}`}.`)
  }
  return out
}

/** One line per period: run from every date, from some only (start not established), or from none. */
function statusLines(status: PeriodStatus[], article: string, f: LimitationFacts, startKnown: boolean): string[] {
  if (!status.length) return []
  const to = f.filing ? "to the filing date" : `to today (${fmtDate(f.today)})`
  const dates = (ds: CaseDate[]) => ds.map((d) => fmtDate(d)).join(", ")
  const out = ["", `WHETHER EACH PERIOD HAS RUN (čl. ${article}, counted ${to}):`]
  for (const s of status) {
    out.push(
      s.status === "run_all"
        ? `- ${unitWord(s.period)}: run counted from every date in the case facts (${dates(s.runFrom)}).`
        : s.status === "run_some"
          ? `- ${unitWord(s.period)}: run counted from ${dates(s.runFrom)}, but NOT counted from ${dates(s.notRunFrom)} — which of these dates starts this period is not established from the facts.`
          : `- ${unitWord(s.period)}: not run counted from any date in the case facts.`,
    )
  }
  if (!startKnown && f.imprecise.length)
    out.push(`- The case facts also give a date by month and year only (${f.imprecise.map((i) => `"${i.text}"`).join(", ")}); the period may start from it, so no period is established as run.`)
  return out
}

export function formatLimitationFactsBlock(f: LimitationFacts): string {
  const lines: string[] = ["[COMPUTED LIMITATION FACTS — AUTHORITATIVE]", "These values were computed by the program from the case facts and the retrieved articles. They are correct. Do not recompute them and do not contradict them."]
  lines.push("", "DATES IN THE CASE FACTS:")
  if (f.dates.length) for (const d of f.dates) lines.push(`- ${fmtDate(d)}${d === f.filing ? " — the filing date of the claim" : ""}`)
  else lines.push("- none could be read")
  lines.push("", f.filing ? "ELAPSED TIME TO THE FILING DATE:" : `ELAPSED TIME TO TODAY (${fmtDate(f.today)}; no filing date was identified):`)
  if (f.elapsedRows.length) for (const r of f.elapsedRows) lines.push(`- from ${fmtDate(r.from)} to ${fmtDate(r.to)}: ${fmtElapsed(r.elapsed)}`)
  else lines.push("- none")
  lines.push(
    "",
    f.law
      ? `LIMITATION PERIODS — the limitation-period section of ${normaliseLawName(f.law)}. These are the only periods you may state. Each article says which claims it governs; choose the one that governs this claim. Periods set by other statutes are not available here.`
      : "LIMITATION PERIODS: none available (see MISSING OR UNCERTAIN).",
  )
  const byArticle = new Map<string, ArticlePeriod[]>()
  for (const p of f.periods) byArticle.set(p.article, [...(byArticle.get(p.article) ?? []), p])
  for (const [article, ps] of byArticle) {
    lines.push(`- čl. ${article}${ps[0]!.heading ? ` (${ps[0]!.heading})` : ""}: ${ps.map((p) => unitWord(p)).join(", ")}`)
    for (const p of ps) lines.push(`    "${p.sentence}"`)
  }
  if (!f.periods.length) lines.push("- none")
  const g = f.governing
  if (g && g.rule === "none") {
    const fl = g.floor
    lines.push(
      "",
      `GOVERNING ARTICLE — the kind of claim on the form is ${claimLabel(g.claim, f.jurisdiction)}. The program determined the governing article from that: čl. ${g.article}${g.heading ? ` (${g.heading})` : ""}. That article states no period of its own: the claim becomes time-barred when the limitation period for criminal prosecution of the specific offence runs out, if that period is longer than the ordinary period for damages${fl ? ` (čl. ${fl.article}: ${fl.periods.map((p) => unitWord(p)).join(", ")})` : ""}. The prosecution period is set by the criminal code, which is not available here, so the governing period could not be established. Do not state a prosecution period. Do not conclude that the claim is time-barred. Say plainly that the governing period depends on the limitation period for criminal prosecution of the offence and could not be established, and name what is missing (which offence, and its prosecution period).${fl ? ` If no period of čl. ${fl.article} has run counted from any date in the case facts, the claim is not time-barred whatever the offence.` : ""}`,
    )
    if (fl) {
      lines.push(...statusLines(fl.status, fl.article, f, !!f.governing?.startKnown))
      lines.push(ARITH_HEAD)
      for (const c of fl.comparisons) lines.push(compLine(c, `čl. ${fl.article}, ordinary period`))
    }
  } else if (g) {
    lines.push(
      "",
      `GOVERNING PERIOD — the kind of claim on the form is ${claimLabel(g.claim, f.jurisdiction)}. The program determined the governing article from that: čl. ${g.article}${g.heading ? ` (${g.heading})` : ""}, ${g.periods.map((p) => unitWord(p)).join(", ")}. The other listed articles govern other kinds of claims; do not apply them to this claim.`,
    )
    if (g.start === "next_calendar_year")
      lines.push(
        g.claim === "utilities"
          ? `The period of čl. ${g.article} runs from the end of the year in which the claim fell due; the program has counted it from the first day after the calendar year of each date in the case facts below. If a date in the facts is not the due date (a supply or invoice date), the due date may fall in a later year.`
          : `The periods of čl. ${g.article} run from the first day after the end of the calendar year in which the claim arose; the program has counted them that way below.`,
      )
    if (g.claim === "commercial")
      lines.push(
        g.deliveriesKnown
          ? `Limitation under čl. ${g.article} runs separately for each delivery of goods, work or service (čl. ${g.article} st. 2). The case facts describe a single delivery or a single invoice.`
          : `Limitation under čl. ${g.article} runs separately for each delivery of goods, work or service (čl. ${g.article} st. 2). The case facts do not show that there was only one delivery, so no single date can establish the whole claim as time-barred: do not conclude that the claim is time-barred; say that each delivery's period runs from its own due date and that those dates are missing.`,
      )
    if (g.rule === "all")
      lines.push(`The periods of čl. ${g.article} are alternatives: they differ by type of contract and by who claims (for the insured or a third party, life insurance has one period and other insurance another; the insurer's own claims have their own). Conclude that the claim is time-barred only if every period listed for čl. ${g.article} has run; otherwise say which type of contract and claimant decides, and what the facts say about it.`)
    if (g.roles) {
      lines.push(...roleLines(g, f))
    } else {
      lines.push(...statusLines(g.status, g.article, f, g.startKnown))
      if (g.comparisons.length) lines.push(ARITH_HEAD)
      for (const c of g.comparisons) lines.push(compLine(c, `čl. ${g.article}`))
    }
  } else if (f.periods.length) {
    lines.push(
      "",
      "NO KIND OF CLAIM — the form gives no kind of claim the program could map to an article, so which listed article governs is not confirmed. Conclude that the claim is time-barred only if the filing date is AFTER the end of every listed period, counted from every date in the case facts; otherwise say that the outcome depends on which article governs the claim and from which date its period runs, and which facts would decide it.",
    )
  }
  // With a governing article the other articles do not apply, and their every-date arithmetic only invites them.
  if (f.comparisons.length && !g) {
    lines.push("", "DATE ARITHMETIC (calendar dates only; which period governs the claim, and from which date it runs, is your legal judgement):")
    for (const c of f.comparisons) lines.push(`- ${unitWord(c.period)} after ${fmtDate(c.from)} is ${fmtDate(c.ends)}; the filing date ${fmtDate(c.filing)} is ${c.relation === "before" ? "BEFORE" : c.relation === "on" ? "ON" : "AFTER"} that date. (${c.articles.join(", ")})`)
  }
  const terms = f.jurisdiction ? LIMITATION_ARTICLES[f.jurisdiction] : undefined
  lines.push(
    "",
    f.defenceRaised
      ? "LIMITATION DEFENCE: the case facts state that the defendant has raised the limitation defence."
      : `LIMITATION DEFENCE: the case facts do not state that the defendant has raised the limitation defence. The court does not take limitation into account unless the debtor invokes it${terms ? ` (čl. ${terms.invoke} st. 3)` : ""}. Do not state as a fact that the claim is time-barred; if the period has run, say that the claim is time-barred if the defendant invokes limitation.`,
  )
  if (f.gaps.length) {
    lines.push("", "MISSING OR UNCERTAIN:")
    for (const g of f.gaps) lines.push(`- ${g}`)
  }
  lines.push(
    "",
    "LIMITATION RULES:",
    "1. If you state how much time has passed, use only the elapsed times above, exactly. Do not write \"more than N years\" unless the elapsed time above is more than N years.",
    "2. State a limitation period only if it is listed above, and cite the article it is listed with. Do not state any other period, from memory or from general knowledge.",
    g && g.rule === "none"
      ? `3. The governing article for this claim is čl. ${g.article}, and its period could not be established. Do not conclude that the claim is time-barred.`
      : g && g.roles
        ? `3. The governing article for this claim is čl. ${g.article}. Conclude that the claim is time-barred only if START DATES above marks a period of čl. ${g.article} as HAS RUN; then name that period, the date it runs from and what that date is (${(g.roles ?? []).filter((r) => r.role).map((r) => `${unitWord(r.period)}: ${roleLabelEn(r)}`).join("; ")}), and cite čl. ${g.article}. One period that has run is enough: the claim is time-barred even if another period of čl. ${g.article} has not run. Never count a period from another date of the facts (not the event that caused damage for the 3-year damages period, not the date a contract was made, money lent or an invoice issued for a period that runs from the due date). If no period has run and a period's start date is missing, say that the limitation outcome cannot be determined yet and name the missing date. If no period has run and none is missing, the claim is not time-barred, unless the case facts show an interruption or suspension of limitation; then name it and the facts it rests on.${g.claim === "commercial" && !g.deliveriesKnown ? " The claim is commercial and the case facts do not show a single delivery: do not conclude that it is time-barred." : ""}`
      : g
        ? `3. The governing article for this claim is čl. ${g.article}. Conclude that the claim is time-barred only if (a) you state the date the period is counted from — one of the dates in the case facts — and the fact in the case that makes it the start of that period, and (b) WHETHER EACH PERIOD HAS RUN above marks ${g.rule === "all" ? "every period of" : "that period of"} čl. ${g.article} "run counted from every date in the case facts". Cite čl. ${g.article}. If a period is marked run from some dates but not from others, the facts do not establish which date starts it: do not conclude that the claim is time-barred; say that the limitation outcome cannot be determined yet, give the computed elapsed times, and say what is missing (the date from which the period runs). ${g.rule === "all" ? "If the periods differ in whether they have run, the outcome depends on the type of contract and who claims; say so." : "If no period has run from any date, the claim is not time-barred, unless the case facts show an interruption or suspension of limitation; then name it and the facts it rests on."}${g.claim === "commercial" && !g.deliveriesKnown ? " The claim is commercial and the case facts do not show a single delivery: do not conclude that it is time-barred." : ""}`
        : "3. Conclude that the claim is time-barred only if (a) an elapsed time is listed above, (b) you name the listed period that governs this claim and why, (c) you state the date it is counted from — one of the dates in the case facts — and the fact that makes it the start, and (d) the date arithmetic above shows the filing date AFTER that period ends counted from every date in the case facts. If it has run from some dates but not others, the facts do not establish which date starts it: say that the limitation outcome cannot be determined yet and what is missing. If the filing date is BEFORE the end of the governing period, the claim is not time-barred on that period.",
    "4. If an elapsed time or a governing period is missing, say what is known and what is missing, and do not conclude that the claim is time-barred.",
  )
  return lines.join("\n")
}

/* ------------------------------------------------------------------ */
/* Post-check                                                          */
/* ------------------------------------------------------------------ */

const ELAPSED_CUE =
  /(?<!\p{L})(više od|vise od|više nego|preko|manje od|vise nego|већ од|више од|мање од|преко|več kot|manj kot|vec kot)\s+([\p{L}\d]+(?:\s+(?:i|in|и)\s+[\p{L}\d]+)?)\s+(godin\p{L}*|годин\p{L}*|let|leta|leto|letih|letu|leti|letom|mjesec\p{L}*|mesec\p{L}*|месец\p{L}*)(?!\p{L})/giu
/**
 * Expiry is the noun ("nakon isteka", "protekom roka", "po preteku", "pred iztekom"), never the
 * verb: "proteklo je manje od tri godine" is an elapsed claim, read by ELAPSED_CUE.
 */
const EXPIRY_NOUN = "(?<!\\p{L})(istek(?:a|u|om)?|protek(?:a|om|u)?|pretek(?:u|a)|potek(?:u|a)|iztek(?:u|om))(?!\\p{L})"
const EXPIRED_ADJ = new RegExp(`${EXPIRY_NOUN}\\s+(?:\\p{L}+\\s+){0,2}?(${PERIOD_ADJ})`, "giu")
/** "nakon isteka roka od tri godine", "po preteku roka treh let" */
const EXPIRED_NUM = new RegExp(`${EXPIRY_NOUN}\\s+(?:\\p{L}+\\s+){0,3}?(?:od\\s+)?([\\p{L}\\d]+)\\s+(godin\\p{L}*|годин\\p{L}*|let\\p{L}*|leta|mjesec\\p{L}*|mesec\\p{L}*)`, "giu")
/** "nakon isteka oba roka", "po izteku vseh rokov": every period the answer relies on has run out. */
const EXPIRED_ALL = new RegExp(`${EXPIRY_NOUN}\\s+(?:oba|obaju|obeh|obje|svih|vseh|оба|свих)\\s+(?:\\p{L}+\\s+)?(?:rok|рок)\\p{L}*`, "giu")
/**
 * Expiry stated with the verb, the period named before it in the same sentence (stored answers
 * 2026-12-07): "petogodišnji rok od nastanka štete jeste istekao 15.11.2027." (FBIH-E#1, false),
 * "trogodišnji rok … i istekao je 10.4.2026.", "zastaralni rok že potekel". A negation between
 * the period and the verb ("še ni potekel", "nije istekao") makes it no claim.
 */
const EXPIRED_VERB_ADJ = new RegExp(`(${PERIOD_ADJ})((?:[^.;:!?]|(?<=\\d)\\.){0,140}?)(?<!\\p{L})(istekao|istekla|isteklo|истекао|истекла|истекло|potekel|potekla|iztekel|iztekla)(?!\\p{L})`, "giu")
const EXPIRED_VERB_NUM = /(?<!\p{L})(?:rok\p{L}*|рок\p{L}*)\s+(?:\p{L}+\s+){0,2}?od\s+([\p{L}\d]+)\s+(godin\p{L}*|годин\p{L}*|let\p{L}*|leta)((?:[^.;:!?]|(?<=\d)\.){0,140}?)(?<!\p{L})(istekao|istekla|isteklo|истекао|истекла|potekel|potekla|iztekel|iztekla)(?!\p{L})/giu
/** A negation earlier in the same clause: "tužba nije podnesena nakon isteka …". */
const CLAUSE_NEGATION = /(?<!\p{L})(nije|ni|ne|није|не)(?!\p{L})/iu
/** "pre isteka …", "do isteka …", "pred iztekom …": before or until expiry, not an expiry claim. */
const BEFORE_EXPIRY = /(?<!\p{L})(pre|prije|pred|prej|do|before)\s*$/iu
/**
 * Expiry supposed or asked, not asserted: "ako se utvrdi da je rok od 5 godina istekao", "ne može se
 * utvrditi da li je rok od 5 godina bio istekao" (RS-D / HRV-D, 2026-12-22). The condition or the question
 * must govern the same clause; "ako tuženi istakne prigovor, trogodišnji rok je istekao" still asserts it.
 * Where the period is named before its verb, the clause of each is asked: "po 3-letnem roku uspe, če se izkaže,
 * da je že potekel 5-letni rok" (SLO-D, 2026-12-23) names the 3 years outside the "če" and the verb inside it.
 * Slovene "ali" (whether) counts only after a word of finding out that BCS does not share: in BCS "ali" is "but",
 * so "nema saznanja, ali …" and "obaveza je jasna, ali je rok istekao" assert what follows (2027-01-02).
 */
const SL_WHETHER =
  "(?<!\\p{L})(?:(?:ugotov|presod|določ|odvis|vprašanj|napoved)\\p{L}*|(?:ni|niti)\\s+(?:še\\s+|povsem\\s+)?(?:jasno|znano)|ocenit(?:i|ev)),?\\s+(?:od\\s+tega,?\\s+)?ali(?!\\p{L})"
const SUPPOSED = new RegExp(`(?<!\\p{L})(?:ako|ukoliko|уколико|ако|če|if|whether|da\\s+li|je\\s+li|да\\s+ли)(?!\\p{L})|${SL_WHETHER}`, "iu")
function isSupposed(s: string, at: number): boolean {
  const clause = s.slice(0, at).split(/[;:]|,(?!\s*(?:da|ali)(?!\p{L}))/u).pop() ?? ""
  return SUPPOSED.test(clause)
}
/** The same supposition opening the sentence, with its period: "3-letni", "petogodišnji", "rok od 5 godina". */
const SUPPOSED_EXPIRY = new RegExp(`^[\\s\\-*•–]*(?:\\*\\*[^*]{0,60}\\*\\*:?\\s*)?(?:ako|ukoliko|če)(?!\\p{L})[^.;:]{0,60}?(?<!\\p{L})(?:(${PERIOD_ADJ})|(\\d+)-(?:godišnj|letn)\\p{L}*|rok\\p{L}*\\s+od\\s+([\\p{L}\\d]+)\\s+(?:godin|let)\\p{L}*)[^.;:,]{0,60}?(?<!\\p{L})(?:istekao|potekel|iztekel)(?!\\p{L})`, "giu")
/** "… istekao je 1.12.2026., nakon podnošenja tužbe 20.11.2026.": the date first, then that it is after the filing. */
const AFTER_FILING = /^[\s,.]*(?:(?:to\s+je|dakle|odnosno|torej|tj\.)\s+)?(?:nakon|poslije|posle|po|after)\s+(?:datuma\s+|dana\s+)?(?:podnošenj|podnesen|vložitv|filing|the\s+filing)/iu
/**
 * "rok koji bi istekao 1.3.2027." only gives the period's end; "rok bi istekao pre podnošenja tužbe" says it had
 * run, so it is still judged by arithmetic (an RS damages answer counted the 3 years from the damage, 2026-12-06).
 */
const BEFORE_FILING = /^[\s,]*(?:već\s+|že\s+)?(?:pre|prije|pred|пре|прије)\s+(?:datuma\s+|dana\s+)?(?:podnošenj|podnesen|podizanj|vložitv|подношењ|поднесен|подизањ)/iu

/** Elapsed time stated with a verb and no comparison word: "prošlo je dvije godine i devet mjeseci". */
const ELAPSED_VERB =
  /(?<!\p{L})(prošl\p{L}*|protekl\p{L}*|minil\p{L}*|pretekl\p{L}*|прошл\p{L}*|протекл\p{L}*)\s+(?:je\s+|је\s+)?([\p{L}\d]+)\s+(godin\p{L}*|годин\p{L}*|let|leta|leto|letih|letu|leti|letom)(?!\p{L})(?:(?:\s*,\s*(?:(?:i|in|и)\s+)?|\s+(?:i|in|и)\s+)([\p{L}\d]+)\s+(mjesec\p{L}*|mesec\p{L}*|месец\p{L}*))?/giu
/** "Član 374", "članu 374", "članka 230", "člena 346", "čl. 371", "346. člen" */
const CITED_ARTICLE = /(?<!\p{L})(?:Član(?:a|u|om)?|Članak|Članka|Članku|Člen(?:a|u|om)?|Члан(?:а|у|ом)?|čl\.)\s*(\d{1,4}[a-zа-я]?)|(?:^|[\s(])(\d{1,4})\.\s*člen/giu
/**
 * A barred conclusion. "je" must be a word ("pitanje zastarelosti" is not one), and the
 * word after it must be the participle (zastarelo / zastarjela / zastaralo / zastario),
 * not the noun (zastarelosti). Up to two words may stand between ("je potraživanje tužioca
 * zastarelo"). Also read: "odbiti … kao zastareo", and accepting the defence ("prihvatiti /
 * usvojiti prigovor zastarjelosti", "prigovor … biti usvojen", "ugodilo ugovoru zastaranja").
 * Negation and hedges are judged per clause (isUnhedgedBarred).
 */
const BARRED =
  /((?<!\p{L})je\s+(?:\p{L}+\s+){0,2}?(?:zastar(?:el|jel|al)[oa]?|zastar(?:e|je|i)o)(?!\p{L})|(?<!\p{L})(?:zastar(?:el|jel|al)[oa]|zastar(?:e|je|i)o)\s+je(?!\p{L})|(?<!\p{L})је\s+(?:\p{L}+\s+){0,2}?(?:застар(?:ел|јел)[оа]?|застар(?:е|је|и)о)(?!\p{L})|(?<!\p{L})kao\s+zastar(?:eo|io|jeo|el[aoi]|jel[aoi]|al[aoi])(?!\p{L})|(?<!\p{L})као\s+застар(?:ео|ио|јео|ел[аои]|јел[аои])(?!\p{L})|(?<!\p{L})(?:prihvat|usvoj|uvaž)\p{L}*\s+(?:\p{L}+\s+)?prigovor\p{L}*\s+zastar\p{L}*|(?<!\p{L})(?:прихват|усвој)\p{L}*\s+(?:\p{L}+\s+)?приговор\p{L}*\s+застар\p{L}*|(?<!\p{L})prigovor\p{L}*\s+zastar\p{L}*\s+(?:\p{L}+\s+){0,3}?(?:usvojen|prihvaćen|uvažen)\p{L}*|(?<!\p{L})приговор\p{L}*\s+застар\p{L}*\s+(?:\p{L}+\s+){0,3}?(?:усвојен|прихваћен)\p{L}*|(?<!\p{L})ugodi\p{L}*\s+ugovoru\s+zastaranja|(?<!\p{L})terjatev\s+(?:je\s+)?zastaral\p{L}*|(?<!\p{L})nastupil\p{L}*\s+zastar|(?<!\p{L})time-barred(?!\p{L})|(?<!\p{L})zbog\s+(?:\p{L}+\s+){0,2}?zastar\p{L}*|(?<!\p{L})због\s+(?:\p{L}+\s+){0,2}?застар\p{L}*|(?<!\p{L})zaradi\s+(?:\p{L}+\s+){0,2}?zastaran\p{L}*|(?<!\p{L})prigovor\p{L}*\s+zastar\p{L}*\s+(?:je\s+)?(?:osnovan|utemeljen))/iu
// Whole words only: "nije" inside "najvjerovatnije" / "najverovatnije" is not a negation (live
// 2026-12-07, FBIH-E#1: "sud će najvjerovatnije odbiti tužbeni zahtjev kao zastario" passed clean).
// "a sud ne prihvati prigovor zastarjelosti" (BRC-C, 2026-12-22) is the defence failing, not succeeding.
const NEGATION = /(?<!\p{L})(ne\s+(?:bude|prihvat\p{L}*|usvoj\p{L}*|uvaž\p{L}*)|nije|neće|nece|ne bi|ne će|није|неће|ni|ne bo|ne\s+more|ne\s+može|ne\s+bi)(?!\p{L})/iu
/** Risk, condition, possibility: these sentences describe a scenario, not a conclusion. */
// "če" and "ako" are whole words: "Sodišče bo zavrnilo …" and "Tako je … zastarjelo" are not conditions
// (a wrong "barred" passed unread in Slovenian until 2026-12-23).
// Every hedge is a whole word. "omogućava / onemogućava zaključak da je zastarelo", "opomena je pomogla …" and
// "zaradi nezmožnosti …" hold "moguć", "mogla" and "možnost" and hedge nothing (2027-01-02).
const MAY_BE =
  "mogao|mogla|moglo|могао|могла|могло|mogu[ćc]\\p{L}*|могућ\\p{L}*|može|може|možnost\\p{L}*|eventual\\p{L}*|евентуал\\p{L}*|morebit\\p{L}*"
const HEDGE = new RegExp(`(?<!\\p{L})(?:rizik\\p{L}*|ризик\\p{L}*|tveganj\\p{L}*|ako|ако|ukoliko|уколико|če|izbj?eg\\p{L}*|izogni\\p{L}*|${MAY_BE}|u slučaju|v primeru)(?!\\p{L})`, "iu")
/**
 * A doubt that is itself negated is certainty: "bez sumnje", "nije sporno da", "ne može se osporiti da", "ne more
 * biti dvoma, da", "not in dispute" (2027-01-02: 47 of 59 such conclusions passed as hedged or denied). The phrase
 * is blanked out, at its own length, before the sentence is read, so any other hedge or negation still counts:
 * "bez sumnje potraživanje nije zastarelo", "nije sporno da bi mogla". Not masked, because the doubt stays or the
 * bar is what is denied: "nije bez sumnje", "nije isključeno", "nema rizika da …", "nema mogućnosti da prigovor …".
 */
const BETWEEN =
  "(?:(?:se|je|su|biti|bilo|bila|više|uopšte|uopće|nimalo|ni|imalo|nikakv\\p{L}*|ikakv\\p{L}*|svak\\p{L}*|ozbiljn\\p{L}*|razumn\\p{L}*|trunke|pravno|činjenično|među|između|strankama|stranaka|ovdje|ovde|stoga|zato|dakle|sploh|noben\\p{L}*|vsak\\p{L}*|kakršn\\p{L}*|resn\\p{L}*|med|tu)\\s+){0,4}"
const DOUBT = "(?:sumnj|dvojb|dilem|sporn|upitn|neizvj?esn|dvom|vprašljiv|pomislek)\\p{L}*|sporan|upitan|neizvj?estan|nesigurno"
const CANNOT = "(?:ne\\s+(?:može|mogu|možemo|more|moremo|morejo|bi\\s+(?:se\\s+)?mog\\p{L}*)|nije\\s+moguće|nemoguće\\s+je|ni\\s+mogoče|nemogoče\\s+je)"
const PLAIN_HEDGE = `(?:${MAY_BE}|rizik\\p{L}*|tveganj\\p{L}*|možno|mogoče|possib\\p{L}*|(?:a\\s+)?(?:mere\\s+)?risk)`
const BUT = "(?:nego|već|temveč|ampak|but)"
const FAILS_BECAUSE = "(?=[^.;:,]*?\\s(?:jer|ker|pošto|budući|zbog|zaradi|because|since|due)\\s)"
// "tužba neće uspeti jer je potraživanje zastarelo": the comma before "jer" is often left out. The claim is what
// fails; "prigovor zastarelosti neće uspeti jer …" denies the bar and is not matched.
const THE_DEFENCE = "(?:prigovor|ugovor\\p{L}*\\s+zastaran|defen[cs]e|objection)"
const WILL_FAIL_BECAUSE =
  `(?<!(?<!\\p{L})${THE_DEFENCE}[^.;:,]*)(?:neće|nije|nisu|ne\\s+bo|ni|niso|(?:will|is)\\s+not)\\s+(?:(?:se|biti|be|well)\\s+){0,2}` +
  `(?:usp|opsta|usvoj|prihva|osnovan|utemeljen|ugoden|succeed|upheld|founded)\\p{L}*` +
  `(?=(?:(?!(?<!\\p{L})${THE_DEFENCE})[^.;:,])*?\\s(?:jer|ker|pošto|budući|because|since)\\s)`
const CERTAINTY_G = new RegExp(
  "(?<!\\p{L})(?:" +
    [
      // the doubt denied
      `(?<!(?:nije|ni|nisu|niso|ne)\\s+)(?:bez|brez)\\s+${BETWEEN}(?:${DOUBT})`,
      `(?:nema|nije|nisu|ni|niso|niti|${CANNOT}|ne\\s+(?:postoji|treba|bi\\s+trebalo))\\s+${BETWEEN}(?:${DOUBT})`,
      `(?:${DOUBT})\\s+(?:nije|ni|nema),?(?=\\s+da\\s)`,
      "(?<!not\\s+)without\\s+(?:(?:any|a|reasonable|serious)\\s+){0,2}(?:doubt|question)",
      "(?:not|never|cannot)\\s+(?:(?:be|been|in|open\\s+to|seriously|reasonably|a\\s+matter\\s+of)\\s+){0,3}(?:doubt\\p{L}*|disput\\p{L}*|question\\p{L}*|contested|denied|avoided|uncertain)",
      "could\\s+not\\s+be\\s+(?:any\\s+)?(?:clearer|more\\s+(?:certain|obvious))",
      // "regardless of": "bez" denies nothing
      "bez\\s+obzira|brez\\s+ozira",
      // the conclusion cannot be denied or avoided
      `${CANNOT}\\s+${BETWEEN}(?:ospor|poreć|poric|negira|izbj?eć|zaobić|dovesti\\s+u\\s+pitanje|zanika|oporeka|izpodbi|izogni)\\p{L}*`,
      `${CANNOT}\\s+${BETWEEN}(?:\\p{L}+\\s+)?(?:ništa\\s+drugo|drugačij\\p{L}*|drukčij\\p{L}*|nič\\s+drugega|drugače)\\s+(?:\\p{L}+\\s+)?(?:nego|osim|već|kot)`,
      // more than a possibility
      `(?:nije|nisu|ni|niso|not)\\s+(?:samo|tek|le|zgolj|only|merely|just)\\s+${PLAIN_HEDGE}(?:,|\\s+${BUT})`,
      `(?:nije|nisu|ni|niso|not)\\s+${PLAIN_HEDGE},?\\s+${BUT}\\s+(?:(?:i|je|a)\\s+)?(?:izvj?es|sigur|gotov|neizbj?ež|certain)\\p{L}*`,
      // no risk, no possibility of something else
      "(?:bez|brez|nema|ni)\\s+" + BETWEEN + "(?:rizik|tveganj)\\p{L}*(?!\\p{L})(?!,?\\s+(?:da|od|zbog|zaradi|odbij\\p{L}*|odbac\\p{L}*|zavrn\\p{L}*)(?!\\p{L}))",
      "(?:bez|brez|nema|ni)\\s+" + BETWEEN + "(?:mogućnost|možnost)\\p{L}*\\s+(?:za\\s+)?(?:naplat|osporav|produž|izterjav|poplačil|plačil)\\p{L}*",
      // the claim cannot succeed, and the reason follows
      `(?:${CANNOT}|cannot)\\s+(?:(?:se|više|biti|be)\\s+){0,2}(?:usp|opsta|ostvar|naplat|usvoj|prihva|osnovan|utemeljen|izterja|ugoden|succeed|upheld|recover)\\p{L}*${FAILS_BECAUSE}`,
      WILL_FAIL_BECAUSE,
    ].join("|") +
    ")(?!\\p{L})",
  "giu",
)
/** The sentence in Latin, without the doubts it denies. Same length, so positions hold. */
const withoutDeniedDoubt = (s: string) => cyrillicToLatin(s).replace(CERTAINTY_G, (m) => " ".repeat(m.length))

/** A sentence that names a risk describes it throughout, across inserted phrases between commas. */
const RISK_SENTENCE = /(?<!\p{L})(rizik\p{L}*|ризик\p{L}*|tveganj\p{L}*)/iu

const JOIN = "[,\\s]+(?:(?:i|in|и)\\s+)?"
const NUM_UNIT = "([\\p{L}\\d]+)\\s+\\p{L}+"
/** Sticky: tried only at a token whose value equals the elapsed years. */
const ELAPSED_SEQ3 = new RegExp(`${NUM_UNIT}${JOIN}${NUM_UNIT}${JOIN}${NUM_UNIT}`, "uy")
const ELAPSED_SEQ2 = new RegExp(`${NUM_UNIT}${JOIN}${NUM_UNIT}`, "uy")
const TOKEN = /(?<![\p{L}\d])[\p{L}\d]+/gu

/**
 * Masks the answer's own restatement of a computed elapsed time, in digits or in words:
 * "4 godine, 4 mjeseca i 14 dana", "četiri godine, četiri mjeseca i 14 dana".
 */
function maskElapsedRestatements(s: string, rows: Elapsed[]): string {
  let out = s
  const num = (w: string | undefined) => (w == null ? null : wordValue(w.toLowerCase()))
  for (const e of rows) {
    for (const t of s.matchAll(TOKEN)) {
      if (num(t[0]) !== e.years) continue
      const i = t.index ?? 0
      for (const [re, withDays] of [[ELAPSED_SEQ3, true], [ELAPSED_SEQ2, false]] as const) {
        re.lastIndex = i
        const m = re.exec(s)
        if (m && num(m[2]) === e.months && (!withDays || num(m[3]) === e.days)) {
          out = out.slice(0, i) + " ".repeat(m[0].length) + out.slice(i + m[0].length)
          break
        }
      }
    }
    out = out.replace(new RegExp(`\\b${e.totalDays}\\s+\\p{L}+`, "gu"), (m) => " ".repeat(m.length))
  }
  return out
}

/**
 * A barred conclusion not negated or hedged in its own clause. The clause runs between the
 * nearest , ; : on either side of the match, so a hedge elsewhere in the sentence
 * ("razmotriti mogućnost pregovora, s obzirom na vjerovatnoću da će sud odbiti tužbu zbog
 * zastarjelosti") does not cover it, and "Rizik da sud prihvati prigovor zastarjelosti" stays a hedge.
 */
const BARRED_G = new RegExp(BARRED.source, "giu")

/**
 * The limitation period, unnamed by length, stated as expired (stored answers 2026-12-07):
 * "rok zastarjelosti istekao", "zakonski rok … istekao", "zastaralni rok potekel", "nakon isteka
 * roka", "po izteku zastaralnega roka". A period named by its length is read by the expiry checks.
 * Not read in a sentence with a condition or the counterfactual "bi" ("… da bi tražbina bila
 * zastarjela da je tuženik istaknuo prigovor", HRV-NODEF): there the expiry is a true fact.
 */
const UNNAMED_EXPIRY_G = new RegExp(`(?<!${PERIOD_ADJ}\\s+)(?<!\\p{L})(?:rok\\p{L}*\\s+(?:zastar\\p{L}*|za\\s+podnošenje\\s+tužbe)|zakonski\\s+rok)\\s+(?:je\\s+)?(?:istekao|istekla|isteklo)(?!\\p{L})|(?<!${PERIOD_ADJ}\\s+)(?<!\\p{L})рок\\p{L}*\\s+застар\\p{L}*\\s+(?:је\\s+)?(?:истекао|истекло)(?!\\p{L})|(?<!${PERIOD_ADJ}\\s+)(?<!\\p{L})zastaraln\\p{L}*\\s+rok\\p{L}*\\s+(?:je\\s+)?(?:že\\s+)?(?:potekel|iztekel)(?!\\p{L})|(?<!\\p{L})(?:nakon|posle|poslije)\\s+isteka\\s+(?:oba\\s+|svih\\s+)?rok\\p{L}*(?!\\s+od\\s)(?!\\p{L})|(?<!\\p{L})након\\s+истека\\s+(?:оба\\s+)?рок\\p{L}*|(?<!\\p{L})po\\s+(?:izteku|poteku)\\s+(?:obeh\\s+|vseh\\s+)?zastaraln\\p{L}*\\s+rok\\p{L}*`, "giu")
const COUNTERFACTUAL = /(?<!\p{L})(bi|би)(?!\p{L})/u
/** A precedent described in a relative clause: "presude … koje odbijaju tužbe zbog zastare" (HRV-C). */
const PRECEDENT_REL = /(?<!\p{L})(?:presud|odluk|sodb|пресуд|одлук)\p{L}*[^.;]{0,160}?(?<!\p{L})(koje|koji|koja|које|који|ki)(?!\p{L})/iu
/**
 * A decided case, reported: "Sud je potvrdio odbijanje zahtjeva zbog zastarjelosti u predmetu u kojem …",
 * "… predmet 71 0 P 288910 21 Rev, odbio je reviziju …" (RS-D, 2026-12-22). The court in this case has not
 * ruled, so a court act in the past tense, in a sentence that names a case, is not this answer's
 * conclusion. Future and conditional ("će odbiti", "bo zavrnilo", "bi odbio") are not matched.
 */
const COURT_ACT = "(?:potvrdi|odbi|ukinu|odbaci|preinači|usvoji|prihvati)(?:o|la|lo)|ugodil[oa]|sprejel[oa]|potvrđen[oa]|potrdil[oa]|zavrnil[oa]|razveljavil[oa]"
const COURT_RULED = new RegExp(`(?<!\\p{L})(?:je(?!\\p{L})(?:(?!(?<!\\p{L})(?:bo|će|bi|da)(?!\\p{L}))[^;:]){0,120}?(?<!\\p{L})(?:${COURT_ACT})|(?:${COURT_ACT})\\s+je)(?!\\p{L})`, "iu")
const NAMED_CASE = /(?<!\p{L})(predmet\p{L}*|zadev\p{L}*)(?!\p{L})/iu
/** From the ruling back to this case: "…, pa je i ovo potraživanje zastarjelo". */
const BACK_TO_THIS_CASE = /(?<!\p{L})(ov(?:aj|a|o|e|og|oga|om|ome|oj|dje|de)|tukaj|tudi|stoga|zato|dakle|pa|torej)(?!\p{L})/iu
function reportsRuling(s: string, at: number): boolean {
  const m = COURT_RULED.exec(s)
  if (!m || m.index >= at || !NAMED_CASE.test(s)) return false
  return !BACK_TO_THIS_CASE.test(s.slice(m.index, at))
}

/**
 * The other wordings of "barred", per language (probe of 2026-12-23: each language had some that BARRED does
 * not read). Latin only: the sentence is transliterated first, so Cyrillic is read by the same patterns.
 */
const W = (n: number) => `(?:(?!(?:da|jer|ako|li|nije|neće|ne|ni)\\s)\\p{L}+\\s+){0,${n}}?`
const DEFENCE = "prigovor\\p{L}*\\s+(?:\\p{L}+\\s+)?zastar\\p{L}*"
const SL_DEFENCE = "ugovor\\p{L}*\\s+zastaranja"
const LIKELY = "(?:ishod|izgled|vjerova|verova|vjeroja|izves|očekiv)\\p{L}*"
const EXPIRED_WORD = "(?:istekao|istekla|isteklo|potekel|potekla|iztekel|iztekla)"
const BARRED_OTHER_G = new RegExp(
  "(?<!\\p{L})(?:" +
  [
    // Bosnian, Croatian, Montenegrin, Serbian
    `${DEFENCE}\\s+${W(3)}(?:će\\s+${W(2)}(?:biti\\s+${W(2)})?|bit\\s+će\\s+${W(2)})(?:uspje|uspe|osnovan|prihvaćen|usvojen|uvažen)\\p{L}*`,
    // "će prigovor zastarelosti uspeti"; not "će sud odbiti prigovor zastarjelosti i razmatrati osnovanost …"
    `će\\s+(?:(?!\\p{L}*(?:ti|ći)\\s)\\p{L}+\\s+){0,2}?${DEFENCE}\\s+(?:(?!(?:i|ili|a|ali|da|jer|kao|ne)\\s)\\p{L}+\\s+){0,2}?(?:uspje|uspe|osnovan(?!ost)|prihvaćen|usvojen|uvažen)\\p{L}*`,
    `usp(?:je|e|ije|io|eo)\\p{L}*\\s+(?:s|sa|u)\\s+${W(2)}prigovor\\p{L}*\\s+zastar`,
    `nastupil\\p{L}*\\s+(?:je\\s+)?${W(1)}zastar(?:a|jelost|elost)(?!\\p{L})`,
    `zastar(?:a|jelost|elost)\\s+je\\s+${W(2)}nastupil`,
    `uslj?ij?ed\\s+${W(2)}zastar|usled\\s+${W(2)}zastar`,
    `osnovan\\s+je\\s+${W(2)}prigovor\\p{L}*\\s+zastar`,
    `${DEFENCE}\\s+${W(3)}je\\s+${W(2)}(?:osnovan(?!ost)|utemeljen(?!ost)|uspješ|uspeš)`,
    `${DEFENCE}\\s+${W(2)}(?:ocijeni|oceni)\\p{L}*\\s+(?:kao\\s+)?(?:osnovan(?!ost)|utemeljen(?!ost))`,
    `(?:ocijeni|oceni)\\p{L}*\\s+${W(2)}${DEFENCE}\\s+${W(2)}(?:osnovan(?!ost)|utemeljen(?!ost))`,
    `${LIKELY}\\s+${W(3)}(?:usvajanj|prihvaćanj|prihvatanj|uvažavanj)\\p{L}*\\s+${W(2)}${DEFENCE}`,
    `(?:usvajanj|prihvaćanj|prihvatanj|uvažavanj)\\p{L}*\\s+${W(2)}${DEFENCE}\\s+je\\s+${W(1)}${LIKELY}`,
    `je\\s+${W(6)}(?:zastar(?:el|jel)[oa]|zastar(?:e|je|i)o)(?!\\p{L})`,
    `je,[^.;:]{0,60},\\s+${W(3)}(?:zastar(?:el|jel)[oa]|zastar(?:e|je|i)o)(?!\\p{L})`,
    `je\\s+u\\s+zastari(?!\\p{L})`,
    // Slovenian
    `ugodi\\p{L}*\\s+${W(2)}ugovoru\\s+zastaranja`,
    `ugovoru\\s+zastaranja\\s+${W(2)}ugodi\\p{L}*`,
    `${SL_DEFENCE}\\s+${W(2)}(?:bo|je)\\s+${W(2)}(?:uspešen|uspel|utemeljen|sprejet)`,
    `bo\\s+${W(2)}${SL_DEFENCE}\\s+${W(2)}(?:uspešen|uspel|utemeljen|sprejet)`,
    `uspe(?!h)\\p{L}*\\s+(?:z|s)\\s+${W(1)}${SL_DEFENCE}`,
    `(?:z|s)\\s+${SL_DEFENCE}\\s+${W(2)}uspe\\p{L}*`,
    `uspeh\\s+${W(2)}${SL_DEFENCE}`,
    `sprej(?:el|me|et)\\p{L}*\\s+${W(2)}${SL_DEFENCE}`,
    `nastopil\\p{L}*\\s+(?:je\\s+)?zastaranje|zastaranje\\s+(?:je\\s+)?${W(2)}nastopil`,
    `(?:je|kot|biti)\\s+${W(3)}zastaran[aoi]?(?!\\p{L})`,
    // The claim fails because the period has run, limitation not named: "odbiti tužbeni zahtjev … jer je
    // trogodišnji zastarni rok istekao", "zavrnilo zahtevek …, ker je bila tožba vložena po izteku …".
    `(?:odbi|odbac|zavrn)\\p{L}*\\s+${W(2)}(?:zahtj?ev|tužb|zahtevek|zahtevk|tožb)(?:(?!prigovor|ugovor\\p{L}*\\s+zastar)[^.;:]){0,120}?(?:,\\s*|\\s)(?:jer|ker|saj|budući|pošto)\\s(?:(?!(?<!\\p{L})(?:pre|prije|pred)(?!\\p{L}))(?:[^.;:]|(?<=\\d)\\.)){0,120}?(?<!\\p{L})(?:rok\\p{L}*\\s+(?:\\p{L}+\\s+){0,8}?${EXPIRED_WORD}|(?:nakon|posle|poslije|po)\\s+(?:istek|protek|iztek|potek|pretek)(?:a|u)(?!\\p{L}))`,
    `zastarn\\p{L}*\\s+rok\\p{L}*\\s+(?:je\\s+)?(?:već\\s+)?${EXPIRED_WORD}`,
    // English
    "statute-barred|barred\\s+by\\s+(?:the\\s+)?(?:statute|limitation)",
    `(?:uphold|accept|sustain)\\p{L}*\\s+the\\s+${W(2)}limitation\\s+(?:defen[cs]e|objection|plea)`,
    `limitation\\s+(?:defen[cs]e|objection|plea)\\s+(?:will|is|would)\\s+${W(2)}(?:succeed|well-founded|founded|upheld|accepted)`,
    `limitation\\s+period\\s+(?:has\\s+)?(?:already\\s+)?(?:expired|run\\s+out)`,
    `dismiss\\p{L}*\\s+${W(4)}(?:because\\s+of|due\\s+to|on\\s+(?:the\\s+)?grounds?\\s+of)\\s+(?:the\\s+)?limitation`,
  ].join("|") + ")",
  "giu",
)
const OTHER_NEGATED = /(?<!\p{L})(?:ne\s+(?:bude|prihvat\p{L}*|usvoj\p{L}*|uvaž\p{L}*|uspe\p{L}*|uspje\p{L}*|uspije|ugodi\p{L}*|sprejme|bi|bo)|niti|malo\s+(?:verjetno|vjerovatno|vjerojatno|verovatno)|bez|brez|not|never|unlikely|(?<!\d\.?\s)may(?!\s+\d)|might|could|possib\p{L}*|if|unless|whether|risk|lahko)(?!\p{L})/iu
/** "malo verjetno, da bo ugovor zastaranja uspešen": the doubt stands before the comma. */
const DOUBTED = /(?<!\p{L})(?:malo\s+(?:verjetno|vjerovatno|vjerojatno|verovatno)|manj\s+verjetno|dvomljivo|upitno|unlikely)[^.;:]*$/iu
/** "ni mogoče zaključiti, da je zahtevek zastaran", "še ne utemeljuje sklepa, da je …". */
const NOT_CONCLUDED = /(?<!\p{L})(?:ni|nije|ne)\s+(?:mogoče|moguće|može|mogu|omogoč\p{L}*|omoguć\p{L}*|utemelj\p{L}*|dopušt\p{L}*)(?!\p{L})[^.;:]{0,100}$/iu
/** "Če se izkaže, da je od nastanka škode poteklo 5 let, je terjatev zastarana": an open fact decides. */
const IF_FOUND = /^[\s\-*•–]*(?:če|ako|ukoliko)\s+se\s+(?:izkaže|ugotovi|utvrdi|dokaže|pokaže)(?!\p{L})/iu
/** A decision cited by its number, whose ruling follows: "Vrhovni sud …, broj 57 0 Ps 103586 20 Rev, odbio je …". */
const CITED_RULING = /(?<!\p{L})(?:sud|sodišč)\p{L}*[^.;:]{0,60}?(?:(?<!\p{L})broj\s+\p{L}{0,4}\s*\d|\d+\/\d{2,4})/iu
/** An open question, not a conclusion: "da li / hoće li / je li …", Slovene "… presoditi, ali bo …". */
const OPEN_QUESTION = new RegExp(`(?<!\\p{L})li(?!\\p{L})|${SL_WHETHER}`, "iu")
/**
 * A denied conclusion is not the conclusion: "Nema osnova za zaključak da je potraživanje zastarelo", "ne može
 * se isključiti da je petogodišnji rok istekao", "ni podlage za sklep, da je terjatev zastarala", "nor does it
 * establish that the claim is time-barred" (2027-01-02: seven right drafts sent back). Read by grammar, not
 * by a negative word nearby: the denial must govern the very "da / that" clause the match stands in, with no
 * conjunction or comma between them. "Nema sumnje da je zastarelo" and "ne menja zaključak da je zastarelo"
 * deny something else and still conclude.
 */
const CLAUSE_WORDS = "(?:(?!(?:da|that|li|i|a|pa|ali|nego|već|jer|iako|in|ker|vendar|ampak|temveč|and|but|because|although)\\s)[\\p{L}\\d.-]+\\s+)"
const SURELY = "(?:(?:dovoljn|pravn|nikakv|valjan|pouzdan|sigur[an]|konačn|takv|jasn|zanesljiv|zadostn)\\p{L}*\\s+)?"
const NO_BASIS = `(?:nema(?:mo|ju)?|ne\\s+(?:daj|pruž|postoj)\\p{L}*|bez)\\s+${SURELY}(?:osnov|podat|uporišt)\\p{L}*`
const DENIAL = [
  // Bosnian, Croatian, Montenegrin, Serbian
  `${NO_BASIS}\\s+(?:za\\s+${SURELY}(?:zaključak|tvrdnju|ocj?enu|procj?enu|stav)|da\\s+se\\s+${SURELY}(?:zaključi|tvrdi|utvrdi))`,
  `ne\\s+(?:dopušt|dozvoljav|omoguć|podržav|podupir|opravdav|potkreplj)\\p{L}*\\s+${SURELY}zaključak`,
  `onemoguć\\p{L}*\\s+${SURELY}zaključak`,
  `bez\\s+${SURELY}(?:tvrdnje|zaključka)`,
  `(?:ne\\s+(?:može|mogu|možemo)|nije\\s+moguće|nemoguće\\s+je|je\\s+nemoguće|niti)\\s+${CLAUSE_WORDS}{0,6}?(?:zaključiti|tvrditi|utvrditi|potvrditi|isključiti(?:\\s+mogućnost)?)`,
  "ne\\s+(?:pokazuj|ukazuj|upućuj|dokazuj|znač)\\p{L}*",
  // Slovenian
  `(?:ni|nima|nimajo|brez|ne\\s+(?:daj|nud)\\p{L}*)\\s+${SURELY}(?:podlage|osnove)\\s+za\\s+${SURELY}(?:sklep|zaključek|ugotovitev|trditev)`,
  `ne\\s+(?:podpir|utemelj|omogoč|dopušč|potrj)\\p{L}*\\s+${SURELY}(?:sklepa|zaključka|ugotovitve|trditve)`,
  `onemogoč\\p{L}*\\s+${SURELY}(?:sklep|zaključek|ugotovitev)`,
  `(?:ni\\s+mogoče|nemogoče\\s+je|je\\s+nemogoče)\\s+${CLAUSE_WORDS}{0,4}?(?:sklepati|zaključiti|ugotoviti|trditi|izključiti)`,
  "ne\\s+(?:kaže|kažejo|pomeni|pomenijo|dokazuje|dokazujejo)",
  // English
  "no\\s+(?:(?:sufficient|legal|reliable|clear)\\s+)?(?:basis|grounds?)\\s+(?:to\\s+(?:conclude|find|say)|for\\s+(?:concluding|finding|saying|(?:the|a)\\s+(?:conclusion|finding)))",
  "(?:(?:do|does|did)\\s+not|cannot|nor\\s+(?:do|does|did|can)(?:\\s+\\p{L}+){1,4}?)\\s+(?:\\p{L}+\\s+)?(?:establish|show|prove|support|conclude|mean|indicate|be\\s+(?:concluded|said|established))(?:\\s+(?:the|a)\\s+conclusion)?",
].join("|")
const DENIED = new RegExp(`(?<!\\p{L})(?:${DENIAL}),?\\s+(?:da|that)\\s+${CLAUSE_WORDS}*$`, "iu")
/** "Nema osnova za odbijanje tužbe zbog zastarelosti", "… da se zahtev odbije kao zastareo". */
const DENIED_DISMISSAL = new RegExp(`(?<!\\p{L})${NO_BASIS}\\s+(?:za\\s+odbi|da\\s+se\\s+${CLAUSE_WORDS}{0,4}?odbi)\\p{L}*\\s+${CLAUSE_WORDS}*$`, "iu")
const NOT_BARRED_EN = /(?<!\p{L})not\s+(?:(?:yet|currently|be|become)\s+)*$/iu
/** What the denial leaves standing: "… da je zastarelo, već po trogodišnjem roku", "… osim po opštem roku". */
const STANDS_ELSEWHERE = /^[^.;:]*?(?<!\p{L})(?:već|nego|osim|ampak|temveč|razen|but|except)\s+(?:\p{L}+\s+)?(?:po|prema|na\s+osnovu|na\s+temelju|glede|under)(?!\p{L})/iu
function denied(s: string, at: number, end: number): boolean {
  const before = cyrillicToLatin(s.slice(0, at))
  if (STANDS_ELSEWHERE.test(cyrillicToLatin(s.slice(end)))) return false
  return DENIED.test(before) || DENIED_DISMISSAL.test(before) || (NOT_BARRED_EN.test(before) && /^(?:time|statute)-barred/i.test(s.slice(at, end)))
}
/** "Ne može se zaključiti da …", "nije moguće isključiti da …": the question is left open, the bar is not denied. */
const LEFT_UNDECIDED = /(?<!\p{L})(?:ne\s+(?:može|mogu|možemo)|nije\s+moguće|ni\s+mogoče|o?nemoguć\p{L}*|o?nemogoč\p{L}*|niti|cannot)(?!\p{L})/iu
/** The sentence denies that the claim is barred. */
function deniesBarred(sentence: string): boolean {
  const s = cyrillicToLatin(sentence)
  return [BARRED_G, BARRED_OTHER_G].some((re) =>
    [...s.matchAll(re)].some((m) => denied(s, m.index ?? 0, (m.index ?? 0) + m[0].length) && !LEFT_UNDECIDED.test(s.slice(0, m.index ?? 0))),
  )
}

function barredInOtherWords(s: string): boolean {
  const condition = CONDITION.test(s) || COUNTERFACTUAL.test(s)
  for (const m of s.matchAll(BARRED_OTHER_G)) {
    const i = m.index ?? 0
    if (DOUBTED.test(s.slice(0, i)) || NOT_CONCLUDED.test(s.slice(0, i)) || IF_FOUND.test(s) || denied(s, i, i + m[0].length)) continue
    // An unnamed expiry under a condition is no conclusion (as UNNAMED_EXPIRY_G below).
    if (condition && /^(?:zastarn|limitation\s+period)/iu.test(m[0])) continue
    if (PRECEDENT_REL.test(s.slice(0, i)) || reportsRuling(s, i)) continue
    const ruling = CITED_RULING.exec(s.slice(0, i))
    if (ruling && !BACK_TO_THIS_CASE.test(s.slice(ruling.index, i))) continue
    if (REPORTED.test(s.slice(0, i).split(/[;:]/).pop() ?? "") || OPEN_QUESTION.test(s.slice(0, i + m[0].length).split(/[;:]/).pop() ?? "")) continue
    const start = Math.max(s.lastIndexOf(",", i), s.lastIndexOf(";", i), s.lastIndexOf(":", i)) + 1
    const after = s.slice(i + m[0].length).search(/[,;:]/)
    const clause = s.slice(start, after < 0 ? s.length : i + m[0].length + after)
    if (!NEGATION.test(clause) && !HEDGE.test(clause) && !OTHER_NEGATED.test(clause)) return true
  }
  return false
}

/**
 * The match stands inside a question that the answer leaves open, in its own clause: "Otvoreno je da li je
 * potraživanje zastarelo", "Odprto je vprašanje, ali je terjatev zastarala". The citation rules ask for this
 * sentence when no article covers a point (2026-12-30). "Ali" alone is not enough: in BCS it means "but"
 * ("…, ali je potraživanje zastarelo" concludes).
 */
const ASKED_IN_CLAUSE = /(?<!\p{L})(?:li|whether)(?!\p{L})/iu
const SL_ASKED = /(?<!\p{L})(?:vprašanj\p{L}*|ni\s+(?:jasno|znano)),?\s*$/iu
function leftOpen(s: string, clauseStart: number, at: number, end: number): boolean {
  if (ASKED_IN_CLAUSE.test(s.slice(clauseStart, end))) return true
  if (!/^[\s\-*•–]*ali(?!\p{L})/iu.test(s.slice(clauseStart, at + 1))) return false
  return SL_ASKED.test(s.slice(0, clauseStart)) || (clauseStart === 0 && /\?\s*$/.test(s))
}

export function isUnhedgedBarred(sentence: string): boolean {
  const s = withoutDeniedDoubt(sentence)
  if (!RISK_SENTENCE.test(s) && barredInOtherWords(s)) return true
  if (RISK_SENTENCE.test(s)) return false
  const matches = [...s.matchAll(BARRED_G)]
  if (!CONDITION.test(s) && !COUNTERFACTUAL.test(s)) matches.push(...s.matchAll(UNNAMED_EXPIRY_G))
  for (const m of matches) {
    const i = m.index ?? 0
    if (PRECEDENT_REL.test(s.slice(0, i)) || reportsRuling(s, i)) continue
    const start = Math.max(s.lastIndexOf(",", i), s.lastIndexOf(";", i), s.lastIndexOf(":", i)) + 1
    const after = s.slice(i + m[0].length).search(/[,;:]/)
    const clause = s.slice(start, after < 0 ? s.length : i + m[0].length + after)
    if (leftOpen(s, start, i, i + m[0].length) || denied(s, i, i + m[0].length)) continue
    if (!NEGATION.test(clause) && !HEDGE.test(clause)) return true
  }
  return false
}

/** Possibility, not condition: "postoji mogućnost da…", "moglo bi biti…", "što može rezultirati…". */
const POSSIBILITY = new RegExp(`(?<!\\p{L})(?:${MAY_BE}|mogle|mogli|могле|могли|lahko)(?!\\p{L})`, "iu")
/** A condition anywhere in the sentence makes it a scenario: "Ako sud utvrdi … 15.11.2022., tužba bi mogla …". */
const CONDITION = /(?<!\p{L})(ako|ukoliko|уколико|ако|če|if|u slučaju|u tom slučaju|у том случају|v primeru|v tem primeru|in that case)(?!\p{L})/iu
/** "moglo bi biti zastarjelo", "bi lahko zastarala": barred as a possibility, which BARRED does not read. */
const BARRED_POSSIBLE = /((?<!\p{L})biti\s+(?:\p{L}+\s+)?(?:zastar(?:el|jel|al)[oa]?|застар(?:ел|јел)[оа]?)(?!\p{L})|(?<!\p{L})(?:bi|bo)\s+(?:lahko\s+)?zastaral\p{L}*)/giu
/** Where the outcome section ends: the confidence title. */
const CONFIDENCE_TITLE = /^[\s*#]*(?:\d\)\s*)?(?:NIVO POUZDANOSTI|RAZINA POUZDANOSTI|STOPNJA ZAUPANJA|НИВО ПОУЗДАНОСТИ|CONFIDENCE LEVEL|LEVEL OF CONFIDENCE)/imu

/**
 * A sentence that leans towards barred without concluding it: a barred phrase whose clause holds a
 * possibility hedge, with no negation in the clause, no condition in the sentence, and no risk named.
 * Measured 2026-12-06: "Stoga, postoji mogućnost da sud prihvati prigovor zastarelosti." (RS-E#1) and
 * "…što može rezultirati odbacivanjem tužbe zbog zastarjelosti." (FBIH-E#2) passed as neutral.
 */
function leansBarred(sentence: string): boolean {
  const s = withoutDeniedDoubt(sentence)
  if (RISK_SENTENCE.test(s) || CONDITION.test(s)) return false
  for (const re of [BARRED_G, BARRED_POSSIBLE]) {
    for (const m of s.matchAll(re)) {
      const i = m.index ?? 0
      const start = Math.max(s.lastIndexOf(",", i), s.lastIndexOf(";", i), s.lastIndexOf(":", i)) + 1
      const after = s.slice(i + m[0].length).search(/[,;:]/)
      const clause = s.slice(start, after < 0 ? s.length : i + m[0].length + after)
      const lead = s.slice(start, i)
      if (!NEGATION.test(lead) && POSSIBILITY.test(clause)) return true
    }
  }
  return false
}

/**
 * A "not barred" conclusion: "potraživanje nije zastarelo", "neće biti zastarjela", "nije nastupila
 * zastara", "sud će odbiti prigovor zastarelosti", "prigovor zastare nije osnovan", "terjatev ni
 * zastarala", "ugovor zastaranja ni utemeljen", "not time-barred". "Nije istekao rok" is not one: a
 * single period may truly not have run while another has.
 */
const NOT_BARRED = new RegExp(
  [
    // The claim succeeds because a period has not run (live 2026-12-07, RS-D audit and SLO-E, both with
    // a start date missing): "sud će prihvatiti tužbeni zahtev, jer trogodišnji rok … nije istekao",
    // "tožba … bo uspešna, saj petletni zastaralni rok … še ni potekel".
    "(?<!\\p{L})(?:prihvat\\p{L}*|usvoj\\p{L}*|uvaž\\p{L}*|uspe\\p{L}*|uspje\\p{L}*|uspješ\\p{L}*|uspeš\\p{L}*|прихват\\p{L}*|усвој\\p{L}*)[^.;]{0,80}?(?<!\\p{L})(?:jer|saj|ker|budući|zato\\s+što|због\\s+тога\\s+што|јер)(?!\\p{L})[^.;]{0,120}?(?<!\\p{L})(?:nije|ni|није)\\s+(?:\\p{L}+\\s+)?(?:istekao|istekla|isteklo|potekel|potekla|истекао|истекло)(?!\\p{L})",
    "(?<!\\p{L})(?:nije|neće|nece|ne\\s+bi|није|неће|не\\s+би)\\s+(?:\\p{L}+\\s+){0,2}?(?:zastar(?:el|jel)[oa]?|zastar(?:e|je|i)o|застар(?:ел|јел)[оа]?|застар(?:е|је|и)о)(?!\\p{L})",
    "(?<!\\p{L})(?:nije|није)\\s+(?:\\p{L}+\\s+)?(?:nastupil|наступил)\\p{L}*\\s+(?:zastar|застар)",
    "(?<!\\p{L})(?:odbi|odbac|одби|одбац)\\p{L}*\\s+(?:\\p{L}+\\s+)?(?:prigovor|приговор)\\p{L}*\\s+(?:zastar|застар)",
    "(?<!\\p{L})(?:prigovor|приговор)\\p{L}*\\s+(?:zastar|застар)\\p{L}*\\s+(?:\\p{L}+\\s+){0,3}?(?:nije|neće|није|неће)\\s+(?:biti\\s+|бити\\s+)?(?:osnovan|uspješ|uspeš|usvojen|prihvaćen|основан|успеш|усвојен|прихваћен)",
    "(?<!\\p{L})(?:ni|ne\\s+bo)\\s+(?:\\p{L}+\\s+){0,2}?zastaral\\p{L}*",
    "(?<!\\p{L})zastaranje\\s+ni\\s+nastopilo",
    "(?<!\\p{L})(?:zavrn|zavrač)\\p{L}*\\s+(?:\\p{L}+\\s+)?ugovor\\p{L}*\\s+zastaranja",
    "(?<!\\p{L})ugovor\\p{L}*\\s+zastaranja\\s+(?:ni|ne\\s+bo)\\s+(?:\\p{L}+\\s+)?(?:utemeljen|uspešen)",
    "(?<!\\p{L})not\\s+(?:be\\s+)?time-barred",
    // HRV-B 2026-12-07: "tužba … vjerojatno neće biti odbijena zbog zastare"
    "(?<!\\p{L})(?:nije|neće|nece|ne\\s+bi|ne\\s+bo|није|неће)\\s+(?:\\p{L}+\\s+){0,2}?(?:odbij|odbač|odbac|zavrnjen|zavrn|одбиј|одбач)\\p{L}*\\s+(?:\\p{L}+\\s+){0,2}?(?:zbog|zaradi|због)\\s+(?:\\p{L}+\\s+){0,2}?(?:zastar|застар)",
    // SLO-B 2026-12-07: "je malo verjetno, da bo ugovor zastaranja uspešen"
    "(?<!\\p{L})malo\\s+verjetno,?\\s+da\\s+bo\\s+ugovor\\p{L}*\\s+zastaranja\\s+uspe\\p{L}*",
  ].join("|"),
  "iu",
)
/** Someone's position, not the answer's conclusion: "tužilac tvrdi da potraživanje nije zastarelo". */
const REPORTED = /(?<!\p{L})(tvrd\p{L}*|navod\p{L}*|smatr\p{L}*|тврд\p{L}*|навод\p{L}*|сматр\p{L}*|trdi\p{L}*|navaja\p{L}*|argues|contends|(?:plaintiff|claimant|defendant|debtor|respondent|party|he|she|it)\s+claims)(?!\p{L})/iu
/**
 * "… nije zastarelo po petogodišnjem roku, ali jeste po trogodišnjem": the same sentence goes on to
 * say barred under another period, which is right (measured live 2026-12-07, SRB-C#3 attempt 1).
 */
const THEN_BARRED = /(?<!\p{L})(?:ali|a|međutim|али|а|међутим|vendar|toda|pa|but)\s+(?:\p{L}+\s+){0,4}?(?:jeste|јесте|je\s+(?:\p{L}+\s+){0,2}?zastar|је\s+(?:\p{L}+\s+){0,2}?застар|je\s+pa|is\s+(?:time-)?barred)/iu
export function isUnhedgedNotBarred(sentence: string): boolean {
  const s = withoutDeniedDoubt(sentence)
  const m = NOT_BARRED.exec(s)
  if (!m) return false
  if (THEN_BARRED.test(s.slice((m.index ?? 0) + m[0].length))) return false
  return !CONDITION.test(s) && !RISK_SENTENCE.test(s) && !POSSIBILITY.test(s) && !REPORTED.test(s)
}

/** "not barred" limited to one period: "u pogledu roka od 3 godine", "po subjektivnom roku", "po trogodišnjem roku". */
const PERIOD_SCOPE = new RegExp(`(?<!\\p{L})(?:u\\s+pogledu|u\\s+odnosu\\s+na|po\\s+osnovu|na\\s+osnovu|na\\s+temelju|po|prema|glede)\\s+(?:\\p{L}+\\s+)?(?:rok\\p{L}*|(?:${PERIOD_ADJ}|\\d+-(?:godišnj|letn)\\p{L}*)\\s+(?:\\p{L}+\\s+)?rok\\p{L}*)(?!\\p{L})`, "iu")
const UNDETERMINED = /(?<!\p{L})(?:ne\s+može|ne\s+mogu|nije\s+moguće|ni\s+mogoče)(?!\p{L})[^.;]{0,60}?(?<!\p{L})(?:utvrdi|ocijeni|oceni|procijeni|proceni|zaključi|predvid|ugotovi|presodi|napoveda)\p{L}*/iu
const DATE_MISSING = /(?<!\p{L})datum\p{L}*(?!\p{L})[^.;]{0,60}?(?<!\p{L})(?:nije|ni)\s+(?:naveden|poznat|znan|dat)[aoi]?(?!\p{L})|(?<!\p{L})(?:nije|ni)\s+(?:naveden|poznat|znan|dat)[aoi]?\s+datum/iu

/** The outcome section's sentences: the answer up to its confidence title. */
const outcomeSentences = (text: string) => {
  const m = CONFIDENCE_TITLE.exec(text)
  return splitAnswerSentences(m ? text.slice(0, m.index) : text)
}

/** Content-word stems (first five letters) of a phrase, for matching an expiry claim to the fact it counts from. */
const stems = (s: string) => new Set((s.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map((w) => w.slice(0, 5)))

/**
 * The start dates an expiry claim counts from: dates of the facts named in its own sentence, else
 * in the sentence before. With several, the one whose clause shares most word stems with what
 * follows the claim ("… od saznanja za lice koje je štetu prouzrokovalo" -> the clause "tek
 * 10.11.2025 saznao za lice koje je štetu prouzrokovalo"); on a tie, all of them. Empty when the
 * answer names none.
 */
function expiryStarts(sents: string[], si: number, at: number, f: LimitationFacts): CaseDate[] {
  const candidates = f.elapsedRows.map((r) => r.from)
  const named = (s: string) =>
    parseCaseDates(s).dates.filter((d) => candidates.some((c) => cmp(c, d) === 0)).map((d) => ({ d, s }))
  let found = named(sents[si]!)
  if (!found.length && si > 0) found = named(sents[si - 1]!)
  if (found.length <= 1) return found.map((x) => x.d)
  const tail = stems(sents[si]!.slice(at).split(/[,;.]/)[0] ?? "")
  const score = ({ d, s }: { d: CaseDate; s: string }) => {
    const segs = s.split(/[,;]/)
    let pos = 0
    const seg = segs.find((x) => (pos += x.length + 1) > d.at) ?? s
    return [...stems(seg)].filter((w) => tail.has(w)).length
  }
  const scored = found.map((x) => ({ d: x.d, n: score(x) }))
  const best = Math.max(...scored.map((x) => x.n))
  return scored.filter((x) => x.n === best).map((x) => x.d)
}

function wordsToNumber(s: string): number | null {
  const parts = s.toLowerCase().split(/\s+(?:i|in|и)\s+/u)
  const v = wordValue(parts[0]!)
  return v
}

function yearsOf(e: Elapsed): number {
  return e.years + e.months / 12 + e.days / 365.25
}

export type LimitationIssueKind =
  | "elapsed"
  | "period"
  | "expired"
  | "barred_no_basis"
  | "barred_uncited"
  | "barred_arith"
  | "barred_wrong_article"
  | "barred_conflict"
  | "barred_unconfirmed"
  | "barred_indeterminate"
  | "barred_no_start"
  | "barred_start_unconfirmed"
  | "barred_hedged"
  | "barred_per_delivery"
  | "barred_not_invoked"
  | "not_barred_run"
  | "not_barred_missing"
  | "barred_wrong_start"
export type LimitationIssue = { kind: LimitationIssueKind; message: string }

/** Messages only (the retry prompt and older callers). */
export function checkLimitationAnswer(content: string, f: LimitationFacts): string[] {
  return checkLimitationIssues(content, f).map((i) => i.message)
}

/** "5-letni", "3-godišnji": the digit form as the word the period patterns read. */
const YEAR_WORD: Record<string, [string, string]> = { "1": ["jedno", "eno"], "2": ["dvo", "dvo"], "3": ["tro", "tri"], "5": ["peto", "pet"], "10": ["deseto", "deset"] }
const spellYearAdjectives = (s: string) =>
  s.replace(/(?<![\p{L}\d])(\d{1,2})-?\s?(godišnj|letn)/giu, (all, n: string, stem: string) => (YEAR_WORD[n] ? YEAR_WORD[n]![/^g/i.test(stem) ? 0 : 1] + stem : all))

/**
 * Dates as the date reader and the sentence splitter need them: "1. 9. 2023" and "1. septembra 2023" become
 * "1.9.2023". With the spaces the splitter cut the sentence at each point, and an answer that named its start
 * date was sent back for not naming it (every barred Slovenian answer, once such answers were read: 2026-12-23).
 */
const MONTH_NAMES: Array<[RegExp, number]> = MONTHS.map(([m, n]) => [new RegExp(`^(?:${m})$`, "iu"), n])
const compactDates = (s: string) =>
  s
    .replace(/(?<![\d.])(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})(?!\d)/gu, "$1.$2.$3")
    .replace(/(?<![\d.])(\d{1,2})\.\s*(\p{L}{3,10})\s+(\d{4})(?!\d)/gu, (all, d: string, name: string, y: string) => {
      const m = MONTH_NAMES.find(([re]) => re.test(name))
      return m ? `${d}.${m[1]}.${y}` : all
    })

export function checkLimitationIssues(content: string, f: LimitationFacts): LimitationIssue[] {
  const issues: LimitationIssue[] = []
  const kindOf = (msg: string): LimitationIssueKind =>
    /^You concluded that the claim is not time-barred[\s\S]*, but the date that starts/.test(msg) ? "not_barred_missing"
    : /^You concluded that the claim is not time-barred/.test(msg) ? "not_barred_run"
    : /that period runs only from/.test(msg) ? "barred_wrong_start"
    : /runs separately for each delivery/.test(msg) ? "barred_per_delivery"
    : /does not take limitation into account unless/.test(msg) ? "barred_not_invoked"
    : /^You wrote that the claim may be time-barred/.test(msg) ? "barred_hedged"
    : /did not state the date the period is counted from/.test(msg) ? "barred_no_start"
    : /the facts do not establish which date starts/.test(msg) ? "barred_start_unconfirmed"
    : /states no period of its own/.test(msg) ? "barred_indeterminate"
    : /^You wrote that (a|the) .* period had run out/.test(msg) ? "expired"
      : /^You wrote "/.test(msg) ? "elapsed"
        : /^You stated a period/.test(msg) ? "period"
          : /did not cite the governing article/.test(msg) ? "barred_uncited"
            : /for the article\(s\) you cite|for the governing article/.test(msg) ? "barred_arith"
              : /but the governing article for this claim is/.test(msg) ? "barred_wrong_article"
                : /the articles you cite disagree/.test(msg) ? "barred_conflict"
                  : /which article governs is not confirmed/.test(msg) ? "barred_unconfirmed"
                  : "barred_no_basis"
  const errors = { push: (msg: string) => issues.push({ kind: kindOf(msg), message: msg }) }
  const text = compactDates(spellYearAdjectives(content.split("---META---")[0] ?? content))
  const sents = splitAnswerSentences(text)
  const rows = f.elapsedRows.map((r) => r.elapsed)
  const allowed = new Set(f.periods.map((p) => `${p.value}${p.unit}`))
  const stated = new Set<string>()
  const anchorArticles = new Set(f.periods.map((p) => p.article))
  const cited = new Set<string>()
  for (const m of text.matchAll(CITED_ARTICLE)) {
    const a = (m[1] ?? m[2] ?? "").toLowerCase()
    if (anchorArticles.has(a)) cited.add(a)
  }
  /** The periods "both / all periods" refers to: the governing article's, else the cited anchor articles'. */
  const datesList = (ds: CaseDate[]) => ds.map((d) => fmtDate(d)).join(", ")
  const reliedOn = f.periods.filter((p) => (f.governing ? p.article === f.governing.article : cited.has(p.article)))

  for (const [si, s] of sents.entries()) {
    // (a) elapsed claims
    let masked = maskElapsedRestatements(s, rows)
    for (const m of s.matchAll(ELAPSED_CUE)) {
      masked = masked.replace(m[0], " ".repeat(m[0].length))
      const n = wordsToNumber(m[2]!)
      if (n == null) continue
      const unit = /^(mjesec|mesec|месец)/iu.test(m[3]!) ? 1 / 12 : 1
      const claim = n * unit
      const less = /^(?:manje|мање|manj)(?!\p{L})/iu.test(m[1]!)
      if (!rows.length) {
        errors.push(`You wrote "${m[0]}", but no elapsed time could be computed from the case facts.`)
        continue
      }
      const ok = rows.some((e) => (less ? yearsOf(e) < claim : yearsOf(e) > claim))
      if (!ok) errors.push(`You wrote "${m[0]}", but the computed elapsed time is ${rows.map((e) => `${e.years} years, ${e.months} months and ${e.days} days`).join("; ")}.`)
    }
    for (const m of s.matchAll(ELAPSED_VERB)) {
      const years = wordValue(m[2]!.toLowerCase())
      if (years == null) continue
      masked = masked.replace(m[0], " ".repeat(m[0].length))
      const months = m[4] ? wordValue(m[4].toLowerCase()) : null
      if (!rows.length) {
        errors.push(`You wrote "${m[0]}", but no elapsed time could be computed from the case facts.`)
        continue
      }
      const ok = rows.some((e) => e.years === years && (months == null || e.months === months))
      if (!ok) errors.push(`You wrote "${m[0]}", but the computed elapsed time is ${rows.map((e) => `${e.years} years, ${e.months} months and ${e.days} days`).join("; ")}.`)
    }
    // (b) periods asserted in limitation sentences
    if (LIMITATION_STEM.test(masked) || LIMIT_WORD.test(masked)) {
      for (const p of extractPeriods(masked)) {
        stated.add(`${p.value}${p.unit}`)
        if (!allowed.has(`${p.value}${p.unit}`) && !isFactTerm(p, masked, f)) errors.push(`You stated a period of "${p.surface}", which is not among the listed limitation periods. Use only the listed periods.`)
      }
    }
    // expired-period claims: "nakon isteka trogodišnjeg roka", "po preteku triletnega roka",
    // "nakon isteka roka od tri godine", "po preteku roka treh let"
    const expired: Array<{ p: Period; surface: string; at?: number }> = []
    const beforeExpiry = (at: number | undefined) => {
      const i = at ?? 0
      // "početak i istek 3-godišnjeg roka poznati su" names the two ends of the period.
      if (/(?<!\p{L})(?:poče|zače)\p{L}*\s+(?:i|in)\s+$/iu.test(s.slice(0, i))) return true
      if (BEFORE_EXPIRY.test(s.slice(Math.max(0, i - 12), i))) return true
      const clause = s.slice(0, i).split(/[,;:]/).pop() ?? ""
      return CLAUSE_NEGATION.test(withoutDeniedDoubt(clause)) || isSupposed(s, i)
    }
    // The period's own end, named and said to fall after the filing: it had not run when the claim was
    // filed (FBIH-C, 2026-12-22). Dates may be split by the sentence splitter ("15. 6. 2026"), so read on.
    const endsAfterFiling = (p: Period, at: number) => {
      const rest = [s.slice(at), ...sents.slice(si + 1, si + 4)].join(" ").slice(0, 140)
      const d = parseCaseDates(rest).dates[0]
      if (!d || !f.filing || cmp(d, f.filing) <= 0) return false
      const comps = f.governing?.comparisons.length ? f.governing.comparisons : f.comparisons
      if (!comps.some((c) => c.period.value === p.value && c.period.unit === p.unit && c.relation !== "after" && cmp(c.ends, d) === 0)) return false
      const m = DATE_ONCE.exec(rest)
      return !!m && AFTER_FILING.test(rest.slice(m.index + m[0].length))
    }
    for (const m of s.matchAll(EXPIRED_ADJ)) {
      if (beforeExpiry(m.index)) continue
      const p = extractPeriods(m[2]!)[0]
      if (p) expired.push({ p, surface: m[0], at: (m.index ?? 0) + m[0].length })
    }
    for (const m of s.matchAll(EXPIRED_NUM)) {
      if (beforeExpiry(m.index)) continue
      const p = extractPeriods(`${m[2]} ${m[3]}`)[0]
      if (p) expired.push({ p, surface: m[0], at: (m.index ?? 0) + m[0].length })
    }
    for (const m of s.matchAll(EXPIRED_VERB_ADJ)) {
      if ((COUNTERFACTUAL.test(m[2]!) && !BEFORE_FILING.test(s.slice((m.index ?? 0) + m[0].length))) || CLAUSE_NEGATION.test(withoutDeniedDoubt(m[2]!)) || isSupposed(s, m.index ?? 0) || isSupposed(s, (m.index ?? 0) + m[0].length - m[3]!.length) || denied(s, m.index ?? 0, (m.index ?? 0) + m[0].length)) continue
      const p = extractPeriods(m[1]!)[0]
      const end = (m.index ?? 0) + m[0].length
      if (p && !endsAfterFiling(p, end)) expired.push({ p, surface: m[0].slice(0, 80), at: end })
    }
    for (const m of s.matchAll(EXPIRED_VERB_NUM)) {
      if (CLAUSE_NEGATION.test(withoutDeniedDoubt(m[3]!)) || isSupposed(s, m.index ?? 0) || isSupposed(s, (m.index ?? 0) + m[0].length - m[4]!.length) || denied(s, m.index ?? 0, (m.index ?? 0) + m[0].length)) continue
      const p = extractPeriods(`${m[1]} ${m[2]}`)[0]
      const end = (m.index ?? 0) + m[0].length
      if (p && !endsAfterFiling(p, end)) expired.push({ p, surface: m[0].slice(0, 80), at: end })
    }
    for (const m of s.matchAll(EXPIRED_ALL)) {
      if (beforeExpiry(m.index)) continue
      for (const p of reliedOn) expired.push({ p: { value: p.value, unit: p.unit }, surface: m[0] })
    }
    for (const { p, surface, at } of expired) {
      stated.add(`${p.value}${p.unit}`)
      // The governing article's own arithmetic (insurance counts from 1 January of the next year).
      // Role mode, a period whose start date is missing: it cannot be said to have run.
      const ownMissing = f.governing?.roles?.find((r) => r.period.value === p.value && r.period.unit === p.unit && !r.start)
      if (ownMissing) {
        errors.push(`You wrote that the ${p.value}-${p.unit} period had run out ("${surface}"), but it runs from ${roleLabelEn(ownMissing)}, which the case facts do not give, so whether it has run cannot be determined. Do not say that it has run out; say which date is missing.`)
        continue
      }
      const base = f.governing && f.governing.comparisons.length ? f.governing.comparisons : f.comparisons
      const rel = base.filter((c) => c.period.value === p.value && c.period.unit === p.unit)
      const g = f.governing
      if (g && g.comparisons.length && rel.length) {
        // With a governing article, the claim "the period has run out" is judged from the date it
        // counts from, hedged or not (measured 2026-12-06, RS-E#1 / FBIH-E#2: "nakon isteka
        // trogodišnjeg roka od saznanja za učinioca", true from 20.11.2022, false from 10.11.2025).
        const from = expiryStarts(sents, si, at ?? s.length, f)
        const unit = `${p.value}-${p.unit}`
        // Role mode: the period runs from its own start date only (lib/limitationDates.ts).
        const own = g.roles?.find((r) => r.period.value === p.value && r.period.unit === p.unit)
        if (own && from.length && (!own.start || !from.some((d) => cmp(d, own.start!) === 0))) {
          errors.push(
            `You wrote that the ${unit} period had run out ("${surface}"), counting it from ${datesList(from)}, but under čl. ${g.article} that period runs only from ${roleLabelEn(own)}${own.start ? `, ${fmtDate(own.start)}` : ", which the case facts do not give"}. Count each period only from its own start date in START DATES.`,
          )
        } else if (from.length) {
          const notRun = rel.filter((c) => from.some((d) => cmp(d, c.from) === 0) && c.relation !== "after")
          if (notRun.length)
            errors.push(`You wrote that the ${unit} period had run out ("${surface}"), but counted from ${notRun.map((c) => `${fmtDate(c.from)} it ends on ${fmtDate(c.ends)}`).join(" and ")}, after the filing date ${fmtDate(notRun[0]!.filing)}. Do not say that this period has run out.`)
        } else {
          const st = g.status.find((x) => x.period.value === p.value && x.period.unit === p.unit)
          if (st && !isEstablished(g, st)) {
            errors.push(
              st.status === "start_missing"
                ? `You wrote that the ${unit} period had run out ("${surface}"), but its start date is not in the case facts, so whether it has run cannot be determined. Do not say that it has run out; say which date is missing.`
                : st.status === "run_none"
                ? `You wrote that the ${unit} period had run out ("${surface}"), but the date arithmetic shows the filing date is before that period ends.`
                : `You wrote that the ${unit} period had run out ("${surface}") without the date it is counted from; ${st.status === "run_some" ? `it has run counted from ${datesList(st.runFrom)} but not from ${datesList(st.notRunFrom)}` : "the facts also give a month-only date"}. Name the date and the fact that starts the period, or do not say that it has run out.`,
            )
          }
        }
      } else if (!rel.length && rows.length) {
        const fromDates = f.elapsedRows.map((r) => r.from)
        const allBefore = f.filing && fromDates.every((d) => cmp(f.filing!, addPeriod(d, p.value, p.unit)) < 0)
        if (allBefore) errors.push(`You wrote that a ${p.value}-${p.unit} period had run out ("${surface}"), but the filing date is before that period ends.`)
      } else if (rel.length && rel.every((c) => c.relation !== "after")) {
        errors.push(`You wrote that the ${p.value}-${p.unit} period had run out ("${surface}"), but the date arithmetic shows the filing date is before that period ends.`)
      }
    }
  }

  // (c) a barred conclusion needs an elapsed time, a governing anchor article the answer names,
  // and date arithmetic on that article's period(s) that supports it
  // "Če se izkaže, da je 5-letni rok potekel …, je terjatev zastarala" (SLO-D, 2026-12-22): true, and
  // no conclusion, when that period's start date is the one missing.
  const onMissingPeriod = (s: string) => {
    for (const m of s.matchAll(SUPPOSED_EXPIRY)) {
      const missing = f.governing?.roles?.some((r) => !r.start && r.period.unit === "year" && r.period.value === (Number(m[2] ?? m[3]) || (m[1] ? extractPeriods(m[1])[0]?.value : wordValue((m[3] ?? "").toLowerCase()))))
      if (missing && !isUnhedgedBarred(s.slice(0, m.index ?? 0))) return true
    }
    return false
  }
  const barredAt = sents.map((s, i) => (isUnhedgedBarred(s) && !onMissingPeriod(s) ? i : -1)).filter((i) => i >= 0)
  const barredSentences = barredAt.map((i) => sents[i]!)
  // The start date the answer counts from: a date of the facts (not the filing date) in a barred
  // sentence or within two sentences of one.
  // Role mode: the start date of a period established as run, not any date of the facts.
  const startDates = f.governing?.roles
    ? f.governing.roles.filter((r) => r.start && f.governing!.status.some((s) => s.status === "run_all" && s.period.value === r.period.value && s.period.unit === r.period.unit)).map((r) => r.start!)
    : f.elapsedRows.map((r) => r.from)
  const namesStart = barredAt.some((i) =>
    sents.slice(Math.max(0, i - 2), i + 3).some((s) => parseCaseDates(s).dates.some((d) => startDates.some((x) => cmp(x, d) === 0))),
  )
  // Role mode: a barred sentence that counts one period of the governing article from a date that is
  // not that period's own start ("rok od tri godine protekao računajući od 15.11.2020.", the event).
  const wrongStart = (() => {
    const g = f.governing
    if (!g?.roles) return null
    for (const i of barredAt) {
      // The sentence and the next one: a splitter may break at "(čl. 376)".
      const sent = sents.slice(i, i + 2).join(" ")
      const ps = extractPeriods(sent).filter((p) => g.roles!.some((r) => r.period.value === p.value && r.period.unit === p.unit))
      const kinds = new Set(ps.map((p) => `${p.value}${p.unit}`))
      if (kinds.size !== 1) continue
      const own = g.roles.find((r) => r.period.value === ps[0]!.value && r.period.unit === ps[0]!.unit)!
      const named = parseCaseDates(sent).dates.filter((d) => !d.filing && !(f.filing && cmp(d, f.filing) === 0))
      // A missing start is the undetermined case below, not a wrong one. The period's own end is no start either.
      if (!own.start || !named.length || named.every((d) => g.comparisons.some((c) => cmp(c.ends, d) === 0)) || named.some((d) => cmp(d, own.start!) === 0)) continue
      return `You concluded that the claim is time-barred counting the ${unitWord(own.period)} period from ${datesList(named)}, but under čl. ${g.article} that period runs only from ${roleLabelEn(own)}, ${fmtDate(own.start)}. Count each period only from its own start date in START DATES.`
    }
    return null
  })()
  const noStartMsg = (label: string) =>
    `You concluded that the claim is time-barred but did not state the date the period is counted from. Name the date in the case facts from which the period of ${label} runs and the fact that makes it the start, or do not conclude that the claim is time-barred.`
  if (barredSentences.length) {
    if (!rows.length || !f.periods.length) {
      errors.push(`You concluded that the claim is time-barred ("${barredSentences[0]!.slice(0, 120)}"), but ${!rows.length ? "no elapsed time could be computed" : "no limitation period is available from the sources"}. Say what is missing instead.`)
    } else {
      const list = (as: Iterable<string>) => [...as].map((a) => `čl. ${a}`).join(", ")
      const g = f.governing
      if (g) {
        // The user's claim kind fixes the article; citing another one does not support the conclusion.
        const label = `čl. ${g.article}${g.heading ? ` (${g.heading})` : ""}`
        const notRunPeriods = g.periods.filter((p) => !g.comparisons.some((c) => c.period.value === p.value && c.period.unit === p.unit && c.relation === "after"))
        if (g.rule === "none") {
          errors.push(`You concluded that the claim is time-barred, but the governing article ${label} states no period of its own: the period is the limitation period for criminal prosecution of the specific offence, which could not be established from the sources. Do not conclude that the claim is time-barred; say that the governing period depends on the prosecution period for the offence and could not be established.`)
        } else if (!cited.has(g.article)) {
          if (cited.size) errors.push(`You concluded that the claim is time-barred on ${list(cited)}, but the governing article for this claim is ${label}. Apply čl. ${g.article}, or do not conclude that the claim is time-barred.`)
          else errors.push(`You concluded that the claim is time-barred but did not cite the governing article for this claim, ${label}. Name it, or do not conclude that the claim is time-barred.`)
        } else if (g.comparisons.length && g.comparisons.every((c) => c.relation !== "after")) {
          errors.push(`You concluded that the claim is time-barred, but for the governing article ${label} the date arithmetic shows the filing date is before the period ends.`)
        } else if (g.rule === "all" && g.comparisons.length && notRunPeriods.length) {
          errors.push(`You concluded that the claim is time-barred, but for the governing article ${label} the periods differ by type of contract and the date arithmetic shows the filing date is before the end of ${notRunPeriods.map((p) => unitWord(p)).join(", ")}. Say which type of contract decides and what the facts say about it, or do not conclude that the claim is time-barred.`)
        } else if (!g.deliveriesKnown) {
          errors.push(
            `You concluded that the claim is time-barred, but under ${label} limitation runs separately for each delivery of goods, work or service (čl. ${g.article} st. 2), and the case facts do not show that there was only one delivery. Do not conclude that the claim is time-barred; say that each delivery's period runs from its own due date, and that those dates are missing.`,
          )
        } else if (wrongStart) {
          errors.push(wrongStart)
        } else if (!namesStart && !(g.roles && !barredEstablished(g))) {
          errors.push(noStartMsg(`čl. ${g.article}`))
        } else if (!barredEstablished(g)) {
          const why = g.status
            .map((s) =>
              s.status === "start_missing" ? `${unitWord(s.period)}: its start date is not in the case facts`
              : s.status === "run_some" ? `${unitWord(s.period)} has run from ${datesList(s.runFrom)} but not from ${datesList(s.notRunFrom)}`
              : s.status === "run_none" ? `${unitWord(s.period)} has not run from any date`
              : !g.startKnown ? `${unitWord(s.period)} has run from every exact date, but the facts also give a month-only date`
              : `${unitWord(s.period)} has run from every date`,
            )
            .join("; ")
          errors.push(
            `You concluded that the claim is time-barred, but under the governing article ${label} the facts do not establish which date starts the period (${why}). Do not conclude that the claim is time-barred; say that the limitation outcome cannot be determined yet, give the computed elapsed times, and say what is missing: the date from which the period runs.`,
          )
        }
      } else if (!cited.size) {
        errors.push(`You concluded that the claim is time-barred but did not cite the governing article from the listed limitation periods (${list(anchorArticles)}). Name it, or do not conclude that the claim is time-barred.`)
      } else {
        const compsOf = (a: string) => {
          const ps = f.periods.filter((p) => p.article === a)
          return f.comparisons.filter((c) => ps.some((p) => p.value === c.period.value && p.unit === c.period.unit))
        }
        const run = [...cited].filter((a) => compsOf(a).some((c) => c.relation === "after"))
        const notRun = [...cited].filter((a) => compsOf(a).length > 0 && compsOf(a).every((c) => c.relation !== "after"))
        if (!run.length && notRun.length) {
          errors.push(`You concluded that the claim is time-barred, but for the article(s) you cite (${list(cited)}) the date arithmetic shows the filing date is before the period ends.`)
        } else if (run.length && notRun.length) {
          errors.push(`You concluded that the claim is time-barred, but the articles you cite disagree: the period of ${list(run)} has run out, the period of ${list(notRun)} has not. State which one governs this claim and why, or do not conclude that the claim is time-barred.`)
        } else {
          // No kind of claim confirms the article, so the model's choice of it cannot be checked
          // (measured 2026-12-05: čl. 383 for goods with no party status, čl. 374 for a household).
          // Barred only if it is barred under every article the anchor states a period for.
          // Established under an article: one of its periods has run counted from every date in the
          // facts (which date starts it is not known either), and no date is month-only.
          const established = (a: string) =>
            !f.imprecise.length &&
            f.periods.filter((p) => p.article === a).some((p) => {
              const cs = f.comparisons.filter((c) => c.period.value === p.value && c.period.unit === p.unit)
              return cs.length > 0 && cs.every((c) => c.relation === "after")
            })
          const anchorNotRun = [...anchorArticles].filter((a) => compsOf(a).length > 0 && !established(a))
          if (anchorNotRun.length) {
            const ps = (a: string) => f.periods.filter((p) => p.article === a).map((p) => unitWord(p)).join(" / ")
            errors.push(
              `You concluded that the claim is time-barred on ${list(cited)}, but which article governs is not confirmed (the form gives no kind of claim the program could map to an article): under ${anchorNotRun.map((a) => `čl. ${a} (${ps(a)})`).join(", ")} the period has not run counted from every date in the case facts. Do not conclude that the claim is time-barred; say that the outcome depends on which article governs the claim and from which date its period runs, and which facts would decide it.`,
            )
          } else if (!namesStart) {
            errors.push(noStartMsg(list(cited)))
          }
        }
      }
    }
  }
  // (c2) the bar is applied only if the debtor invokes it: without the defence in the facts, the
  // conclusion must be conditioned on it, in or near the barred sentence. Raised only
  // when the conclusion has no other defect: those already reject it, and the retry fixes one thing.
  if (barredSentences.length && !f.defenceRaised && !issues.some((i) => i.kind.startsWith("barred_"))) {
    // Two sentences each way: the answer splitter also breaks at "čl." ("zastarelo (čl." / "371), jer …").
    const unconditioned = barredAt.find((i) => !sents.slice(Math.max(0, i - 2), i + 3).some((x) => conditionsOnInvocation(x)))
    if (unconditioned !== undefined) {
      const inv = f.jurisdiction ? LIMITATION_ARTICLES[f.jurisdiction]?.invoke : undefined
      errors.push(
        `You concluded that the claim is time-barred ("${sents[unconditioned]!.slice(0, 120)}"), but the case facts do not state that the defendant has invoked limitation, and the court does not take limitation into account unless the debtor invokes it${inv ? ` (čl. ${inv} st. 3)` : ""}. Say that the claim is time-barred if the defendant invokes limitation, or do not conclude that it is time-barred.`,
      )
    }
  }
  // (d) a hedge that leans towards barred in the outcome section, under a governing article whose
  // period the facts do not establish as run: it reads as a conclusion, so it needs the same support.
  const g = f.governing
  if (g && !barredSentences.length) {
    const lean = outcomeSentences(text).find((s) => leansBarred(s))
    if (lean && (g.rule === "none" || !barredEstablished(g))) {
      errors.push(
        `You wrote that the claim may be time-barred ("${lean.slice(0, 140)}"), but under the governing article čl. ${g.article} the facts do not establish that its period has run (${g.status.map((s) => `${unitWord(s.period)}: ${s.status === "run_all" ? "run from every date" : s.status === "start_missing" ? "start date not in the facts" : s.status === "run_some" ? `run from ${datesList(s.runFrom)}, not from ${datesList(s.notRunFrom)}` : "not run from any date"}`).join("; ") || "no period of its own"}). Do not lean towards time-barred; say that the limitation outcome cannot be determined yet, give the computed elapsed times, and say what is missing.`,
      )
    }
  }
  // (e) the opposite error: the governing period is established as run from every date in the facts and
  // the defendant has invoked limitation, yet the answer concludes that the claim is not barred
  // (measured 2026-12-07, MNE-C: "potraživanje nije zastarjelo prema petogodišnjem roku", though the
  // 3-year period had run). Only when the answer concludes barred nowhere: "not barred under the
  // 5-year period, but barred under the 3-year one" is right.
  if (g && f.defenceRaised && !barredSentences.length && g.rule !== "none" && barredEstablished(g)) {
    const nb = sents.find((s) => isUnhedgedNotBarred(s) || deniesBarred(s))
    if (nb) {
      const ranStatus = g.status.filter((s) => s.status === "run_all")
      const run = ranStatus.map((s) => unitWord(s.period)).join(", ")
      // Role mode: say the date and what it is, not "every date".
      const own = g.roles ? ranStatus.map((s) => g.roles!.find((r) => r.period.value === s.period.value && r.period.unit === s.period.unit && r.start)).filter((r): r is RoleStart => !!r) : []
      const from = own.length ? `counted from ${own.map((r) => `${roleLabelEn(r)}, ${fmtDate(r.start!)}`).join("; ")}` : "counted from every date in the case facts"
      errors.push(
        `You concluded that the claim is not time-barred ("${nb.slice(0, 140)}"), but under the governing article čl. ${g.article} the ${run} period has run ${from}, before the filing date${f.filing ? ` ${fmtDate(f.filing)}` : ""}, and the defendant has invoked limitation. A claim is barred when any of its periods has run. Do not conclude that the claim is not time-barred; say that it is time-barred unless the period was interrupted or suspended, or the debtor acknowledged the barred obligation in writing.`,
      )
    }
  }
  // (f) role mode: a start date the governing article needs is missing and no period is established
  // as run, so the outcome is undetermined; "not barred" overstates it (live 2026-12-07: HRV-B and
  // SLO-B without the damage date, audit HRV-D / RS-D / SLO-D without the accident date).
  if (g?.roles && f.defenceRaised && !barredSentences.length && !barredEstablished(g)) {
    const missing = g.roles.filter((r) => !r.start)
    // "Prigovor nije osnovan u pogledu roka od 3 godine … Konačan ishod ne može se utvrditi jer nije
    // naveden datum nastanka štete" (RS-D#1, HRV-D#3, 2026-12-22) is the right answer: limited to a period
    // that is known not to have run, and the outcome said to be undetermined for the missing date.
    const outcome = outcomeSentences(text)
    const undetermined = outcome.some((s) => UNDETERMINED.test(s)) && outcome.some((s) => DATE_MISSING.test(s))
    const limitedToKnown = (s: string) => {
      if (!undetermined || !PERIOD_SCOPE.test(s)) return false
      const ps = extractPeriods(s).filter((p) => g.roles!.some((r) => r.period.value === p.value && r.period.unit === p.unit))
      return ps.length > 0 && ps.every((p) => g.status.some((x) => x.period.value === p.value && x.period.unit === p.unit && x.status === "run_none"))
    }
    const nb = missing.length ? outcome.find((s) => isUnhedgedNotBarred(s) && !limitedToKnown(s)) : undefined
    if (nb) {
      errors.push(
        `You concluded that the claim is not time-barred ("${nb.slice(0, 140)}"), but the date that starts ${missing.map((r) => `the ${unitWord(r.period)} period (${roleLabelEn(r)})`).join(" and ")} under čl. ${g.article} is not in the case facts, so whether that period has run cannot be determined. Do not conclude that the claim is not time-barred; say that the limitation outcome cannot be determined yet, give the periods whose start is known, and name the missing date.`,
      )
    }
  }

  const seen = new Set<string>()
  return issues.filter((i) => (seen.has(i.message) ? false : (seen.add(i.message), true)))
}

/* ------------------------------------------------------------------ */
/* Fallback: a failed retry never ships a barred conclusion            */
/* ------------------------------------------------------------------ */

type Lang = "sr" | "bs" | "hr" | "me" | "sl" | "en"

export function langOf(outputLanguage: string | null | undefined): Lang {
  const l = (outputLanguage ?? "").toLowerCase()
  if (l.includes("serb")) return "sr"
  if (l.includes("bosn")) return "bs"
  if (l.includes("croat")) return "hr"
  if (l.includes("montenegr")) return "me"
  if (l.includes("sloven")) return "sl"
  return "en"
}

/** BCS plural: one / few / many (11–14 take many). */
function bcs(n: number, one: string, few: string, many: string) {
  const d = n % 10, h = n % 100
  if (d === 1 && h !== 11) return `${n} ${one}`
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return `${n} ${few}`
  return `${n} ${many}`
}
/** Slovene plural: 1 / 2 / 3–4 / 5+ (by the last two digits). */
function sl(n: number, one: string, two: string, few: string, many: string) {
  const h = n % 100
  if (h === 1) return `${n} ${one}`
  if (h === 2) return `${n} ${two}`
  if (h === 3 || h === 4) return `${n} ${few}`
  return `${n} ${many}`
}

const TEXT: Record<Lang, {
  intro: string
  established: string
  elapsed: (from: string, to: string, filing: boolean, e: Elapsed) => string
  periodsHead: (law: string) => string
  noPeriods: string
  missing: string
  governing: string
  gap: (g: GapCode) => string
  period: (p: Period) => string
}> = {
  sr: {
    intro: "Merodavni rok zastarelosti nije bilo moguće pouzdano utvrditi iz izvora, pa se ne može zaključiti da je potraživanje zastarelo.",
    established: "Utvrđeno je:",
    elapsed: (f, t, fil, e) => `od ${f} do ${t}${fil ? " (podnošenje tužbe)" : ""} proteklo je ${bcs(e.years, "godina", "godine", "godina")}, ${bcs(e.months, "mesec", "meseca", "meseci")} i ${bcs(e.days, "dan", "dana", "dana")}`,
    periodsHead: (law) => `Rokovi zastarelosti iz zakona ${law}:`,
    noPeriods: "Rokovi zastarelosti nisu dostupni iz izvora.",
    missing: "Nedostaje:",
    governing: "potvrda koji se od navedenih rokova primenjuje na ovo potraživanje",
    gap: (g) => g.code === "no_dates" ? "datumi u činjenicama predmeta (u obliku dan.mesec.godina)"
      : g.code === "no_filing" ? `datum podnošenja tužbe (proteklo vreme je izračunato do danas, ${g.today})`
      : g.code === "imprecise" ? `tačan dan za „${g.text}"`
      : g.code === "no_act" ? "zakon o obligacionim odnosima za ovu jurisdikciju u bazi podataka"
      : "odredbe o rokovima zastarelosti iz zakona o obligacionim odnosima",
    period: (p) => p.unit === "year" ? bcs(p.value, "godina", "godine", "godina") : p.unit === "month" ? bcs(p.value, "mesec", "meseca", "meseci") : bcs(p.value, "dan", "dana", "dana"),
  },
  bs: {
    intro: "Mjerodavni rok zastarjelosti nije bilo moguće pouzdano utvrditi iz izvora, pa se ne može zaključiti da je potraživanje zastarjelo.",
    established: "Utvrđeno je:",
    elapsed: (f, t, fil, e) => `od ${f} do ${t}${fil ? " (podnošenje tužbe)" : ""} proteklo je ${bcs(e.years, "godina", "godine", "godina")}, ${bcs(e.months, "mjesec", "mjeseca", "mjeseci")} i ${bcs(e.days, "dan", "dana", "dana")}`,
    periodsHead: (law) => `Rokovi zastarjelosti iz zakona ${law}:`,
    noPeriods: "Rokovi zastarjelosti nisu dostupni iz izvora.",
    missing: "Nedostaje:",
    governing: "potvrda koji se od navedenih rokova primjenjuje na ovo potraživanje",
    gap: (g) => g.code === "no_dates" ? "datumi u činjenicama predmeta (u obliku dan.mjesec.godina)"
      : g.code === "no_filing" ? `datum podnošenja tužbe (proteklo vrijeme je izračunato do danas, ${g.today})`
      : g.code === "imprecise" ? `tačan dan za „${g.text}"`
      : g.code === "no_act" ? "zakon o obligacionim odnosima za ovu jurisdikciju u bazi podataka"
      : "odredbe o rokovima zastarjelosti iz zakona o obligacionim odnosima",
    period: (p) => p.unit === "year" ? bcs(p.value, "godina", "godine", "godina") : p.unit === "month" ? bcs(p.value, "mjesec", "mjeseca", "mjeseci") : bcs(p.value, "dan", "dana", "dana"),
  },
  me: {
    intro: "Mjerodavni rok zastarjelosti nije bilo moguće pouzdano utvrditi iz izvora, pa se ne može zaključiti da je potraživanje zastarjelo.",
    established: "Utvrđeno je:",
    elapsed: (f, t, fil, e) => `od ${f} do ${t}${fil ? " (podnošenje tužbe)" : ""} proteklo je ${bcs(e.years, "godina", "godine", "godina")}, ${bcs(e.months, "mjesec", "mjeseca", "mjeseci")} i ${bcs(e.days, "dan", "dana", "dana")}`,
    periodsHead: (law) => `Rokovi zastarjelosti iz zakona ${law}:`,
    noPeriods: "Rokovi zastarjelosti nijesu dostupni iz izvora.",
    missing: "Nedostaje:",
    governing: "potvrda koji se od navedenih rokova primjenjuje na ovo potraživanje",
    gap: (g) => g.code === "no_dates" ? "datumi u činjenicama predmeta (u obliku dan.mjesec.godina)"
      : g.code === "no_filing" ? `datum podnošenja tužbe (proteklo vrijeme je izračunato do danas, ${g.today})`
      : g.code === "imprecise" ? `tačan dan za „${g.text}"`
      : g.code === "no_act" ? "zakon o obligacionim odnosima za ovu jurisdikciju u bazi podataka"
      : "odredbe o rokovima zastarjelosti iz zakona o obligacionim odnosima",
    period: (p) => p.unit === "year" ? bcs(p.value, "godina", "godine", "godina") : p.unit === "month" ? bcs(p.value, "mjesec", "mjeseca", "mjeseci") : bcs(p.value, "dan", "dana", "dana"),
  },
  hr: {
    intro: "Mjerodavni rok zastare nije bilo moguće pouzdano utvrditi iz izvora, pa se ne može zaključiti da je tražbina zastarjela.",
    established: "Utvrđeno je:",
    elapsed: (f, t, fil, e) => `od ${f} do ${t}${fil ? " (podnošenje tužbe)" : ""} proteklo je ${bcs(e.years, "godina", "godine", "godina")}, ${bcs(e.months, "mjesec", "mjeseca", "mjeseci")} i ${bcs(e.days, "dan", "dana", "dana")}`,
    periodsHead: (law) => `Rokovi zastare iz zakona ${law}:`,
    noPeriods: "Rokovi zastare nisu dostupni iz izvora.",
    missing: "Nedostaje:",
    governing: "potvrda koji se od navedenih rokova primjenjuje na ovu tražbinu",
    gap: (g) => g.code === "no_dates" ? "datumi u činjenicama predmeta (u obliku dan.mjesec.godina)"
      : g.code === "no_filing" ? `datum podnošenja tužbe (proteklo vrijeme izračunato je do danas, ${g.today})`
      : g.code === "imprecise" ? `točan dan za „${g.text}"`
      : g.code === "no_act" ? "zakon o obveznim odnosima za ovu jurisdikciju u bazi podataka"
      : "odredbe o rokovima zastare iz zakona o obveznim odnosima",
    period: (p) => p.unit === "year" ? bcs(p.value, "godina", "godine", "godina") : p.unit === "month" ? bcs(p.value, "mjesec", "mjeseca", "mjeseci") : bcs(p.value, "dan", "dana", "dana"),
  },
  sl: {
    intro: "Odločilnega zastaralnega roka iz virov ni bilo mogoče zanesljivo ugotoviti, zato ni mogoče sklepati, da je terjatev zastarala.",
    established: "Ugotovljeno:",
    elapsed: (f, t, fil, e) => `od ${f} do ${t}${fil ? " (vložitev tožbe)" : ""} je preteklo ${sl(e.years, "leto", "leti", "leta", "let")}, ${sl(e.months, "mesec", "meseca", "meseci", "mesecev")} in ${sl(e.days, "dan", "dneva", "dnevi", "dni")}`,
    periodsHead: (law) => `Zastaralni roki iz zakona ${law}:`,
    noPeriods: "Zastaralni roki iz virov niso na voljo.",
    missing: "Manjka:",
    governing: "potrditev, kateri od navedenih rokov velja za to terjatev",
    gap: (g) => g.code === "no_dates" ? "datumi v dejstvih zadeve (v obliki dan.mesec.leto)"
      : g.code === "no_filing" ? `datum vložitve tožbe (pretečeni čas je izračunan do danes, ${g.today})`
      : g.code === "imprecise" ? `točen dan za „${g.text}"`
      : g.code === "no_act" ? "obligacijski zakonik za to pristojnost v podatkovni zbirki"
      : "določbe o zastaralnih rokih iz obligacijskega zakonika",
    period: (p) => p.unit === "year" ? sl(p.value, "leto", "leti", "leta", "let") : p.unit === "month" ? sl(p.value, "mesec", "meseca", "meseci", "mesecev") : sl(p.value, "dan", "dneva", "dnevi", "dni"),
  },
  en: {
    intro: "The governing limitation period could not be confirmed from the sources, so this analysis does not conclude that the claim is time-barred.",
    established: "Established:",
    elapsed: (f, t, fil, e) => `from ${f} to ${t}${fil ? " (filing of the claim)" : ""}: ${e.years} year${e.years === 1 ? "" : "s"}, ${e.months} month${e.months === 1 ? "" : "s"} and ${e.days} day${e.days === 1 ? "" : "s"}`,
    periodsHead: (law) => `Limitation periods in ${law}:`,
    noPeriods: "No limitation periods are available from the sources.",
    missing: "Missing:",
    governing: "confirmation of which of these periods governs this claim",
    gap: (g) => g.code === "no_dates" ? "day-precise dates in the case facts (d.m.yyyy)"
      : g.code === "no_filing" ? `the filing date (elapsed time was computed to today, ${g.today})`
      : g.code === "imprecise" ? `the exact day for "${g.text}"`
      : g.code === "no_act" ? "an obligations act for this jurisdiction in the database"
      : "the limitation provisions of the obligations act",
    period: (p) => `${p.value} ${p.unit}${p.value === 1 ? "" : "s"}`,
  },
}

type Rel = Comparison["relation"]
/** Fallback text when the user's claim kind fixed the governing article. */
const GOV_TEXT: Record<Lang, { intro: (a: string) => string; line: (a: string, h: string, period: string, from: string, ends: string, filing: string, rel: Rel) => string }> = {
  sr: {
    intro: (a) => `Zaključak odgovora o zastarelosti nije bilo moguće uskladiti sa merodavnim rokom (čl. ${a}), pa ga ova analiza ne iznosi.`,
    line: (a, h, p, from, ends, filing, rel) => `merodavni rok, čl. ${a}${h ? ` (${h})` : ""}: ${p}; računato od ${from} ističe ${ends}; tužba je podneta ${filing}, ${rel === "before" ? "pre isteka roka" : rel === "on" ? "na dan isteka roka" : "posle isteka roka"}`,
  },
  bs: {
    intro: (a) => `Zaključak odgovora o zastarjelosti nije bilo moguće uskladiti s mjerodavnim rokom (čl. ${a}), pa ga ova analiza ne iznosi.`,
    line: (a, h, p, from, ends, filing, rel) => `mjerodavni rok, čl. ${a}${h ? ` (${h})` : ""}: ${p}; računato od ${from} ističe ${ends}; tužba je podnesena ${filing}, ${rel === "before" ? "prije isteka roka" : rel === "on" ? "na dan isteka roka" : "nakon isteka roka"}`,
  },
  me: {
    intro: (a) => `Zaključak odgovora o zastarjelosti nije bilo moguće uskladiti s mjerodavnim rokom (čl. ${a}), pa ga ova analiza ne iznosi.`,
    line: (a, h, p, from, ends, filing, rel) => `mjerodavni rok, čl. ${a}${h ? ` (${h})` : ""}: ${p}; računato od ${from} ističe ${ends}; tužba je podnijeta ${filing}, ${rel === "before" ? "prije isteka roka" : rel === "on" ? "na dan isteka roka" : "nakon isteka roka"}`,
  },
  hr: {
    intro: (a) => `Zaključak odgovora o zastari nije bilo moguće uskladiti s mjerodavnim rokom (čl. ${a}), pa ga ova analiza ne iznosi.`,
    line: (a, h, p, from, ends, filing, rel) => `mjerodavni rok, čl. ${a}${h ? ` (${h})` : ""}: ${p}; računajući od ${from} istječe ${ends}; tužba je podnesena ${filing}, ${rel === "before" ? "prije isteka roka" : rel === "on" ? "na dan isteka roka" : "nakon isteka roka"}`,
  },
  sl: {
    intro: (a) => `Sklepa odgovora o zastaranju ni bilo mogoče uskladiti z odločilnim rokom (čl. ${a}), zato ga ta analiza ne navaja.`,
    line: (a, h, p, from, ends, filing, rel) => `odločilni rok, čl. ${a}${h ? ` (${h})` : ""}: ${p}; računano od ${from} poteče ${ends}; tožba je bila vložena ${filing}, ${rel === "before" ? "pred iztekom roka" : rel === "on" ? "na dan izteka roka" : "po izteku roka"}`,
  },
  en: {
    intro: (a) => `The answer's limitation conclusion could not be reconciled with the governing period (art. ${a}), so this analysis does not state it.`,
    line: (a, h, p, from, ends, filing, rel) => `governing period, art. ${a}${h ? ` (${h})` : ""}: ${p}; counted from ${from} it ends on ${ends}; the claim was filed on ${filing}, ${rel === "before" ? "before the period ends" : rel === "on" ? "on the day the period ends" : "after the period ends"}`,
  },
}

/**
 * The governing article is known but the facts do not establish which date starts its period
 * (several dates, or a month-only one): the outcome is undetermined. Intro and the missing item.
 */
const START_TEXT: Record<Lang, { intro: (a: string) => string; missing: (a: string) => string }> = {
  sr: {
    intro: (a) => `Iz činjenica predmeta nije moguće utvrditi od kog datuma teče rok zastarelosti iz čl. ${a}, pa ishod u pogledu zastarelosti zasad nije moguće odrediti.`,
    missing: (a) => `datum od kog teče rok iz čl. ${a} (svaki rok teče od dana koji taj član određuje)`,
  },
  bs: {
    intro: (a) => `Iz činjenica predmeta nije moguće utvrditi od kojeg datuma teče rok zastarjelosti iz čl. ${a}, pa ishod u pogledu zastarjelosti zasad nije moguće odrediti.`,
    missing: (a) => `datum od kojeg teče rok iz čl. ${a} (svaki rok teče od dana koji taj član određuje)`,
  },
  me: {
    intro: (a) => `Iz činjenica predmeta nije moguće utvrditi od kojeg datuma teče rok zastarjelosti iz čl. ${a}, pa ishod u pogledu zastarjelosti zasad nije moguće odrediti.`,
    missing: (a) => `datum od kojeg teče rok iz čl. ${a} (svaki rok teče od dana koji taj član određuje)`,
  },
  hr: {
    intro: (a) => `Iz činjenica predmeta nije moguće utvrditi od kojeg datuma teče rok zastare iz čl. ${a}, pa ishod u pogledu zastare zasad nije moguće odrediti.`,
    missing: (a) => `datum od kojeg teče rok iz čl. ${a} (svaki rok teče od dana koji taj članak određuje)`,
  },
  sl: {
    intro: (a) => `Iz dejstev zadeve ni mogoče ugotoviti, od katerega dne teče zastaralni rok iz čl. ${a}, zato izida glede zastaranja zaenkrat ni mogoče določiti.`,
    missing: (a) => `datum, od katerega teče rok iz čl. ${a} (vsak rok teče od dneva, ki ga določa ta člen)`,
  },
  en: {
    intro: (a) => `From the case facts it cannot be established from which date the limitation period of art. ${a} runs, so the limitation outcome cannot be determined yet.`,
    missing: (a) => `the date from which the period of art. ${a} runs (each period runs from the day its article sets)`,
  },
}

/**
 * The facts establish the claim as barred (barredEstablished): the governing period has run counted
 * from the one date in the facts, or from every date when there are several, so which of them starts
 * it does not matter. The fallback states that instead of "undetermined". Measured 2026-12-06: shape A
 * (both periods run from both dates) and audit SLO-C fell back because the answer named no start date,
 * and the fallback then told the user the outcome could not be determined.
 */
/*
 * The established-barred sentence is written by lib/limitationTerms.ts establishedBarredText: it names
 * each act's own sections, read from the stored headings (Serbia and RS "Zastoj / Prekid
 * zastarevanja", 381 / 387; FBiH the same articles, "zastarijevanja"; Montenegro "Zastoj / Prekid
 * zastarijevanja", 391 / 396; Croatia "Zastoj / Prekid zastare", 235 / 240; Slovenia "Zadržanje /
 * Pretrganje zastaranja", 358 / 364), the waiver after expiry (366 / 375 / 220 / 341), and asserts the
 * bar only when the facts state that the defendant has invoked limitation (360(3) / 369(3) / 214(3) / 335(3)).
 */

/**
 * The missing item for two kinds whose start the article states itself. Damages: three years from
 * knowledge of the damage and of who caused it, five years from when the damage arose (SRB/RS/FBiH
 * 376, HR 230, MNE 385, SLO 352). Commercial: each delivery runs on its own (374(2) / 228(2) /
 * 383(2) / 349(2)), so the due date of each one.
 */
const MISSING_START: Record<Lang, { damages: (a: string) => string; commercial: (a: string) => string }> = {
  sr: {
    damages: (a) => `datum kad je oštećeni saznao za štetu i za lice koje ju je učinilo (rok od tri godine) i datum kad je šteta nastala (rok od pet godina), čl. ${a}`,
    commercial: (a) => `datum dospelosti svake isporuke (zastarevanje teče odvojeno za svaku isporuku robe, izvršeni rad ili uslugu, čl. ${a} st. 2)`,
  },
  bs: {
    damages: (a) => `datum kad je oštećeni saznao za štetu i za lice koje ju je učinilo (rok od tri godine) i datum kad je šteta nastala (rok od pet godina), čl. ${a}`,
    commercial: (a) => `datum dospjelosti svake isporuke (zastarijevanje teče odvojeno za svaku isporuku robe, izvršeni rad ili uslugu, čl. ${a} st. 2)`,
  },
  me: {
    damages: (a) => `datum kad je oštećeni saznao za štetu i za lice koje ju je prouzrokovalo (rok od tri godine) i datum kad je šteta nastala (rok od pet godina), čl. ${a}`,
    commercial: (a) => `datum dospjelosti svake isporuke (zastarijevanje teče odvojeno za svaku isporuku robe, izvršeni rad ili uslugu, čl. ${a} st. 2)`,
  },
  hr: {
    damages: (a) => `datum kad je oštećenik doznao za štetu i za osobu koja ju je učinila (rok od tri godine) i datum kad je šteta nastala (rok od pet godina), čl. ${a}`,
    commercial: (a) => `datum dospijeća svake isporuke (zastara teče odvojeno za svaku isporuku robe, izvršeni rad ili uslugu, čl. ${a} st. 2)`,
  },
  sl: {
    damages: (a) => `datum, ko je oškodovanec zvedel za škodo in za tistega, ki jo je povzročil (rok treh let), in datum, ko je škoda nastala (rok petih let), čl. ${a}`,
    commercial: (a) => `datum zapadlosti vsake dobave (zastaranje teče posebej za vsako dobavo blaga, opravljeno delo ali storitev, čl. ${a} odst. 2)`,
  },
  en: {
    damages: (a) => `the date the injured party learned of the damage and of who caused it (the three-year period) and the date the damage arose (the five-year period), art. ${a}`,
    commercial: (a) => `the due date of each delivery (limitation runs separately for each delivery of goods, work or service, art. ${a}(2))`,
  },
}

/** rule "none": the program-written statement that the governing period could not be established. */
const INDETERMINATE_NOTE: Record<Lang, (a: string, h: string, floor: string | null) => string> = {
  sr: (a, h, fl) => `Napomena o zastarelosti: merodavan je čl. ${a}${h ? ` (${h})` : ""}. Zahtev za naknadu štete prouzrokovane krivičnim delom zastareva kad istekne rok zastarelosti krivičnog gonjenja za konkretno krivično delo, ako je taj rok duži od opšteg roka za naknadu štete${fl ? ` (${fl})` : ""}. Taj rok propisuje krivični zakon, koji nije među dostupnim izvorima, pa merodavni rok zastarelosti nije bilo moguće utvrditi.`,
  bs: (a, h, fl) => `Napomena o zastarjelosti: mjerodavan je čl. ${a}${h ? ` (${h})` : ""}. Zahtjev za naknadu štete prouzrokovane krivičnim djelom zastarijeva kad istekne rok zastarjelosti krivičnog gonjenja za konkretno krivično djelo, ako je taj rok duži od općeg roka za naknadu štete${fl ? ` (${fl})` : ""}. Taj rok propisuje krivični zakon, koji nije među dostupnim izvorima, pa mjerodavni rok zastarjelosti nije bilo moguće utvrditi.`,
  me: (a, h, fl) => `Napomena o zastarjelosti: mjerodavan je čl. ${a}${h ? ` (${h})` : ""}. Zahtjev za naknadu štete prouzrokovane krivičnim djelom zastarijeva kad istekne rok zastarjelosti krivičnog gonjenja za konkretno krivično djelo, ako je taj rok duži od opšteg roka za naknadu štete${fl ? ` (${fl})` : ""}. Taj rok propisuje krivični zakonik, koji nije među dostupnim izvorima, pa mjerodavni rok zastarjelosti nije bilo moguće utvrditi.`,
  hr: (a, h, fl) => `Napomena o zastari: mjerodavan je čl. ${a}${h ? ` (${h})` : ""}. Zahtjev za naknadu štete prouzročene kaznenim djelom zastarijeva kad istekne rok zastare kaznenog progona za konkretno kazneno djelo, ako je taj rok dulji od općeg roka za naknadu štete${fl ? ` (${fl})` : ""}. Taj rok propisuje kazneni zakon, koji nije među dostupnim izvorima, pa mjerodavni rok zastare nije bilo moguće utvrditi.`,
  sl: (a, h, fl) => `Opomba o zastaranju: odločilen je čl. ${a}${h ? ` (${h})` : ""}. Odškodninski zahtevek za škodo, povzročeno s kaznivim dejanjem, zastara, ko izteče zastaralni rok za kazenski pregon za konkretno kaznivo dejanje, če je ta rok daljši od splošnega roka za odškodninske terjatve${fl ? ` (${fl})` : ""}. Ta rok določa kazenski zakonik, ki ni med razpoložljivimi viri, zato odločilnega zastaralnega roka ni bilo mogoče ugotoviti.`,
  en: (a, h, fl) => `Note on limitation: the governing article is art. ${a}${h ? ` (${h})` : ""}. A claim for damage caused by a criminal offence becomes time-barred when the limitation period for criminal prosecution of the specific offence runs out, if that period is longer than the ordinary period for damages${fl ? ` (${fl})` : ""}. That period is set by the criminal code, which is not among the available sources, so the governing limitation period could not be established.`,
}

/** The note for a governing article with no period of its own; null for every other case. */
export function indeterminateLimitationNote(f: LimitationFacts, outputLanguage: string | null | undefined): string | null {
  const g = f.governing
  if (!g || g.rule !== "none") return null
  const lang = langOf(outputLanguage)
  const fl = g.floor ? `čl. ${g.floor.article}: ${g.floor.periods.map((p) => TEXT[lang].period(p)).join(" / ")}` : null
  return INDETERMINATE_NOTE[lang](g.article, g.heading, fl)
}

/**
 * The article's own rubrika without the section label before it:
 * "2. odsek: ČAS, KI JE POTREBEN ZA ZASTARANJE Splošni zastaralni rok" -> "Splošni zastaralni rok",
 * "Odsek 2 Vreme potrebno za zastarelost Opšti rok zastarelosti" -> "Opšti rok zastarelosti".
 */
export function articleRubrika(heading: string): string {
  let s = heading.replace(/^\d+\.\s*\p{L}+:\s*/u, "").replace(/^(?:Odsjek|Odsek|Odjeljak|Odeljak|Одсек|Одељак)\s+\d+\.?\s+/u, "")
  s = s.replace(/^(?:[\p{Lu}\d.:,]+\s+)+(?=\p{Lu}\p{Ll})/u, "")
  return (s.split(/(?<=\p{Ll})\s+(?=\p{Lu}\p{Ll})/u).pop() ?? "").trim()
}

/** The program-written limitation statement that replaces a conclusion the guard could not fix. */
/** What starts each role's period, and the line for a period whose start date is not known. */
const ROLE_TEXT: Record<Lang, Record<DateRole, string> & { unknown: (label: string) => string }> = {
  sr: {
    maturity: "dan dospelosti potraživanja",
    knowledge: "dan kada je oštećeni saznao za štetu i za učinioca",
    damageArose: "dan nastanka štete",
    unknown: (l) => `početak roka: ${l}; taj datum nije naveden u činjenicama predmeta`,
  },
  bs: {
    maturity: "dan dospijeća potraživanja",
    knowledge: "dan kada je oštećeni saznao za štetu i za učinioca",
    damageArose: "dan nastanka štete",
    unknown: (l) => `početak roka: ${l}; taj datum nije naveden u činjenicama predmeta`,
  },
  me: {
    maturity: "dan dospjelosti potraživanja",
    knowledge: "dan kada je oštećeni saznao za štetu i za učinioca",
    damageArose: "dan nastanka štete",
    unknown: (l) => `početak roka: ${l}; taj datum nije naveden u činjenicama predmeta`,
  },
  hr: {
    maturity: "dan dospijeća tražbine",
    knowledge: "dan kada je oštećenik saznao za štetu i za štetnika",
    damageArose: "dan nastanka štete",
    unknown: (l) => `početak roka: ${l}; taj datum nije naveden u činjenicama predmeta`,
  },
  sl: {
    maturity: "dan zapadlosti terjatve",
    knowledge: "dan, ko je oškodovanec izvedel za škodo in za povzročitelja",
    damageArose: "dan nastanka škode",
    unknown: (l) => `začetek roka: ${l}; ta datum v dejstvih zadeve ni naveden`,
  },
  en: {
    maturity: "the day the claim fell due",
    knowledge: "the day the injured party learned of the damage and of who caused it",
    damageArose: "the day the damage arose",
    unknown: (l) => `runs from ${l}; that date is not in the case facts`,
  },
}

/**
 * Role mode (lib/limitationDates.ts): each period shown only from the date its own rule starts it
 * from, naming that date's role; a period without one is named with its missing date. A correct
 * conclusion over a wrong computation still teaches the wrong rule (2026-12-07).
 */
function roleFallbackStatement(f: LimitationFacts, gov: Governing, outputLanguage: string | null | undefined): string {
  const lang = langOf(outputLanguage)
  const t = TEXT[lang]
  const gt = GOV_TEXT[lang]
  const rt = ROLE_TEXT[lang]
  const roles = gov.roles ?? []
  const label = (r: RoleStart) => (r.role ? rt[r.role] : "")
  const ran = (r: RoleStart) => !!r.start && gov.status.some((s) => s.status === "run_all" && s.period.value === r.period.value && s.period.unit === r.period.unit)
  const established = roles.filter(ran)
  const missing = roles.filter((r) => !r.start)
  const perDelivery = gov.claim === "commercial" && !gov.deliveriesKnown
  const barred = barredEstablished(gov)
  const head = barred
    ? establishedBarredText(lang, f.jurisdiction, gov.article, [`${fmtDate(established[0]!.start!)} (${label(established[0]!)})`], f.defenceRaised)
    : missing.length || perDelivery
      ? START_TEXT[lang].intro(gov.article)
      : gt.intro(gov.article)
  const lines: string[] = [head, "", t.established]
  const to = f.filing ?? f.today
  // A barred statement shows only the period(s) that establish it (as since 2026-12-06).
  const shown = barred ? established : roles
  const shownFrom: CaseDate[] = []
  for (const r of shown) {
    if (!r.start || shownFrom.some((d) => cmp(d, r.start!) === 0)) continue
    shownFrom.push(r.start)
    lines.push(`- ${t.elapsed(fmtDate(r.start), fmtDate(to), !!f.filing, elapsed(r.start, to))}`)
  }
  for (const r of shown) {
    // Several deliveries: the one maturity date is not every delivery's start, so no BEFORE/AFTER line.
    if (perDelivery && r.start) continue
    if (r.start && f.filing) {
      const ends = addPeriod(r.start, r.period.value, r.period.unit)
      const c = cmp(f.filing, ends)
      lines.push(`- ${gt.line(gov.article, gov.heading, t.period(r.period), `${fmtDate(r.start)} (${label(r)})`, fmtDate(ends), fmtDate(f.filing), c < 0 ? "before" : c === 0 ? "on" : "after")}`)
    } else if (!r.start) {
      lines.push(`- čl. ${gov.article}${gov.heading ? ` (${gov.heading})` : ""}: ${t.period(r.period)} — ${rt.unknown(label(r) || START_TEXT[lang].missing(gov.article))}`)
    }
  }
  const gaps = f.gapCodes.filter((g) => g.code !== "imprecise")
  if (!barred && (missing.length || perDelivery || gaps.length)) {
    lines.push("", t.missing)
    if (perDelivery) lines.push(`- ${MISSING_START[lang].commercial(gov.article)}`)
    for (const r of missing) lines.push(`- ${label(r) || START_TEXT[lang].missing(gov.article)} (${t.period(r.period)}, čl. ${gov.article})`)
    for (const g of gaps) lines.push(`- ${t.gap(g)}`)
  }
  return lines.join("\n")
}

export function limitationFallbackStatement(f: LimitationFacts, outputLanguage: string | null | undefined): string {
  if (f.governing?.roles) return roleFallbackStatement(f, f.governing, outputLanguage)
  const t = TEXT[langOf(outputLanguage)]
  const gov = f.governing
  const gt = GOV_TEXT[langOf(outputLanguage)]
  const lines: string[] = [gov ? gt.intro(gov.article) : t.intro, "", t.established]
  for (const r of f.elapsedRows) lines.push(`- ${t.elapsed(fmtDate(r.from), fmtDate(r.to), r.toIsFiling, r.elapsed)}`)
  if (!f.elapsedRows.length) lines.push(`- ${t.gap({ code: "no_dates" })}`)
  if (gov && gov.rule === "none") {
    lines.push("", indeterminateLimitationNote(f, outputLanguage)!)
    if (f.gapCodes.length) {
      lines.push("", t.missing)
      for (const g of f.gapCodes) lines.push(`- ${t.gap(g)}`)
    }
    return lines.join("\n")
  }
  if (gov) {
    // The governing article is known. With one possible start date, show its arithmetic; with
    // several (or a month-only date) the start is not established, so no BEFORE/AFTER line is
    // shown: any one of them would assert a start the program cannot confirm.
    // When the period has run from every start date, the claim is barred whichever date starts it:
    // say so, and show the arithmetic of the periods that establish it.
    // A commercial claim with no single delivery: one date cannot start the whole claim, so no
    // BEFORE/AFTER line either.
    const barred = barredEstablished(gov)
    const startKnown = barred || (gov.startKnown && gov.starts.length === 1 && gov.deliveriesKnown)
    const lang = langOf(outputLanguage)
    const st = START_TEXT[lang]
    if (barred) lines[0] = establishedBarredText(lang, f.jurisdiction, gov.article, gov.starts.map((d) => fmtDate(d)), f.defenceRaised)
    else if (!startKnown) lines[0] = st.intro(gov.article)
    const missingStart =
      gov.claim === "commercial" ? MISSING_START[lang].commercial(gov.article) : gov.claim === "damages" ? MISSING_START[lang].damages(gov.article) : st.missing(gov.article)
    const shown = gov.starts.length === 1 ? gov.comparisons
      : gov.comparisons.filter((c) => gov.status.some((s) => isEstablished(gov, s) && s.period.value === c.period.value && s.period.unit === c.period.unit))
    if (startKnown)
      for (const c of shown) lines.push(`- ${gt.line(gov.article, gov.heading, t.period(c.period), fmtDate(c.start ?? c.from), fmtDate(c.ends), fmtDate(c.filing), c.relation)}`)
    if (!startKnown || !gov.comparisons.length) lines.push(`- čl. ${gov.article}${gov.heading ? ` (${gov.heading})` : ""}: ${gov.periods.map((p) => t.period(p)).join(" / ")}`)
    if (f.gapCodes.length || !startKnown) {
      lines.push("", t.missing)
      if (!startKnown) lines.push(`- ${missingStart}`)
      for (const g of f.gapCodes) lines.push(`- ${t.gap(g)}`)
    }
    return lines.join("\n")
  }
  lines.push("")
  if (f.periods.length && f.law) {
    // A stored law_name_local shown to a person goes through the display normaliser.
    lines.push(t.periodsHead(normaliseLawName(f.law)))
    const byArticle = new Map<string, ArticlePeriod[]>()
    for (const p of f.periods) byArticle.set(p.article, [...(byArticle.get(p.article) ?? []), p])
    for (const [article, ps] of byArticle) {
      const heading = articleRubrika(ps[0]!.heading)
      lines.push(`- čl. ${article}${heading ? ` (${heading})` : ""}: ${ps.map((p) => t.period(p)).join(" / ")}`)
    }
  } else {
    lines.push(t.noPeriods)
  }
  lines.push("", t.missing, `- ${t.governing}`)
  for (const g of f.gapCodes) lines.push(`- ${t.gap(g)}`)
  return lines.join("\n")
}

function isExpiryClaim(s: string): boolean {
  for (const re of [EXPIRED_ADJ, EXPIRED_NUM]) {
    for (const m of s.matchAll(re)) {
      const i = m.index ?? 0
      if (BEFORE_EXPIRY.test(s.slice(Math.max(0, i - 12), i))) continue
      if (CLAUSE_NEGATION.test(s.slice(0, i).split(/[,;:]/).pop() ?? "")) continue
      return true
    }
  }
  return false
}

const isBarredClaim = (s: string) => isUnhedgedBarred(s) || isExpiryClaim(s)

/** The confidence line and the removal note the fallback writes into the body. */
const FALLBACK_BODY: Record<Lang, { low: string; removed: string; govLow: string; govRemoved: string }> = {
  sr: {
    low: "Nizak — merodavni rok zastarelosti nije potvrđen iz izvora.",
    removed: "Delovi analize koji su se oslanjali na određeni rok zastarelosti ili na član o zastarelosti uklonjeni su, jer merodavni rok nije potvrđen.",
    govLow: "Nizak — zaključak odgovora o zastarelosti nije usklađen sa merodavnim rokom.",
    govRemoved: "Delovi analize koji su se oslanjali na rok zastarelosti ili na član o zastarelosti uklonjeni su, jer nisu usklađeni sa merodavnim rokom.",
  },
  bs: {
    low: "Nizak — mjerodavni rok zastarjelosti nije potvrđen iz izvora.",
    removed: "Dijelovi analize koji su se oslanjali na određeni rok zastarjelosti ili na član o zastarjelosti uklonjeni su, jer mjerodavni rok nije potvrđen.",
    govLow: "Nizak — zaključak odgovora o zastarjelosti nije usklađen s mjerodavnim rokom.",
    govRemoved: "Dijelovi analize koji su se oslanjali na rok zastarjelosti ili na član o zastarjelosti uklonjeni su, jer nisu usklađeni s mjerodavnim rokom.",
  },
  me: {
    low: "Nizak — mjerodavni rok zastarjelosti nije potvrđen iz izvora.",
    removed: "Djelovi analize koji su se oslanjali na određeni rok zastarjelosti ili na član o zastarjelosti uklonjeni su, jer mjerodavni rok nije potvrđen.",
    govLow: "Nizak — zaključak odgovora o zastarjelosti nije usklađen s mjerodavnim rokom.",
    govRemoved: "Djelovi analize koji su se oslanjali na rok zastarjelosti ili na član o zastarjelosti uklonjeni su, jer nijesu usklađeni s mjerodavnim rokom.",
  },
  hr: {
    low: "Niska — mjerodavni rok zastare nije potvrđen iz izvora.",
    removed: "Dijelovi analize koji su se oslanjali na određeni rok zastare ili na članak o zastari uklonjeni su jer mjerodavni rok nije potvrđen.",
    govLow: "Niska — zaključak odgovora o zastari nije usklađen s mjerodavnim rokom.",
    govRemoved: "Dijelovi analize koji su se oslanjali na rok zastare ili na članak o zastari uklonjeni su jer nisu usklađeni s mjerodavnim rokom.",
  },
  sl: {
    low: "Nizka — odločilni zastaralni rok iz virov ni potrjen.",
    removed: "Deli analize, ki so se opirali na določen zastaralni rok ali na člen o zastaranju, so odstranjeni, ker odločilni rok ni potrjen.",
    govLow: "Nizka — sklep odgovora o zastaranju ni usklajen z odločilnim rokom.",
    govRemoved: "Deli analize, ki so se opirali na zastaralni rok ali na člen o zastaranju, so odstranjeni, ker niso usklajeni z odločilnim rokom.",
  },
  en: {
    low: "Low — the governing limitation period is not confirmed from the sources.",
    removed: "Parts of the analysis that relied on a particular limitation period or limitation article were removed, because the governing period is not confirmed.",
    govLow: "Low — the answer's limitation conclusion does not match the governing period.",
    govRemoved: "Parts of the analysis that relied on a limitation period or limitation article were removed, because they do not match the governing period.",
  },
}

/** Connectives that point back at a previous sentence; they read as broken once that sentence is removed. */
const LEADING_CONNECTOR =
  /^(?:Takođe|Također|Isto tako|Osim toga|Pored toga|Nadalje|Međutim|Stoga|Zato|Dakle|Такође|Осим тога|Међутим|Стога|Зато|Prav tako|Poleg tega|Vendar|Tudi|Also|Additionally|Moreover|Furthermore|However|Therefore|Thus)(?!\p{L}),?\s+/u

function dropLeadingConnector(s: string): string {
  const m = LEADING_CONNECTOR.exec(s)
  if (!m) return s
  const rest = s.slice(m[0].length)
  return rest.charAt(0).toLocaleUpperCase() + rest.slice(1)
}

/** Split an answer line into sentences only before a capital letter: "(čl. 371" and "1.6.2022. godine" stay whole. */
const splitBodySentences = (body: string) => body.split(/(?<=[.!?])\s+(?=[\p{Lu}„"])/u)

/**
 * Limitation reasoning the fallback cannot stand behind: a barred or expiry claim, a stated
 * limitation period (the computed elapsed time masked, as the checker does), or a citation of an
 * article of the limitation section, since which of those governs is what could not be confirmed.
 */
function isLimitationReasoning(s: string, f: LimitationFacts): boolean {
  // A "not barred" conclusion goes too: the program-written statement replaces the outcome either way.
  if (isBarredClaim(s) || isUnhedgedNotBarred(s) || deniesBarred(s)) return true
  let masked = maskElapsedRestatements(s, f.elapsedRows.map((r) => r.elapsed))
  for (const re of [ELAPSED_CUE, ELAPSED_VERB]) for (const m of s.matchAll(re)) masked = masked.replace(m[0], " ".repeat(m[0].length))
  if ((LIMITATION_STEM.test(masked) || LIMIT_WORD.test(masked)) && extractPeriods(masked).some((p) => !isFactTerm(p, masked, f))) return true
  const anchorArticles = new Set(f.periods.map((p) => p.article))
  for (const m of s.matchAll(CITED_ARTICLE)) if (anchorArticles.has((m[1] ?? m[2] ?? "").toLowerCase())) return true
  return false
}

/**
 * Replaces the outcome section (the "1)" title of the page's system prompt up to the "2)" title)
 * with the program-written statement, the confidence section (to the "3)" title) with a low line,
 * and removes the limitation reasoning from every other section, with one note when anything was
 * removed. Sets the confidence footer to low. Without recognisable titles the statement goes on top.
 */
export function applyLimitationFallback(content: string, f: LimitationFacts, systemPrompt: string, outputLanguage: string | null | undefined): string {
  return applyLimitationFallbackDetailed(content, f, systemPrompt, outputLanguage).content
}

export function applyLimitationFallbackDetailed(
  content: string,
  f: LimitationFacts,
  systemPrompt: string,
  outputLanguage: string | null | undefined,
): { content: string; removed: string[] } {
  const statement = limitationFallbackStatement(f, outputLanguage)
  const body = FALLBACK_BODY[langOf(outputLanguage)]
  const [visibleRaw, ...metaParts] = content.split("---META---")
  const visible = (visibleRaw ?? "").trimEnd()
  const title = (n: number) => new RegExp(`^${n}\\)\\s*(.+)$`, "m").exec(systemPrompt)?.[1]?.trim()
  const title1 = title(1), title2 = title(2), title3 = title(3)
  const lines = visible.split("\n")
  const norm = (s: string) => s.replace(/[*#_]/g, "").trim().toUpperCase()
  const i1 = title1 ? lines.findIndex((l) => norm(l).includes(title1.toUpperCase())) : -1
  const i2 = title2 ? lines.findIndex((l, i) => i > i1 && norm(l).includes(title2.toUpperCase())) : -1
  const titles = [3, 4, 5, 6].map(title).filter((x): x is string => !!x).map((x) => x.toUpperCase())
  const isTitle = (l: string) => titles.some((t) => norm(l).includes(t))
  // The confidence section ends at the next section title, whichever the answer has (3 may be missing).
  const i3 = title3 && i2 >= 0 ? lines.findIndex((l, i) => i > i2 && isTitle(l)) : -1

  const removed: string[] = []
  const clean = (ls: string[]) => {
    // A kept sentence that the removal made first, in its line or in its section, loses a leading
    // connector ("Takođe, može…" -> "Može…"). A sentence that was first in the model's text keeps it.
    let removedInSection = false
    let keptInSection = false
    return ls.flatMap((line) => {
      if (isTitle(line)) {
        removedInSection = false
        keptInSection = false
        return [line]
      }
      const prefix = /^\s*(?:[-•*]|\d+\))\s*/.exec(line)?.[0] ?? ""
      const text = line.slice(prefix.length)
      if (!text.trim()) return [line]
      const kept: string[] = []
      let removedInLine = false
      for (const s of splitBodySentences(text)) {
        if (isLimitationReasoning(s, f)) {
          removed.push(s.trim())
          removedInLine = true
          removedInSection = true
          continue
        }
        const madeFirst = !kept.length && (removedInLine || (removedInSection && !keptInSection))
        kept.push(madeFirst ? dropLeadingConnector(s) : s)
        keptInSection = true
      }
      if (!kept.length) return []
      return [prefix + kept.join(" ")]
    })
  }
  // The confidence section's own words would contradict the low footer.
  const rest = (from: number) => {
    if (from < 0) return clean(lines)
    if (i3 > from) return [lines[from]!, (f.governing ? body.govLow : body.low), "", ...clean(lines.slice(i3))]
    return clean(lines.slice(from))
  }

  let out: string[]
  let tail: string[]
  let head: string[]
  if (i1 >= 0) {
    const headLine = lines[i1]!
    const at = norm(headLine).indexOf(title1!.toUpperCase())
    const heading = at >= 0 ? headLine.replace(/[*#_]/g, "").trim().slice(0, at + title1!.length) : headLine
    head = [...lines.slice(0, i1), heading, ""]
    tail = i2 > i1 ? rest(i2) : []
  } else {
    head = []
    tail = rest(i2)
  }
  // A section the removal emptied keeps its title with a dash, not a bare heading.
  const marked: string[] = []
  tail.forEach((l, i) => {
    marked.push(l)
    if (!isTitle(l)) return
    const next = tail.slice(i + 1).find((x) => x.trim())
    if (next === undefined || isTitle(next)) marked.push("—")
  })
  const note = removed.length ? ["", f.governing ? body.govRemoved : body.removed] : []
  out = [...head, statement, ...note, "", ...marked]
  const meta = metaParts.join("---META---")
  const footer = meta.trim()
    ? meta.replace(/CONFIDENCE_LEVEL:\s*\w+/i, "CONFIDENCE_LEVEL: low")
    : "\nCONFIDENCE_LEVEL: low\n"
  return { content: `${out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n---META---${footer.startsWith("\n") ? "" : "\n"}${footer}`, removed }
}

/* ------------------------------------------------------------------ */
/* Generate, check, retry once, fall back                              */
/* ------------------------------------------------------------------ */

export type PredictionCall = (systemPrompt: string, userPrompt: string) => Promise<{ content: string; tokensUsed: number; costUsd: number }>
export type PredictionAttempt = { attempt: number; errors: string[]; kinds: LimitationIssueKind[]; ms: number }

const FALLBACK_KINDS: LimitationIssueKind[] = [
  "expired",
  "barred_no_basis",
  "barred_uncited",
  "barred_arith",
  "barred_wrong_article",
  "barred_conflict",
  "barred_unconfirmed",
  "barred_indeterminate",
  "barred_no_start",
  "barred_start_unconfirmed",
  "barred_hedged",
  "barred_per_delivery",
  "barred_not_invoked",
  "not_barred_run",
  "not_barred_missing",
  "barred_wrong_start",
]

function retryPrompt(original: string, previous: string, errors: string[]): string {
  return (
    `${original}\n\n` +
    `Your previous answer was:\n<<<\n${previous.split("---META---")[0]!.trim()}\n>>>\n\n` +
    `It broke the LIMITATION RULES of the computed limitation facts:\n${errors.map((e) => `- ${e}`).join("\n")}\n\n` +
    "Write the whole answer again, in the same format and language, using only the computed limitation facts for dates, elapsed time and periods."
  )
}

export async function generatePredictionWithGuard(opts: {
  call: PredictionCall
  systemPrompt: string
  userPrompt: string
  facts: LimitationFacts
  outputLanguage?: string | null
  now?: () => number
}): Promise<{ content: string; tokensUsed: number; costUsd: number; attempts: PredictionAttempt[]; fallback: boolean; fallbackKinds: LimitationIssueKind[]; fallbackRemoved: number }> {
  const clock = opts.now ?? Date.now
  const attempts: PredictionAttempt[] = []
  let tokensUsed = 0
  let costUsd = 0
  let userPrompt = opts.userPrompt
  let content = ""
  let issues: LimitationIssue[] = []
  for (let attempt = 1; attempt <= 2; attempt++) {
    const t0 = clock()
    const reply = await opts.call(opts.systemPrompt, userPrompt)
    const ms = clock() - t0
    tokensUsed += reply.tokensUsed
    costUsd += reply.costUsd
    content = reply.content
    issues = checkLimitationIssues(content, opts.facts)
    attempts.push({ attempt, errors: issues.map((i) => i.message), kinds: issues.map((i) => i.kind), ms })
    if (!issues.length) break
    userPrompt = retryPrompt(opts.userPrompt, content, issues.map((i) => i.message))
  }
  const fallbackKinds = [...new Set(issues.map((i) => i.kind).filter((k) => FALLBACK_KINDS.includes(k)))]
  const fallback = attempts.length === 2 && fallbackKinds.length > 0
  let fallbackRemoved = 0
  if (fallback) {
    const applied = applyLimitationFallbackDetailed(content, opts.facts, opts.systemPrompt, opts.outputLanguage)
    content = applied.content
    fallbackRemoved = applied.removed.length
  } else {
    // A governing article with no period of its own: the answer always says so, in the program's words.
    const note = indeterminateLimitationNote(opts.facts, opts.outputLanguage)
    if (note) {
      const [visible, ...meta] = content.split("---META---")
      content = `${(visible ?? "").trimEnd()}\n\n${note}\n${meta.length ? `---META---${meta.join("---META---")}` : ""}`
    }
  }
  return { content, tokensUsed, costUsd: Number(costUsd.toFixed(6)), attempts, fallback, fallbackKinds: fallback ? fallbackKinds : [], fallbackRemoved }
}

/** Compact record for ragMetadata / rag_query_logs. */
export function summarizeLimitationFacts(
  f: LimitationFacts,
  attempts: PredictionAttempt[],
  extra?: { fallback?: boolean; fallbackKinds?: LimitationIssueKind[]; fallbackRemoved?: number; anchorMs?: number | null; claimSource?: "derived" | "user" | null },
) {
  return {
    dates: f.dates.map((d) => ({ date: fmtDate(d), filing: d === f.filing })),
    elapsed: f.elapsedRows.map((r) => ({ from: fmtDate(r.from), to: fmtDate(r.to), toIsFiling: r.toIsFiling, ...r.elapsed })),
    anchorLaw: f.law,
    periods: f.periods.map((p) => ({ law: p.law, article: p.article, value: p.value, unit: p.unit })),
    claim: f.governing?.claim ?? f.governingMiss?.claim ?? null,
    claimSource: f.governing || f.governingMiss ? (extra?.claimSource ?? "user") : null,
    governingArticle: f.governing?.article ?? null,
    governingMiss: f.governingMiss,
    governingStart: f.governing ? { rule: f.governing.start, startKnown: f.governing.startKnown, starts: f.governing.starts.map((d) => fmtDate(d)) } : null,
    governingStatus: f.governing ? (f.governing.floor?.status ?? f.governing.status).map((s) => ({ period: `${s.period.value} ${s.period.unit}`, status: s.status })) : null,
    deliveriesKnown: f.governing ? f.governing.deliveriesKnown : null,
    /** Role mode: each period's start date and who gave it (no quotes: they are the facts). */
    roleStarts: f.governing?.roles ? f.governing.roles.map((r) => ({ period: `${r.period.value} ${r.period.unit}`, role: r.role, start: r.start ? fmtDate(r.start) : null, source: r.source })) : null,
    defenceRaised: f.defenceRaised,
    gaps: f.gaps,
    attempts,
    fallback: extra?.fallback ?? false,
    fallbackKinds: extra?.fallbackKinds ?? [],
    fallbackRemoved: extra?.fallbackRemoved ?? 0,
    timing: { anchorMs: extra?.anchorMs ?? null, attemptMs: attempts.map((a) => a.ms) },
  }
}

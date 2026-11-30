import type { ContractLanguage } from "./contractDocument"

export type ResearchJurisdictionId =
  | "serbia"
  | "croatia"
  | "bih_fbih"
  | "bih_rs"
  | "bih_brcko"
  | "montenegro"
  | "slovenia"

export type StarterQuery = {
  query: string
  labelKey: string
  category: string
}

const DB_TO_UI_JURISDICTION: Record<string, string> = {
  bih_fbih: "bih_federation",
}

const UI_JURISDICTION_IDS = new Set([
  "all",
  "serbia",
  "croatia",
  "bih_rs",
  "bih_brcko",
  "montenegro",
  "slovenia",
  ...Object.values(DB_TO_UI_JURISDICTION),
])

export function toUiJurisdiction(dbId: string | null | undefined): string {
  if (!dbId) return "all"
  if (DB_TO_UI_JURISDICTION[dbId]) return DB_TO_UI_JURISDICTION[dbId]
  if (UI_JURISDICTION_IDS.has(dbId)) return dbId
  return "all"
}

/** Inverse of toUiJurisdiction. "all" and unknown ids are null. */
export function toDbJurisdiction(uiId: string | null | undefined): ResearchJurisdictionId | null {
  if (!uiId) return null
  for (const [db, ui] of Object.entries(DB_TO_UI_JURISDICTION)) {
    if (ui === uiId) return db as ResearchJurisdictionId
  }
  return uiId in RESEARCH_STARTER_QUERIES ? (uiId as ResearchJurisdictionId) : null
}

/**
 * The language each jurisdiction's statutes are written in. Language only:
 * which reflex that language takes there is resolveContractDialect's call
 * (lib/contractDialect.ts), and the starter queries are tested against it.
 */
export const STATUTE_LANGUAGE: Record<ResearchJurisdictionId, ContractLanguage> = {
  serbia: "sr",
  bih_rs: "sr",
  bih_brcko: "sr",
  montenegro: "me",
  bih_fbih: "bs",
  croatia: "hr",
  slovenia: "sl",
}

/**
 * The UI jurisdiction the example queries belong to: the one selected, or,
 * with "all" selected, the user's own jurisdiction. A chip never overrides
 * an explicit selection.
 */
export function starterJurisdiction(
  selectedUi: string,
  preferredDb: string | null | undefined,
): string {
  return selectedUi !== "all" ? selectedUi : toUiJurisdiction(preferredDb)
}

/** Example queries for the selected jurisdiction, falling back as starterJurisdiction does. */
export function starterQueriesFor(
  selectedUi: string,
  preferredDb: string | null | undefined,
): StarterQuery[] {
  return getStarterQueries(toDbJurisdiction(starterJurisdiction(selectedUi, preferredDb)))
}

export const DEFAULT_STARTER_QUERIES: StarterQuery[] = [
  { query: "otkazni rok", labelKey: "noticePeriod", category: "labor" },
  { query: "zastarelost potraživanja", labelKey: "limitation", category: "civil" },
  { query: "ugovor o delu", labelKey: "serviceContract", category: "labor" },
]

export const RESEARCH_STARTER_QUERIES: Record<
  ResearchJurisdictionId,
  StarterQuery[]
> = {
  serbia: DEFAULT_STARTER_QUERIES,
  croatia: [
    { query: "otkazni rok", labelKey: "noticePeriod", category: "labor" },
    { query: "zastara tražbine", labelKey: "limitation", category: "civil" },
    { query: "ugovor o djelu", labelKey: "serviceContract", category: "labor" },
  ],
  bih_fbih: [
    {
      query: "otkaz ugovora o radu",
      labelKey: "employmentTermination",
      category: "labor",
    },
    { query: "zastara potraživanja", labelKey: "limitation", category: "civil" },
    {
      query: "uknjižba nekretnine",
      labelKey: "propertyRegistration",
      category: "property",
    },
  ],
  bih_rs: [
    {
      query: "otkaz ugovora o radu",
      labelKey: "employmentTermination",
      category: "labor",
    },
    {
      query: "zastarjelost potraživanja",
      labelKey: "limitation",
      category: "civil",
    },
    { query: "ugovor o zajmu", labelKey: "loanAgreement", category: "commercial" },
  ],
  bih_brcko: [
    {
      query: "otkaz ugovora o radu",
      labelKey: "employmentTermination",
      category: "labor",
    },
    {
      query: "zastarjelost potraživanja",
      labelKey: "limitation",
      category: "civil",
    },
    { query: "ugovor o djelu", labelKey: "serviceContract", category: "labor" },
  ],
  montenegro: [
    { query: "otkazni rok", labelKey: "noticePeriod", category: "labor" },
    {
      query: "zastarjelost potraživanja",
      labelKey: "limitation",
      category: "civil",
    },
    { query: "ugovor o djelu", labelKey: "serviceContract", category: "labor" },
  ],
  slovenia: [
    { query: "odpovedni rok", labelKey: "noticePeriod", category: "labor" },
    { query: "zastaranje terjatev", labelKey: "limitation", category: "civil" },
    { query: "podjemna pogodba", labelKey: "serviceContract", category: "labor" },
  ],
}

export function getStarterQueries(
  jurisdiction: string | null | undefined,
): StarterQuery[] {
  if (!jurisdiction) return DEFAULT_STARTER_QUERIES
  if (jurisdiction in RESEARCH_STARTER_QUERIES) {
    return RESEARCH_STARTER_QUERIES[jurisdiction as ResearchJurisdictionId]
  }
  return DEFAULT_STARTER_QUERIES
}

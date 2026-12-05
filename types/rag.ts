export type CaseLawSource = {
  court: string
  case_number: string
  decision_date: string | null
  legal_question: string
  court_position: string
  reasoning: string
  headnote: string | null
  outcome: string | null
  keywords: string[] | null
  related_articles: string[] | null
  similarity: number
}

export type RagSource = {
  law_name_local: string
  jurisdiction: string
  article_num: string
  paragraph_num: string | null
  /** Result of showsExcerptCard on the whole chunk. Absent on a source built before this field. */
  excerpt?: boolean
  /** Stored flag. The card uses `excerpt`; citation checks use this. */
  is_excerpt?: boolean
  text_preview: string
  /** True when the preview is native `text_local` (do not re-translate). */
  previewIsLocal?: boolean
  /** Derived from the English stub; not a database column. */
  unofficialConsolidation?: boolean
  similarity: number
  /** "anchor": supplied by the program (limitation section of the obligations act), not by retrieval. */
  retrievalChannel?: "narrative" | "distilled" | "both" | "anchor" | null
}

export type RagValidation = {
  valid: boolean
  citedArticles: string[]
  invalidCitations: string[]
  missingCitations: string[]
}

export type RagMetadata = {
  confidence: "high" | "medium" | "low" | "none"
  topSimilarity: number
  hasStrongMatch: boolean
  chunksRetrieved: number
  answerMode: string
  validation: RagValidation | null
  sources: RagSource[]
  caseLawSources: CaseLawSource[]
  caseLawConfidence: "high" | "medium" | "low" | "none"
  /** case_prediction only: the computed limitation facts and the guard's attempts. */
  limitationGuard?: {
    dates: Array<{ date: string; filing: boolean }>
    anchorLaw: string | null
    elapsed: Array<{ from: string; to: string; toIsFiling: boolean; years: number; months: number; days: number; totalDays: number }>
    periods: Array<{ law: string; article: string; value: number; unit: string }>
    /** The claim kind on the form, if any. */
    claim: string | null
    /** Who set the claim kind: filled in from the facts and left as is, or chosen by the user. */
    claimSource: "derived" | "user" | null
    /** The article that kind maps to, when the anchor holds it under the expected heading. */
    governingArticle: string | null
    /** A claim kind was given but its article could not be confirmed in the anchor. */
    governingMiss: { claim: string; article: string } | null
    gaps: string[]
    attempts: Array<{ attempt: number; errors: string[]; kinds: string[]; ms: number }>
    /** True when the retry still broke a barred/expiry rule and the program rewrote the conclusion. */
    fallback: boolean
    fallbackKinds: string[]
    /** Sentences of limitation reasoning the fallback removed from the other sections. */
    fallbackRemoved: number
    timing: { anchorMs: number | null; attemptMs: number[] }
  }
}


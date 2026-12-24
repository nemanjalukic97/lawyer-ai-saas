import type { LanguageCode } from "@/lib/i18n/types"

/** Characters of a document that redline and document analysis read. */
export const DOCUMENT_TEXT_LIMIT = 12000

export function exceedsDocumentTextLimit(length: number): boolean {
  return length > DOCUMENT_TEXT_LIMIT
}

/** 43970 -> "43.970" ("43,970" in English). */
export function formatCharacterCount(n: number, lang: LanguageCode): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, lang === "en" ? "," : ".")
}

/** The part of a document that is sent for analysis. Nothing is ever added to the lawyer's text. */
export function textToAnalyze(text: string): string {
  return text.slice(0, DOCUMENT_TEXT_LIMIT)
}

/**
 * For the prompt only, never for the document: without it the model would report
 * clauses as missing that stand in the part it was not given.
 */
export function partialDocumentNote(totalLength: number): string {
  if (!exceedsDocumentTextLimit(totalLength)) return ""
  return `NOTE: Only the first ${DOCUMENT_TEXT_LIMIT} of ${totalLength} characters of the document are given above, so the text stops before the document does. State in the executive summary that only the first part was reviewed. Do not report a provision as missing unless its absence can be established from this part, and do not treat the cut-off end as a defect of the document.`
}

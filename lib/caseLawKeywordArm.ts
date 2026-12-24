/**
 * Which `/api/ai` features search court decisions by keyword as well as by vector.
 *
 * These send the page's whole prompt as the query, and the keyword search only
 * matches a decision that contains it as written. Up to 2026-12-24 it supplied
 * 0 of 11,448 decisions here, and up to 8 s of waiting on long text.
 * It was given the wrong input, not proven useless: see "The case-law keyword
 * search is misconnected" in docs/open-defects.md before turning it back on.
 *
 * The research page does not go through this list. Its search is unchanged.
 */
const WITHOUT_KEYWORD_ARM = new Set([
  "case_prediction",
  "document_analysis", // document analysis and redline
  "contract_generation",
  "document_generation", // the Generate page
])

export function runsCaseLawKeywordArm(featureType: string): boolean {
  return !WITHOUT_KEYWORD_ARM.has(featureType)
}

/**
 * Anchor law for limitation periods in case prediction: the "time required
 * for limitation" section of each jurisdiction's obligations act.
 *
 * Retrieval does not decide which periods exist. Measured 2026-12-02: when
 * the governing article was not retrieved, the model applied a period from
 * whatever was (Brčko criminal procedure 415, Brčko courts act 67, ZOO 390
 * refiling, FBiH internal trade act 112). The program supplies the section instead.
 *
 * Sections verified against the live database on 2026-12-02 (headings
 * "Opšti rok zastarelosti / Opći rok zastare / Splošni zastaralni rok" open
 * them; "Zastoj / Zadržanje" follows them).
 *
 * FBiH and RS hold the obligations act twice (legalist.ba and paragraf.ba).
 * Both anchors use the paragraf.ba copy: its RS čl. 371 states the current ten
 * years, and its FBiH name cites the later amendments (29/2003, 42/2011).
 * That choice is on the lawyer list; change `law` here if the lawyer rules otherwise.
 */
import type { LegalChunk } from "./legalRag"
import { supabaseAdmin } from "./supabase/admin"
import { LIMITATION_ARTICLES } from "./limitationTerms"

export type LimitationAnchorConfig = { jurisdiction: string; law: string; from: number; to: number }

export const LIMITATION_ANCHORS: Record<string, LimitationAnchorConfig | null> = {
  serbia: { jurisdiction: "serbia", law: "ЗАКОН о облигационим односима", from: 371, to: 380 },
  croatia: { jurisdiction: "croatia", law: "Zakon o obveznim odnosima", from: 225, to: 234 },
  montenegro: { jurisdiction: "montenegro", law: "ZAKON O OBLIGACIONIM ODNOSIMA", from: 380, to: 390 },
  slovenia: { jurisdiction: "slovenia", law: "Obligacijski zakonik (OZ)", from: 346, to: 357 },
  bih_rs: { jurisdiction: "bih_rs", law: "ZAKON O OBLIGACIONIM ODNOSIMA", from: 371, to: 380 },
  bih_fbih: {
    jurisdiction: "bih_fbih",
    law: 'ZAKON O OBLIGACIONIM ODNOSIMA("Sl. list SFRJ", br. 29/1978, 39/1985, 45/1989 - odluka USJ i 57/1989, "Sl. list RBiH", br. 2/1992, 13/1993 i 13/1994 i "Sl. novine FBiH", br. 29/2003 i 42/2011)',
    from: 371,
    to: 380,
  },
  bih_brcko: null,
}

export { LIMITATION_CLAIM_KINDS, isLimitationClaimKind, GOVERNING_ARTICLE, governingSpec } from "./limitationClaim"
export type { LimitationClaimKind, GoverningSpec } from "./limitationClaim"

export type LimitationAnchor = { law: string; chunks: LegalChunk[] }

export function anchorArticleNumbers(cfg: LimitationAnchorConfig): string[] {
  const out: string[] = []
  for (let n = cfg.from; n <= cfg.to; n++) out.push(String(n))
  return out
}

/**
 * The articles the program's own limitation sentence cites outside the period section
 * (lib/limitationTerms.ts): the invocation article ("čl. 360 st. 3"), the waiver after expiry
 * ("čl. 366"), and every article of the suspension and interruption ranges ("čl. 387–393").
 */
export function limitationTermArticleNumbers(jurisdiction: string): string[] {
  const terms = LIMITATION_ARTICLES[jurisdiction]
  if (!terms) return []
  const out: string[] = [terms.invoke, terms.waiver]
  for (const [from, to] of [terms.suspension, terms.interruption]) {
    for (let n = Number(from); n <= Number(to); n++) out.push(String(n))
  }
  return out
}

/** Rows of the anchor act with the given article numbers, ordered by article. */
async function fetchAnchorActRows(
  cfg: LimitationAnchorConfig,
  articles: string[],
): Promise<{ chunks: LegalChunk[]; error: string | null }> {
  // legal_articles is not in the generated Database type; same pattern as legalRag's untyped tables.
  const { data, error } = await supabaseAdmin
    .from("legal_articles" as never)
    .select("id, jurisdiction, law_name, law_name_local, law_category, article_num, paragraph_num, is_excerpt, text, text_local, source_url")
    .eq("jurisdiction", cfg.jurisdiction)
    .eq("law_name_local", cfg.law)
    .in("article_num", articles)
  if (error || !data?.length) return { chunks: [], error: error?.message ?? "no rows" }
  const chunks: LegalChunk[] = (data as unknown as Array<Record<string, unknown>>)
    .map((r) => ({
      id: String(r.id),
      jurisdiction: String(r.jurisdiction),
      law_name: String(r.law_name ?? ""),
      law_name_local: String(r.law_name_local ?? ""),
      law_category: String(r.law_category ?? ""),
      article_num: String(r.article_num),
      paragraph_num: r.paragraph_num == null || r.paragraph_num === "" ? null : String(r.paragraph_num),
      is_excerpt: typeof r.is_excerpt === "boolean" ? r.is_excerpt : undefined,
      text: String(r.text ?? ""),
      text_local: r.text_local == null ? null : String(r.text_local),
      source_url: r.source_url == null ? null : String(r.source_url),
      similarity: 0,
    }))
    .sort((a, b) => Number(a.article_num) - Number(b.article_num) || String(a.paragraph_num ?? "").localeCompare(String(b.paragraph_num ?? "")))
  return { chunks, error: null }
}

/** The section's rows, ordered by article. Null when the jurisdiction has no anchor in the corpus. */
export async function fetchLimitationAnchor(jurisdiction: string): Promise<LimitationAnchor | null> {
  const cfg = LIMITATION_ANCHORS[jurisdiction]
  if (!cfg) return null
  const { chunks, error } = await fetchAnchorActRows(cfg, anchorArticleNumbers(cfg))
  if (error) {
    // eslint-disable-next-line no-console
    console.error("[prediction] limitation anchor unavailable", { jurisdiction, error })
    return null
  }
  return { law: cfg.law, chunks }
}

/**
 * The invocation, waiver, suspension and interruption articles of the anchor act. Kept apart from the anchor:
 * limitationPeriods reads periods from every anchor row. Empty when unavailable.
 */
export async function fetchLimitationTermChunks(jurisdiction: string): Promise<LegalChunk[]> {
  const cfg = LIMITATION_ANCHORS[jurisdiction]
  const articles = limitationTermArticleNumbers(jurisdiction)
  if (!cfg || articles.length === 0) return []
  const { chunks, error } = await fetchAnchorActRows(cfg, articles)
  if (error) {
    // eslint-disable-next-line no-console
    console.error("[prediction] limitation term articles unavailable", { jurisdiction, error })
  }
  return chunks
}

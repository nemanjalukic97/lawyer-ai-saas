/**
 * READ-ONLY. For every jurisdiction's limitation anchor, lists each article with its heading and
 * the periods it states, and marks the claim kind that maps to it (GOVERNING_ARTICLE), or none.
 * Articles no kind reaches are the taxonomy's blind spots. Writes nothing.
 */
import { fetchLimitationAnchor, GOVERNING_ARTICLE, LIMITATION_ANCHORS, anchorArticleNumbers } from "../../lib/limitationAnchor"
import { articleRubrika, limitationPeriods } from "../../lib/predictionLimitation"

async function main() {
  const out: Array<Record<string, unknown>> = []
  for (const [jurisdiction, cfg] of Object.entries(LIMITATION_ANCHORS)) {
    if (!cfg) { out.push({ jurisdiction, note: "no anchor" }); continue }
    const anchor = await fetchLimitationAnchor(jurisdiction)
    if (!anchor) { out.push({ jurisdiction, note: "anchor missing" }); continue }
    const periods = limitationPeriods(anchor.chunks)
    const kindOf = new Map(Object.entries(GOVERNING_ARTICLE[jurisdiction] ?? {}).map(([k, a]) => [a, k]))
    for (const a of anchorArticleNumbers(cfg)) {
      const rows = anchor.chunks.filter((c) => c.article_num === a)
      const ps = periods.filter((p) => p.article === a)
      const text = rows.map((r) => r.text_local ?? r.text).join(" ").replace(/\s+/g, " ")
      out.push({
        jurisdiction, article: a, kind: kindOf.get(a) ?? null, rows: rows.length,
        heading: ps[0] ? articleRubrika(ps[0].heading) : null,
        periods: ps.map((p) => `${p.value} ${p.unit}`),
        text: text.slice(0, 420),
      })
    }
  }
  console.log(JSON.stringify(out, null, 1))
}
void main()

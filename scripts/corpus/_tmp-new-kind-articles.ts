/**
 * READ-ONLY. For the anchor articles no claim kind reaches, prints each one's live heading,
 * the periods the program reads from it, and its full text, so a new kind's article can be
 * checked against the heading before it is mapped. Writes nothing.
 */
import { fetchLimitationAnchor, GOVERNING_ARTICLE, LIMITATION_ANCHORS, anchorArticleNumbers } from "../../lib/limitationAnchor"
import { articleRubrika, limitationPeriods } from "../../lib/predictionLimitation"

async function main() {
  for (const [jurisdiction, cfg] of Object.entries(LIMITATION_ANCHORS)) {
    if (!cfg) { console.log(`\n=== ${jurisdiction}: no anchor`); continue }
    const anchor = await fetchLimitationAnchor(jurisdiction)
    if (!anchor) { console.log(`\n=== ${jurisdiction}: ANCHOR MISSING`); continue }
    const periods = limitationPeriods(anchor.chunks)
    const mapped = new Set(Object.values(GOVERNING_ARTICLE[jurisdiction] ?? {}))
    console.log(`\n=== ${jurisdiction}`)
    for (const a of anchorArticleNumbers(cfg)) {
      if (mapped.has(a)) continue
      const rows = anchor.chunks.filter((c) => c.article_num === a)
      const ps = periods.filter((p) => p.article === a)
      const text = rows.map((r) => r.text_local ?? r.text).join(" ").replace(/\s+/g, " ")
      console.log(`\n-- čl. ${a} | rows ${rows.length} | heading: ${ps[0] ? articleRubrika(ps[0].heading) : "(no period read)"} | periods: ${ps.map((p) => `${p.value} ${p.unit}`).join(" / ") || "none"}`)
      console.log(text.slice(0, 1400))
    }
  }
}
void main()

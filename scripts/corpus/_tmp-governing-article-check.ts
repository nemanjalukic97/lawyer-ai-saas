/**
 * READ-ONLY. Checks GOVERNING_ARTICLE (lib/limitationAnchor.ts) against the live anchors:
 * every mapped article must be in the jurisdiction's anchor, state a period, and carry a heading
 * that matches its claim kind. Prints each anchor's articles with headings and periods.
 * Exits 1 on any mismatch. Writes nothing.
 */
import { fetchLimitationAnchor, GOVERNING_ARTICLE, governingSpec, LIMITATION_CLAIM_KINDS } from "../../lib/limitationAnchor"
import { buildLimitationFacts, limitationPeriods } from "../../lib/predictionLimitation"

async function main() {
  let bad = 0
  for (const [jurisdiction, map] of Object.entries(GOVERNING_ARTICLE)) {
    console.log(`\n=== ${jurisdiction}`)
    if (!map) {
      console.log("  no anchor (by design)")
      continue
    }
    const anchor = await fetchLimitationAnchor(jurisdiction)
    if (!anchor) {
      console.log("  ANCHOR MISSING")
      bad++
      continue
    }
    const periods = limitationPeriods(anchor.chunks)
    const byArticle = new Map<string, typeof periods>()
    for (const p of periods) byArticle.set(p.article, [...(byArticle.get(p.article) ?? []), p])
    for (const [a, ps] of byArticle) console.log(`  čl. ${a}: ${ps.map((p) => `${p.value} ${p.unit}`).join(" / ")} | ${ps[0]!.heading.slice(0, 110)}`)
    for (const claim of LIMITATION_CLAIM_KINDS) {
      const spec = governingSpec(jurisdiction, claim)!
      if (spec.rule === "none") {
        // No period of its own: the facts builder must still name it from its rubrika.
        const g = buildLimitationFacts("", anchor, new Date(), spec).governing
        const ok = !!g && g.article === spec.article
        if (!ok) bad++
        console.log(`  ${ok ? "ok " : "BAD"} ${claim.padEnd(17)} -> čl. ${spec.article} (no period; ${g?.heading ?? "not found"}; floor čl. ${g?.floor?.article ?? "-"})`)
        continue
      }
      const ps = byArticle.get(spec.article)
      const ok = !!ps && spec.headingStem.test(ps[0]!.heading)
      if (!ok) bad++
      console.log(`  ${ok ? "ok " : "BAD"} ${claim.padEnd(17)} -> čl. ${spec.article} ${ps ? `(${ps.map((p) => `${p.value} ${p.unit}`).join(" / ")})` : "(no period in anchor)"}`)
    }
  }
  console.log(`\nmismatches: ${bad}`)
  process.exit(bad ? 1 : 0)
}
void main()

/**
 * READ-ONLY. Reads scripts/out/prediction-newkinds-run-2026-12-06.json for the hand verdicts:
 * classification against truth (3 runs per item), withheld counts, and per prediction the governing
 * article, attempts, fallback, whether the expected anchor article is cited, and the limitation sentences.
 */
import fs from "fs"
import path from "path"
import { GOVERNING_ARTICLE } from "../../lib/limitationClaim"
const run = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "out", "prediction-newkinds-run-2026-12-06.json"), "utf8"))
const guards = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "out", "prediction-newkinds-guard-2026-12-06.json"), "utf8"))
run.results.forEach((r: any, i: number) => { if (guards[i]?.id === r.id && guards[i].guard) r.rag = { limitationGuard: guards[i].guard } })
const mode = process.argv[2] ?? "summary"
const ok = (truth: string, d: any) => (truth === "withheld" ? d.kind == null : d.kind === truth)
if (mode === "summary") {
  let right = 0, total = 0, withheld = 0
  const misses: string[] = []
  const byGroup: Record<string, [number, number]> = {}
  for (const c of run.classifications) {
    const grp = /^E/.test(c.id) ? c.id : /-(UTIL|PRIGHT|COURT|INS|CRIM)$/.test(c.id) ? c.id.split("-")[1] : "audit"
    for (const d of c.derivations) {
      total++
      if (d.kind == null) withheld++
      const g = (byGroup[grp] ??= [0, 0]); g[1]++
      if (ok(c.truth, d)) { right++; g[0]++ } else misses.push(`${c.id} truth ${c.truth} got ${d.kind ?? "withheld:" + d.withheld} (${d.basis ?? ""})`)
    }
  }
  console.log(`classification ${right}/${total}; withheld ${withheld}/${total}`)
  console.log(JSON.stringify(byGroup))
  for (const m of misses) console.log("  MISS " + m)
  const ms = run.classifications.flatMap((c: any) => c.derivations.map((d: any) => d.ms)).sort((a: number, b: number) => a - b)
  console.log(`classifier p50 ${ms[Math.floor(ms.length / 2)]} p90 ${ms[Math.floor(ms.length * 0.9)]}`)
  const pm = run.results.map((r: any) => r.ms).sort((a: number, b: number) => a - b)
  console.log(`predictions ${run.results.length}; status ${[...new Set(run.results.map((r: any) => r.status))]}; p50 ${pm[Math.floor(pm.length / 2)]} p90 ${pm[Math.floor(pm.length * 0.9)]}`)
  const retried = run.results.filter((r: any) => r.rag?.limitationGuard?.attempts?.length > 1)
  console.log(`retried ${retried.length}: ${retried.map((r: any) => `${r.id}#${r.run}[${r.rag.limitationGuard.attempts.map((a: any) => a.kinds.join("+") || "clean").join(" > ")}]`).join(", ")}`)
  const fb = run.results.filter((r: any) => r.rag?.limitationGuard?.fallback)
  console.log(`fallback ${fb.length}: ${fb.map((r: any) => `${r.id}#${r.run}(${r.rag.limitationGuard.fallbackKinds})`).join(", ")}`)
} else {
  const sentences = (t: string) => t.replace(/\s+/g, " ").split(/(?<=[.;:])\s+(?=[\p{Lu}(\-•\d#*])/u)
  for (const r of run.results.filter((r: any) => mode === "all" || r.id.startsWith(mode) || r.id.endsWith(mode))) {
    const g = r.rag?.limitationGuard
    const kind = /-(UTIL|PRIGHT|COURT|INS|CRIM)$/.test(r.id) || r.id.startsWith("E4") ? r.truth : null
    const want = kind ? GOVERNING_ARTICLE[r.jurisdiction]?.[kind as never] : null
    const body = (r.content ?? "").split("---META---")[0]
    const cites = want ? new RegExp(String.raw`(?:čl\.|član\p{L}*|članak\p{L}*|člen\p{L}*|art\.)\s*` + want + String.raw`(?!\d)|` + want + String.raw`\.\s*člen`, "iu").test(body) : null
    console.log(`\n######## ${r.id}#${r.run} ${r.status} ${r.ms}ms | sent ${r.sentKind} | expected ${r.outcome} | want čl.${want ?? "-"} cited ${cites}`)
    if (!g) { console.log("  NO GUARD", r.error, r.keys); continue }
    console.log(`  governing čl.${g.governingArticle} claim ${g.claim} miss ${JSON.stringify(g.governingMiss)} | fallback ${g.fallback} | attempts ${g.attempts.map((a: any) => a.kinds.join("+") || "clean").join(" > ")}`)
    for (const s of sentences(body).filter((s: string) => /zastar|застар|zastaran|rok\b|roka|rokom|godin|let\b|leta|letih|čl\.|član|člen|gonjenj|progon|pregon/iu.test(s))) console.log("  · " + s.slice(0, 280))
  }
}

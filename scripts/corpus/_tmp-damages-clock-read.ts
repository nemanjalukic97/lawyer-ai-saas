/**
 * READ-ONLY. Reads scripts/out/damages-clock-run-2026-12-06.json: per prediction the guard
 * summary (governing article, attempts, fallback) and the limitation sentences, for the hand verdict.
 * Usage: tsx _tmp-damages-clock-read.ts [summary|<id prefix or shape suffix>|all]
 */
import fs from "fs"
import path from "path"
const run = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "out", "damages-clock-run-2026-12-06.json"), "utf8"))
const mode = process.argv[2] ?? "summary"
const res = [...run.results].sort((a: any, b: any) => a.id.localeCompare(b.id) || a.run - b.run)
const att = (g: any) => (g?.attempts ?? []).map((a: any) => a.kinds.join("+") || "clean").join(" > ")
if (mode === "summary") {
  for (const r of res) console.log(`${r.id}#${r.run} ${r.status} ${r.ms}ms truth=${r.truth} gov=čl.${r.guard?.governingArticle} attempts=[${att(r.guard)}] fallback=${r.guard?.fallback}`)
} else {
  const sentences = (t: string) => t.replace(/\s+/g, " ").split(/(?<=[.;:])\s+(?=[\p{Lu}(\-•\d#*„"])/u)
  for (const r of res.filter((r: any) => mode === "all" || r.id.startsWith(mode) || r.id.endsWith(mode))) {
    const body = (r.content ?? "").split("---META---")[0]
    console.log(`\n######## ${r.id}#${r.run} truth=${r.truth} gov=čl.${r.guard?.governingArticle} attempts=[${att(r.guard)}] fallback=${r.guard?.fallback}`)
    for (const s of sentences(body).filter((s: string) => /zastar|застар|zastaran|rok\b|roka|rokom|godin|let\b|leta|letih|subjektiv|objektiv|sazna|izvede|zvede|doznao/iu.test(s))) console.log("  · " + s.slice(0, 300))
  }
}

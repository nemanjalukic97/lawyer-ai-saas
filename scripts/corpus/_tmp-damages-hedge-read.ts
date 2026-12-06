/**
 * READ-ONLY. Reads scripts/out/damages-hedge-run2-2026-12-06.json for the hand verdicts.
 * Usage: tsx _tmp-damages-hedge-read.ts [summary | outcome <group|id prefix> | full <id>#<run>]
 *  - summary: per prediction status, governing article, period status, attempts, fallback.
 *  - outcome: the outcome section (up to the second section title) of each matching prediction.
 *  - full: the whole visible answer (what the user sees).
 */
import fs from "fs"
import path from "path"
const run = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "out", "damages-hedge-run2-2026-12-06.json"), "utf8"))
const [mode = "summary", sel = ""] = process.argv.slice(2)
const res = [...run.results].sort((a: any, b: any) => a.group.localeCompare(b.group) || a.id.localeCompare(b.id) || a.run - b.run)
const att = (g: any) => (g?.attempts ?? []).map((a: any) => a.kinds.join("+") || "clean").join(" > ")
const visible = (r: any) => (r.content ?? "").split("---META---")[0].trim()
const match = (r: any) => !sel || r.group === sel || r.id.startsWith(sel) || `${r.id}#${r.run}` === sel
if (mode === "summary") {
  for (const r of res.filter(match))
    console.log(`${r.group.padEnd(9)} ${`${r.id}#${r.run}`.padEnd(10)} ${r.status} ${String(r.ms).padStart(6)}ms gov=čl.${r.guard?.governingArticle} ${JSON.stringify(r.guard?.governingStatus?.map((s: any) => `${s.period.split(" ")[0]}:${s.status}`))} attempts=[${att(r.guard)}] fallback=${r.guard?.fallback}${r.error ? " ERR " + r.error : ""}`)
} else if (mode === "outcome") {
  for (const r of res.filter(match)) {
    const v = visible(r)
    const cut = v.search(/\n\s*\**\s*2\)/)
    console.log(`\n######## ${r.id}#${r.run} truth=${r.truth} attempts=[${att(r.guard)}] fallback=${r.guard?.fallback}\n${(cut > 0 ? v.slice(0, cut) : v.slice(0, 900)).trim()}`)
  }
} else {
  for (const r of res.filter(match)) console.log(`\n######## ${r.id}#${r.run}\n${visible(r)}`)
}

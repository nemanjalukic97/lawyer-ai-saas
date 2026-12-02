/**
 * READ-ONLY. Run-to-run stability of the limitation guard on the 21 audit cases.
 * Inputs (scripts/out): prediction-audit-cases-2026-12-02.json, the v3 verdicts (run 1, by hand),
 * prediction-audit-results-anchored-v3-2026-12-02.json (run 1), -v3-run2-, -v3-run3-.
 * Prints per case and run: the outcome section, cited anchor articles, guard attempts, and a
 * first-pass outcome class for a human to confirm. Writes nothing.
 */
import fs from "fs"
import path from "path"

const OUT = path.join(process.cwd(), "scripts", "out")
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(OUT, f), "utf8"))
const cases = read("prediction-audit-cases-2026-12-02.json")
const v3 = read("prediction-audit-verdicts-anchored-v3-2026-12-02.json").cases
// RUNS="label=file,label=file" picks the runs (files in scripts/out); default: the three v3 runs.
const runs: Array<[string, any[]]> = process.env.RUNS
  ? process.env.RUNS.split(",").map((pair) => {
      const [label, file] = pair.split("=")
      return [label!, read(file!).results] as [string, any[]]
    })
  : [
      ["run1", read("prediction-audit-results-anchored-v3-2026-12-02.json").results],
      ["run2", read("prediction-audit-results-v3-run2-2026-12-02.json").results],
      ["run3", read("prediction-audit-results-v3-run3-2026-12-02.json").results],
    ]

/** The answer's first section: from its start to the second numbered/titled section. */
function outcomeSection(content: string): string {
  const body = content.split("---META---")[0]!.trim()
  const lines = body.split(/\n+/).map((l) => l.trim()).filter(Boolean)
  const out: string[] = []
  for (const [i, l] of lines.entries()) {
    if (i > 0 && /^(2\)|NIVO|RAZINA|STOPNJA)/u.test(l)) break
    out.push(l)
  }
  return out.join(" ").replace(/\s+/g, " ")
}

const UNDETERMINED = /(nije moguće|ne može se (sa sigurnošću )?(zaključiti|utvrditi|predvidjeti)|neizvjes|neizves|ni mogoče|teško je (sa sigurnošću|precizno)|nedostaje|nema dostupn|zavisi od|zavisiće od)/iu
const NOT_BARRED = /(nije zastar|neće biti odbijen|odbiti prigovor|odbije prigovor|unutar (zakonskog |trogodišnjeg |petogodišnjeg |desetogodišnjeg )?roka|prije isteka|pre isteka|ni zastaral|pred iztekom|prihvatiti tužbeni|usvojiti tužbeni|prigovor\p{L}* (zastar\p{L}*\s+)?(nije|neće)|ne bo uspe)/iu
const BARRED = /(zastar(el|jel)[oa]?\b|zastaral[oa]?\b|zbog\s+(?:\p{L}+\s+){0,2}?zastar|ugodilo ugovoru zastaranja|prihvatiti prigovor|prihvati prigovor|prigovor\p{L}*\s+(zastar\p{L}*\s+)?(je\s+|može biti\s+)?osnovan)/iu

function firstPass(section: string): string {
  if (UNDETERMINED.test(section) && !/vjerovatno je da će sud (odbiti|odbaciti) tužb/iu.test(section)) return "undetermined"
  if (NOT_BARRED.test(section)) return "not barred"
  if (BARRED.test(section)) return "barred"
  return "?"
}

let flips = 0
for (const c of cases) {
  const truth = v3.find((x: any) => x.id === c.id)!.correct
  const line: string[] = []
  const classes: string[] = []
  for (const [label, results] of runs) {
    const r = results.find((x: any) => x.id === c.id)
    const sec = outcomeSection(r?.content ?? "")
    const fp = firstPass(sec)
    classes.push(fp)
    const cited = [...new Set([...(r?.content ?? "").matchAll(/(?:Član|Članak|Člen|Члан|član|čl\.|člen)\s*(\d{1,4})|(\d{1,4})\.\s*člen/giu)].map((m: RegExpMatchArray) => m[1] ?? m[2]))]
    const anchorArts = new Set((r?.rag?.limitationGuard?.periods ?? []).map((p: any) => p.article))
    const att = (r?.rag?.limitationGuard?.attempts ?? []).map((a: any) => (a.errors.length ? `${a.errors.length}err` : "ok")).join(">")
    const fb = r?.rag?.limitationGuard?.fallback ? ` | FALLBACK (${(r.rag.limitationGuard.fallbackKinds ?? []).join(",")})` : ""
    const gov = r?.rag?.limitationGuard?.governingArticle ? ` | governing čl. ${r.rag.limitationGuard.governingArticle}` : ""
    line.push(`  ${label}: [${fp}] attempts ${att || "-"}${gov} | anchor cites ${cited.filter((a) => anchorArts.has(a)).join(",") || "none"}${fb}\n      ${sec.slice(0, fb ? 1400 : 420)}`)
  }
  if (new Set(classes).size > 1) flips++
  console.log(`\n######## ${c.id}  truth ${c.truth.years}y ${c.truth.months}m ${c.truth.days}d  correct: ${truth}  first-pass: ${classes.join(" / ")}`)
  console.log(line.join("\n"))
}
console.log(`\ncases whose first-pass class differs between runs: ${flips}`)

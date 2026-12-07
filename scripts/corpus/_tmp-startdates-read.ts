/**
 * READ-ONLY. Reads scripts/out/startdates-run-2026-12-07.json (the 77 predictions with derived dates).
 * Usage: tsx _tmp-startdates-read.ts [summary | out1 <group|id prefix> | full <id>#<run>]
 *  - summary: per prediction: role starts the guard used, governing status, attempts, fallback and,
 *    for a fallback, what its statement concludes (from the program's own text, so not a hand call).
 *  - out1: the outcome section (section 1) of each answer, for the hand verdict.
 *  - full: the whole visible answer (what the user sees).
 */
import fs from "fs"
import path from "path"

const run = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "out", process.env.RUN ?? "startdates-run-2026-12-07.json"), "utf8"))
const [mode = "summary", sel = ""] = process.argv.slice(2)
type R = { id: string; group: string; run: number; truth: string; status: number; ms: number; content: string | null; guard: any; error: string | null; note?: string; sentDates?: unknown }
const res: R[] = [...run.results].sort((a: R, b: R) => a.group.localeCompare(b.group) || a.id.localeCompare(b.id) || a.run - b.run)
const att = (g: any) => (g?.attempts ?? []).map((a: any) => a.kinds.join("+") || "clean").join(" > ")
const visible = (r: R) => (r.content ?? "").split("---META---")[0]!.trim()
const match = (r: R) => !sel || r.group === sel || r.id.startsWith(sel) || `${r.id}#${r.run}` === sel
/** Section 1 of the answer: from the start to the second numbered or upper-case section title. */
function section1(r: R): string {
  const v = visible(r)
  const lines = v.split("\n")
  const out: string[] = []
  let titles = 0
  for (const l of lines) {
    if (/^\s*(\d\)\s*)?[A-ZČĆŠŽĐ][A-ZČĆŠŽĐ ]{6,}\s*$/.test(l.trim()) || /^\s*\d\)\s+\S/.test(l)) titles++
    if (titles >= 2) break
    out.push(l)
  }
  return out.join("\n").trim()
}
/** What a fallback statement concludes: the program's own wording in the six languages. */
function fallbackVerdict(r: R): string {
  const s = section1(r)
  if (/istekao je, računato|istekao je|je potekel|isteklo je|has run out|expired, counted/i.test(s) && /zastarel|zastarjel|zastaral|zastaren|time-barred/i.test(s)) return "barred"
  if (/nije moguće utvrditi|ni mogoče ugotoviti|cannot be established|nije moguće odrediti/i.test(s)) return "undetermined"
  if (/nije bilo moguće uskladiti|ni bilo mogoče uskladiti|could not be reconciled/i.test(s)) return "not barred (computed, not concluded)"
  return "?"
}

if (mode === "summary") {
  for (const r of res.filter(match)) {
    const roles = (r.guard?.roleStarts ?? []).map((x: any) => `${x.period.split(" ")[0]}y:${x.start ?? "MISSING"}`).join(" ")
    const st = (r.guard?.governingStatus ?? []).map((s: any) => `${s.period.split(" ")[0]}:${s.status}`).join(" ")
    console.log(`${r.group.padEnd(8)} ${`${r.id}#${r.run}`.padEnd(15)} ${r.status} [${roles}] {${st}} attempts=[${att(r.guard)}] ${r.guard?.fallback ? `FALLBACK->${fallbackVerdict(r)} (${r.guard.fallbackKinds.join(",")})` : ""}${r.error ? " ERR " + r.error : ""}`)
  }
  const n = res.length
  const fb = res.filter((r) => r.guard?.fallback).length
  const retried = res.filter((r) => (r.guard?.attempts ?? []).length > 1).length
  const boundary = res.filter((r) => r.group.startsWith("shape-"))
  console.log(`\n${n} predictions, ${res.filter((r) => r.status === 200).length} ok, retried ${retried}, fallback ${fb}; boundary fallback ${boundary.filter((r) => r.guard?.fallback).length}/${boundary.length}`)
} else if (mode === "out1") {
  for (const r of res.filter(match)) console.log(`\n######## ${r.group} ${r.id}#${r.run} truth=${r.truth} attempts=[${att(r.guard)}] fallback=${r.guard?.fallback ? fallbackVerdict(r) : "no"}\n${section1(r).slice(0, 1400)}`)
} else {
  for (const r of res.filter(match)) console.log(`\n######## ${r.id}#${r.run} ${r.note ?? ""}\nsent dates: ${JSON.stringify(r.sentDates)}\n${visible(r)}`)
}

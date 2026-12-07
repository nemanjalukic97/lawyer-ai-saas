/**
 * READ-ONLY (reads the anchors from the DB for "recheck"). Reads scripts/out/defence-run-2026-12-07.json.
 * Usage: tsx _tmp-defence-read.ts [summary | derive | recheck | lim <group|id prefix> | full <id>#<run>]
 *  - summary: per prediction status, governing status, attempts, fallback, defence/deliveries facts.
 *  - derive: the 10 claim-kind derivations against what was expected.
 *  - recheck: the current checker over every final visible answer (fallback answers included).
 *  - lim: the sentences of each answer that speak of limitation (for the hand verdict).
 *  - full: the whole visible answer (what the user sees).
 */
import fs from "fs"
import path from "path"
import { fetchLimitationAnchor, governingSpec } from "../../lib/limitationAnchor"
import { buildLimitationFacts, checkLimitationIssues } from "../../lib/predictionLimitation"
import { buildPredictionUserPrompt, type PredictionJurisdiction } from "../../lib/predictionPrompts"
import type { LimitationClaimKind } from "../../lib/limitationClaim"

const run = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "out", process.env.RUN ?? "defence-run-2026-12-07.json"), "utf8"))
const [mode = "summary", sel = ""] = process.argv.slice(2)
const res = [...run.results].sort((a: any, b: any) => a.group.localeCompare(b.group) || a.id.localeCompare(b.id) || a.run - b.run)
const att = (g: any) => (g?.attempts ?? []).map((a: any) => a.kinds.join("+") || "clean").join(" > ")
const visible = (r: any) => (r.content ?? "").split("---META---")[0].trim()
const match = (r: any) => !sel || r.group === sel || r.id.startsWith(sel) || `${r.id}#${r.run}` === sel

async function main() {
  if (mode === "summary") {
    for (const r of res.filter(match))
      console.log(`${r.group.padEnd(8)} ${`${r.id}#${r.run}`.padEnd(12)} ${r.status} ${String(r.ms).padStart(6)}ms gov=čl.${r.guard?.governingArticle} ${JSON.stringify(r.guard?.governingStatus?.map((s: any) => `${s.period.split(" ")[0]}:${s.status}`))} def=${r.guard?.defenceRaised} deliv=${r.guard?.deliveriesKnown} attempts=[${att(r.guard)}] fallback=${r.guard?.fallback}${r.error ? " ERR " + r.error : ""}`)
    const n = res.length, fb = res.filter((r: any) => r.guard?.fallback).length, retried = res.filter((r: any) => (r.guard?.attempts ?? []).length > 1).length
    console.log(`\n${n} predictions, ${res.filter((r: any) => r.status === 200).length} ok, retried ${retried}, fallback ${fb}`)
  } else if (mode === "derive") {
    for (const d of run.derive) console.log(`${d.id.padEnd(12)} ${d.jurisdiction.padEnd(11)} expect=${d.expect.padEnd(28)} got=${d.withheld ? "withheld " + d.withheld : d.kind} ${d.status}${d.error ? " ERR " + d.error : ""}`)
  } else if (mode === "recheck") {
    const anchors = new Map<string, any>()
    let flagged = 0
    for (const r of res.filter(match)) {
      if (!anchors.has(r.jurisdiction)) anchors.set(r.jurisdiction, await fetchLimitationAnchor(r.jurisdiction))
      const caseType = r.kind === "commercial" ? "commercial" : "civil"
      const prompt = buildPredictionUserPrompt(caseType, r.jurisdiction as PredictionJurisdiction, r.facts, "medium", "", r.context)
      const f = buildLimitationFacts(prompt, anchors.get(r.jurisdiction), new Date(), governingSpec(r.jurisdiction, r.kind as LimitationClaimKind), r.jurisdiction)
      const issues = checkLimitationIssues(visible(r), f)
      if (!issues.length) continue
      flagged++
      console.log(`\n## ${r.id}#${r.run} ${r.group} fallback=${r.guard?.fallback}: ${issues.map((i) => i.kind).join(", ")}`)
      for (const i of issues) console.log("  - " + i.message.slice(0, 300))
    }
    console.log(`\nflagged ${flagged} of ${res.filter(match).length}`)
  } else if (mode === "lim") {
    for (const r of res.filter(match)) {
      const sents = visible(r).split(/(?<=[.!?])\s+|\n+/).filter((s: string) => /zastar|застар|zastaran|limitation/i.test(s))
      console.log(`\n######## ${r.id}#${r.run} truth=${r.truth} attempts=[${att(r.guard)}] fallback=${r.guard?.fallback}`)
      for (const s of sents) console.log("  · " + s.trim().slice(0, 400))
    }
  } else {
    for (const r of res.filter(match)) console.log(`\n######## ${r.id}#${r.run}\n${visible(r)}`)
  }
}
void main()

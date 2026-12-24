/**
 * WHAT THIS IS FOR: measuring a change to the limitation guard without a model call. It rebuilds each
 * audit case's facts and runs the guard on every stored model answer (first attempts and retries of the
 * 2026-12 model runs), and on the older gpt-4o audit answers. NO MODEL CALL; reads the statute rows.
 * With the guard as it was live it gives back every recorded verdict, so a difference is the change's.
 *
 * Usage: OUT_DIR=<main checkout>/scripts/out npx tsx scripts/corpus/_tmp-guard-replay.ts
 *          [<name>=<guard file> ...] [<extra raw set> ...]
 * Each <name>=<file> is a version of lib/predictionLimitation.ts, put in lib/ so its imports resolve
 * (git show <commit>:lib/predictionLimitation.ts > lib/_tmpGuardA.ts). None given: the current guard.
 * The first version is the base: each later one is reported against it, never summed.
 * Writes every verdict to $SCRATCH/guard-replay.json when SCRATCH is set.
 */
import fs from "fs"
import path from "path"
import { pathToFileURL } from "url"
import dotenv from "dotenv"
const DIR = process.env.OUT_DIR!
dotenv.config({ path: path.join(DIR, "..", "..", ".env.local"), quiet: true })
const load = (f: string) => fs.readFileSync(path.join(DIR, f), "utf8").trim().split("\n").map((l) => JSON.parse(l))
const args = process.argv.slice(2)
const SETS = ["gpt4o-baseline-raw-2026-12-21", "gpt-6.2-sol-full-raw-2026-12-22", "sol-low-dates-raw-2026-12-22", "gpt-6-luna-raw-2026-12-22", "luna-low-dates-raw-2026-12-23", "luna-labels-fixed-raw-2026-12-23", "luna-latin-raw-2026-12-23", ...args.filter((a) => a.includes("-raw-"))]
const RESCUED = "rescued-2026-12-13-audit-answers--"

async function main() {
  const versions = args.filter((a) => /^[\w+]+=/.test(a)).map((a) => [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] as const)
  if (!versions.length) versions.push(["current", "lib/predictionLimitation.ts"])
  const guards = await Promise.all(versions.map(async ([name, file]) => { const m = await import(pathToFileURL(path.resolve(file)).href); return { name, check: (m.default?.checkLimitationIssues ?? m.checkLimitationIssues) as (t: string, f: unknown) => Array<{ kind: string; message: string }> } }))
  const { fetchLimitationAnchor, governingSpec } = await import("../../lib/limitationAnchor")
  const { buildLimitationFacts } = await import("../../lib/predictionLimitation")
  const { buildPredictionUserPrompt } = await import("../../lib/predictionPrompts")
  const { readWireRoleDates } = await import("../../lib/limitationDates")
  const cases = JSON.parse(fs.readFileSync(path.join(DIR, RESCUED + "prediction-audit-cases-2026-12-02.json"), "utf8")) as any[]
  const anchors = new Map(await Promise.all([...new Set(cases.map((c) => c.jurisdiction))].map(async (j) => [j, await fetchLimitationAnchor(j)] as const)))
  const factsOf = (c: any, claim: any, dates: any, at: string) => {
    const up = buildPredictionUserPrompt(c.caseType, c.jurisdiction, c.facts, "medium", "", c.context)
    return buildLimitationFacts(up, anchors.get(c.jurisdiction)!, new Date(at), governingSpec(c.jurisdiction, claim), c.jurisdiction, dates ? readWireRoleDates(dates, up) : null)
  }
  type Row = { set: string; id: string; attempt: number; live: string[] | null; verdicts: Record<string, string[]>; messages: Record<string, string[]>; text: string }
  const rows: Row[] = []
  const judge = (set: string, id: string, attempt: number, live: string[] | null, text: string, f: unknown) => {
    const verdicts: Row["verdicts"] = {}, messages: Row["messages"] = {}
    for (const g of guards) { const i = g.check(text, f); verdicts[g.name] = i.map((x) => x.kind); messages[g.name] = i.map((x) => x.message) }
    rows.push({ set, id, attempt, live, verdicts, messages, text })
  }
  const sent = new Map<string, any>()
  for (const set of SETS) {
    const cf = path.join(DIR, set.replace("-raw-", "-calls-") + ".jsonl")
    const calls = fs.existsSync(cf) ? fs.readFileSync(cf, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((c) => !c.json && c.content && c.status === 200) : null
    let k = 0
    for (const r of load(set + ".jsonl").filter((r) => r.step === "prediction" && r.response?.rag?.limitationGuard)) {
      if (set.startsWith("sol-low")) sent.set(r.id, r.sent)
      const f = factsOf(cases.find((x) => x.id === r.id), r.sent.limitationClaim, r.sent.limitationDates, r.at)
      const g = r.response.rag.limitationGuard
      // Without a call log only a delivered answer is known, not one the fallback replaced.
      if (calls) for (const a of g.attempts) judge(set, `${r.id}#${r.run}`, a.attempt, a.errors, calls[k++].content, f)
      else if (!g.fallback) judge(set, `${r.id}#${r.run}`, g.attempts.length, g.attempts.at(-1).errors, r.response.content, f)
    }
  }
  // The older gpt-4o answers to the same cases, with real errors in them: once with the claim kind and dates, once without.
  const texts = new Map<string, { id: string; text: string }>()
  const caseOf = (x: unknown) => (typeof x === "string" ? cases.find((c) => x.split("#")[0] === c.id)?.id ?? null : null)
  const walk = (o: any, id: string | null) => {
    if (!o || typeof o !== "object") return
    const cur = caseOf(o.id) ?? caseOf(o.case) ?? caseOf(o.caseId) ?? id
    for (const [k, v] of Object.entries(o)) {
      const at = caseOf(k) ?? cur
      if (typeof v !== "string") walk(v, at)
      else if (at && v.length > 700 && /zastar|застар/i.test(v)) texts.set(at + v, { id: at, text: v })
    }
  }
  for (const f of fs.readdirSync(DIR).filter((f) => f.startsWith(RESCUED) && f.endsWith(".json") && !/cases|contract/.test(f))) walk(JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")), null)
  const KIND: Record<string, string> = { G: "general", D: "damages", C: "commercial" }
  for (const t of texts.values()) {
    const c = cases.find((x) => x.id === t.id)
    judge("older gpt-4o, with kind", t.id, 1, null, t.text, factsOf(c, KIND[c.kind], sent.get(t.id).limitationDates, "2026-12-22"))
    judge("older gpt-4o, no kind", t.id, 1, null, t.text, factsOf(c, null, null, "2026-12-22"))
  }

  const base = guards[0]!.name
  const sets = [...new Set(rows.map((r) => r.set))]
  for (const g of guards) {
    console.log(`\n${g.name}${g.name === base ? " (base)" : ` against ${base}`}`)
    for (const s of [...sets, "ALL STORED RUNS"]) {
      const rs = rows.filter((r) => (s === "ALL STORED RUNS" ? r.live : r.set === s))
      const rej = (r: Row, n: string) => r.verdicts[n]!.length > 0
      const live = rs.filter((r) => r.live)
      console.log("  " + s.padEnd(36), "answers", String(rs.length).padStart(4), " rejected", String(rs.filter((r) => rej(r, g.name)).length).padStart(4), g.name === base ? (live.length ? ` as live ${live.filter((r) => JSON.stringify(r.messages[base]) === JSON.stringify(r.live)).length}` : "") : ` newly accepted ${rs.filter((r) => rej(r, base) && !rej(r, g.name)).length}  newly rejected ${rs.filter((r) => !rej(r, base) && rej(r, g.name)).length}  other reason ${rs.filter((r) => rej(r, base) && rej(r, g.name) && r.verdicts[base]!.join() !== r.verdicts[g.name]!.join()).length}`)
    }
  }
  if (process.env.SCRATCH) fs.writeFileSync(path.join(process.env.SCRATCH, "guard-replay.json"), JSON.stringify(rows))
}
main().catch((e) => { console.error(e); process.exit(1) })

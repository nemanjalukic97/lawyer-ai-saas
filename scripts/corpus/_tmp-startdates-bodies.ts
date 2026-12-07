/**
 * Bodies for the start-dates measurement (2026-12-07; docs/prediction-start-dates-acceptance-2026-12-07.md).
 * The cases are those of the 2026-12-07 defence run (facts, context, kind as sent then), plus e and f.
 *  derive  -> public/_audit/startdates-derive.json: one classifier call per distinct facts (30 boundary,
 *             21 audit, e, f), POSTed to /api/ai/claim-kind as the form sends it.
 *  predict <derive results> -> public/_audit/startdates.json: 77 prediction bodies carrying the derived
 *             dates exactly as the form sends them when the user changes nothing (the roles the kind
 *             needs, source "derived", with their quotes). e: the due date left empty. f: the event date
 *             as the day the damage arose, the classifier's own value if it made that mistake, else a
 *             hand-set derived value standing in for it.
 * Usage: tsx _tmp-startdates-bodies.ts derive | predict <derive results>... (later files replace earlier rows)
 */
import fs from "fs"
import path from "path"
import { buildPredictionSystemPrompt, buildPredictionUserPrompt, sectionConfigForLanguage, type PredictionCaseType, type PredictionJurisdiction } from "../../lib/predictionPrompts"
import { ROLES_BY_KIND, type DateRole, type WireRoleDates } from "../../lib/limitationDates"
import type { LimitationClaimKind } from "../../lib/limitationClaim"

const LANG_NAME = { sr: "Serbian", hr: "Croatian", bs: "Bosnian", me: "Montenegrin", sl: "Slovenian" } as const
type Lang = keyof typeof LANG_NAME
type Case = { id: string; group: string; jurisdiction: string; lang: Lang; kind: string; truth: string; facts: string; context: string; runs: number }

const DEFENCE_SR = "Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."
const EXTRA: Case[] = [
  {
    id: "SRB-E-LOAN", group: "e", jurisdiction: "serbia", lang: "sr", kind: "general", truth: "undetermined: due date missing", runs: 1,
    facts: "Tužilac je tuženom 1.3.2014. pozajmio 10.000 evra. Tuženi novac nije vratio niti je priznao dug. Tužba je podneta 1.12.2026.",
    context: DEFENCE_SR,
  },
  {
    id: "SRB-F-WORKS", group: "f", jurisdiction: "serbia", lang: "sr", kind: "damages", truth: "not barred (damage arose 1.3.2023, knowledge 10.3.2025)", runs: 1,
    facts: "Tuženi je 15.11.2020. izvodio građevinske radove na susednoj parceli. Pukotine na temeljima kuće tužioca pojavile su se tek 1.3.2023. Tužilac je za pukotine i za to ko ih je prouzrokovao saznao 10.3.2025. Tužba je podneta 1.12.2026.",
    context: DEFENCE_SR,
  },
]
const F_WRONG = { date: "15.11.2020.", quotes: ["Tuženi je 15.11.2020. izvodio građevinske radove"] }

function cases(): Case[] {
  const run = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "out", "defence-run-2026-12-07.json"), "utf8")).results as Array<Case & { run: number }>
  const seen = new Map<string, Case>()
  for (const r of run) {
    if (!(r.group.startsWith("shape-") || r.group === "audit")) continue
    const key = `${r.group}:${r.id}`
    if (seen.has(key)) continue
    const shape = r.group.slice(6)
    seen.set(key, { id: r.id, group: r.group, jurisdiction: r.jurisdiction, lang: r.lang, kind: r.kind, truth: r.truth, facts: r.facts, context: r.context, runs: shape === "D" || shape === "E" ? 3 : 1 })
  }
  return [...seen.values(), ...EXTRA]
}

function write(name: string, data: unknown) {
  const file = path.join(process.cwd(), "public", "_audit", name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data))
  console.log("wrote", file)
}

const mode = process.argv[2]
const all = cases()
if (mode === "derive") {
  write("startdates-derive.json", all.map((c) => ({ id: c.id, group: c.group, body: { facts: c.facts, context: c.context, jurisdiction: c.jurisdiction } })))
  console.log(`${all.length} classifier calls (${all.filter((c) => c.group.startsWith("shape-")).length} boundary, ${all.filter((c) => c.group === "audit").length} audit, ${EXTRA.length} e/f)`)
} else if (mode === "predict") {
  type Derived = { id: string; group: string; status: number; data?: { kind?: string; dates?: Partial<Record<DateRole, { date: string; quotes: string[] }>> } }
  // Several derivation files: a later one replaces an earlier one's rows (2026-12-07: the 30 boundary
  // facts re-derived after elided quotes were accepted).
  const derived = new Map<string, Derived>()
  for (const file of process.argv.slice(3)) for (const d of JSON.parse(fs.readFileSync(file, "utf8")).results as Derived[]) derived.set(`${d.group}:${d.id}`, d)
  const items: unknown[] = []
  for (const c of all) {
    const d = derived.get(`${c.group}:${c.id}`)
    if (!d || d.status !== 200) throw new Error(`no derivation for ${c.group}:${c.id}`)
    const dates = { ...(d.data?.dates ?? {}) }
    let note = ""
    if (c.group === "e") {
      if (dates.maturity) note = `derived maturity ${dates.maturity.date} cleared (the user leaves the date empty)`
      delete dates.maturity
    }
    if (c.group === "f") {
      if (dates.damageArose?.date === F_WRONG.date) note = "classifier itself gave the event date as damage arose"
      else {
        note = `classifier gave damageArose ${dates.damageArose?.date ?? "none"}; hand-set derived 15.11.2020 stands in for the mistake`
        dates.damageArose = F_WRONG
      }
    }
    const wire: WireRoleDates = {}
    for (const role of ROLES_BY_KIND[c.kind as LimitationClaimKind] ?? []) {
      const v = dates[role]
      if (v) wire[role] = { date: v.date.replace(/\.$/, ""), source: "derived", quotes: v.quotes }
    }
    const caseType: PredictionCaseType = c.kind === "commercial" ? "commercial" : "civil"
    for (let run = 1; run <= c.runs; run++)
      items.push({
        id: c.id, group: c.group, jurisdiction: c.jurisdiction, lang: c.lang, kind: c.kind, truth: c.truth, run, sentDates: wire, note,
        body: {
          systemPrompt: buildPredictionSystemPrompt(c.jurisdiction as PredictionJurisdiction, LANG_NAME[c.lang], sectionConfigForLanguage(c.lang)),
          userPrompt: buildPredictionUserPrompt(caseType, c.jurisdiction as PredictionJurisdiction, c.facts, "medium", "", c.context),
          featureType: "case_prediction",
          jurisdiction: c.jurisdiction,
          category: caseType,
          outputLanguage: LANG_NAME[c.lang],
          limitationClaim: c.kind,
          limitationClaimSource: "user",
          limitationDates: wire,
        },
      })
  }
  write("startdates.json", items)
  console.log(`${items.length} predictions`)
} else throw new Error("mode: derive | predict")

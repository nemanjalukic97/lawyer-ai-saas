/**
 * READ-ONLY, no model calls. Free recheck for the start-dates change (2026-12-07): every answer of
 * the 2026-12-07 defence run is checked again with the current checker, on facts rebuilt with the
 * hand-read role dates of docs/prediction-start-dates-acceptance-2026-12-07.md. Reports, per group:
 * accepted answers now flagged, and what the role-date status of the governing article says.
 * Usage: tsx _tmp-startdates-recheck.ts <run file> [out name]. Refuses to overwrite.
 */
import fs from "fs"
import path from "path"
import { fetchLimitationAnchor, governingSpec } from "../../lib/limitationAnchor"
import { buildLimitationFacts, checkLimitationIssues } from "../../lib/predictionLimitation"
import { buildPredictionUserPrompt, type PredictionJurisdiction } from "../../lib/predictionPrompts"
import type { LimitationClaimKind } from "../../lib/limitationClaim"
import { parseDmy, readWireRoleDates, type RoleDates } from "../../lib/limitationDates"

const out = path.join(process.cwd(), "scripts", "out", process.argv[3] ?? "startdates-recheck-2026-12-07.json")
const NOW = new Date(Date.UTC(2026, 11, 7))
type Res = { sentDates?: unknown; id: string; group: string; jurisdiction: string; kind: string; truth: string; facts: string; context: string; run: number; content: string; guard?: { fallback?: boolean; attempts?: Array<{ kinds: string[] }> } }

const rd = (s: string) => ({ date: parseDmy(s)!, source: "derived" as const, quotes: [] })
const SHAPE: Record<string, RoleDates> = {
  A: { damageArose: rd("15.11.2020"), knowledge: rd("20.11.2020") },
  B: { damageArose: rd("15.11.2020"), knowledge: rd("10.11.2025") },
  C: { damageArose: rd("15.11.2022"), knowledge: rd("20.11.2022") },
  D: { damageArose: rd("15.11.2022"), knowledge: rd("10.11.2025") },
  E: { damageArose: rd("15.11.2022"), knowledge: rd("10.11.2025") },
}
const AUDIT: Record<string, RoleDates> = {
  "SRB-G": { maturity: rd("15.3.2017") }, "HRV-G": { maturity: rd("1.6.2021") }, "FBIH-G": { maturity: rd("1.6.2022") },
  "RS-G": { maturity: rd("1.6.2022") }, "MNE-G": { maturity: rd("10.10.2016") }, "SLO-G": { maturity: rd("1.2.2021") },
  "SRB-D": { knowledge: rd("10.4.2023") }, "HRV-D": { knowledge: rd("3.3.2024") }, "FBIH-D": { knowledge: rd("20.1.2023") },
  "RS-D": { knowledge: rd("5.5.2024") }, "MNE-D": { knowledge: rd("1.9.2023") }, "SLO-D": { knowledge: rd("15.6.2023") },
  "SRB-C": { maturity: rd("1.2.2024") }, "HRV-C": { maturity: rd("30.6.2023") }, "FBIH-C": { maturity: rd("1.12.2023") },
  "RS-C": { maturity: rd("15.1.2023") }, "MNE-C": { maturity: rd("1.3.2024") }, "SLO-C": { maturity: rd("1.9.2023") },
}
function roles(r: Res): RoleDates | null {
  if (r.group.startsWith("shape-")) return SHAPE[r.group.slice(6)]!
  if (r.group === "audit") return AUDIT[r.id] ?? null
  if (r.group === "nodef") return { maturity: rd("1.3.2015") }
  if (r.group === "multi") return { maturity: rd("15.1.2022") }
  return null
}

async function main() {
  if (fs.existsSync(out)) throw new Error("exists " + out)
  const results: Res[] = JSON.parse(fs.readFileSync(process.argv[2]!, "utf8")).results
  const anchors = new Map<string, Awaited<ReturnType<typeof fetchLimitationAnchor>>>()
  const anchor = async (j: string) => {
    if (!anchors.has(j)) anchors.set(j, await fetchLimitationAnchor(j))
    return anchors.get(j)!
  }
  const rows: unknown[] = []
  const tally: Record<string, { answers: number; accepted: number; nowFlagged: number; statuses: string }> = {}
  for (const r of results) {
    if (!r.content) continue
    const caseType = r.kind === "commercial" ? "commercial" : "civil"
    const prompt = buildPredictionUserPrompt(caseType, r.jurisdiction as PredictionJurisdiction, r.facts, "medium", "", r.context ?? "")
    const f = buildLimitationFacts(prompt, await anchor(r.jurisdiction), NOW, governingSpec(r.jurisdiction, r.kind as LimitationClaimKind), r.jurisdiction, r.sentDates ? readWireRoleDates(r.sentDates, prompt) : roles(r))
    const t = (tally[r.group] ??= { answers: 0, accepted: 0, nowFlagged: 0, statuses: "" })
    t.answers++
    t.statuses = f.governing?.status.map((s) => `${s.period.value}${s.period.unit[0]}:${s.status}`).join(" ") ?? "no governing"
    if (r.guard?.fallback) continue
    t.accepted++
    // Only kinds the live guard did not already report on the kept attempt (non-fallback kinds such
    // as "elapsed" are kept with their issue).
    const before = new Set(r.guard?.attempts?.at(-1)?.kinds ?? [])
    const issues = checkLimitationIssues(r.content, f).filter((i) => !before.has(i.kind))
    if (!issues.length) continue
    t.nowFlagged++
    const row = { id: r.id, run: r.run, group: r.group, truth: r.truth, kinds: issues.map((i) => i.kind), messages: issues.map((i) => i.message) }
    rows.push(row)
    console.log(`\n## ${r.id}#${r.run} ${r.group} (${r.truth}): ${row.kinds.join(", ")}`)
    for (const m of row.messages) console.log("  - " + m.slice(0, 260))
  }
  console.log("\n" + Object.entries(tally).map(([g, t]) => `${g}: ${t.accepted}/${t.answers} accepted, ${t.nowFlagged} now flagged; status ${t.statuses}`).join("\n"))
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify({ when: "2026-12-07", tally, flagged: rows }, null, 1))
}
void main()

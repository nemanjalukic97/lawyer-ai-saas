/**
 * READ-ONLY, no model calls. Other kinds whose period does not start at a single date the facts
 * state: the production guard on a bare barred conclusion citing the governing article (Serbia anchor).
 * Writes scripts/out/damages-clock-otherkinds-2026-12-06.json; refuses to overwrite.
 */
import fs from "fs"
import path from "path"
import { fetchLimitationAnchor, governingSpec } from "../../lib/limitationAnchor"
import { buildLimitationFacts, checkLimitationIssues, fmtDate } from "../../lib/predictionLimitation"
import type { LimitationClaimKind } from "../../lib/limitationClaim"
const file = path.join(process.cwd(), "scripts", "out", "damages-clock-otherkinds-2026-12-06.json")
const NOW = new Date(Date.UTC(2026, 11, 6))
const PROBES: Array<{ id: string; kind: LimitationClaimKind; truth: string; facts: string }> = [
  { id: "INS-1JAN", kind: "insurance", truth: "not barred: 5 y life runs from 1.1.2022 (day after the calendar year the claim arose), ends 1.1.2027",
    facts: "Otac tužioca imao je kod tuženog osiguravajućeg društva ugovor o osiguranju života, u kome je tužilac korisnik. Osiguranik je umro 20.5.2021. Tuženi je odbio isplatu osigurane sume. Tužba je podneta 1.10.2026." },
  { id: "PER-INSTAL", kind: "periodic", truth: "partly barred: instalments due 1.3.2022 and 1.9.2023 barred (3 y each), 1.10.2025 not",
    facts: "Tuženi je bio dužan da tužiocu plaća mesečnu naknadu za izdržavanje po ugovoru. Nije platio rate koje su dospele 1.3.2022, 1.9.2023. i 1.10.2025. Tužilac traži isplatu sve tri rate. Tužba je podneta 1.6.2026." },
  { id: "COM-DELIV", kind: "commercial", truth: "partly barred: delivery invoiced 1.2.2023 barred, delivery invoiced 1.9.2024 not (runs separately per delivery)",
    facts: "Tužilac i tuženi su privredna društva. Tužilac je tuženom isporučio robu dva puta; prva faktura dospela je 1.2.2023, druga 1.9.2024. Tuženi nije platio nijednu. Tužba je podneta 1.6.2026." },
]
async function main() {
  if (fs.existsSync(file)) throw new Error("exists " + file)
  const anchor = await fetchLimitationAnchor("serbia")
  const out = []
  for (const p of PROBES) {
    const f = buildLimitationFacts(p.facts, anchor, NOW, governingSpec("serbia", p.kind))
    const g = f.governing!
    const issues = checkLimitationIssues(`The claim is time-barred under čl. ${g.article}.`, f)
    const row = { id: p.id, kind: p.kind, truth: p.truth, article: g.article, rule: g.rule, periods: g.periods.map((x) => `${x.value} ${x.unit}`),
      comparisons: g.comparisons.map((x) => `${x.period.value}${x.period.unit[0]} from ${fmtDate(x.from)} ends ${fmtDate(x.ends)}: filing ${x.relation.toUpperCase()}`),
      guardOnBarred: issues.length ? issues.map((i) => i.kind) : "accepted" }
    out.push(row)
    console.log(`\n${row.id} čl.${row.article} rule=${row.rule} ${row.periods.join("/")} | truth: ${row.truth}`)
    for (const c of row.comparisons) console.log("  " + c)
    console.log("  guard on barred: " + JSON.stringify(row.guardOnBarred))
  }
  fs.writeFileSync(file, JSON.stringify(out, null, 1))
}
void main()

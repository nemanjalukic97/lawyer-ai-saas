/** READ-ONLY probe: which sentences of one stored answer the checker reads as barred. Usage: tsx ... <id>#<run> */
import fs from "fs"
import path from "path"
import { fetchLimitationAnchor, governingSpec } from "../../lib/limitationAnchor"
import { buildLimitationFacts, checkLimitationIssues } from "../../lib/predictionLimitation"
import { readWireRoleDates } from "../../lib/limitationDates"
import type { LimitationClaimKind } from "../../lib/limitationClaim"
const [id, run] = process.argv[2]!.split("#")
const r = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "out", "startdates-run-2026-12-07.json"), "utf8")).results.find((x: any) => x.id === id && String(x.run) === run)
void (async () => {
  const f = buildLimitationFacts(r.facts, await fetchLimitationAnchor(r.jurisdiction), new Date(), governingSpec(r.jurisdiction, r.kind as LimitationClaimKind), r.jurisdiction, readWireRoleDates(r.sentDates, r.facts))
  const vis = r.content.split("---META---")[0]
  console.log("whole:", checkLimitationIssues(vis, f).map((i) => i.kind))
  for (const s of ["sud će najvjerovatnije odbiti tužbeni zahtjev kao zastario.", "Stoga, tužbeni zahtjev je najvjerovatnije zastario prema petogodišnjem roku.", "petogodišnji rok od nastanka štete jeste istekao 15.11.2027.", "tužbeni zahtjev je zastario (čl. 376).", "Potraživanje je zastarjelo (čl. 376)."])
    console.log(JSON.stringify(s), checkLimitationIssues("1) X\n" + s, f).map((i) => i.kind))
})()

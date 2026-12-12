/**
 * SEVEN model calls: the report step on each stored final draft of the 2026-12-09 run, decided with
 * the corrected program (stated/blank from the quote). Prints per item the outcome and the quote.
 * Output: scripts/out/contract-checklist-recheck-2026-12-09.json (refuses to overwrite).
 */
import fs from "fs"
import path from "path"
import dotenv from "dotenv"
const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
const IN = path.join("scripts", "out", "contract-checklist-run-2026-12-09.json")
const OUT = path.join("scripts", "out", "contract-checklist-recheck-2026-12-09.json")
async function main() {
  if (fs.existsSync(OUT)) throw new Error("refusing to overwrite " + OUT)
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { callAI } = require("../../lib/openai")
  const ck = require("../../lib/employmentChecklist")
  const run = JSON.parse(fs.readFileSync(IN, "utf8"))
  const out: Record<string, unknown> = {}
  for (const j of Object.keys(run)) {
    const doc = run[j].document
    const c = ck.EMPLOYMENT_CHECKLISTS[j]
    const t0 = Date.now()
    const reply = await callAI({ systemPrompt: ck.CHECKLIST_REPORT_SYSTEM_PROMPT, userPrompt: ck.buildChecklistReportUserPrompt(c, ck.draftText(doc)), maxTokens: 4000, jsonMode: true })
    const ms = Date.now() - t0
    const report = JSON.parse(reply.content)
    const d = ck.decideChecklist(report, c, doc)
    const quotes = new Map((report.items ?? []).map((e: { id: string }) => [e.id, e]))
    console.log(`\n=== ${j} (${ms} ms) term=${d.term} missing=${JSON.stringify(d.missing)}`)
    for (const i of d.items) {
      const e = quotes.get(i.id) as { status?: string; quote?: string; reference?: unknown } | undefined
      console.log(`  ${i.id.padEnd(9)} ${i.outcome.padEnd(14)} model=${(e?.status ?? "-").padEnd(12)} ${JSON.stringify(e?.reference ?? null)} ${JSON.stringify((e?.quote ?? "").slice(0, 110))}`)
    }
    out[j] = { ms, report, decision: d, before: run[j].checklist?.missing ?? null }
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
}
main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1) })

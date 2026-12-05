/**
 * Lever experiment (not production): would giving the classifier the form's case type change accuracy?
 * Same model call as /api/ai/claim-kind, with the "Do not use the case type" sentence removed and the
 * case type stated. One pass over the 27 items. Writes scripts/out/prediction-claimkind-lever-2026-12-05.json.
 */
import fs from "fs"
import path from "path"
import dotenv from "dotenv"
dotenv.config({ path: path.join(process.cwd(), ".env.local"), quiet: true })

async function main() {
  const { callAI } = await import("../../lib/openai")
  const { CLAIM_KIND_SYSTEM_PROMPT, buildClaimKindUserPrompt, parseClaimKind } = await import("../../lib/claimKindDerivation")
  const sys = CLAIM_KIND_SYSTEM_PROMPT.replace("Do not use the case type, the court or the amount; decide from what the facts state.", "The user's chosen case type is given; you may take it into account. Do not use the court or the amount.")
  if (sys === CLAIM_KIND_SYSTEM_PROMPT) throw new Error("prompt sentence not found")
  const items = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public", "_audit", "claimkind.json"), "utf8"))
  const out: any[] = []
  for (const it of items) {
    const label = it.body.category === "commercial" ? "commercial (privredni spor)" : "civil (građanski spor)"
    const user = `CASE TYPE: ${label}\n\n${buildClaimKindUserPrompt(it.facts, it.context)}`
    const t0 = Date.now()
    const r = await callAI({ systemPrompt: sys, userPrompt: user, maxTokens: 120, jsonMode: true, temperature: 0 })
    out.push({ id: it.id, truth: it.truth, caseType: it.body.category, ms: Date.now() - t0, raw: r.content, ...parseClaimKind(r.content, it.facts, it.context) })
  }
  const file = path.join(process.cwd(), "scripts", "out", "prediction-claimkind-lever-2026-12-05.json")
  if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
  fs.writeFileSync(file, JSON.stringify(out, null, 1))
  for (const o of out) console.log(o.id.padEnd(15), o.caseType.padEnd(10), "truth", o.truth.padEnd(10), "->", o.kind ?? `withheld:${o.withheld}`)
}
main().catch((e) => { console.error(e); process.exit(1) })

/** One raw classifier call (2026-12-07 diagnosis): prints the model's own dates for a stored case. Usage: tsx _tmp-startdates-raw.ts <id> */
import fs from "fs"
import path from "path"
import { callAI } from "../../lib/openai"
import { CLAIM_KIND_SYSTEM_PROMPT, buildClaimKindUserPrompt } from "../../lib/claimKindDerivation"
const id = process.argv[2]!
const run = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "out", "defence-run-2026-12-07.json"), "utf8")).results as Array<{ id: string; group: string; facts: string; context: string }>
const c = run.find((r) => r.id === id && r.group.startsWith("shape-"))!
void (async () => {
  const { content } = await callAI({ systemPrompt: CLAIM_KIND_SYSTEM_PROMPT, userPrompt: buildClaimKindUserPrompt(c.facts, c.context), maxTokens: 450, jsonMode: true, temperature: 0 })
  console.log(JSON.stringify(JSON.parse(content).dates, null, 1))
})()

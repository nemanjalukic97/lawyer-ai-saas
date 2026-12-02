/** READ-ONLY. Acceptance (b): the prompt header for backfilled rows reads ARTICLE: N, not EXCERPT. */
import path from "path"; import fs from "fs"; import dotenv from "dotenv"; import pg from "pg"
dotenv.config({ path: path.join(process.env.ENV_DIR!, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(process.env.ENV_DIR!, ".env.local"), quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"
/* eslint-disable @typescript-eslint/no-require-imports */
const rag = require("../../lib/legalRag")
const { retrievePredictionLegalContext } = require("../../lib/predictionRag")
const FACTS = "Predict the outcome for this civil case in Serbia:\n\nKey Facts: Tužilac je 2021. pozajmio tuženom 5.000 evra uz pisanu priznanicu, rok vraćanja 1.6.2022. Tuženi nije vratio novac. Tužba podneta u oktobru 2026."
async function main() {
  const res = await retrievePredictionLegalContext(FACTS, "serbia", { category: "civil", categoryMode: "hint", k: 8 })
  const block: string = rag.formatLegalChunksBody(res.chunks)
  const headers = block.split("\n").filter((l) => l.startsWith("RANK "))
  console.log("smoke-facts prompt, serbia:", headers.length, "statute blocks")
  for (const h of headers) console.log("  " + h.slice(0, 110))
  const zoo = headers.filter((h) => h.includes("облигационим"))
  console.log("ZOO blocks:", zoo.length, "with ARTICLE:", zoo.filter((h) => h.includes("ARTICLE:")).length, "with EXCERPT:", zoo.filter((h) => h.includes("EXCERPT")).length)

  const dump = fs.readFileSync("scripts/out/excerpt-backfill-affected-2026-12-02.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l))
  const pick = ["serbia", "croatia", "bih_fbih", "bih_rs"].map((j) => dump.find((r) => r.jurisdiction === j && r.law_name_local.match(/obligac|obvezn|stvarn|Закон о облигационим/i)) ?? dump.find((r) => r.jurisdiction === j))
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const rows = (await c.query("select id, jurisdiction, law_name, law_name_local, law_category, article_num, paragraph_num, is_excerpt, text, text_local from legal_articles where id = any($1)", [pick.map((p) => p.id)])).rows
  await c.end()
  console.log("\none live row per jurisdiction from the dump:")
  for (const r of rows) {
    const raw: string = rag.joinLegalChunksRaw([{ ...r, similarity: 1 }])
    console.log(`  ${r.jurisdiction.padEnd(9)} is_excerpt=${r.is_excerpt}  ${raw.split("\n")[0]}`)
  }
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })

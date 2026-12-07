/**
 * READ-ONLY. Acceptance (b): the prompt header for the 202 backfilled lettered rows reads
 * "ARTICLE: <number with letter>", not EXCERPT; the 6 out-of-scope rows still read EXCERPT.
 * Builds the header with joinLegalChunksRaw, the function the prompt uses.
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"
const OUT_OF_SCOPE = [
  "ec2a40f8-2e92-4145-86c3-1def42228248",
  "53bc0952-0dc5-4049-815b-60d9a1890418",
  "7946c412-2793-439f-a29d-f57dfdd385f3",
  "666e57e9-a72b-40ae-95ed-6998ae5d29a7",
  "83163f32-b7a3-40e6-a7a6-ef08980c4445",
  "bb0bf575-1c71-4f5f-bc4d-fbf7f6aab354",
]

async function main() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const rag = require("../../lib/legalRag")
  const ids = fs
    .readFileSync("scripts/out/excerpt-backfill-lettered-affected-2026-12-07.jsonl", "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l).id as string)
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  const q = "select id, jurisdiction, law_name, law_name_local, law_category, article_num, paragraph_num, is_excerpt, text, text_local from legal_articles where id = any($1::uuid[])"
  const lettered = (await c.query(q, [ids])).rows
  const out = (await c.query(q, [OUT_OF_SCOPE])).rows
  await c.end()
  const header = (r: any) => (rag.joinLegalChunksRaw([{ ...r, similarity: 1 }]) as string).split("\n")[0]!
  const good = lettered.filter((r) => header(r).includes(`ARTICLE: ${r.article_num}`) && /[a-z]$/.test(r.article_num) && !header(r).includes("EXCERPT"))
  console.log(`lettered rows: ${lettered.length}, header ARTICLE with letter: ${good.length}, EXCERPT: ${lettered.filter((r) => header(r).includes("EXCERPT")).length}`)
  for (const r of lettered.filter((x) => /^(133c|331b|186a|358b|300b)$/.test(x.article_num))) console.log("  ", header(r))
  console.log(`out-of-scope rows: ${out.length}, still EXCERPT: ${out.filter((r) => header(r).includes("EXCERPT")).length}`)
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })

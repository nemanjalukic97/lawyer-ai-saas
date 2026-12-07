/**
 * READ-ONLY. Before the lettered-article backfill: dump every row the UPDATE will touch.
 *
 * The WHERE clause is read from scripts/corpus/excerpt-backfill-lettered-2026-12-07.sql,
 * so the dump and the write cannot use different predicates.
 * Asserts: 202 rows; every id is in scripts/out/excerpt-backfill-excluded-2026-12-02.jsonl;
 * none of the 6 out-of-scope ids (Cyrillic/Latin KZ 304а, 5 rows with no heading).
 *
 * Writes (refuses to overwrite):
 *   scripts/out/excerpt-backfill-lettered-affected-2026-12-07.jsonl   one row per id: the undo file
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })
const OUT = path.join(process.cwd(), "scripts", "out")
const SQL_FILE = path.join(process.cwd(), "scripts", "corpus", "excerpt-backfill-lettered-2026-12-07.sql")
const EXCL = path.join(OUT, "excerpt-backfill-excluded-2026-12-02.jsonl")
const DUMP = path.join(OUT, "excerpt-backfill-lettered-affected-2026-12-07.jsonl")
const OUT_OF_SCOPE = [
  "ec2a40f8-2e92-4145-86c3-1def42228248", // serbia KZ 304а, Cyrillic а vs Latin heading 304a
  "53bc0952-0dc5-4049-815b-60d9a1890418", // croatia ZASP 296, no heading
  "7946c412-2793-439f-a29d-f57dfdd385f3", // croatia ZASP 296, no heading
  "666e57e9-a72b-40ae-95ed-6998ae5d29a7", // bih_rs Закон о раду 267, no heading
  "83163f32-b7a3-40e6-a7a6-ef08980c4445", // bih_rs Закон о раду 177, no heading
  "bb0bf575-1c71-4f5f-bc4d-fbf7f6aab354", // slovenia KZ 16, no heading
]
const EXPECTED = 202

async function main() {
  if (fs.existsSync(DUMP)) throw new Error("refusing to overwrite " + DUMP)
  const sql = fs.readFileSync(SQL_FILE, "utf8")
  const where = sql.slice(sql.indexOf(" WHERE ") + " WHERE ".length, sql.lastIndexOf(";"))
  const excluded = new Set(fs.readFileSync(EXCL, "utf8").trim().split("\n").map((l) => JSON.parse(l).id as string))

  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  await c.query("SET statement_timeout = '600s'")
  const rows = (
    await c.query(`select id, jurisdiction, law_name_local, article_num, paragraph_num, is_excerpt from public.legal_articles where ${where} order by law_name_local, article_num`)
  ).rows
  await c.end()

  const notExcluded = rows.filter((r) => !excluded.has(r.id))
  const outOfScope = rows.filter((r) => OUT_OF_SCOPE.includes(r.id))
  const by = rows.reduce((m: Record<string, number>, r) => ((m[r.law_name_local] = (m[r.law_name_local] ?? 0) + 1), m), {})
  console.log("rows:", rows.length, by)
  console.log("not in the 12-02 excluded file:", notExcluded.length, "out-of-scope ids hit:", outOfScope.length)
  if (rows.length !== EXPECTED || notExcluded.length || outOfScope.length) throw new Error("assertion failed; nothing written")
  fs.writeFileSync(DUMP, rows.map((r) => JSON.stringify(r)).join("\n") + "\n")
  console.log("wrote", path.relative(process.cwd(), DUMP))
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

/**
 * WRITES. Runs scripts/corpus/excerpt-backfill-lettered-2026-12-07.sql exactly as stored, in one
 * transaction, and commits only if it changed exactly the rows in the pre-write dump.
 *
 *   1. read the SQL file bytes; that string is what is executed, nothing is added to it
 *   2. BEGIN; SET LOCAL statement_timeout = '600s'
 *   3. count is_excerpt = false rows                              (before)
 *   4. execute the file text                                      rowCount must be 202
 *   5. count dump ids now false                                   must be 202
 *      count is_excerpt = false rows                              must be before + 202
 *      the 6 out-of-scope ids                                     must all still be true
 *   6. COMMIT if all hold, else ROLLBACK and exit 1
 * Writes scripts/out/excerpt-backfill-lettered-applied-2026-12-07.json (refuses to overwrite).
 * Pass --dry-run to do 1–5 and ROLLBACK regardless.
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"

/** Same list as _tmp-lettered-backfill-dump.ts (importing it would run that script). */
const OUT_OF_SCOPE = [
  "ec2a40f8-2e92-4145-86c3-1def42228248",
  "53bc0952-0dc5-4049-815b-60d9a1890418",
  "7946c412-2793-439f-a29d-f57dfdd385f3",
  "666e57e9-a72b-40ae-95ed-6998ae5d29a7",
  "83163f32-b7a3-40e6-a7a6-ef08980c4445",
  "bb0bf575-1c71-4f5f-bc4d-fbf7f6aab354",
]

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })
const SQL_FILE = path.join(process.cwd(), "scripts", "corpus", "excerpt-backfill-lettered-2026-12-07.sql")
const DUMP = path.join(process.cwd(), "scripts", "out", "excerpt-backfill-lettered-affected-2026-12-07.jsonl")
const LOG = path.join(process.cwd(), "scripts", "out", "excerpt-backfill-lettered-applied-2026-12-07.json")
const EXPECTED = 202
const dryRun = process.argv.includes("--dry-run")

async function main() {
  if (!dryRun && fs.existsSync(LOG)) throw new Error("already applied: " + LOG)
  const sql = fs.readFileSync(SQL_FILE, "utf8")
  const ids = fs.readFileSync(DUMP, "utf8").trim().split("\n").map((l) => JSON.parse(l).id as string)
  if (ids.length !== EXPECTED) throw new Error(`dump has ${ids.length} ids, expected ${EXPECTED}`)

  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  const started = Date.now()
  await c.query("BEGIN")
  try {
    await c.query("SET LOCAL statement_timeout = '600s'")
    const before = Number((await c.query("select count(*) n from public.legal_articles where not is_excerpt")).rows[0].n)
    const t0 = Date.now()
    const res = await c.query(sql)
    const updateMs = Date.now() - t0
    const dumpFalse = Number((await c.query("select count(*) n from public.legal_articles where id = any($1::uuid[]) and not is_excerpt", [ids])).rows[0].n)
    const after = Number((await c.query("select count(*) n from public.legal_articles where not is_excerpt")).rows[0].n)
    const outOfScopeTrue = Number((await c.query("select count(*) n from public.legal_articles where id = any($1::uuid[]) and is_excerpt", [OUT_OF_SCOPE])).rows[0].n)
    const checks = {
      rowCount: res.rowCount,
      dumpIdsNowFalse: dumpFalse,
      falseBefore: before,
      falseAfter: after,
      outOfScopeStillTrue: outOfScopeTrue,
      ok: res.rowCount === EXPECTED && dumpFalse === EXPECTED && after === before + EXPECTED && outOfScopeTrue === OUT_OF_SCOPE.length,
    }
    console.log(JSON.stringify({ dryRun, updateMs, ...checks }))
    if (!checks.ok || dryRun) {
      await c.query("ROLLBACK")
      console.log(dryRun ? "dry run: rolled back" : "checks failed: rolled back")
      if (!checks.ok) process.exitCode = 1
      return
    }
    await c.query("COMMIT")
    fs.writeFileSync(LOG, JSON.stringify({ appliedAt: new Date().toISOString(), sqlFile: "scripts/corpus/excerpt-backfill-lettered-2026-12-07.sql", updateMs, totalMs: Date.now() - started, ...checks }, null, 1))
    console.log("committed")
  } catch (e) {
    await c.query("ROLLBACK")
    throw e
  } finally {
    await c.end()
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

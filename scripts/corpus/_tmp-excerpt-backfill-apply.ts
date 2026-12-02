/**
 * WRITES. Runs scripts/corpus/excerpt-backfill-2026-12-02.sql exactly as stored, in one
 * transaction, and commits only if it changed exactly the rows in the pre-write dump.
 *
 *   1. read the SQL file bytes; that string is what is executed, nothing is added to it
 *   2. BEGIN; SET LOCAL statement_timeout = '600s'
 *   3. count is_excerpt = false rows                              (before)
 *   4. execute the file text                                      rowCount must be 15,100
 *   5. count dump ids now false                                   must be 15,100
 *      count is_excerpt = false rows                              must be before + 15,100
 *   6. COMMIT if all hold, else ROLLBACK and exit 1
 * Writes scripts/out/excerpt-backfill-applied-2026-12-02.json (refuses to overwrite).
 * Pass --dry-run to do 1–5 and ROLLBACK regardless.
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
const SQL_FILE = path.join(process.cwd(), "scripts", "corpus", "excerpt-backfill-2026-12-02.sql")
const DUMP = path.join(process.cwd(), "scripts", "out", "excerpt-backfill-affected-2026-12-02.jsonl")
const LOG = path.join(process.cwd(), "scripts", "out", "excerpt-backfill-applied-2026-12-02.json")
const EXPECTED = 15100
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
    const checks = {
      rowCount: res.rowCount,
      dumpIdsNowFalse: dumpFalse,
      falseBefore: before,
      falseAfter: after,
      ok: res.rowCount === EXPECTED && dumpFalse === EXPECTED && after === before + EXPECTED,
    }
    console.log(JSON.stringify({ dryRun, updateMs, ...checks }))
    if (!checks.ok || dryRun) {
      await c.query("ROLLBACK")
      console.log(dryRun ? "dry run: rolled back" : "checks failed: rolled back")
      if (!checks.ok) process.exitCode = 1
      return
    }
    await c.query("COMMIT")
    fs.writeFileSync(LOG, JSON.stringify({ appliedAt: new Date().toISOString(), sqlFile: "scripts/corpus/excerpt-backfill-2026-12-02.sql", updateMs, totalMs: Date.now() - started, ...checks }, null, 1))
    console.log("committed")
  } catch (e) {
    await c.query("ROLLBACK")
    throw e
  } finally {
    await c.end()
  }
}
main().catch((e) => { console.error(e.message); process.exit(1) })

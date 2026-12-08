/**
 * WRITES (DDL). Runs scripts/corpus/contract-anchor-rpc-2026-12-08.sql exactly as stored, in one
 * transaction, and commits only if:
 *   - the function did not exist before,
 *   - pg_proc has exactly one public.match_legal_articles_in_ranges after,
 *   - a call on FBiH ZR 20–34 (threshold 0, 40 rows) returns only rows of that act with leading
 *     integer 20–34, and includes 20a.
 * Writes scripts/out/contract-anchor-rpc-applied-2026-12-08.json (refuses to overwrite).
 * --dry-run does all of it and rolls back.
 * Undo: DROP FUNCTION public.match_legal_articles_in_ranges(vector, text, jsonb, text, integer, double precision, boolean);
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })
const SQL_FILE = path.join(process.cwd(), "scripts", "corpus", "contract-anchor-rpc-2026-12-08.sql")
const LOG = path.join(process.cwd(), "scripts", "out", "contract-anchor-rpc-applied-2026-12-08.json")
const FB_ZR = 'ZAKON O RADU("Sl. novine FBiH", br. 26/2016, 89/2018, 23/2020 - odluka US, 49/2021 - dr. zakon, 103/2021 - dr. zakon, 44/2022 i 39/2024)'
const dryRun = process.argv.includes("--dry-run")
const countFn = "select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'match_legal_articles_in_ranges'"

async function main() {
  if (!dryRun && fs.existsSync(LOG)) throw new Error("already applied: " + LOG)
  const sql = fs.readFileSync(SQL_FILE, "utf8")
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("BEGIN")
  try {
    const before = (await c.query(countFn)).rows[0].n
    await c.query(sql)
    const after = (await c.query(countFn)).rows[0].n
    const q = (await c.query("select embedding::text e from legal_articles where jurisdiction = 'bih_fbih' and law_name_local = $1 and article_num = '24'", [FB_ZR])).rows[0].e
    const t0 = Date.now()
    const rows = (
      await c.query(
        "select law_name_local, article_num, similarity from public.match_legal_articles_in_ranges($1::vector, 'bih_fbih', $2::jsonb, NULL, 40, 0, false)",
        [q, JSON.stringify([{ law: FB_ZR, from_num: 20, to_num: 34 }])],
      )
    ).rows
    const callMs = Date.now() - t0
    const allInRange = rows.every((r: any) => r.law_name_local === FB_ZR && Number(r.article_num.match(/^\d+/)[0]) >= 20 && Number(r.article_num.match(/^\d+/)[0]) <= 34)
    const has20a = rows.some((r: any) => r.article_num === "20a")
    const checks = { existedBefore: before, existsAfter: after, rows: rows.length, allInRange, has20a, top: rows[0]?.article_num, callMs }
    const ok = before === 0 && after === 1 && rows.length > 0 && allInRange && has20a && rows[0]?.article_num === "24"
    console.log(JSON.stringify({ dryRun, ok, ...checks }))
    if (!ok || dryRun) {
      await c.query("ROLLBACK")
      console.log(dryRun ? "dry run: rolled back" : "checks failed: rolled back")
      if (!ok) process.exitCode = 1
      return
    }
    await c.query("COMMIT")
    fs.writeFileSync(LOG, JSON.stringify({ appliedAt: new Date().toISOString(), sqlFile: "scripts/corpus/contract-anchor-rpc-2026-12-08.sql", ok, ...checks }, null, 1))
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

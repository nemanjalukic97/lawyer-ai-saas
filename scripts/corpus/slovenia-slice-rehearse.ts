/**
 * Rehearse the Slovenia writer on the slice.
 * Kills the writer after the first committed law, then starts it again.
 * The writer itself tries the lock once. This driver records a refusal and
 * starts the process again later so the wait can be measured. It does not
 * unlock the session and it does not change the writer.
 *
 * Credential: DATABASE_URL. Never printed.
 *
 *   --insert, --vectors, --progress, --ids, --report <file>
 * replace the slice paths; --progress and --ids are passed on to the writer.
 */
import { spawn } from "child_process"
import { readFileSync, existsSync, writeFileSync } from "fs"
import path from "path"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.resolve(__dirname, "../outreach/.env"), quiet: true })
dotenv.config({ path: path.resolve(__dirname, "../../.env.local"), quiet: true })

const REPO = path.resolve(__dirname, "../..")

function flag(name: string): string | null {
  const index = process.argv.indexOf(name)
  if (index < 0) return null
  const value = process.argv[index + 1]
  if (!value) throw new Error(`missing value for ${name}`)
  return value
}

const INSERT = path.resolve(flag("--insert") ?? path.join(REPO, "scripts/out/slovenia-slice-insert.jsonl"))
const VECTORS = path.resolve(flag("--vectors") ?? path.join(REPO, "scripts/out/slovenia-slice-embeddings.jsonl"))
const PROGRESS = path.resolve(flag("--progress") ?? path.join(REPO, "scripts/out/slovenia-insert-progress.txt"))
const IDS = path.resolve(flag("--ids") ?? path.join(REPO, "scripts/out/slovenia-slice-inserted-ids.txt"))
const REPORT = path.resolve(flag("--report") ?? path.join(REPO, "scripts/out/slovenia-slice-rehearsal.json"))
const WRITER = path.join(REPO, "scripts/corpus/slovenia-write.ts")
// The project's own tsx, run by this node. Not "npx tsx": with node_modules/.bin missing,
// npx can fetch tsx from the registry instead of using the installed one.
const TSX_CLI = path.join(REPO, "node_modules/tsx/dist/cli.mjs")
const WRITER_ARGS = [TSX_CLI, WRITER, "--insert", INSERT, "--vectors", VECTORS, "--progress", PROGRESS, "--ids", IDS]

type Group = { law: string; chunks: string[] }

function groups(): Group[] {
  const byLaw = new Map<string, Set<string>>()
  const order: string[] = []
  for (const line of readFileSync(INSERT, "utf8").split(/\n/)) {
    if (!line) continue
    const row = JSON.parse(line) as { law_name_local: string; source_chunk_id: string }
    if (!byLaw.has(row.law_name_local)) {
      byLaw.set(row.law_name_local, new Set())
      order.push(row.law_name_local)
    }
    byLaw.get(row.law_name_local)!.add(row.source_chunk_id)
  }
  return order.map((law) => ({ law, chunks: [...byLaw.get(law)!] }))
}

function progressText(): string {
  return existsSync(PROGRESS) ? readFileSync(PROGRESS, "utf8") : ""
}

function progressLaws(): string[] {
  return progressText().split(/\n/).filter(Boolean).map((line) => (JSON.parse(line) as { law: string }).law)
}

function client(): pg.Client {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error("DATABASE_URL is missing")
  return new pg.Client({ connectionString, ssl: { rejectUnauthorized: false } })
}

async function sloveniaCount(db: pg.Client): Promise<number> {
  const result = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.legal_articles WHERE jurisdiction = 'slovenia'")
  return result.rows[0]!.n
}

async function present(db: pg.Client, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0
  const result = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.legal_articles WHERE id = ANY($1::uuid[])", [ids])
  return result.rows[0]!.n
}

async function snapshot(db: pg.Client, label: string, laws: Group[]): Promise<unknown> {
  const done = new Set(progressLaws())
  const completed: Array<{ law: string; chunks: number; still_present: number }> = []
  const unreached: Array<{ law: string; chunks: number; still_present: number }> = []
  for (const law of laws) {
    const found = await present(db, law.chunks)
    const slot = { law: law.law, chunks: law.chunks.length, still_present: found }
    if (done.has(law.law)) completed.push(slot)
    else unreached.push(slot)
  }
  return {
    label,
    slovenia_rows: await sloveniaCount(db),
    progress: progressText(),
    completed,
    unreached,
  }
}

function runWriter(): Promise<{ code: number; out: string; ms: number }> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const child = spawn(process.execPath, WRITER_ARGS, {
      cwd: REPO,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    })
    let out = ""
    child.stdout.on("data", (chunk: Buffer) => { out += chunk.toString("utf8") })
    child.stderr.on("data", (chunk: Buffer) => { out += chunk.toString("utf8") })
    child.on("error", reject)
    child.on("exit", (code) => resolve({ code: code ?? 1, out, ms: Date.now() - started }))
  })
}

function startWriter(): { child: ReturnType<typeof spawn>; output: () => string } {
  const child = spawn(process.execPath, WRITER_ARGS, {
    cwd: REPO,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
  })
  let out = ""
  child.stdout?.on("data", (chunk: Buffer) => { out += chunk.toString("utf8") })
  child.stderr?.on("data", (chunk: Buffer) => { out += chunk.toString("utf8") })
  return { child, output: () => out }
}

async function killTree(pid: number | undefined): Promise<void> {
  if (!pid) return
  await new Promise<void>((resolve) => {
    const killer = spawn("taskkill", ["/F", "/T", "/PID", String(pid)], { shell: true })
    killer.on("exit", () => resolve())
    killer.on("error", () => resolve())
  })
}

async function main(): Promise<void> {
  if (!existsSync(TSX_CLI)) throw new Error(`tsx is not installed at ${TSX_CLI}`)
  const laws = groups()
  if (laws.length < 2) throw new Error("the slice has fewer than two laws")
  const db = client()
  await db.connect()
  const report: Record<string, unknown> = { at_start: await snapshot(db, "start", laws) }
  process.stderr.write(`start_rows ${(report.at_start as { slovenia_rows: number }).slovenia_rows} laws ${laws.length}\n`)
  const first = startWriter()
  const started = Date.now()
  let killed = false
  const deadline = Date.now() + 20 * 60 * 1000
  while (Date.now() < deadline) {
    if (progressLaws().length >= 1 && first.child.exitCode === null) {
      await killTree(first.child.pid)
      killed = true
      break
    }
    if (first.child.exitCode !== null) break
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  await new Promise<void>((resolve) => {
    if (first.child.exitCode !== null) resolve()
    else first.child.on("exit", () => resolve())
  })
  report.kill = {
    killed,
    writer_out: first.output(),
    elapsed_ms: Date.now() - started,
    progress_laws: progressLaws().length,
  }
  report.after_kill = await snapshot(db, "after_kill", laws)
  process.stderr.write(`killed ${killed} progress ${progressLaws().length}\n`)
  await db.end()

  const resumedAt = Date.now()
  const attempts: Array<{ code: number; ms: number; refused: boolean }> = []
  let finished = ""
  let untilLockMs: number | null = null
  while (Date.now() - resumedAt < 40 * 60 * 1000) {
    const attemptStarted = Date.now()
    const attempt = await runWriter()
    const refused = attempt.out.includes("\"event\":\"lock_refused\"")
    attempts.push({ code: attempt.code, ms: attempt.ms, refused })
    process.stderr.write(`resume_attempt ${attempts.length} code ${attempt.code} refused ${refused} ms ${attempt.ms}\n`)
    if (!refused) {
      finished = attempt.out
      untilLockMs = attemptStarted - resumedAt
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  const db2 = client()
  await db2.connect()
  const ids = existsSync(IDS) ? readFileSync(IDS, "utf8").split(/\n/).filter(Boolean) : []
  const dupes = ids.length === 0
    ? -1
    : (await db2.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM (
         SELECT law_name_local, article_num, paragraph_num, text
           FROM public.legal_articles
          WHERE id = ANY($1::uuid[])
          GROUP BY law_name_local, article_num, paragraph_num, text
         HAVING count(*) > 1
       ) d`,
      [ids],
    )).rows[0]!.n
  report.after_resume = await snapshot(db2, "after_resume", laws)
  report.lock = {
    attempts,
    first_attempt_locked: attempts[0] ? !attempts[0].refused : false,
    refused: attempts.filter((item) => item.refused).length,
    until_lock_ms: untilLockMs,
  }
  report.resume_out = finished
  report.duplicate_groups = dupes
  report.inserted_ids = ids.length
  await db2.end()
  const reportPath = REPORT
  if (existsSync(reportPath)) throw new Error("refusing to overwrite the rehearsal report")
  writeFileSync(reportPath, JSON.stringify(report, null, 2))
  process.stdout.write(`${JSON.stringify({ wrote: reportPath, duplicate_groups: dupes, inserted_ids: ids.length, lock: report.lock })}\n`)
  // The report is written either way. The exit code says whether the writer finished:
  // a caller chaining parts must not start the next one after a failed writer.
  const failures: string[] = []
  if (!killed && first.child.exitCode !== 0) failures.push(`the first writer exited ${first.child.exitCode} before the kill`)
  const last = attempts[attempts.length - 1]
  if (!last || last.refused) failures.push("the resumed writer never got the lock")
  else if (last.code !== 0 || !finished.includes('"event":"finished"')) failures.push(`the resumed writer exited ${last.code} without finishing`)
  if (failures.length > 0) {
    process.stderr.write(`rehearsal failed: ${failures.join("; ")}\n`)
    process.exit(1)
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "failed"
  process.stderr.write(`${message.includes("://") ? "failed" : message}\n`)
  process.exit(1)
})

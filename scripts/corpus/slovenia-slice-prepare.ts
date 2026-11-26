/**
 * Cut a whole-law prefix out of the Slovenia dry run and build its insert file.
 * Does not embed and does not touch the database.
 * The prefix is the shortest run of whole laws that reaches 1,000 rows and
 * contains at least one "začne veljati".
 *
 *   --source <file>  read this article file instead of slovenia-clen-dryrun-2.jsonl
 *   --prefix <name>  write scripts/out/<name>-{articles,census,insert,plan,report,dropped}
 *                    instead of the slovenia-slice-* files (default "slovenia-slice")
 *   --whole          take every row of the source, not a 1,000-row prefix
 */
import { createReadStream, existsSync } from "fs"
import { readFile, writeFile } from "fs/promises"
import { createInterface } from "readline"
import path from "path"
import { buildInsert } from "./_tmp-a42-build.ts"
import { JURISDICTIONS } from "./jurisdictions.ts"

const REPO = "C:/Users/neco9/OneDrive/Desktop/CursorModel/my-app"

function flag(name: string): string | null {
  const index = process.argv.indexOf(name)
  if (index < 0) return null
  const value = process.argv[index + 1]
  if (!value) throw new Error(`missing value for ${name}`)
  return value
}

const SOURCE = path.resolve(flag("--source") ?? path.join(REPO, "scripts/out/slovenia-clen-dryrun-2.jsonl"))
const PREFIX = flag("--prefix") ?? "slovenia-slice"
if (!/^[a-z0-9-]+$/.test(PREFIX)) throw new Error(`bad --prefix ${PREFIX}`)
const WHOLE = process.argv.includes("--whole")
const outFile = (suffix: string) => path.join(REPO, "scripts/out", `${PREFIX}-${suffix}`)
const ARTICLES = outFile("articles.jsonl")
const PHRASE = "začne veljati"
const FLOOR = WHOLE ? Number.POSITIVE_INFINITY : 1000

type LawStat = { law: string; rows: number }

async function main(): Promise<void> {
  let rows = 0
  let laws = 0
  let current = ""
  let currentRows = 0
  const largest: LawStat = { law: "", rows: 0 }
  const chosen: string[] = []
  let chosenRowsAtFloor = 0
  let pending: string[] = []
  let pendingLaw = ""
  let pendingHit = false
  let sliceRows = 0
  let sliceHit = false
  let sliceClosed = false

  const take = (law: string, lines: string[], hit: boolean) => {
    if (sliceClosed || lines.length === 0) return
    const needRows = sliceRows < FLOOR
    const needHit = !sliceHit
    if (!WHOLE && !needRows && !needHit) {
      sliceClosed = true
      return
    }
    chosen.push(...lines)
    sliceRows += lines.length
    if (hit) sliceHit = true
    if (sliceRows >= FLOOR && chosenRowsAtFloor === 0) chosenRowsAtFloor = sliceRows
    if (!WHOLE && sliceRows >= FLOOR && sliceHit) sliceClosed = true
    void law
  }

  const rl = createInterface({ input: createReadStream(SOURCE, { encoding: "utf8" }), crlfDelay: Infinity })
  for await (const line of rl) {
    if (!line) continue
    const row = JSON.parse(line) as { law_name_local?: string; text_local?: string }
    const law = row.law_name_local ?? ""
    if (law !== current) {
      if (current) {
        laws += 1
        if (currentRows > largest.rows) {
          largest.law = current
          largest.rows = currentRows
        }
        take(pendingLaw, pending, pendingHit)
      }
      current = law
      currentRows = 0
      pending = []
      pendingLaw = law
      pendingHit = false
    }
    currentRows += 1
    rows += 1
    if (!sliceClosed) {
      pending.push(line)
      if ((row.text_local ?? "").includes(PHRASE)) pendingHit = true
    }
  }
  if (current) {
    laws += 1
    if (currentRows > largest.rows) {
      largest.law = current
      largest.rows = currentRows
    }
    take(pendingLaw, pending, pendingHit)
  }

  if (!sliceHit) throw new Error(`no ${PHRASE} in a prefix of ${sliceRows} rows`)
  if (existsSync(ARTICLES)) throw new Error(`refusing to overwrite ${ARTICLES}`)
  await writeFile(ARTICLES, chosen.join("\n") + "\n", "utf8")
  const sliceLaws = new Map<string, number>()
  for (const line of chosen) {
    const law = (JSON.parse(line) as { law_name_local: string }).law_name_local
    sliceLaws.set(law, (sliceLaws.get(law) ?? 0) + 1)
  }
  let sliceLargest: LawStat = { law: "", rows: 0 }
  for (const [law, count] of sliceLaws) {
    if (count > sliceLargest.rows) sliceLargest = { law, rows: count }
  }
  const census = {
    file_rows: rows,
    file_laws: laws,
    largest_file: largest,
    slice_rows: sliceRows,
    slice_laws: sliceLaws.size,
    whole: WHOLE,
    source: SOURCE,
    rows_at_floor: chosenRowsAtFloor,
    extended_rows: sliceRows - chosenRowsAtFloor,
    phrase: PHRASE,
    phrase_hit: sliceHit,
    largest_slice: sliceLargest,
  }
  await writeFile(outFile("census.json"), JSON.stringify(census, null, 2), "utf8")
  process.stdout.write(`${JSON.stringify(census)}\n`)
  await buildInsert({
    articles: ARTICLES,
    insert: outFile("insert.jsonl"),
    plan: outFile("plan.jsonl"),
    report: outFile("report.json"),
    dropped: outFile("dropped.jsonl"),
    phrases: JURISDICTIONS.slovenia.commencementPhrases,
    useSerbiaNamed: false,
    expectedLaws: null,
  })
  const report = JSON.parse(await readFile(outFile("report.json"), "utf8")) as { gates_ok?: boolean }
  if (!report.gates_ok) throw new Error("insert gates failed")
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "failed"
  process.stderr.write(`${message.includes("://") ? "failed" : message}\n`)
  process.exit(1)
})

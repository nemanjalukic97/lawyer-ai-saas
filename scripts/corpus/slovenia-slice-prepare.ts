/**
 * Cut a whole-law prefix out of the Slovenia dry run and build its insert file.
 * Does not embed and does not touch the database.
 * The prefix is the shortest run of whole laws that reaches 1,000 rows and
 * contains at least one "začne veljati".
 */
import { createReadStream } from "fs"
import { readFile, writeFile } from "fs/promises"
import { createInterface } from "readline"
import path from "path"
import { buildInsert } from "./_tmp-a42-build.ts"
import { JURISDICTIONS } from "./jurisdictions.ts"

const REPO = "C:/Users/neco9/OneDrive/Desktop/CursorModel/my-app"
const SOURCE = path.join(REPO, "scripts/out/slovenia-clen-dryrun-2.jsonl")
const ARTICLES = path.join(REPO, "scripts/out/slovenia-slice-articles.jsonl")
const PHRASE = "začne veljati"
const FLOOR = 1000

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
    if (!needRows && !needHit) {
      sliceClosed = true
      return
    }
    chosen.push(...lines)
    sliceRows += lines.length
    if (hit) sliceHit = true
    if (sliceRows >= FLOOR && chosenRowsAtFloor === 0) chosenRowsAtFloor = sliceRows
    if (sliceRows >= FLOOR && sliceHit) sliceClosed = true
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
    rows_at_floor: chosenRowsAtFloor,
    extended_rows: sliceRows - chosenRowsAtFloor,
    phrase: PHRASE,
    phrase_hit: sliceHit,
    largest_slice: sliceLargest,
  }
  await writeFile(path.join(REPO, "scripts/out/slovenia-slice-census.json"), JSON.stringify(census, null, 2), "utf8")
  process.stdout.write(`${JSON.stringify(census)}\n`)
  await buildInsert({
    articles: ARTICLES,
    insert: path.join(REPO, "scripts/out/slovenia-slice-insert.jsonl"),
    plan: path.join(REPO, "scripts/out/slovenia-slice-plan.jsonl"),
    report: path.join(REPO, "scripts/out/slovenia-slice-report.json"),
    dropped: path.join(REPO, "scripts/out/slovenia-slice-dropped.jsonl"),
    phrases: JURISDICTIONS.slovenia.commencementPhrases,
    useSerbiaNamed: false,
    expectedLaws: null,
  })
  const report = JSON.parse(await readFile(path.join(REPO, "scripts/out/slovenia-slice-report.json"), "utf8")) as { gates_ok?: boolean }
  if (!report.gates_ok) throw new Error("insert gates failed")
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "failed"
  process.stderr.write(`${message.includes("://") ? "failed" : message}\n`)
  process.exit(1)
})

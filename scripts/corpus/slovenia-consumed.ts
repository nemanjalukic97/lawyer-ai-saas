/**
 * Build the consumed-chunk list for the 3,719 kept laws and check the identity.
 * Read-only against Postgres. Writes scripts/out/slovenia-consumed-ids.jsonl,
 * a new file. Does not overwrite anything else and does not delete rows.
 *
 * Credential: DATABASE_URL. Never printed.
 */
import { createReadStream, createWriteStream, existsSync, readFileSync } from "fs"
import { createInterface } from "readline"
import path from "path"
import dotenv from "dotenv"
import pg from "pg"
import { SLOVENIA_LEFT_OUT } from "./jurisdictions.ts"

dotenv.config({ path: path.resolve(__dirname, "../outreach/.env"), quiet: true })
dotenv.config({ path: path.resolve(__dirname, "../../.env.local"), quiet: true })

const DRY = path.resolve(__dirname, "../out/slovenia-clen-dryrun-2.jsonl")
const OUT = path.resolve(__dirname, "../out/slovenia-consumed-ids.jsonl")
const LOG = "C:/Users/neco9/.cursor/projects/c-Users-neco9-OneDrive-Desktop-CursorModel-my-app/terminals/640724.txt"
const CUTOFF = "2026-11-23T15:00:00.000Z"
const REHEARSAL = new Set([
  "Družinski zakonik (DZ)",
  "Energetski zakon (EZ-2)",
  "Energetski zakon (uradno prečiščeno besedilo) (EZ-1-UPB2)",
])

function client(): pg.Client {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error("DATABASE_URL is missing")
  return new pg.Client({ connectionString, ssl: { rejectUnauthorized: false } })
}

async function main(): Promise<void> {
  if (existsSync(OUT)) throw new Error("refusing to overwrite the consumed-id file")
  const logLine = readFileSync(LOG, "utf8").split(/\n/).find((line) => line.includes("\"rejections\":"))
  if (!logLine) throw new Error("dry-run summary is not in the log")
  const summary = JSON.parse(logLine) as { rejections: Array<{ law: string; chunks: number }> }
  const rejected = new Map(summary.rejections.map((row) => [row.law, row.chunks]))
  const leftOut = new Set(SLOVENIA_LEFT_OUT.map((row) => row.law))

  const keptOrder: string[] = []
  const sourceByLaw = new Map<string, Set<string>>()
  const kazenski: string[] = []
  let fileRows = 0
  const rl = createInterface({ input: createReadStream(DRY, { encoding: "utf8" }), crlfDelay: Infinity })
  for await (const line of rl) {
    if (!line) continue
    const row = JSON.parse(line) as { law_name_local: string; source_chunk_id: string | null }
    fileRows += 1
    if (!sourceByLaw.has(row.law_name_local)) {
      sourceByLaw.set(row.law_name_local, new Set())
      keptOrder.push(row.law_name_local)
      if (/kazenski/i.test(row.law_name_local)) kazenski.push(row.law_name_local)
    }
    if (row.source_chunk_id) sourceByLaw.get(row.law_name_local)!.add(row.source_chunk_id)
  }

  const db = client()
  await db.connect()
  try {
    const rows = await db.query<{ id: string; law: string; fresh: boolean; act_type: string | null }>(
      `SELECT id::text AS id, law_name_local AS law, (created_at >= $1::timestamptz) AS fresh, act_type
         FROM public.legal_articles
        WHERE jurisdiction = 'slovenia'`,
      [CUTOFF],
    )
    const present = new Set<string>()
    const oldByLaw = new Map<string, string[]>()
    const actType = new Map<string, number>()
    let fresh = 0
    let freshNull = 0
    let oldNull = 0
    for (const row of rows.rows) {
      present.add(row.id)
      if (row.fresh) {
        fresh += 1
        if (row.act_type == null) freshNull += 1
        continue
      }
      const list = oldByLaw.get(row.law) ?? []
      list.push(row.id)
      oldByLaw.set(row.law, list)
      const key = row.act_type ?? "null"
      actType.set(key, (actType.get(key) ?? 0) + 1)
      if (row.act_type == null) oldNull += 1
    }

    const owner = new Map<string, string>()
    const repeated = new Set<string>()
    const lists: Array<{ law: string; ids: string[] }> = []
    let sourceMissingFromConsumed = 0
    for (const law of keptOrder) {
      const sources = sourceByLaw.get(law)!
      const old = oldByLaw.get(law) ?? []
      const ids = new Set<string>(old)
      if (REHEARSAL.has(law)) {
        for (const id of sources) if (!present.has(id)) ids.add(id)
      }
      for (const id of sources) if (!ids.has(id)) sourceMissingFromConsumed += 1
      for (const id of ids) {
        const prev = owner.get(id)
        if (prev != null && prev !== law) repeated.add(id)
        else owner.set(id, law)
      }
      lists.push({ law, ids: [...ids] })
    }
    const consumed = lists.reduce((sum, row) => sum + row.ids.length, 0)
    let leftRows = 0
    for (const law of leftOut) leftRows += oldByLaw.get(law)?.length ?? 0
    let rejectedRows = 0
    let rejectedLawsFound = 0
    const outside: Array<{ law: string; rows: number }> = []
    for (const [law, ids] of oldByLaw) {
      if (sourceByLaw.has(law) || leftOut.has(law)) continue
      if (rejected.has(law)) {
        rejectedRows += ids.length
        rejectedLawsFound += 1
      } else outside.push({ law, rows: ids.length })
    }
    const rehearsal = lists.filter((row) => REHEARSAL.has(row.law)).map((row) => ({
      law: row.law,
      consumed: row.ids.length,
      still_present: oldByLaw.get(row.law)?.length ?? 0,
    }))
    const freshAct = await db.query<{ act_type: string | null; n: number }>(
      `SELECT act_type, count(*)::int AS n FROM public.legal_articles
        WHERE jurisdiction = 'slovenia' AND created_at >= $1::timestamptz
        GROUP BY 1`,
      [CUTOFF],
    )
    const stub = await db.query<{
      id: string
      law: string
      source_url: string | null
      effective_date: string | null
      chars: number
      text_local: string | null
      article_num: string | null
    }>(
      `SELECT id::text AS id, law_name_local AS law, source_url, effective_date::text AS effective_date,
              length(text_local) AS chars, text_local, article_num
         FROM public.legal_articles
        WHERE jurisdiction = 'slovenia' AND law_name_local = 'Kazenski zakonik'`,
    )
    const stubRow = stub.rows[0]
    let stubInKz: unknown = null
    if (stubRow?.text_local) {
      const flat = stubRow.text_local.replace(/\s+/g, " ").trim()
      const mid = Math.max(0, Math.floor(flat.length / 2) - 30)
      const probe = flat.slice(mid, mid + 60)
      const hits = await db.query<{ law: string; rows: number }>(
        `SELECT law_name_local AS law, count(*)::int AS rows
           FROM public.legal_articles
          WHERE jurisdiction = 'slovenia'
            AND law_name_local = ANY($1::text[])
            AND id <> $2::uuid
            AND strpos(regexp_replace(text_local, '\\s+', ' ', 'g'), $3) > 0
          GROUP BY 1`,
        [kazenski, stubRow.id, probe],
      )
      stubInKz = { probe, kazenski_laws_in_file: kazenski, hits: hits.rows }
    }

    const identity = consumed + leftRows + rejectedRows + outside.reduce((sum, row) => sum + row.rows, 0)
    const report = {
      file_rows: fileRows,
      kept_laws: keptOrder.length,
      consumed_ids: consumed,
      ids_appearing_under_two_laws: repeated.size,
      difference_from_96123: consumed - 96123,
      source_ids_missing_from_consumed: sourceMissingFromConsumed,
      left_out_rows: leftRows,
      rejected_laws_in_log: rejected.size,
      rejected_laws_found: rejectedLawsFound,
      rejected_rows: rejectedRows,
      outside,
      rehearsal,
      fresh_rows: fresh,
      fresh_act_type: freshAct.rows,
      closes: consumed === 96123 && repeated.size === 0 && leftRows === 798 && rejectedRows === 46 && outside.length === 1 && identity === 96968,
      identity_sum: identity,
      act_type_among_rows_still_present: [...actType.entries()].map(([act_type, count]) => ({ act_type, count })).sort((a, b) => b.count - a.count),
      old_null_act_type: oldNull,
      fresh_null_act_type: freshNull,
      stub: stub.rows.map((row) => ({
        law_name_local: row.law,
        article_num: row.article_num,
        source_url: row.source_url,
        effective_date: row.effective_date,
        chars: row.chars,
        head: (row.text_local ?? "").replace(/\s+/g, " ").trim().slice(0, 240),
      })),
      stub_in_kz: stubInKz,
    }
    if (report.closes) {
      const out = createWriteStream(OUT, { encoding: "utf8" })
      for (const row of lists) {
        if (row.ids.length === 0) throw new Error(`${row.law}: consumed list is empty`)
        if (!out.write(`${JSON.stringify({ law: row.law, consumed_chunk_ids: row.ids })}\n`)) {
          await new Promise<void>((resolve) => out.once("drain", () => resolve()))
        }
      }
      await new Promise<void>((resolve, reject) => {
        out.end(() => resolve())
        out.on("error", reject)
      })
    }
    process.stdout.write(`${JSON.stringify(report)}\n`)
  } finally {
    await db.end()
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "failed"
  process.stderr.write(`${message.includes("://") ? "failed" : message}\n`)
  process.exit(1)
})

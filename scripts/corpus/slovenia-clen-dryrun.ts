/**
 * Slovenia dry run, headings "clen". Read-only against the database.
 * Writes scripts/out/slovenia-clen-dryrun-2.jsonl and nothing else.
 *
 *   --out <file>   write the article file here instead (still refuses to overwrite)
 *   --laws <file>  cut only the laws named in this file, one law_name_local per line
 */
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "fs"
import { availableParallelism, tmpdir } from "os"
import path from "path"
import { pathToFileURL } from "url"
import { Worker } from "worker_threads"
import pg from "pg"
import { embedTokenCount } from "./_tmp-serbia-phase3.ts"
import { runOptionsFor, type Chunk, type LawResult, type OutRow } from "./_tmp-a26-run.ts"
import { selectionQuery } from "./_tmp-a26-driver.ts"
import { JURISDICTIONS, SLOVENIA_LEFT_OUT } from "./jurisdictions.ts"

const REPO = "C:/Users/neco9/OneDrive/Desktop/CursorModel/my-app"

function flag(name: string): string | null {
  const index = process.argv.indexOf(name)
  if (index < 0) return null
  const value = process.argv[index + 1]
  if (!value) throw new Error(`missing value for ${name}`)
  return value
}

const FINAL = path.resolve(flag("--out") ?? path.join(REPO, "scripts/out/slovenia-clen-dryrun-2.jsonl"))
const LAW_FILE = flag("--laws")
const ONLY_LAWS: Set<string> | null = LAW_FILE
  ? new Set(readFileSync(path.resolve(LAW_FILE), "utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean))
  : null
const GATE_NOTE = "Every chunk number being a unique positive integer admits 3,763 of 3,764 Slovenian laws. That is not a gate. It is a formality. The protection is the heading finder and keeps(). Three further acts are left out of this run because their text is missing. That exclusion is a decision about those acts, not something the integer test does."
const NAMED = [
  "Zakon o delovnih razmerjih (ZDR-1)",
  "Kazenski zakonik (KZ-1)",
  "Zakon o finančnem poslovanju, postopkih zaradi insolventnosti in prisilnem prenehanju (ZFPPIPP)",
  "Zakon o gospodarskih družbah (ZGD-1)",
  "Zakon o upravnem sporu (ZUS-1)",
  "Zakon o gozdovih (ZG)",
  "Zakon o osnovni šoli (ZOsn)",
  "Zakon o trgu finančnih instrumentov (ZTFI-1)",
  "Zakon o urejanju prostora (ZUreP-3)",
  "Obligacijski zakonik (OZ)",
]
const HOLED_KEPT = [
  "Kazenski zakonik (KZ)",
  "Zakon o spremembah in dopolnitvah Zakona o preprečevanju pranja denarja in financiranja terorizma (ZPPDFT-2C)",
]
const RUN = runOptionsFor("clen", false)
const USD_PER_MILLION = 0.02

const PUBLISHED = new Set([
  "ZPIZ", "ZKP", "ZTuj", "ZVCP", "ZFPPIPP", "PZ", "ZZavar", "ZTFI", "EZ", "ZDoh", "ZTro", "ZP", "ZIZ", "KZ", "ZPP",
  "ZSPJS", "ZLet", "ZPol", "ZDDV", "ZGD", "ZVO", "ZOFVI", "ZS", "MASPZS", "ZJU", "ZZelP", "OZ", "ZDavP", "ZVZelP",
  "ZUP", "ZDT", "ZViS", "ZPrCP", "ZVISJV", "ZIL", "ZON", "ZMZ", "ZDCOPMD", "ZPlaP", "ZSS", "ZRud", "ZUT", "ZEKom",
  "ZN", "ZASP", "ZPCP", "ZJN", "ZZSDT", "ZZVR", "ZZVZZ", "ZBan", "ZVoz", "ZNPPol", "ZVPot", "ZMed", "ZVet", "ZDU",
  "ZOZP", "ZSV", "ZOsn", "ZZad", "ZZZiv", "ZZRZI", "ZDDPO", "ZIKS", "ZLV", "ZZdrS", "ZLS", "ZSMKR", "ZJZ", "ZOSRL",
  "ZZDT", "ZKme", "ZJF", "ZFfS", "ZOPNN", "ZIntPK", "ZJC", "ZIS", "ZSDP", "ZKZ", "ZNDM", "ZTP", "SZ", "ZUJIK", "ZNVP",
  "ZPOOSRP", "ZRGSO", "ZVrt", "ZZDej", "ZRPJN", "ZOro", "ZPLD", "ZFO", "ZKem", "ZSOVA", "ZDD", "ZOUTI", "MSGKRS",
  "ZDPra", "ZT", "ZZZ", "MSPVP", "ZDIJZ", "ZNSVS", "ZPNB", "ZUOPZP", "ZVVJTO", "ZBPP", "ZMatR", "ZPSPID", "ZDru", "ZZK",
  "ZMat", "ZPOmK", "ZSDU", "ZVPoz", "ZFZ", "ZGos", "ZNB", "ZNPK", "ZVDZ", "ZVNSR", "ZZZPB", "ZDMV", "ZJSRS", "ZMer",
  "ZVV", "ZZZRO", "MPSEVA", "ZEPEP", "ZKGZ", "ZSReg", "ZBS", "ZDRS", "ZUOPP", "ZZdrI", "ZNPosr", "ZPPreb", "ZVU",
  "MSZNIR", "ZEC", "ZIN", "ZOIzk", "ZZNSZP", "ZDTon", "ZDVEDZ", "ZPOP", "BUSFPI", "ObrZ", "ZEVP", "ZPRS", "ZSRR",
  "ZDSve", "ZEPT", "ZPKri", "ZRLI", "ZVPSBNO", "ZVTPPV", "ZGim", "ZKC", "ZOPOKD", "ZPILDR", "ZPIZVZ", "ZPZRTH",
  "MITHUV", "ZGla", "ZLD", "ZPDZC", "ZPNOVS", "ZGV", "ZCRP", "ZPDI", "ZPos", "ZPRPGDT", "ZJRM", "ZOPDA", "ZPPLPS",
  "BLISOP", "ZZVN", "ZSPOZ", "ZUVza", "ZVPEP", "ZOdl", "ZDIP", "ZDPZP", "ZPJSRR", "ZPom", "ZSFR", "ZUSDDD", "ZPSZZI",
  "MSPUEMS", "ZPOMZO", "ZZVN-H",
])
const DIACRITIC = new Set(["MSŽBI", "ZZPrič", "ZSŠP", "ZDKDPŠ", "ZJODLPKŠ"])

function loadDatabaseUrl(): string {
  const raw = readFileSync(path.join(REPO, "scripts/outreach/.env"), "utf8")
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    const eq = trimmed.indexOf("=")
    if (eq > 0 && trimmed.slice(0, eq).trim() === "DATABASE_URL") {
      return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "")
    }
  }
  throw new Error("DATABASE_URL missing")
}

function safe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes("://")) return "failed"
  return message
}

function note(message: string): void {
  process.stderr.write(`${message}\n`)
}

type OlderSets = { published: Set<string>; diacritic: Set<string> }

async function loadOlder(client: pg.Client): Promise<OlderSets> {
  const res = await client.query<{ law_name_local: string; base_raw: string; rows: number }>(
    `WITH names AS (
       SELECT law_name_local,
              count(*)::int AS rows,
              (regexp_match(law_name_local, '\\(([^()]*)\\)\\s*$'))[1] AS abbr
         FROM public.legal_articles
        WHERE jurisdiction = 'slovenia'
        GROUP BY law_name_local
     ), keyed AS (
       SELECT *,
              CASE WHEN abbr IS NULL THEN law_name_local
                   ELSE regexp_replace(regexp_replace(abbr, '-UPB[0-9]*$', ''), '-[0-9]+$', '')
              END AS base_raw,
              CASE WHEN abbr IS NULL THEN NULL
                   ELSE NULLIF((regexp_match(regexp_replace(abbr, '-UPB[0-9]*$', ''), '-([0-9]+)$'))[1], '')::int
              END AS act_num,
              CASE WHEN abbr IS NULL THEN NULL
                   WHEN abbr ~ '-UPB[0-9]*$' THEN COALESCE(NULLIF((regexp_match(abbr, '-UPB([0-9]*)$'))[1], '')::int, 0)
                   ELSE NULL
              END AS upb_num
         FROM names
     ), ranked AS (
       SELECT *,
              rank() OVER (
                PARTITION BY base_raw
                ORDER BY coalesce(act_num, 0) DESC,
                         CASE WHEN upb_num IS NULL THEN 0 ELSE 1 END DESC,
                         coalesce(upb_num, 0) DESC
              ) AS rnk
         FROM keyed
     )
     SELECT law_name_local, base_raw, rows
       FROM ranked
      WHERE rnk > 1`,
  )
  const published = new Set<string>()
  const diacritic = new Set<string>()
  let publishedRows = 0
  let diacriticRows = 0
  for (const row of res.rows) {
    if (PUBLISHED.has(row.base_raw)) {
      published.add(row.law_name_local)
      publishedRows += row.rows
    } else if (DIACRITIC.has(row.base_raw)) {
      diacritic.add(row.law_name_local)
      diacriticRows += row.rows
    }
  }
  note(`older published laws ${published.size} rows ${publishedRows}; diacritic laws ${diacritic.size} rows ${diacriticRows}`)
  return { published, diacritic }
}

function startPool(size: number): {
  run: (index: number, law: string, chunks: Chunk[]) => Promise<{ index: number; result: LawResult }>
  close: () => Promise<void>
} {
  const workers = Array.from({ length: size }, () => new Worker(pathToFileURL(path.join(REPO, "scripts/corpus/_tmp-a26-worker.ts"))))
  const idle = [...workers]
  const waiting: Array<(worker: Worker) => void> = []
  const pending = new Map<number, { resolve: (row: { index: number; result: LawResult }) => void; worker: Worker }>()
  let seq = 1
  const release = (worker: Worker) => {
    const next = waiting.shift()
    if (next) next(worker)
    else idle.push(worker)
  }
  for (const worker of workers) {
    worker.on("message", (msg: { id: number; index: number; result: LawResult }) => {
      const slot = pending.get(msg.id)
      if (!slot) return
      pending.delete(msg.id)
      slot.resolve({ index: msg.index, result: msg.result })
      release(worker)
    })
    worker.on("error", (error) => {
      note(`worker error ${safe(error)}`)
      for (const [id, slot] of pending) {
        if (slot.worker !== worker) continue
        pending.delete(id)
        slot.resolve({
          index: -1,
          result: {
            law: "",
            kept: false,
            reason: "error",
            chunks: 0,
            error: safe(error),
            output_rows: 0,
            articles: 0,
            max_tokens: 0,
            boundary_failed: 0,
            paragraph_bad: 0,
            text_mismatch: 0,
            conservation_stripped: 0,
            conservation_rebuilt: 0,
            exceptions: [],
            deduped: 0,
            six_groups_before: 0,
            joined_chars: 0,
            rows: [],
          },
        })
      }
    })
  }
  return {
    run(index, law, chunks) {
      const id = seq
      seq += 1
      return new Promise((resolve) => {
        const start = (worker: Worker) => {
          pending.set(id, { resolve, worker })
          worker.postMessage({ id, index, law, chunks, run: RUN })
        }
        const worker = idle.pop()
        if (worker) start(worker)
        else waiting.push(start)
      })
    },
    async close() {
      await Promise.all(workers.map((worker) => worker.terminate()))
    },
  }
}

function realArticle(value: string | null): boolean {
  return value != null && String(value).trim() !== ""
}

async function main(): Promise<void> {
  if (existsSync(FINAL)) {
    note(`refusing to overwrite ${FINAL}`)
    process.exit(5)
  }
  const client = new pg.Client({ connectionString: loadDatabaseUrl(), ssl: { rejectUnauthorized: false } })
  await client.connect()
  await client.query("BEGIN READ ONLY")
  await client.query("SET LOCAL statement_timeout = '0'")
  const older = await loadOlder(client)
  const selected = selectionQuery(JURISDICTIONS.slovenia)
  await client.query(selected.text, selected.values)
  const parts = mkdtempSync(path.join(tmpdir(), "slovenia-clen-dryrun-"))
  const pool = startPool(Math.max(1, Math.min(4, availableParallelism() - 1)))
  let index = 0
  let current = ""
  let bucket: Chunk[] = []
  const jobs: Array<Promise<void>> = []
  let seen = 0
  let inputRows = 0
  let inputChars = 0
  let acceptedLaws = 0
  let acceptedChunks = 0
  let acceptedChars = 0
  let outputRows = 0
  let outputChars = 0
  let articles = 0
  let boundary = 0
  let paragraphBad = 0
  let textMismatch = 0
  let real = 0
  let midword = 0
  let tokens = 0
  let maxTokens = 0
  let maxTokenLaw = ""
  const midwordSamples: string[] = []
  const emptySamples: string[] = []
  const rejections: Array<{ law: string; reason: string; chunks: number; chars: number }> = []
  const watched = new Map<string, { kept: boolean; reason: string; articles: number; chunks: number }>()
  const watchNames = new Set([...NAMED, ...HOLED_KEPT])
  const problems: Array<{ law: string; detail: string }> = []
  const waste = {
    published: { laws: 0, accepted: 0, rejected: 0, input_rows: 0, input_chars: 0, output_rows: 0, output_chars: 0, tokens: 0 },
    diacritic: { laws: 0, accepted: 0, rejected: 0, input_rows: 0, input_chars: 0, output_rows: 0, output_chars: 0, tokens: 0 },
  }

  const take = (jobIndex: number, result: LawResult) => {
    seen += 1
    inputRows += result.chunks
    inputChars += result.joined_chars
    const bucketName = older.published.has(result.law) ? "published" : older.diacritic.has(result.law) ? "diacritic" : null
    if (bucketName) {
      const slot = waste[bucketName]
      slot.laws += 1
      slot.input_rows += result.chunks
      slot.input_chars += result.joined_chars
    }
    if (result.error) problems.push({ law: result.law, detail: safe(result.error) })
    const accepted = result.kept && !result.skip && !result.error
    if (watchNames.has(result.law)) {
      watched.set(result.law, {
        kept: accepted,
        reason: accepted ? "kept" : result.error ? "error" : result.skip ?? result.reason,
        articles: result.articles,
        chunks: result.chunks,
      })
    }
    if (!accepted) {
      rejections.push({
        law: result.law,
        reason: result.error ? "error" : result.skip ?? result.reason,
        chunks: result.chunks,
        chars: result.joined_chars,
      })
      if (bucketName) waste[bucketName].rejected += 1
      if (seen % 100 === 0) note(`seen ${seen} accepted ${acceptedLaws} rows ${outputRows}`)
      return
    }
    acceptedLaws += 1
    acceptedChunks += result.chunks
    acceptedChars += result.joined_chars
    outputRows += result.output_rows
    articles += result.articles
    boundary += result.boundary_failed
    paragraphBad += result.paragraph_bad
    textMismatch += result.text_mismatch
    if (result.max_tokens > maxTokens) {
      maxTokens = result.max_tokens
      maxTokenLaw = result.law
    }
    if (result.boundary_failed !== 0) problems.push({ law: result.law, detail: `boundary_failed ${result.boundary_failed}` })
    if (result.paragraph_bad !== 0) problems.push({ law: result.law, detail: `paragraph_bad ${result.paragraph_bad}` })
    if (result.text_mismatch !== 0) problems.push({ law: result.law, detail: `text_mismatch ${result.text_mismatch}` })
    if (result.exceptions.length > 0) problems.push({ law: result.law, detail: result.exceptions.join(" | ") })
    if (result.conservation_stripped !== result.conservation_rebuilt) {
      problems.push({ law: result.law, detail: `conservation ${result.conservation_stripped} ${result.conservation_rebuilt}` })
    }
    let lawTokens = 0
    let lawChars = 0
    for (const row of result.rows) {
      const text = row.text_local ?? ""
      outputChars += text.length
      lawChars += text.length
      if (/^\p{Ll}/u.test(text.trimStart())) {
        midword += 1
        if (midwordSamples.length < 15) midwordSamples.push(`${row.law_name_local} | ${text.trimStart().slice(0, 80)}`)
      }
      if (realArticle(row.article_num)) real += 1
      else if (emptySamples.length < 10) emptySamples.push(`${row.law_name_local} | ${text.trim().slice(0, 80)}`)
      const count = embedTokenCount(row.law_name_local, row.article_num, row.paragraph_num, text)
      tokens += count
      lawTokens += count
    }
    if (bucketName) {
      waste[bucketName].accepted += 1
      waste[bucketName].output_rows += result.rows.length
      waste[bucketName].output_chars += lawChars
      waste[bucketName].tokens += lawTokens
    }
    const file = path.join(parts, `${String(jobIndex).padStart(5, "0")}.jsonl`)
    writeFileSync(file, result.rows.map((row: OutRow) => JSON.stringify(row)).join("\n") + (result.rows.length ? "\n" : ""), "utf8")
    if (seen % 100 === 0) note(`seen ${seen} accepted ${acceptedLaws} rows ${outputRows}`)
  }

  const launch = (law: string, chunks: Chunk[]) => {
    if (ONLY_LAWS && !ONLY_LAWS.has(law)) return
    const jobIndex = index
    index += 1
    jobs.push(pool.run(jobIndex, law, chunks).then((msg) => take(msg.index, msg.result)))
  }

  for (;;) {
    const batch = await client.query<Chunk & { law_name_local: string }>("FETCH 200 FROM art")
    if (batch.rows.length === 0) break
    for (const row of batch.rows) {
      if (row.law_name_local !== current) {
        if (bucket.length) launch(current, bucket)
        current = row.law_name_local
        bucket = []
      }
      bucket.push({ id: row.id, article_num: row.article_num, text_local: row.text_local ?? "" })
    }
  }
  if (bucket.length) launch(current, bucket)
  await client.query("CLOSE art")
  await client.query("COMMIT")
  await client.end()
  await Promise.all(jobs)
  await pool.close()

  const names = readdirSync(parts).filter((name) => name.endsWith(".jsonl")).sort()
  writeFileSync(FINAL, "", "utf8")
  let lines = 0
  for (const name of names) {
    const text = readFileSync(path.join(parts, name), "utf8")
    appendFileSync(FINAL, text, "utf8")
    if (text.length > 0) lines += text.split("\n").length - 1
  }
  const byReason = new Map<string, number>()
  for (const row of rejections) byReason.set(row.reason, (byReason.get(row.reason) ?? 0) + 1)
  const dollars = (count: number) => Number(((count / 1_000_000) * USD_PER_MILLION).toFixed(4))
  const watchedRow = (law: string) => watched.get(law) ?? { kept: false, reason: "left out before the cut", articles: 0, chunks: 0 }
  process.stdout.write(`${JSON.stringify({
    file: FINAL,
    only_laws: ONLY_LAWS ? ONLY_LAWS.size : null,
    lines,
    gate_note: GATE_NOTE,
    selected_laws: index,
    left_out: SLOVENIA_LEFT_OUT,
    named_acts: NAMED.map((law) => ({ law, ...watchedRow(law) })),
    holed_kept: HOLED_KEPT.map((law) => ({ law, ...watchedRow(law) })),
    input_rows: inputRows,
    input_chars: inputChars,
    accepted_laws: acceptedLaws,
    accepted_chunks: acceptedChunks,
    accepted_chars: acceptedChars,
    rejected_laws: rejections.length,
    rejection_reasons: Object.fromEntries([...byReason.entries()].sort((a, b) => b[1] - a[1])),
    rejections,
    output_rows: outputRows,
    articles,
    output_chars: outputChars,
    boundary_failed: boundary,
    paragraph_bad: paragraphBad,
    text_mismatch: textMismatch,
    midword,
    midword_samples: midwordSamples,
    real_article_rows: real,
    empty_article_samples: emptySamples,
    embed_tokens: tokens,
    embed_usd: dollars(tokens),
    max_tokens: maxTokens,
    max_token_law: maxTokenLaw,
    problems,
    waste: {
      published: { ...waste.published, usd: dollars(waste.published.tokens) },
      diacritic: { ...waste.diacritic, usd: dollars(waste.diacritic.tokens) },
    },
  })}\n`)
}

main().catch((error) => {
  process.stderr.write(`${safe(error)}\n`)
  process.exit(1)
})

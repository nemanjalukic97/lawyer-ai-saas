/**
 * Insert Slovenia one law at a time.
 * For each law: delete every chunk id the cutter consumed for that law, insert
 * its articles, commit, then fsync the law into the progress file. The
 * per-article source_chunk_id stays the heading chunk and is only used to copy
 * metadata. The session lock is held until the client closes. A second process
 * exits when the lock is refused. It does not retry and it does not force the lock.
 *
 *   npx tsx scripts/corpus/slovenia-write.ts --delete-remaining --consumed <file>
 * deletes chunks still present for the three rehearsed laws only. It does not
 * insert and it does not touch any other law.
 *
 * scripts/out/slovenia-insert-progress.txt is mutable by design. Nothing else
 * under scripts/out/ is ever overwritten or deleted.
 *
 *   npx tsx scripts/corpus/slovenia-write.ts --insert <file> --vectors <file>
 * Optional --progress <file> and --ids <file> replace the progress file and the
 * inserted-id log, so a separate batch keeps its own state.
 * Credential: DATABASE_URL, from scripts/outreach/.env or .env.local. Never printed.
 */
import { createInterface } from "readline"
import { createReadStream, existsSync, openSync, readFileSync, readSync, writeSync, closeSync, fsyncSync } from "fs"
import path from "path"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.resolve(__dirname, "../outreach/.env"), quiet: true })
dotenv.config({ path: path.resolve(__dirname, "../../.env.local"), quiet: true })

function optional(flag: string): string | null {
  const index = process.argv.indexOf(flag)
  if (index < 0) return null
  const value = process.argv[index + 1]
  if (!value) throw new Error(`missing value for ${flag}`)
  return value
}

const PROGRESS = path.resolve(optional("--progress") ?? path.resolve(__dirname, "../out/slovenia-insert-progress.txt"))
const IDS = path.resolve(optional("--ids") ?? path.resolve(__dirname, "../out/slovenia-slice-inserted-ids.txt"))
const LOCK_NAMESPACE = 74821
const LOCK_KEY = 5
const CUTOFF = "2026-11-23T15:00:00.000Z"
const REHEARSAL = [
  "Družinski zakonik (DZ)",
  "Energetski zakon (EZ-2)",
  "Energetski zakon (uradno prečiščeno besedilo) (EZ-1-UPB2)",
]

type Article = {
  law: string
  article: string
  para: string | null
  act: string | null
  text: string
  chunk: string
  excerpt: boolean
  embedding: string
}

type Source = {
  id: string
  law_name: string
  law_name_local: string
  law_category: string
  source_url: string | null
  effective_date: string | null
  applies_before: boolean | null
  act_type: string | null
}

function arg(flag: string): string {
  const index = process.argv.indexOf(flag)
  const value = index >= 0 ? process.argv[index + 1] : null
  if (!value) throw new Error(`missing ${flag}`)
  return value
}

function say(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

export function chunkTextAppears(chunk: string, articles: readonly string[]): boolean {
  const flat = collapse(chunk)
  if (!flat) return false
  const corpus = articles.map(collapse)
  const probes: string[] = []
  const push = (slice: string) => {
    const probe = slice.trim()
    if ((probe.match(/\p{L}/gu)?.length ?? 0) >= 12) probes.push(probe)
  }
  if (flat.length <= 40) push(flat)
  else {
    push(flat.slice(0, 24))
    push(flat.slice(-24))
    for (const fraction of [0.2, 0.4, 0.6, 0.8]) {
      const mid = Math.floor(flat.length * fraction)
      const start = Math.max(0, Math.min(flat.length - 24, mid - 12))
      push(flat.slice(start, start + 24))
    }
  }
  if (probes.some((probe) => corpus.some((article) => article.includes(probe)))) return true
  // Fallback: the chunk's whole text, collapsed like the articles, as an exact substring of
  // one article. Every probe is a substring of flat, so this cannot accept a chunk whose
  // probes were tried and missed. It only decides chunks with no probe of 12 letters
  // (a table border, the 14-character tail of a split paragraph), and only on the full text.
  return corpus.some((article) => article.includes(flat))
}

function consumedOf(row: Record<string, unknown>): string[] | null {
  if (!Object.prototype.hasOwnProperty.call(row, "consumed_chunk_ids") || row.consumed_chunk_ids == null) return null
  if (!Array.isArray(row.consumed_chunk_ids)) throw new Error("consumed list is not an array")
  if (row.consumed_chunk_ids.some((id) => typeof id !== "string" || id.length === 0)) throw new Error("consumed list has a bad id")
  return row.consumed_chunk_ids as string[]
}

function appendLine(file: string, line: string): void {
  appendLines(file, [line])
}

/** All lines in one write and one fsync, so a kill cannot leave half a law's ids. */
function appendLines(file: string, lines: string[]): void {
  if (lines.length === 0) return
  const fd = openSync(file, "a")
  writeSync(fd, Buffer.from(lines.map((line) => `${line}\n`).join(""), "utf8"))
  fsyncSync(fd)
  closeSync(fd)
}

function loadIds(): Set<string> {
  if (!existsSync(IDS)) return new Set()
  return new Set(readFileSync(IDS, "utf8").split(/\r?\n/).filter(Boolean))
}

/**
 * A law that is not in the progress file but whose consumed chunks are all gone
 * was committed and then killed before its progress line. Find its article rows
 * by the unique (article_num, paragraph_num) key, check them against the insert
 * file, and return their ids so the caller can log them and mark the law done.
 * Returns null when the law was not committed (every consumed chunk present).
 * Anything in between is an error: the writer does not guess.
 */
async function committedEarlier(db: pg.Client, articles: Article[], consumed: string[]): Promise<string[] | null> {
  const law = articles[0]!.law
  const present = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM public.legal_articles WHERE jurisdiction = 'slovenia' AND id = ANY($1::uuid[])",
    [consumed],
  )
  const n = present.rows[0]!.n
  if (n === consumed.length) return null
  if (n !== 0) throw new Error(`${law}: ${n} of ${consumed.length} consumed chunks are present`)
  // (article_num, paragraph_num) is not unique when paragraph_num is null, so each
  // insert row is matched to one database row by key and text, and every database
  // row with one of these keys must be used exactly once.
  const rows = await db.query<{ id: string; article_num: string; paragraph_num: string | null; text_local: string | null }>(
    `SELECT a.id::text AS id, a.article_num, a.paragraph_num, a.text_local
       FROM public.legal_articles a
      WHERE a.jurisdiction = 'slovenia' AND a.law_name_local = $1
        AND EXISTS (
          SELECT 1 FROM unnest($2::text[], $3::text[]) AS k(article_num, paragraph_num)
           WHERE k.article_num = a.article_num AND k.paragraph_num IS NOT DISTINCT FROM a.paragraph_num)`,
    [law, articles.map((row) => row.article), articles.map((row) => row.para)],
  )
  if (rows.rows.length !== articles.length) {
    throw new Error(`${law}: consumed chunks are gone but ${rows.rows.length} rows match ${articles.length} articles`)
  }
  const buckets = new Map<string, string[]>()
  for (const row of rows.rows) {
    const key = `${row.article_num}\u0000${row.paragraph_num ?? ""}\u0000${row.text_local ?? ""}`
    buckets.set(key, [...(buckets.get(key) ?? []), row.id])
  }
  const ids: string[] = []
  for (const article of articles) {
    const bucket = buckets.get(`${article.article}\u0000${article.para ?? ""}\u0000${article.text}`)
    const id = bucket?.pop()
    if (!id) throw new Error(`${law}: article ${article.article} in the database differs from the insert file`)
    ids.push(id)
  }
  return ids
}

function loadProgress(): Set<string> {
  if (!existsSync(PROGRESS)) return new Set()
  const fd = openSync(PROGRESS, "r")
  const chunks: Buffer[] = []
  const buf = Buffer.alloc(1 << 20)
  let offset = 0
  let n = 0
  do {
    n = readSync(fd, buf, 0, buf.length, offset)
    if (n > 0) chunks.push(Buffer.from(buf.subarray(0, n)))
    offset += n
  } while (n === buf.length)
  closeSync(fd)
  const done = new Set<string>()
  for (const line of Buffer.concat(chunks).toString("utf8").split(/\n/)) {
    if (!line) continue
    const row = JSON.parse(line) as { law?: string }
    if (!row.law) throw new Error("progress line has no law")
    done.add(row.law)
  }
  return done
}

async function readLaws(insertFile: string, vectorFile: string): Promise<Array<{ consumed: string[]; articles: Article[] }>> {
  const insert = createInterface({ input: createReadStream(insertFile, { encoding: "utf8" }), crlfDelay: Infinity })
  const vectors = createInterface({ input: createReadStream(vectorFile, { encoding: "utf8" }), crlfDelay: Infinity })
  const vectorIter = vectors[Symbol.asyncIterator]()
  const groups: Array<{ consumed: string[]; articles: Article[] }> = []
  let current: Article[] = []
  let currentConsumed: string[] = []
  let law = ""
  let index = 0
  const close = () => {
    insert.close()
    vectors.close()
  }
  try {
    for await (const line of insert) {
      if (!line) continue
      let next = await vectorIter.next()
      while (!next.done && !next.value) next = await vectorIter.next()
      if (next.done || !next.value) throw new Error(`vector file ended at row ${index}`)
      const row = JSON.parse(line) as Record<string, unknown>
      const vector = JSON.parse(next.value) as Record<string, unknown>
      if (vector.index !== index) throw new Error(`vector index ${String(vector.index)} != ${index}`)
      const name = typeof row.law_name_local === "string" ? row.law_name_local : ""
      const article = typeof row.article_num === "string" ? row.article_num : null
      const chunk = typeof row.source_chunk_id === "string" ? row.source_chunk_id : ""
      const text = typeof row.text_local === "string" ? row.text_local : null
      const embedding = vector.embedding
      if (!name || article === null || !chunk || text === null || typeof row.is_excerpt !== "boolean") {
        throw new Error(`row ${index} is missing a required value`)
      }
      if (!Array.isArray(embedding) || embedding.length !== 1536) throw new Error(`row ${index} embedding is not 1536 numbers`)
      if (vector.law_name_local !== name || vector.article_num !== article || vector.source_chunk_id !== chunk) {
        throw new Error(`row ${index} does not match its vector`)
      }
      if (name !== law) {
        if (current.length) groups.push({ consumed: currentConsumed, articles: current })
        const list = consumedOf(row)
        if (list == null || list.length === 0) throw new Error(`${name}: consumed list is empty or missing`)
        if (new Set(list).size !== list.length) throw new Error(`${name}: consumed list repeats an id`)
        current = []
        currentConsumed = list
        law = name
      } else if (consumedOf(row) != null) {
        throw new Error(`${name}: consumed list appears after the first row`)
      }
      const para = row.paragraph_num == null || row.paragraph_num === "" ? null : String(row.paragraph_num)
      current.push({
        law: name,
        article,
        para,
        act: row.amending_act == null ? null : String(row.amending_act),
        text,
        chunk,
        excerpt: row.is_excerpt,
        embedding: `[${(embedding as number[]).join(",")}]`,
      })
      index += 1
    }
  } finally {
    close()
  }
  if (current.length) groups.push({ consumed: currentConsumed, articles: current })
  return groups
}

function client(): pg.Client {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error("DATABASE_URL is missing")
  return new pg.Client({ connectionString, ssl: { rejectUnauthorized: false } })
}

async function writeLaw(db: pg.Client, articles: Article[], consumed: string[], casts: Map<string, string>): Promise<{ deleted: number; inserted: number; ids: string[] }> {
  const law = articles[0]!.law
  if (consumed.length === 0) throw new Error(`${law}: consumed list is empty or missing`)
  for (const article of articles) {
    if (!consumed.includes(article.chunk)) throw new Error(`${law}: article source is outside the consumed list`)
  }
  await db.query("BEGIN")
  try {
    const found = await db.query<Source & { text_local: string | null }>(
      `SELECT id::text AS id, law_name, law_name_local, law_category, source_url,
              effective_date::text AS effective_date, applies_before, act_type, text_local
         FROM public.legal_articles
        WHERE jurisdiction = 'slovenia' AND id = ANY($1::uuid[])`,
      [consumed],
    )
    if (found.rows.length !== consumed.length) {
      throw new Error(`${law}: ${consumed.length - found.rows.length} consumed chunks are missing`)
    }
    const byId = new Map(found.rows.map((row) => [row.id, row]))
    const articleTexts = articles.map((row) => row.text)
    for (const row of found.rows) {
      if (row.law_name_local !== law) throw new Error(`${law}: consumed chunk belongs to another law`)
      if (!chunkTextAppears(row.text_local ?? "", articleTexts)) {
        throw new Error(`${law}: chunk ${row.id} appears in no article`)
      }
    }
    for (const article of articles) {
      const source = byId.get(article.chunk)
      if (!source || !source.law_name || !source.law_category) {
        throw new Error(`${law}: source chunk is missing law_name or law_category`)
      }
    }
    const deleted = await db.query(
      `DELETE FROM public.legal_articles WHERE jurisdiction = 'slovenia' AND id = ANY($1::uuid[])`,
      [consumed],
    )
    if (deleted.rowCount !== consumed.length) throw new Error(`${law}: deleted ${deleted.rowCount} of ${consumed.length} chunks`)
    const insertedIds: string[] = []
    const columns = [
      "jurisdiction", "law_name", "law_name_local", "law_category", "article_num", "paragraph_num",
      "text", "text_local", "source_url", "effective_date", "applies_before", "act_type",
      "is_excerpt", "embedding", "amending_act",
    ]
    for (let offset = 0; offset < articles.length; offset += 80) {
      const slice = articles.slice(offset, offset + 80)
      const values: unknown[] = []
      const tuples = slice.map((row, rowIndex) => {
        const source = byId.get(row.chunk)!
        const fields = [
          "slovenia", source.law_name, row.law, source.law_category, row.article, row.para,
          row.text, row.text, source.source_url, source.effective_date, source.applies_before, source.act_type,
          row.excerpt, row.embedding, row.act,
        ]
        const base = rowIndex * fields.length
        values.push(...fields)
        return `(${fields.map((_, field) => `$${base + field + 1}${casts.get(columns[field]!) ?? ""}`).join(", ")})`
      })
      const written = await db.query<{ id: string }>(
        `INSERT INTO public.legal_articles (${columns.join(", ")}) VALUES ${tuples.join(", ")} RETURNING id::text AS id`,
        values,
      )
      if (written.rows.length !== slice.length) throw new Error(`${law}: inserted ${written.rows.length} of ${slice.length}`)
      insertedIds.push(...written.rows.map((row) => row.id))
    }
    await db.query("COMMIT")
    return { deleted: consumed.length, inserted: articles.length, ids: insertedIds }
  } catch (error) {
    await db.query("ROLLBACK")
    throw error
  }
}

async function deleteRemaining(file: string): Promise<void> {
  const lists = new Map<string, string[]>()
  for (const line of readFileSync(file, "utf8").split(/\n/)) {
    if (!line) continue
    const row = JSON.parse(line) as { law?: string; consumed_chunk_ids?: string[] }
    if (!row.law || !row.consumed_chunk_ids || row.consumed_chunk_ids.length === 0) throw new Error("consumed file has an empty law")
    if (lists.has(row.law)) throw new Error(`${row.law}: consumed list appears twice`)
    lists.set(row.law, row.consumed_chunk_ids)
  }
  const chosen = REHEARSAL.map((law) => {
    const ids = lists.get(law)
    if (ids == null || ids.length === 0) throw new Error(`${law}: consumed list is empty or missing`)
    if (new Set(ids).size !== ids.length) throw new Error(`${law}: consumed list repeats an id`)
    return { law, ids }
  })
  const db = client()
  await db.connect()
  try {
    const articles = await db.query<{ id: string; law: string; text_local: string | null }>(
      `SELECT id::text AS id, law_name_local AS law, text_local
         FROM public.legal_articles
        WHERE jurisdiction = 'slovenia'
          AND law_name_local = ANY($1::text[])
          AND created_at >= $2::timestamptz`,
      [REHEARSAL, CUTOFF],
    )
    if (articles.rows.length !== 1405) throw new Error(`article rows ${articles.rows.length}`)
    const freshIds = new Set(articles.rows.map((row) => row.id))
    const articleText = new Map<string, string[]>()
    for (const row of articles.rows) {
      const list = articleText.get(row.law) ?? []
      list.push(row.text_local ?? "")
      articleText.set(row.law, list)
    }
    const beforeIds = await db.query<{ digest: string }>(
      `SELECT md5(string_agg(id::text, ',' ORDER BY id)) AS digest
         FROM public.legal_articles
        WHERE jurisdiction = 'slovenia'
          AND law_name_local = ANY($1::text[])
          AND created_at >= $2::timestamptz`,
      [REHEARSAL, CUTOFF],
    )
    const failures: Array<{ law: string; id: string }> = []
    const present: Array<{ law: string; ids: string[] }> = []
    for (const law of chosen) {
      const found = await db.query<{ id: string; text_local: string | null; law_name_local: string }>(
        `SELECT id::text AS id, text_local, law_name_local
           FROM public.legal_articles
          WHERE jurisdiction = 'slovenia' AND id = ANY($1::uuid[])`,
        [law.ids],
      )
      const ids: string[] = []
      for (const row of found.rows) {
        if (freshIds.has(row.id)) throw new Error(`${law.law}: consumed id is an article row`)
        if (row.law_name_local !== law.law) throw new Error(`${law.law}: consumed chunk belongs to another law`)
        if (!chunkTextAppears(row.text_local ?? "", articleText.get(law.law) ?? [])) failures.push({ law: law.law, id: row.id })
        ids.push(row.id)
      }
      present.push({ law: law.law, ids })
    }
    const presentTotal = present.reduce((sum, row) => sum + row.ids.length, 0)
    say({
      event: "text_check",
      failures: failures.length,
      present: present.map((row) => ({ law: row.law, rows: row.ids.length })),
      consumed: chosen.map((row) => ({ law: row.law, ids: row.ids.length })),
    })
    if (failures.length > 0 || presentTotal !== 148) {
      say({ event: "stopped", present_total: presentTotal, sample: failures.slice(0, 8) })
      process.exitCode = 1
      return
    }
    const before = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.legal_articles WHERE jurisdiction = 'slovenia'")
    const locked = await db.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock($1::int, $2::int) AS locked",
      [LOCK_NAMESPACE, LOCK_KEY],
    )
    if (!locked.rows[0]?.locked) {
      say({ event: "lock_refused", namespace: LOCK_NAMESPACE, key: LOCK_KEY })
      process.exitCode = 2
      return
    }
    for (const law of present) {
      await db.query("BEGIN")
      try {
        const deleted = await db.query(
          `DELETE FROM public.legal_articles WHERE jurisdiction = 'slovenia' AND id = ANY($1::uuid[])`,
          [law.ids],
        )
        if (deleted.rowCount !== law.ids.length) throw new Error(`${law.law}: deleted ${deleted.rowCount} of ${law.ids.length}`)
        await db.query("COMMIT")
        say({ event: "deleted", law: law.law, deleted: law.ids.length })
      } catch (error) {
        await db.query("ROLLBACK")
        throw error
      }
    }
    const after = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.legal_articles WHERE jurisdiction = 'slovenia'")
    const afterIds = await db.query<{ digest: string; n: number }>(
      `SELECT md5(string_agg(id::text, ',' ORDER BY id)) AS digest, count(*)::int AS n
         FROM public.legal_articles
        WHERE jurisdiction = 'slovenia'
          AND law_name_local = ANY($1::text[])
          AND created_at >= $2::timestamptz`,
      [REHEARSAL, CUTOFF],
    )
    const oldLeft = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.legal_articles
        WHERE jurisdiction = 'slovenia' AND law_name_local = ANY($1::text[]) AND created_at < $2::timestamptz`,
      [REHEARSAL, CUTOFF],
    )
    const consumedLeft = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM public.legal_articles WHERE id = ANY($1::uuid[])",
      [chosen.flatMap((row) => row.ids)],
    )
    say({
      event: "verified",
      before: before.rows[0]!.n,
      after: after.rows[0]!.n,
      articles: afterIds.rows[0]!.n,
      article_ids_unchanged: beforeIds.rows[0]!.digest === afterIds.rows[0]!.digest,
      old_rows_of_the_three: oldLeft.rows[0]!.n,
      consumed_ids_still_present: consumedLeft.rows[0]!.n,
    })
  } finally {
    await db.end()
  }
}

async function main(): Promise<void> {
  if (process.argv.includes("--delete-remaining")) {
    await deleteRemaining(arg("--consumed"))
    return
  }
  const groups = await readLaws(arg("--insert"), arg("--vectors"))
  const done = loadProgress()
  const db = client()
  await db.connect()
  const locked = await db.query<{ locked: boolean }>(
    "SELECT pg_try_advisory_lock($1::int, $2::int) AS locked",
    [LOCK_NAMESPACE, LOCK_KEY],
  )
  if (!locked.rows[0]?.locked) {
    say({ event: "lock_refused", namespace: LOCK_NAMESPACE, key: LOCK_KEY })
    await db.end()
    process.exit(2)
  }
  const columns = await db.query<{ column_name: string; udt_name: string }>(
    `SELECT column_name, udt_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'legal_articles'`,
  )
  const casts = new Map<string, string>()
  for (const column of columns.rows) {
    if (column.udt_name === "halfvec" || column.udt_name === "vector") casts.set(column.column_name, `::${column.udt_name}`)
    else if (column.udt_name === "bool") casts.set(column.column_name, "::boolean")
    else if (column.udt_name === "date") casts.set(column.column_name, "::date")
    else if (column.udt_name === "uuid") casts.set(column.column_name, "::uuid")
  }
  if (casts.get("embedding") !== "::halfvec") throw new Error(`embedding cast is ${casts.get("embedding") ?? "missing"}`)
  const started = Date.now()
  let inserted = 0
  let deleted = 0
  let committed = 0
  let recovered = 0
  const logged = loadIds()
  try {
    for (const group of groups) {
      const law = group.articles[0]!.law
      if (done.has(law)) continue
      const earlier = await committedEarlier(db, group.articles, group.consumed)
      if (earlier) {
        const missing = earlier.filter((id) => !logged.has(id))
        appendLines(IDS, missing)
        for (const id of missing) logged.add(id)
        appendLine(PROGRESS, JSON.stringify({ law }))
        done.add(law)
        recovered += 1
        say({ event: "recovered", law, articles: earlier.length, ids_logged_now: missing.length })
        continue
      }
      const result = await writeLaw(db, group.articles, group.consumed, casts)
      // Ids first, then the progress line: a law marked done always has its ids logged.
      appendLines(IDS, result.ids)
      for (const id of result.ids) logged.add(id)
      appendLine(PROGRESS, JSON.stringify({ law }))
      done.add(law)
      inserted += result.inserted
      deleted += result.deleted
      committed += 1
      say({ event: "committed", law, deleted: result.deleted, inserted: result.inserted, wall_ms: Date.now() - started })
    }
    say({ event: "finished", committed, recovered, inserted, deleted, wall_ms: Date.now() - started })
  } finally {
    await db.end()
  }
}

main().catch(async (error: unknown) => {
  const message = error instanceof Error ? error.message : "failed"
  process.stderr.write(`${message.includes("://") ? "failed" : message}\n`)
  process.exit(1)
})

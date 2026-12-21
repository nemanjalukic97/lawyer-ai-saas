/**
 * Ingest downloaded law text into legal_articles, one row per article.
 *
 * Each file is cut by the article cutter (scripts/corpus/article-ingest.ts).
 * An act the cutter cannot cut is refused and reported with its reason; it
 * is not stored as chunks. --dry-run cuts and compares with the stored
 * corpus read-only, and writes nothing.
 *
 * After any write to legal_articles, invalidate keyword IDF df:
 *   DELETE FROM public.legal_keyword_token_df WHERE jurisdiction = $1;
 * or TRUNCATE public.legal_keyword_token_df;
 * Stale df silently wrong-ranks until refreshed. Next corpus change:
 * re-chunk of 23,966 bulk rows in bih_rs, bih_fbih, bih_brcko, montenegro.
 * The same write parses the opening chunk into legal_act_parent
 * (linkIngestedActs). A missing table is ignored.
 */
import { createHash } from "crypto"
import { readdir, readFile, writeFile } from "fs/promises"
import path from "path"

import dotenv from "dotenv"

import {
  type LegalArticleInput,
  articleRowId,
  checkExisting,
  embed,
  sleep,
} from "./ingest-legal-texts"
import {
  type ArticleRow,
  type CutFile,
  type Refusal,
  cutJurisdiction,
  isJurisdictionId,
} from "./corpus/article-ingest"

dotenv.config({ path: ".env.local" })

const REPO_ROOT = path.resolve(__dirname, "..")

type SourceDir = {
  dir: string
  jurisdiction: string
  recursive: boolean
}

const SOURCE_DIRS: SourceDir[] = [
  { dir: "downloads/serbia-laws", jurisdiction: "serbia", recursive: true },
  { dir: "downloads/croatia-laws", jurisdiction: "croatia", recursive: true },
  { dir: "downloads/slovenia-laws", jurisdiction: "slovenia", recursive: false },
  { dir: "downloads/paragraf-ba-fbih", jurisdiction: "bih_fbih", recursive: false },
  { dir: "downloads/paragraf-ba-rs", jurisdiction: "bih_rs", recursive: false },
  { dir: "downloads/paragraf-ba-brcko", jurisdiction: "bih_brcko", recursive: false },
  { dir: "downloads/paragraf-me", jurisdiction: "montenegro", recursive: false },
  { dir: "downloads/legalist-ba-fbih", jurisdiction: "bih_fbih", recursive: false },
  { dir: "downloads/legalist-ba-rs", jurisdiction: "bih_rs", recursive: false },
]
// State-level BiH lives in downloads/paragraf-ba-bih and downloads/legalist-ba-bih.
// Do not map those folders to bih_fbih — there is no bih_state jurisdiction yet.

export type IngestLawStats = {
  new: number
  updated: number
  unchanged: number
  failed: number
}

function parseUpdateJurisdictions(): Set<string> {
  const set = new Set<string>()
  for (const arg of process.argv.slice(2)) {
    const m = /^--update-jurisdictions=(.+)$/.exec(arg)
    if (m) {
      for (const j of m[1].split(",")) {
        const t = j.trim()
        if (t) set.add(t)
      }
    }
  }
  return set
}

export function hashArticleText(article: LegalArticleInput): string {
  const raw = article.text_local ?? article.text ?? ""
  return createHash("sha256").update(raw).digest("hex")
}

async function loadExistingArticleHashes(
  jurisdictions: Set<string>,
): Promise<Map<string, string>> {
  const { supabaseAdmin } = await import("../lib/supabase/admin")
  const hashes = new Map<string, string>()
  const jurisdictionList = [...jurisdictions]
  const pageSize = 1000
  let offset = 0

  for (;;) {
    const { data, error } = await supabaseAdmin
      .from("legal_articles")
      .select("id, text_local, text")
      .in("jurisdiction", jurisdictionList)
      .range(offset, offset + pageSize - 1)

    if (error) throw error

    const rows = data ?? []
    for (const row of rows) {
      const id = (row as { id?: string }).id
      if (!id) continue
      const textLocal = (row as { text_local?: string | null }).text_local
      const text = (row as { text?: string }).text
      const raw = textLocal ?? text ?? ""
      hashes.set(id, createHash("sha256").update(raw).digest("hex"))
    }

    if (rows.length < pageSize) break
    offset += pageSize
  }

  return hashes
}

function emitIngestLawStats(stats: IngestLawStats): void {
  // eslint-disable-next-line no-console
  console.log(`INGEST_LAW_STATS:${JSON.stringify(stats)}`)
}

type ParsedLawFile = {
  naziv: string
  url: string
  kategorija?: string
  godina?: string
  body: string
}

const LAW_NAME_TRANSLATIONS: Record<string, string> = {
  "zakon o radu": "Labor Law",
  "zakon o obligacionim odnosima": "Law on Obligations",
  "zakon o krivičnom postupku": "Criminal Procedure Code",
  "zakon o krivicnom postupku": "Criminal Procedure Code",
  "krivični zakon": "Criminal Code",
  "krivicni zakon": "Criminal Code",
  "zakon o parničnom postupku": "Civil Procedure Code",
  "zakon o parnicnom postupku": "Civil Procedure Code",
  "zakon o porodičnim odnosima": "Family Relations Act",
  "zakon o porodicnim odnosima": "Family Relations Act",
  "zakon o nasleđivanju": "Inheritance Act",
  "zakon o nasledjivanju": "Inheritance Act",
  "zakon o nasljeđivanju": "Inheritance Act",
  "zakon o nasljedivanju": "Inheritance Act",
  "zakon o privrednim društvima": "Companies Act",
  "zakon o privrednim drustvima": "Companies Act",
  "zakon o trgovačkim društvima": "Commercial Companies Act",
  "zakon o trgovackim drustvima": "Commercial Companies Act",
  "zakon o upravnom postupku": "Administrative Procedure Act",
  "zakon o prekršajima": "Misdemeanor Act",
  "zakon o preksajima": "Misdemeanor Act",
  "zakon o stvarnim pravima": "Property Rights Act",
  "zakon o imovinsko-pravnim odnosima": "Property Relations Act",
  "zakon o imovinsko pravnim odnosima": "Property Relations Act",
  "zakon o radu republike srpske": "Labor Law of Republika Srpska",
  "zakon o radu federacije bosne i hercegovine": "Labor Law of Federation of BiH",
  "zakon o radu brčko distrikta": "Labor Law of Brčko District",
  "zakon o radu brcko distrikta": "Labor Law of Brčko District",
  "zakon o radu crne gore": "Labor Law of Montenegro",
  "zakon o delovnih razmerjih": "Employment Relationships Act",
  "zakon o delovnih razmerjih republike slovenije": "Employment Relationships Act",
  "zakon o radu republike hrvatske": "Labor Act of Croatia",
  "obligacijski zakon": "Obligations Act",
  "kazneni zakon": "Criminal Code",
  "obiteljski zakon": "Family Act",
  "zakon o obveznim odnosima": "Obligations Act",
}

const CATEGORY_RULES: { keywords: string[]; category: string }[] = [
  { keywords: ["rad", "zapošljavanje", "zaposljavanje", "delovnih razmerj"], category: "labor" },
  { keywords: ["krivičn", "krivicn", "kazneni"], category: "criminal" },
  { keywords: ["porodi", "brak", "obitelj", "družin"], category: "family" },
  { keywords: ["obligacion", "ugovor", "obvezn", "obligacij"], category: "civil" },
  { keywords: ["privredno", "trgovačko", "trgovacko", "gospodarsk"], category: "commercial" },
  { keywords: ["upravno"], category: "administrative" },
  { keywords: ["nasljeđ", "nasljed", "nasleđ", "nasled"], category: "inheritance" },
  { keywords: ["prekršaj", "preksaj"], category: "misdemeanor" },
  { keywords: ["imovinn", "stvarno"], category: "property" },
]

/** Files to ingest instead of whole folders, grouped by jurisdiction. */
export type OnlyFiles = Map<string, string[]>

async function loadOnlyFiles(listPath: string): Promise<OnlyFiles> {
  const raw = JSON.parse(await readFile(path.resolve(listPath), "utf8")) as unknown
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`--only-files ${listPath}: expected a non-empty JSON array`)
  }
  const known = new Set(SOURCE_DIRS.map((s) => s.jurisdiction))
  const byJurisdiction: OnlyFiles = new Map()
  for (const item of raw as Array<{ path?: unknown; jurisdiction?: unknown }>) {
    const filePath = typeof item.path === "string" ? item.path : ""
    const jurisdiction = typeof item.jurisdiction === "string" ? item.jurisdiction : ""
    if (!filePath || !known.has(jurisdiction)) {
      throw new Error(`--only-files ${listPath}: each entry needs path and a known jurisdiction`)
    }
    const list = byJurisdiction.get(jurisdiction) ?? []
    list.push(path.resolve(filePath))
    byJurisdiction.set(jurisdiction, list)
  }
  return byJurisdiction
}

function parseCliArgs(): {
  jurisdiction?: string
  dryRun: boolean
  updateJurisdictions: Set<string>
  onlyFilesPath?: string
  downloadsRoot?: string
  reportPath?: string
} {
  const args = process.argv.slice(2)
  let jurisdiction: string | undefined
  let dryRun = false
  let onlyFilesPath: string | undefined
  let downloadsRoot: string | undefined
  let reportPath: string | undefined

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === "--dry-run") {
      dryRun = true
    } else if (arg === "--only-files" && args[i + 1]) {
      onlyFilesPath = args[++i]
    } else if (arg.startsWith("--only-files=")) {
      onlyFilesPath = arg.slice("--only-files=".length)
    } else if (arg.startsWith("--downloads-root=")) {
      downloadsRoot = arg.slice("--downloads-root=".length)
    } else if (arg.startsWith("--report=")) {
      reportPath = arg.slice("--report=".length)
    } else if (arg === "--jurisdiction" && args[i + 1]) {
      jurisdiction = args[++i]
    } else if (arg.startsWith("--jurisdiction=")) {
      jurisdiction = arg.slice("--jurisdiction=".length)
    }
  }

  return {
    jurisdiction,
    dryRun,
    updateJurisdictions: parseUpdateJurisdictions(),
    onlyFilesPath,
    downloadsRoot,
    reportPath,
  }
}

function normalizeLawNameKey(naziv: string): string {
  return naziv.trim().toLowerCase()
}

function translateLawName(naziv: string): string {
  const key = normalizeLawNameKey(naziv)
  return LAW_NAME_TRANSLATIONS[key] ?? naziv
}

function detectLawCategory(naziv: string, kategorijaHeader?: string): string {
  const haystack = [naziv, kategorijaHeader ?? ""].join(" ").toLowerCase()

  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      return rule.category
    }
  }

  return "general"
}

function parseEffectiveDate(godina?: string): string | undefined {
  if (!godina) return undefined
  const m = /^(?:19|20)\d{2}$/.exec(godina.trim())
  if (!m) return undefined
  return `${m[0]}-01-01`
}

export function parseLawFile(content: string): ParsedLawFile | null {
  const text = content.replace(/^\ufeff/, "")
  const lines = text.split(/\r?\n/)
  const sepIdx = lines.findIndex((line) => line.trim() === "---")

  if (sepIdx < 0) return null

  const headerLines = lines.slice(0, sepIdx)
  const body = lines.slice(sepIdx + 1).join("\n").trim()

  let naziv = ""
  let url = ""
  let kategorija: string | undefined
  let godina: string | undefined

  for (const line of headerLines) {
    const m = /^([^:]+):\s*(.*)$/.exec(line)
    if (!m) continue
    const key = m[1].trim()
    const value = m[2].trim()
    if (key === "Naziv") naziv = value
    else if (key === "URL") url = value
    else if (key === "Kategorija") kategorija = value
    else if (key === "Godina") godina = value
  }

  if (!naziv || !url || !body) return null

  return { naziv, url, kategorija, godina, body }
}

function chunkText(body: string, maxLen = 2000): string[] {
  const paragraphs = body.split(/\n\n+/).map((p) => p.trim()).filter(Boolean)
  if (paragraphs.length === 0) return []

  const chunks: string[] = []
  let current = ""

  for (const para of paragraphs) {
    if (para.length > maxLen) {
      if (current) {
        chunks.push(current)
        current = ""
      }
      for (let i = 0; i < para.length; i += maxLen) {
        chunks.push(para.slice(i, i + maxLen))
      }
      continue
    }

    const candidate = current ? `${current}\n\n${para}` : para
    if (candidate.length <= maxLen) {
      current = candidate
    } else {
      if (current) chunks.push(current)
      current = para
    }
  }

  if (current) chunks.push(current)
  return chunks
}

export function fileToArticles(
  parsed: ParsedLawFile,
  jurisdiction: string,
): LegalArticleInput[] {
  const chunks = chunkText(parsed.body)
  const lawCategory = detectLawCategory(parsed.naziv, parsed.kategorija)
  const lawName = translateLawName(parsed.naziv)
  const effectiveDate = parseEffectiveDate(parsed.godina)

  return chunks.map((chunk, i) => ({
    jurisdiction,
    law_name: lawName,
    law_name_local: parsed.naziv,
    law_category: lawCategory,
    article_num: String(i + 1),
    text: chunk,
    text_local: chunk,
    source_url: parsed.url,
    ...(effectiveDate ? { effective_date: effectiveDate } : {}),
  }))
}

async function collectTxtFiles(
  root: string,
  dirPath: string,
  recursive: boolean,
): Promise<string[]> {
  const absDir = path.join(root, dirPath)
  const results: string[] = []

  async function walk(current: string): Promise<void> {
    let entries
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        if (recursive) await walk(full)
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".txt")) {
        results.push(full)
      }
    }
  }

  await walk(absDir)
  return results.sort()
}

type JurisdictionStats = {
  files: number
  skipped: number
  keptActs: number
  refused: Record<string, number>
  rows: number
}

function emptyStats(): JurisdictionStats {
  return { files: 0, skipped: 0, keptActs: 0, refused: {}, rows: 0 }
}

/** Read and parse every file, then cut each jurisdiction's acts into article rows. */
async function discoverAndCut(
  root: string,
  sources: SourceDir[],
  onlyFiles?: OnlyFiles,
): Promise<{ rows: ArticleRow[]; refused: Map<string, Refusal[]>; stats: Map<string, JurisdictionStats> }> {
  const filesByJurisdiction = new Map<string, CutFile[]>()
  const stats = new Map<string, JurisdictionStats>()
  const doneJurisdictions = new Set<string>()

  for (const source of sources) {
    if (onlyFiles && doneJurisdictions.has(source.jurisdiction)) continue
    doneJurisdictions.add(source.jurisdiction)
    const files = onlyFiles
      ? [...(onlyFiles.get(source.jurisdiction) ?? [])].sort()
      : await collectTxtFiles(root, source.dir, source.recursive)
    const jStats = stats.get(source.jurisdiction) ?? emptyStats()
    const cutFiles = filesByJurisdiction.get(source.jurisdiction) ?? []

    for (const filePath of files) {
      let content: string
      try {
        content = await readFile(filePath, "utf8")
      } catch {
        jStats.skipped += 1
        // eslint-disable-next-line no-console
        console.warn(`⚠ skip (read error): ${path.relative(root, filePath)}`)
        continue
      }

      const parsed = parseLawFile(content)
      if (!parsed) {
        jStats.skipped += 1
        // eslint-disable-next-line no-console
        console.warn(`⚠ skip (invalid format): ${path.relative(root, filePath)}`)
        continue
      }

      // The 2,000-character chunks are the cutter's input only; they are never stored.
      const chunks = fileToArticles(parsed, source.jurisdiction)
      if (chunks.length === 0) {
        jStats.skipped += 1
        // eslint-disable-next-line no-console
        console.warn(`⚠ skip (empty body): ${path.relative(root, filePath)}`)
        continue
      }

      jStats.files += 1
      cutFiles.push({ file: path.relative(root, filePath), title: parsed.naziv, chunks })
    }

    filesByJurisdiction.set(source.jurisdiction, cutFiles)
    stats.set(source.jurisdiction, jStats)
  }

  const rows: ArticleRow[] = []
  const refused = new Map<string, Refusal[]>()
  for (const [jurisdiction, files] of filesByJurisdiction) {
    if (!isJurisdictionId(jurisdiction)) throw new Error(`no cutter configuration for ${jurisdiction}`)
    const started = Date.now()
    const result = await cutJurisdiction(jurisdiction, files, articleRowId)
    const jStats = stats.get(jurisdiction) ?? emptyStats()
    jStats.keptActs = result.keptActs
    jStats.rows = result.rows.length
    for (const refusal of result.refused) {
      jStats.refused[refusal.reason] = (jStats.refused[refusal.reason] ?? 0) + 1
    }
    // A spread of a whole jurisdiction overflows the call stack.
    for (const row of result.rows) rows.push(row)
    refused.set(jurisdiction, result.refused)
    // eslint-disable-next-line no-console
    console.log(
      `✂ ${jurisdiction}: ${files.length} acts → ${result.keptActs} kept, ` +
        `${result.refused.length} refused, ${result.rows.length} article rows ` +
        `(${Math.round((Date.now() - started) / 1000)} s)`,
    )
  }

  return { rows, refused, stats }
}

function printStats(stats: Map<string, JurisdictionStats>, refused: Map<string, Refusal[]>): void {
  const entries = [...stats.entries()].sort(([a], [b]) => a.localeCompare(b))
  for (const [jurisdiction, s] of entries) {
    if (s.files === 0 && s.skipped === 0) continue
    const reasons = Object.entries(s.refused)
      .sort((a, b) => b[1] - a[1])
      .map(([reason, n]) => `${reason} ${n}`)
      .join(", ")
    // eslint-disable-next-line no-console
    console.log(
      `${jurisdiction}: ${s.files} files → ${s.keptActs} acts kept, ${s.rows} article rows` +
        (reasons ? `; refused: ${reasons}` : "") +
        (s.skipped > 0 ? ` (${s.skipped} files skipped)` : ""),
    )
  }
  for (const [jurisdiction, list] of [...refused.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    for (const refusal of list) {
      // eslint-disable-next-line no-console
      console.log(`✗ refused ${jurisdiction} / ${refusal.reason} / ${refusal.title} / ${refusal.file}`)
    }
  }
}

type DryRunJurisdiction = {
  files: number
  acts_kept: number
  acts_refused: number
  refused_by_reason: Record<string, number>
  article_rows: number
  ids_existing_same_text: number
  ids_would_overwrite: number
  /** Produced ids stored under another title: the upsert would overwrite and rename them. */
  ids_stored_under_other_title: number
  ids_new: number
  titles_in_run_with_stored_rows: number
  stored_rows_under_run_titles: number
  ids_would_be_orphaned: number
  /** New ids whose insert unique_article / unique_article_text would refuse while the stored row is there. */
  inserts_blocked_by_stored_row: number
  stored_rows_under_refused_titles: number
}

/** Ids go 100 to a request: a longer id filter overflows the URL. */
const ID_BATCH = 100

/**
 * 1,024 id ranges by the first three hex digits of the uuid, each served by
 * the primary key. Titles never travel in a URL: some downloaded titles are
 * whole paragraphs, and a title filter past the URL limit fails (414).
 */
function idRanges(parts = 1024): Array<[string, string | null]> {
  const width = 4096 / parts
  const ranges: Array<[string, string | null]> = []
  for (let k = 0; k < parts; k += 1) {
    const lo = (k * width).toString(16).padStart(3, "0")
    const hi = k + 1 < parts ? ((k + 1) * width).toString(16).padStart(3, "0") : null
    ranges.push([`${lo}00000-0000-0000-0000-000000000000`, hi ? `${hi}00000-0000-0000-0000-000000000000` : null])
  }
  return ranges
}

type StoredRow = { id: string; jurisdiction: string; law_name_local: string; article_num: string; paragraph_num: string | null }

/** The unique_article_text expression: md5(btrim(regexp_replace(text_local, '[[:space:]]+', ' ', 'g'))). */
function uniqueTextHash(text: string | null): string {
  return createHash("md5").update((text ?? "").replace(/[ \t\n\v\f\r]+/g, " ").replace(/^ +| +$/g, "")).digest("hex")
}

/**
 * Read-only comparison with the stored corpus. Selects only: the key columns
 * of every stored row (by id range), then the text of the ones a produced
 * row meets. No embedding
 * call, no upsert, no linker.
 */
async function dryRunCompare(
  rows: ArticleRow[],
  refused: Map<string, Refusal[]>,
  stats: Map<string, JurisdictionStats>,
): Promise<Record<string, DryRunJurisdiction>> {
  const { supabaseAdmin } = await import("../lib/supabase/admin")
  // legal_articles is not in the generated client types; selects only.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseAdmin as unknown as { from: (table: string) => any }

  /** The key columns of every stored row, read once by id range. Selects only. */
  async function storedKeys(): Promise<Map<string, StoredRow[]>> {
    const byJurisdiction = new Map<string, StoredRow[]>()
    for (const [lo, hi] of idRanges()) {
      for (let offset = 0; ; offset += 1000) {
        let query = db
          .from("legal_articles")
          .select("id, jurisdiction, law_name_local, article_num, paragraph_num")
          .gte("id", lo)
        if (hi) query = query.lt("id", hi)
        const { data, error } = await query.order("id").range(offset, offset + 999)
        if (error) throw error
        for (const row of data ?? []) {
          const list = byJurisdiction.get(String(row.jurisdiction)) ?? []
          list.push({ ...row, id: String(row.id) } as StoredRow)
          byJurisdiction.set(String(row.jurisdiction), list)
        }
        if ((data ?? []).length < 1000) break
      }
    }
    return byJurisdiction
  }

  async function textsOf(ids: string[]): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>()
    for (let i = 0; i < ids.length; i += ID_BATCH) {
      const { data, error } = await db
        .from("legal_articles")
        .select("id, text_local, text")
        .in("id", ids.slice(i, i + ID_BATCH))
      if (error) throw error
      for (const row of data ?? []) out.set(String(row.id), (row.text_local as string | null) ?? (row.text as string | null) ?? null)
    }
    return out
  }

  async function existingIds(ids: string[]): Promise<Set<string>> {
    const out = new Set<string>()
    for (let i = 0; i < ids.length; i += ID_BATCH) {
      const { data, error } = await db.from("legal_articles").select("id").in("id", ids.slice(i, i + ID_BATCH))
      if (error) throw error
      for (const row of data ?? []) out.add(String(row.id))
    }
    return out
  }

  const allStored = await storedKeys()
  // eslint-disable-next-line no-console
  console.log(`stored keys read: ${[...allStored.values()].reduce((n, list) => n + list.length, 0)} rows`)
  const out: Record<string, DryRunJurisdiction> = {}
  for (const jurisdiction of [...stats.keys()].sort()) {
    const produced = rows.filter((row) => row.jurisdiction === jurisdiction)
    const runTitles = [...new Set(produced.map((row) => row.law_name_local))]
    const runTitleSet = new Set(runTitles)
    const refusedTitles = new Set(
      (refused.get(jurisdiction) ?? []).map((r) => r.title).filter((title) => !runTitleSet.has(title)),
    )
    const storedAll = allStored.get(jurisdiction) ?? []
    const stored = storedAll.filter((row) => runTitleSet.has(row.law_name_local))
    const storedById = new Map(stored.map((row) => [row.id, row]))
    const producedIds = new Set(produced.map((row) => row.id))
    const keyOf = (row: { law_name_local: string; article_num: string; paragraph_num: string | null }) =>
      [row.law_name_local, row.article_num, row.paragraph_num ?? "\u0000"].join("\u0001")

    const existing = produced.filter((row) => storedById.has(row.id))
    const notUnderTitle = produced.filter((row) => !storedById.has(row.id))
    const elsewhere = await existingIds(notUnderTitle.map((row) => row.id))
    const fresh = notUnderTitle.filter((row) => !elsewhere.has(row.id))
    const storedByKey = new Map<string, StoredRow[]>()
    for (const row of stored) {
      if (producedIds.has(row.id)) continue
      const list = storedByKey.get(keyOf(row)) ?? []
      list.push(row)
      storedByKey.set(keyOf(row), list)
    }
    const meeting = fresh.filter((row) => storedByKey.has(keyOf(row)))
    const needText = new Set<string>(existing.map((row) => row.id))
    for (const row of meeting) if (row.paragraph_num == null) for (const s of storedByKey.get(keyOf(row)) ?? []) needText.add(s.id)
    const texts = await textsOf([...needText])

    let same = 0
    let overwrite = 0
    for (const row of existing) {
      const raw = texts.get(row.id) ?? ""
      if (createHash("sha256").update(raw).digest("hex") === hashArticleText(row as unknown as LegalArticleInput)) same += 1
      else overwrite += 1
    }
    let blocked = 0
    for (const row of meeting) {
      const others = storedByKey.get(keyOf(row)) ?? []
      if (row.paragraph_num != null) blocked += 1
      else if (others.some((s) => uniqueTextHash(texts.get(s.id) ?? null) === uniqueTextHash(row.text_local))) blocked += 1
    }
    const titlesWithRows = new Set(stored.map((row) => row.law_name_local))
    const orphaned = stored.filter((row) => !producedIds.has(row.id)).length
    const underRefused = storedAll.filter((row) => refusedTitles.has(row.law_name_local)).length

    const s = stats.get(jurisdiction) ?? emptyStats()
    out[jurisdiction] = {
      files: s.files,
      acts_kept: s.keptActs,
      acts_refused: (refused.get(jurisdiction) ?? []).length,
      refused_by_reason: s.refused,
      article_rows: produced.length,
      ids_existing_same_text: same,
      ids_would_overwrite: overwrite,
      ids_stored_under_other_title: elsewhere.size,
      ids_new: fresh.length,
      titles_in_run_with_stored_rows: titlesWithRows.size,
      stored_rows_under_run_titles: stored.length,
      ids_would_be_orphaned: orphaned,
      inserts_blocked_by_stored_row: blocked,
      stored_rows_under_refused_titles: underRefused,
    }
    // eslint-disable-next-line no-console
    console.log(`DRY_RUN ${jurisdiction} ${JSON.stringify(out[jurisdiction])}`)
  }
  return out
}

export async function ingestDownloadedLaws(options?: {
  jurisdiction?: string
  dryRun?: boolean
  updateJurisdictions?: Set<string>
  onlyFiles?: OnlyFiles
  downloadsRoot?: string
  reportPath?: string
}): Promise<IngestLawStats | void> {
  const jurisdictionFilter = options?.jurisdiction
  const dryRun = options?.dryRun ?? false
  const root = options?.downloadsRoot ? path.resolve(options.downloadsRoot) : REPO_ROOT
  const updateJurisdictions =
    options?.updateJurisdictions ?? parseUpdateJurisdictions()
  const isUpdateMode = updateJurisdictions.size > 0

  let sources = SOURCE_DIRS
  if (isUpdateMode) {
    sources = SOURCE_DIRS.filter((s) => updateJurisdictions.has(s.jurisdiction))
  } else if (jurisdictionFilter) {
    sources = SOURCE_DIRS.filter((s) => s.jurisdiction === jurisdictionFilter)
  }

  if (sources.length === 0) {
    throw new Error(
      `No source directories for requested jurisdiction(s). ` +
        `Valid: ${[...new Set(SOURCE_DIRS.map((s) => s.jurisdiction))].join(", ")}`,
    )
  }

  // eslint-disable-next-line no-console
  console.log(
    `📂 Scanning ${sources.length} source folder(s) under ${root}` +
      (isUpdateMode
        ? ` (update mode: ${[...updateJurisdictions].sort().join(", ")})`
        : jurisdictionFilter
          ? ` (jurisdiction: ${jurisdictionFilter})`
          : "") +
      (dryRun ? " [dry-run]" : ""),
  )

  if (options?.onlyFiles) {
    const wanted = options.onlyFiles
    sources = sources.filter((s) => wanted.has(s.jurisdiction))
  }

  const { rows, refused, stats } = await discoverAndCut(root, sources, options?.onlyFiles)
  printStats(stats, refused)

  if (dryRun) {
    const report = await dryRunCompare(rows, refused, stats)
    if (options?.reportPath) {
      await writeFile(
        options.reportPath,
        JSON.stringify({ created: new Date().toISOString(), root, jurisdictions: report, refused: Object.fromEntries(refused) }, null, 1),
        { flag: "wx" },
      )
      // eslint-disable-next-line no-console
      console.log(`report: ${options.reportPath}`)
    }
    return
  }

  if (rows.length === 0) {
    // eslint-disable-next-line no-console
    console.log(
      "\nNo article rows. Run download scripts first, e.g.:\n" +
        "  python scripts/download-serbia-laws.py --max-laws 3",
    )
    return
  }

  const duplicateIds = rows.length - new Set(rows.map((row) => row.id)).size
  if (duplicateIds > 0) throw new Error(`${duplicateIds} duplicate row ids; nothing written`)

  if (!process.env.OPENAI_API_KEY) {
    throw new Error("Missing OPENAI_API_KEY env var.")
  }

  const existingTotal = await checkExisting()
  // eslint-disable-next-line no-console
  console.log(`\nExisting total: ${existingTotal}`)

  const ingestStats: IngestLawStats = {
    new: 0,
    updated: 0,
    unchanged: 0,
    failed: 0,
  }

  const existingHashes = isUpdateMode
    ? await loadExistingArticleHashes(updateJurisdictions)
    : null

  const jurisdictionSet = new Set<string>()
  const succeededByJurisdiction = new Map<string, number>()
  let succeeded = 0
  const linkedActs: Array<{
    jurisdiction: string
    law_name_local: string
    article_num: string
    paragraph_num?: string | null
    text_local?: string | null
  }> = []

  for (const article of rows) {
    if (isUpdateMode && !updateJurisdictions.has(article.jurisdiction)) {
      continue
    }

    jurisdictionSet.add(article.jurisdiction)

    const id = article.id
    const input = article as unknown as LegalArticleInput
    const contentHash = hashArticleText(input)
    const hadPrior = isUpdateMode && (existingHashes?.has(id) ?? false)

    if (isUpdateMode && existingHashes) {
      const priorHash = existingHashes.get(id)
      if (priorHash !== undefined && priorHash === contentHash) {
        ingestStats.unchanged += 1
        continue
      }
    }

    try {
      const embedding = await embed(input)

      const payload = {
        id,
        jurisdiction: article.jurisdiction,
        law_name: article.law_name,
        law_name_local: article.law_name_local,
        law_category: article.law_category,
        article_num: article.article_num,
        paragraph_num: article.paragraph_num,
        amending_act: article.amending_act,
        is_excerpt: article.is_excerpt,
        text: article.text,
        text_local: article.text_local,
        embedding,
        source_url: article.source_url,
        effective_date: article.effective_date,
      }

      const { supabaseAdmin } = await import("../lib/supabase/admin")
      const { error } = await supabaseAdmin.from("legal_articles").upsert(payload, {
        onConflict: "id",
        ...(isUpdateMode ? {} : { ignoreDuplicates: true }),
      })

      if (error) throw error

      if (isUpdateMode) {
        if (hadPrior) {
          ingestStats.updated += 1
        } else {
          ingestStats.new += 1
        }
        existingHashes?.set(id, contentHash)
      }

      succeeded += 1
      linkedActs.push({
        jurisdiction: article.jurisdiction,
        law_name_local: article.law_name_local,
        article_num: article.article_num,
        paragraph_num: article.paragraph_num,
        text_local: article.text_local,
      })
      succeededByJurisdiction.set(
        article.jurisdiction,
        (succeededByJurisdiction.get(article.jurisdiction) ?? 0) + 1,
      )
      const marker = isUpdateMode && hadPrior ? "↻" : "✓"
      // eslint-disable-next-line no-console
      console.log(
        `${marker} ${article.jurisdiction} / ${article.law_name_local} / ${article.article_num}` +
          (article.paragraph_num ? ` §${article.paragraph_num}` : ""),
      )
    } catch (err) {
      if (isUpdateMode) ingestStats.failed += 1
      // eslint-disable-next-line no-console
      console.error(
        `Error: ${article.jurisdiction} / ${article.law_name_local} / ${article.article_num}`,
        err,
      )
    }

    await sleep(200)
  }

  if (linkedActs.length > 0) {
    const { linkIngestedActs } = await import("../lib/legalActParent")
    await linkIngestedActs(linkedActs)
  }

  const jurisdictionOrder = [...succeededByJurisdiction.keys()].sort((a, b) =>
    a.localeCompare(b),
  )
  // eslint-disable-next-line no-console
  console.log("✅ Ingest summary (succeeded per jurisdiction):")
  for (const j of jurisdictionOrder) {
    // eslint-disable-next-line no-console
    console.log(`  ${j}: ${succeededByJurisdiction.get(j) ?? 0}`)
  }
  // eslint-disable-next-line no-console
  console.log(`✅ Total: ${succeeded} articles (${jurisdictionSet.size} jurisdictions)`)

  if (isUpdateMode) {
    // eslint-disable-next-line no-console
    console.log(
      `♻️  Update stats: ${ingestStats.new} new, ${ingestStats.updated} updated, ` +
        `${ingestStats.unchanged} unchanged, ${ingestStats.failed} failed`,
    )
    emitIngestLawStats(ingestStats)
    return ingestStats
  }
}

async function main() {
  const { jurisdiction, dryRun, updateJurisdictions, onlyFilesPath, downloadsRoot, reportPath } = parseCliArgs()
  const onlyFiles = onlyFilesPath ? await loadOnlyFiles(onlyFilesPath) : undefined
  await ingestDownloadedLaws({ jurisdiction, dryRun, updateJurisdictions, onlyFiles, downloadsRoot, reportPath })
}

if (process.argv[1]?.includes("ingest-downloaded-laws")) {
  main().catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err)
    process.exitCode = 1
  })
}

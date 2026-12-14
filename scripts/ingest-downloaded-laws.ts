/**
 * Ingest downloaded law text into legal_articles.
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
import { readdir, readFile } from "fs/promises"
import path from "path"

import dotenv from "dotenv"

import {
  type LegalArticleInput,
  checkExisting,
  embed,
  sleep,
  stableIdForArticle,
} from "./ingest-legal-texts"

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
} {
  const args = process.argv.slice(2)
  let jurisdiction: string | undefined
  let dryRun = false
  let onlyFilesPath: string | undefined

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === "--dry-run") {
      dryRun = true
    } else if (arg === "--only-files" && args[i + 1]) {
      onlyFilesPath = args[++i]
    } else if (arg.startsWith("--only-files=")) {
      onlyFilesPath = arg.slice("--only-files=".length)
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
  dirPath: string,
  recursive: boolean,
): Promise<string[]> {
  const absDir = path.join(REPO_ROOT, dirPath)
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

type FileStats = {
  files: number
  chunks: number
  skipped: number
}

async function discoverAndParse(
  sources: SourceDir[],
  onlyFiles?: OnlyFiles,
): Promise<{ articles: LegalArticleInput[]; stats: Map<string, FileStats> }> {
  const articles: LegalArticleInput[] = []
  const stats = new Map<string, FileStats>()
  const doneJurisdictions = new Set<string>()

  for (const source of sources) {
    if (onlyFiles && doneJurisdictions.has(source.jurisdiction)) continue
    doneJurisdictions.add(source.jurisdiction)
    const files = onlyFiles
      ? [...(onlyFiles.get(source.jurisdiction) ?? [])].sort()
      : await collectTxtFiles(source.dir, source.recursive)
    const jStats = stats.get(source.jurisdiction) ?? {
      files: 0,
      chunks: 0,
      skipped: 0,
    }

    for (const filePath of files) {
      let content: string
      try {
        content = await readFile(filePath, "utf8")
      } catch {
        jStats.skipped += 1
        // eslint-disable-next-line no-console
        console.warn(`⚠ skip (read error): ${path.relative(REPO_ROOT, filePath)}`)
        continue
      }

      const parsed = parseLawFile(content)
      if (!parsed) {
        jStats.skipped += 1
        // eslint-disable-next-line no-console
        console.warn(`⚠ skip (invalid format): ${path.relative(REPO_ROOT, filePath)}`)
        continue
      }

      const fileArticles = fileToArticles(parsed, source.jurisdiction)
      if (fileArticles.length === 0) {
        jStats.skipped += 1
        // eslint-disable-next-line no-console
        console.warn(`⚠ skip (empty body): ${path.relative(REPO_ROOT, filePath)}`)
        continue
      }

      jStats.files += 1
      jStats.chunks += fileArticles.length
      articles.push(...fileArticles)
    }

    stats.set(source.jurisdiction, jStats)
  }

  return { articles, stats }
}

function printStats(stats: Map<string, FileStats>, dryRun: boolean): void {
  let totalFiles = 0
  let totalChunks = 0
  let totalSkipped = 0

  const entries = [...stats.entries()].sort(([a], [b]) => a.localeCompare(b))
  for (const [jurisdiction, s] of entries) {
    if (s.files === 0 && s.skipped === 0) continue
    // eslint-disable-next-line no-console
    console.log(
      `${jurisdiction}: ${s.files} files → ${s.chunks} chunks` +
        (s.skipped > 0 ? ` (${s.skipped} skipped)` : ""),
    )
    totalFiles += s.files
    totalChunks += s.chunks
    totalSkipped += s.skipped
  }

  // eslint-disable-next-line no-console
  console.log(
    `\nTotal: ${totalFiles} files, ${totalChunks} chunks` +
      (totalSkipped > 0 ? `, ${totalSkipped} skipped` : "") +
      (dryRun ? " (dry-run, no ingest)" : ""),
  )
}

export async function ingestDownloadedLaws(options?: {
  jurisdiction?: string
  dryRun?: boolean
  updateJurisdictions?: Set<string>
  onlyFiles?: OnlyFiles
}): Promise<IngestLawStats | void> {
  const jurisdictionFilter = options?.jurisdiction
  const dryRun = options?.dryRun ?? false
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
    `📂 Scanning ${sources.length} source folder(s)` +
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

  const { articles, stats } = await discoverAndParse(sources, options?.onlyFiles)

  if (articles.length === 0) {
    // eslint-disable-next-line no-console
    console.log(
      "\nNo .txt law files found. Run download scripts first, e.g.:\n" +
        "  python scripts/download-serbia-laws.py --max-laws 3",
    )
    printStats(stats, dryRun)
    return
  }

  printStats(stats, dryRun)

  if (dryRun) return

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

  for (const article of articles) {
    if (isUpdateMode && !updateJurisdictions.has(article.jurisdiction)) {
      continue
    }

    jurisdictionSet.add(article.jurisdiction)

    const id = stableIdForArticle(article)
    const contentHash = hashArticleText(article)
    const hadPrior = isUpdateMode && (existingHashes?.has(id) ?? false)

    if (isUpdateMode && existingHashes) {
      const priorHash = existingHashes.get(id)
      if (priorHash !== undefined && priorHash === contentHash) {
        ingestStats.unchanged += 1
        // eslint-disable-next-line no-console
        console.log(
          `○ unchanged ${article.jurisdiction} / ${article.law_name_local} / ${article.article_num}`,
        )
        continue
      }
    }

    try {
      const embedding = await embed(article)

      const payload = {
        id,
        jurisdiction: article.jurisdiction,
        law_name: article.law_name,
        law_name_local: article.law_name_local,
        law_category: article.law_category,
        article_num: article.article_num,
        paragraph_num: article.paragraph_num ?? null,
        text: article.text,
        text_local: article.text_local ?? null,
        embedding,
        source_url: article.source_url ?? null,
        effective_date: article.effective_date ?? null,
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
        paragraph_num: article.paragraph_num ?? null,
        text_local: article.text_local ?? null,
      })
      succeededByJurisdiction.set(
        article.jurisdiction,
        (succeededByJurisdiction.get(article.jurisdiction) ?? 0) + 1,
      )
      const marker = isUpdateMode && hadPrior ? "↻" : "✓"
      // eslint-disable-next-line no-console
      console.log(
        `${marker} ${article.jurisdiction} / ${article.law_name_local} / ${article.article_num}`,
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
  const { jurisdiction, dryRun, updateJurisdictions, onlyFilesPath } = parseCliArgs()
  const onlyFiles = onlyFilesPath ? await loadOnlyFiles(onlyFilesPath) : undefined
  await ingestDownloadedLaws({ jurisdiction, dryRun, updateJurisdictions, onlyFiles })
}

if (process.argv[1]?.includes("ingest-downloaded-laws")) {
  main().catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err)
    process.exitCode = 1
  })
}

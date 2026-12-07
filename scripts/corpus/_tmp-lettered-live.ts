/**
 * READ-ONLY. Live state of the 208 rows the 2026-12-02 backfill left alone:
 * what article_num holds, what the heading in text_local reads, which
 * lettered forms exist across the corpus, and which live SQL touches
 * article_num, a heading word or is_excerpt.
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })
const EXCL = path.join(process.cwd(), "scripts", "out", "excerpt-backfill-excluded-2026-12-02.jsonl")

async function main() {
  const ids = fs.readFileSync(EXCL, "utf8").trim().split("\n").map((l) => JSON.parse(l).id)
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  await c.query("SET statement_timeout = '600s'")
  console.log("probe \\d works:", (await c.query(`select '133c' ~ '^\\d+[a-z]$' ok`)).rows[0])

  const rows = (
    await c.query(
      `select id, jurisdiction, law_name_local, article_num, is_excerpt,
              text <> coalesce(text_local, '') curated,
              substring(coalesce(text_local, '') from '(?:Član|Члан|Članak|Чланак)\\s+(\\d{1,4}(?:\\s*\\.?\\s*[[:alpha:]]{1,2}(?![[:alpha:]]))?\\.?)') head_raw,
              left(regexp_replace(coalesce(text_local, ''), '\\s+', ' ', 'g'), 100) start
         from legal_articles where id = any($1::uuid[])`,
      [ids],
    )
  ).rows
  console.log("rows found:", rows.length, "of", ids.length)
  const tally = (f: (r: any) => string) => rows.reduce((m: any, r) => ((m[f(r)] = (m[f(r)] ?? 0) + 1), m), {})
  const shape = (s: string | null) =>
    s == null ? "null" : s.trim().replace(/[0-9]+/g, "#").replace(/[a-z]/g, "l").replace(/[а-яђјљњћџ]/g, "ц").replace(/\s/g, "_")
  console.log("article_num shape:", tally((r) => shape(r.article_num)))
  console.log("heading shape:", tally((r) => shape(r.head_raw)))
  console.log("is_excerpt:", tally((r) => String(r.is_excerpt)), "curated:", tally((r) => String(r.curated)))
  const squash = (s: string) => s.replace(/[\s.]/g, "").toLowerCase()
  const agree = rows.filter((r) => r.head_raw != null && squash(r.head_raw) === squash(r.article_num))
  const disagree = rows.filter((r) => !agree.includes(r))
  console.log("heading == article_num once dots/spaces removed:", agree.length, tally.call(null, () => "") && "")
  console.log("  by law:", agree.reduce((m: any, r) => ((m[`${r.jurisdiction} | ${r.law_name_local}`] = (m[`${r.jurisdiction} | ${r.law_name_local}`] ?? 0) + 1), m), {}))
  console.log("disagree:", disagree.length)
  for (const r of disagree) console.log("  ", r.id, r.jurisdiction, r.law_name_local.slice(0, 32), JSON.stringify(r.article_num), JSON.stringify(r.head_raw), "|", r.start.slice(0, 80))

  const sib = (
    await c.query(
      `select count(*) n, count(b.id) with_bare_sibling
         from legal_articles a
         left join lateral (select b.id from legal_articles b
                             where b.jurisdiction = a.jurisdiction and b.law_name_local = a.law_name_local
                               and b.article_num = substring(a.article_num from '^\\d+') limit 1) b on true
        where a.id = any($1::uuid[]) and a.article_num ~ '^\\d+[^0-9]'`,
      [ids],
    )
  ).rows[0]
  console.log("lettered rows with a bare-number row in the same law:", sib)

  const forms = (
    await c.query(
      `select jurisdiction,
              case when article_num ~ '^\\d+[a-z]$' then '#l'
                   when article_num ~ '^\\d+\\.[a-z]$' then '#.l'
                   when article_num ~ '^\\d+[а-яђјљњћџ]$' then '#ц'
                   when article_num ~ '^\\d+[A-Z]$' then '#L'
                   else 'other' end f,
              is_excerpt, count(*)::int n
         from legal_articles where article_num ~ '^\\d+\\.?[^0-9.]' group by 1, 2, 3 order by 1, 2, 3`,
    )
  ).rows
  console.log("corpus lettered article_num:")
  for (const f of forms) console.log("  ", f.jurisdiction.padEnd(12), f.f.padEnd(6), String(f.is_excerpt).padEnd(6), f.n)

  const fns = (
    await c.query(
      `select p.proname, pg_get_function_identity_arguments(p.oid) args, pg_get_functiondef(p.oid) def
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prokind in ('f', 'p')
          and pg_get_functiondef(p.oid) ~* '(Član|Članak|Члан|člen|article_num|is_excerpt)'`,
    )
  ).rows
  console.log("live functions touching article_num / heading words / is_excerpt:")
  for (const f of fns) {
    const lines = (f.def as string).split("\n").filter((l) => /article_num|is_excerpt|Član|Члан|člen/i.test(l)).map((l) => l.trim())
    console.log("  ", f.proname, `(${f.args.slice(0, 70)})`)
    for (const l of lines) console.log("       ", l.slice(0, 160))
  }
  const trg = (await c.query(`select pg_get_triggerdef(oid) def from pg_trigger where tgrelid = 'public.legal_articles'::regclass and not tgisinternal`)).rows
  console.log("triggers on legal_articles:", trg.map((t) => t.def))
  await c.end()
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

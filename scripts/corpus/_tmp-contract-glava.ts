/**
 * READ-ONLY. Chapter headings ("Glava XII …", "Глава XII …", "XI. poglavje: …") stored inside the
 * obligations acts' special-part articles, with the article they open. Bounds each contract chapter
 * exactly, instead of by the next definition article. Also reads a few named articles to verify them.
 */
import path from "path"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })

const ACTS: Array<[string, string]> = [
  ["serbia", "ЗАКОН о облигационим односима"],
  ["croatia", "Zakon o obveznim odnosima"],
  ["bih_fbih", "Zakon o obligacionim odnosima FBiH – neslužbeni%"],
  ["bih_rs", "Zakon o obligacionim odnosima RS – neslužbeni%"],
  ["montenegro", "ZAKON O OBLIGACIONIM ODNOSIMA"],
  ["slovenia", "Obligacijski zakonik (OZ)"],
]
const HEAD = `((?:Glava|GLAVA|Глава|ГЛАВА)[[:space:]]+[IVXLC]+\\.?[[:space:]]+[^[:lower:]]{3,60}|[IVXLC]+\\.[[:space:]]+poglavje:[[:space:]]+[^[:lower:]]{3,70})`
const CHECK: Array<[string, string, string]> = [
  ["slovenia", "Obligacijski zakonik (OZ)", "587"],
  ["slovenia", "Zakon o delovnih razmerjih (ZDR-1)", "31"],
  ["serbia", "ЗАКОН о раду", "33"],
  ["bih_rs", "Закон о раду", "35"],
  ["croatia", "Zakon o radu", "15"],
  ["serbia", "ЗАКОН о заштити пословне тајне", "1"],
  ["slovenia", "Zakon o poslovni skrivnosti (ZPosS)", "2"],
  ["croatia", "Zakon o zaštiti neobjavljenih informacija s tržišnom vrijednosti", "1"],
  ["croatia", "Zakon o zakupu i kupoprodaji poslovnoga prostora", "1"],
  ["slovenia", "Stanovanjski zakon (SZ-1)", "83"],
  ["serbia", "ЗАКОН о становању", "1"],
]

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  await c.query("SET statement_timeout = '600s'")
  for (const [j, law] of ACTS) {
    const rows = (
      await c.query(
        `select article_num, substring(regexp_replace(coalesce(text_local, ''), '\\s+', ' ', 'g') from $3) h
           from legal_articles
          where jurisdiction = $1 and law_name_local like $2
            and nullif(substring(article_num from '^[0-9]+'), '')::int >= 400
            and regexp_replace(coalesce(text_local, ''), '\\s+', ' ', 'g') ~ $3
          order by nullif(substring(article_num from '^[0-9]+'), '')::int, article_num`,
        [j, law, HEAD],
      )
    ).rows
    console.log(`\n== ${j} | ${law.slice(0, 50)} | ${rows.length} chapter headings from čl. 400`)
    console.log("  " + rows.map((r) => `${r.article_num}: ${String(r.h).trim().slice(0, 48)}`).join("\n  "))
  }
  console.log("\n== named articles")
  for (const [j, law, art] of CHECK) {
    const r = (
      await c.query(
        `select article_num, is_excerpt, left(regexp_replace(coalesce(text_local, ''), '\\s+', ' ', 'g'), 150) s, count(*) over () n
           from legal_articles where jurisdiction = $1 and law_name_local = $2 and article_num = $3`,
        [j, law, art],
      )
    ).rows
    console.log(`  ${j} | ${law.slice(0, 45)} čl. ${art}: ${r.length ? `${r[0].s}${r[0].is_excerpt ? " [EXCERPT]" : ""}${r.length > 1 ? ` (+${r.length - 1} rows)` : ""}` : "NOT STORED"}`)
  }
  await c.end()
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

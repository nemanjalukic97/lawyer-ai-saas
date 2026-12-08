/**
 * READ-ONLY. Contract chapters of the stored obligations acts, read from their own text:
 * every article whose text_local opens a contract definition ("Ugovorom o …", "Уговором о …",
 * "S … pogodbo se …", "Z … pogodbo se …") within its first 400 characters, in article order.
 * A type's chapter runs from its definition article to the next definition article − 1.
 * Also prints the employment-contract articles of each labour act ("ugovor o radu" / "pogodba o zaposlitvi"
 * in a heading or the first 200 characters) and the first articles of the trade-secret acts.
 */
import path from "path"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })

const OBLIGATIONS: Array<[string, string]> = [
  ["serbia", "ЗАКОН о облигационим односима"],
  ["croatia", "Zakon o obveznim odnosima"],
  ["bih_fbih", "Zakon o obligacionim odnosima FBiH – neslužbeni%"],
  ["bih_fbih", "ZAKON O OBLIGACIONIM ODNOSIMA(\"Sl. list SFRJ\"%"],
  ["bih_rs", "Zakon o obligacionim odnosima RS – neslužbeni%"],
  ["bih_rs", "ZAKON O OBLIGACIONIM ODNOSIMA"],
  ["montenegro", "ZAKON O OBLIGACIONIM ODNOSIMA"],
  ["slovenia", "Obligacijski zakonik (OZ)"],
  ["slovenia", "Obligacijski zakonik (uradno prečiščeno besedilo) (OZ-UPB1)"],
  ["slovenia", "Zakon o obligacijskih razmerjih (ZOR)"],
]
const LABOUR: Array<[string, string]> = [
  ["serbia", "ЗАКОН о раду"],
  ["croatia", "Zakon o radu"],
  ["bih_fbih", "ZAKON O RADU(\"Sl. novine FBiH\"%"],
  ["bih_rs", "Закон о раду"],
  ["bih_brcko", "ZAKON O RADU BRČKO DISTRIKTA BOSNE I HERCEGOVINE"],
  ["montenegro", "ZAKON O RADU"],
  ["slovenia", "Zakon o delovnih razmerjih (ZDR-1)"],
]
const DEF = `(?:^|[[:space:][:punct:]])(?:ugovorom o|уговором о|s [[:alpha:]]+ pogodbo se|z [[:alpha:]]+ pogodbo se|s pogodbo o [[:alpha:]]+ se)[[:space:]]+[[:alpha:]]+`

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  await c.query("SET statement_timeout = '600s'")
  for (const [j, law] of OBLIGATIONS) {
    const rows = (
      await c.query(
        `select article_num, law_name_local,
                substring(left(regexp_replace(coalesce(text_local, ''), '\\s+', ' ', 'g'), 400) from $3) def,
                left(regexp_replace(coalesce(text_local, ''), '\\s+', ' ', 'g'), 70) start
           from legal_articles
          where jurisdiction = $1 and law_name_local like $2
            and left(coalesce(text_local, ''), 400) ~* $3
          order by nullif(substring(article_num from '^[0-9]+'), '')::int, article_num`,
        [j, law, DEF],
      )
    ).rows
    console.log(`\n== ${j} | ${(rows[0]?.law_name_local ?? law).slice(0, 80)} | ${rows.length} definition articles`)
    for (const r of rows) console.log(`  čl. ${String(r.article_num).padEnd(5)} ${String(r.def).trim().slice(0, 60).padEnd(60)} | ${r.start}`)
  }
  for (const [j, law] of LABOUR) {
    const rows = (
      await c.query(
        `select article_num, left(regexp_replace(coalesce(text_local, ''), '\\s+', ' ', 'g'), 110) start
           from legal_articles
          where jurisdiction = $1 and law_name_local like $2
            and left(coalesce(text_local, ''), 200) ~* '(ugovor[a-z]* o radu|уговор[а-я]* о раду|pogodb[a-z]* o zaposlitvi)'
          order by nullif(substring(article_num from '^[0-9]+'), '')::int, article_num limit 14`,
        [j, law],
      )
    ).rows
    console.log(`\n== labour ${j} | ${law.slice(0, 60)} | ${rows.length} shown`)
    for (const r of rows) console.log(`  čl. ${String(r.article_num).padEnd(5)} ${r.start}`)
  }
  await c.end()
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

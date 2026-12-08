/**
 * READ-ONLY. The words each act uses for the contract type (definition articles and chapter
 * headings), plus candidate target articles: the employment contract-content article in each
 * labour act and the definition article of each trade-secret act.
 */
import path from "path"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })

const DEF: Array<[string, string, string]> = [
  ["serbia", "ЗАКОН о облигационим односима", "600,454,567"],
  ["croatia", "Zakon o obveznim odnosima", "590,376,550,637"],
  ["bih_fbih", "Zakon o obligacionim odnosima FBiH – neslužbeni%", "600,454,567"],
  ["bih_rs", "Zakon o obligacionim odnosima RS – neslužbeni%", "600,454,567"],
  ["montenegro", "ZAKON O OBLIGACIONIM ODNOSIMA", "669,463,595,628,716"],
  ["slovenia", "Obligacijski zakonik (OZ)", "619,435,587,990"],
]
const LABOUR: Array<[string, string]> = [
  ["serbia", "ЗАКОН о раду"],
  ["croatia", "Zakon o radu"],
  ["bih_fbih", 'ZAKON O RADU("Sl. novine FBiH"%'],
  ["bih_rs", "Закон о раду"],
  ["bih_brcko", "ZAKON O RADU BRČKO DISTRIKTA BOSNE I HERCEGOVINE"],
  ["montenegro", "ZAKON O RADU"],
  ["slovenia", "Zakon o delovnih razmerjih (ZDR-1)"],
]
const SECRET: Array<[string, string]> = [
  ["serbia", "ЗАКОН о заштити пословне тајне"],
  ["croatia", "Zakon o zaštiti neobjavljenih informacija s tržišnom vrijednosti"],
  ["slovenia", "Zakon o poslovni skrivnosti (ZPosS)"],
]
const flat = (s: string, n = 170) => s.replace(/\s+/g, " ").slice(0, n)

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  await c.query("SET statement_timeout = '600s'")
  console.log("== definition articles")
  for (const [j, law, arts] of DEF) {
    const r = await c.query(
      `select article_num, coalesce(text_local,'') t from legal_articles
        where jurisdiction=$1 and law_name_local like $2 and article_num = any($3) order by article_num::int`,
      [j, law, arts.split(",")],
    )
    for (const x of r.rows) console.log(`${j.padEnd(10)} ${x.article_num.padEnd(5)} ${flat(x.t)}`)
  }
  console.log("== labour acts: articles on the content of the contract")
  for (const [j, law] of LABOUR) {
    const r = await c.query(
      `select article_num, coalesce(text_local,'') t from legal_articles
        where jurisdiction=$1 and law_name_local like $2
          and (text_local ~* '(садрж|sadrž|sadrz|vsebin)' and text_local ~* '(уговор[а-я]* о раду|ugovor[a-z]* o radu|pogodb[a-z]* o zaposlitvi)')
        order by nullif(substring(article_num from '^[0-9]+'),'')::int limit 6`,
      [j, law],
    )
    for (const x of r.rows) console.log(`${j.padEnd(10)} ${x.article_num.padEnd(5)} ${flat(x.t, 140)}`)
  }
  console.log("== trade-secret acts: definition article")
  for (const [j, law] of SECRET) {
    const r = await c.query(
      `select article_num, is_excerpt, coalesce(text_local,'') t from legal_articles
        where jurisdiction=$1 and law_name_local = $2
          and text_local ~* '(пословна тајна је|poslovna tajna je|poslovna tajna jest|poslovna skrivnost so|poslovna skrivnost je|poslovnom tajnom|pojmovi|izrazi|pomen izrazov|значење)'
        order by nullif(substring(article_num from '^[0-9]+'),'')::int limit 4`,
      [j, law],
    )
    for (const x of r.rows) console.log(`${j.padEnd(10)} ${x.article_num.padEnd(5)} exc=${x.is_excerpt} ${flat(x.t, 200)}`)
  }
  await c.end()
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

/** READ-ONLY peek at copies of a few articles. */
import path from "path"; import dotenv from "dotenv"; import pg from "pg"
const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
const asks: Array<[string, string, string]> = [
  ["bih_fbih", "%izvršnom postupku%", "8"],
  ["bih_fbih", "%obligacionim odnosima%", "376"],
  ["bih_rs", "%obligacionim odnosima%", "371"],
  ["bih_fbih", "%faktoringu%", "5"],
  ["slovenia", "Zakon o javnih uslužbencih (uradno prečiščeno besedilo)%", "155"],
]
async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  for (const [j, like, art] of asks) {
    const r = await c.query(`select law_name_local, paragraph_num, is_excerpt, source_url, length(coalesce(text_local,text)) len, left(coalesce(text_local,text), 420) t from legal_articles where jurisdiction=$1 and law_name_local ilike $2 and article_num=$3 order by law_name_local`, [j, like, art])
    console.log(`\n##### ${j} čl. ${art}`)
    for (const x of r.rows) console.log(`-- ${x.law_name_local.slice(0, 70)} | para=${x.paragraph_num} exc=${x.is_excerpt} len=${x.len}\n   ${x.source_url}\n   ${x.t.replace(/\s+/g, " ")}`)
  }
  await c.end()
}
main()

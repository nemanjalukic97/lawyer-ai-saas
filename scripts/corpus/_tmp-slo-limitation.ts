/** READ-ONLY. Slovenian OZ limitation articles 346–356 as stored. */
import path from "path"; import dotenv from "dotenv"; import pg from "pg"
dotenv.config({ path: path.join(process.env.ENV_DIR!, ".env.local"), quiet: true })
async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const r = await c.query(`select article_num, left(text_local, 260) t from legal_articles where jurisdiction='slovenia' and law_name_local='Obligacijski zakonik (OZ)'
                            and article_num ~ '^[0-9]+$' and article_num::int between 346 and 356 order by article_num::int`)
  for (const x of r.rows) console.log("čl." + x.article_num, x.t.replace(/[\r\n\t ]+/g, " "))
  await c.end()
}
main()

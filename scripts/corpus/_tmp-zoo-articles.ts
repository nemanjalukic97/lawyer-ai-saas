/** READ-ONLY. Stored text of Serbian ZOO articles named in the audit. */
import path from "path"; import dotenv from "dotenv"; import pg from "pg"
dotenv.config({ path: path.join(process.env.ENV_DIR!, ".env.local"), quiet: true })
async function main() {
  const arts = process.argv.slice(2)
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const r = await c.query(`select article_num, paragraph_num, is_excerpt, text_local from legal_articles
                            where jurisdiction = 'serbia' and law_name_local = 'ЗАКОН о облигационим односима' and article_num = any($1)
                            order by article_num::int, paragraph_num nulls first`, [arts])
  for (const x of r.rows) console.log(`\n== čl. ${x.article_num} (is_excerpt=${x.is_excerpt})\n${x.text_local.replace(/\s+/g, " ").slice(0, 700)}`)
  await c.end()
}
main()

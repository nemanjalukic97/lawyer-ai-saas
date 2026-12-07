/** READ-ONLY. Lettered articles of the Croatian ZPP: number, rubric, and the rag_query_logs columns. */
import path from "path"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  const rows = (
    await c.query(
      `select article_num, law_category,
              left(regexp_replace(coalesce(text_local, ''), '\\s+', ' ', 'g'), 140) start
         from legal_articles
        where jurisdiction = 'croatia' and law_name_local = 'Zakon o parničnom postupku' and article_num ~ '^\\d+[a-z]$'
        order by (substring(article_num from '^\\d+'))::int, article_num`,
    )
  ).rows
  for (const r of rows) console.log(r.article_num.padEnd(6), r.law_category, "|", r.start)
  const cols = (await c.query(`select column_name, data_type from information_schema.columns where table_name = 'rag_query_logs' order by ordinal_position`)).rows
  console.log("rag_query_logs:", cols.map((x) => `${x.column_name}:${x.data_type}`).join(", "))
  await c.end()
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

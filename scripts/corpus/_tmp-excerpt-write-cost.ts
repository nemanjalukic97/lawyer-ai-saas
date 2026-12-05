/** READ-ONLY. Storage facts that decide the cost of rewriting is_excerpt on 15,100 rows. */
import path from "path"; import dotenv from "dotenv"; import pg from "pg"
dotenv.config({ path: path.join(process.env.ENV_DIR!, ".env.local"), quiet: true })
async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const q = async (s: string) => (await c.query(s)).rows
  console.log("current_user / timeout", await q("select current_user, current_setting('statement_timeout') st, current_setting('lock_timeout') lt"))
  console.log("role config", await q("select rolname, rolconfig from pg_roles where rolname in (current_user, 'service_role', 'postgres', 'authenticator')"))
  console.log("columns storage", await q("select attname, atttypid::regtype t, attstorage from pg_attribute where attrelid='public.legal_articles'::regclass and attname in ('embedding','text','text_local','is_excerpt')"))
  console.log("reloptions", await q("select reloptions, pg_size_pretty(pg_relation_size('public.legal_articles')) heap, pg_size_pretty(pg_total_relation_size('public.legal_articles')) total from pg_class where oid='public.legal_articles'::regclass"))
  console.log("indexes", await q("select indexname, indexdef from pg_indexes where tablename='legal_articles'"))
  console.log("hot stats", await q("select n_tup_upd, n_tup_hot_upd, n_live_tup, n_dead_tup, last_autovacuum from pg_stat_user_tables where relname='legal_articles'"))
  await c.end()
}
main().catch((e) => { console.error(e.message); process.exit(1) })

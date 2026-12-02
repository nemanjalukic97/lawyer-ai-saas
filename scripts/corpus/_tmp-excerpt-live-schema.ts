/** READ-ONLY. Live catalog: everything in the database that mentions is_excerpt. Writes scripts/out/excerpt-live-schema-2026-12-02.json. */
import path from "path"; import fs from "fs"; import dotenv from "dotenv"; import pg from "pg"
const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const q = async (sql: string) => (await c.query(sql)).rows
  const out: any = {}
  out.column = await q(`select column_name, data_type, is_nullable, column_default, col_description('public.legal_articles'::regclass, ordinal_position) as comment
                          from information_schema.columns where table_schema='public' and table_name='legal_articles' and column_name in ('is_excerpt','text','text_local','article_num','paragraph_num')`)
  out.functions = await q(`select n.nspname schema, p.proname name, pg_get_function_identity_arguments(p.oid) args, pg_get_functiondef(p.oid) def
                             from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                            where n.nspname not in ('pg_catalog','information_schema') and p.prokind in ('f','p') and pg_get_functiondef(p.oid) ilike '%is_excerpt%'`)
  out.views = await q(`select schemaname, viewname, definition from pg_views where definition ilike '%is_excerpt%'
                       union all select schemaname, matviewname, definition from pg_matviews where definition ilike '%is_excerpt%'`)
  out.triggers = await q(`select tgname, pg_get_triggerdef(t.oid) def from pg_trigger t where tgrelid='public.legal_articles'::regclass and not tgisinternal`)
  out.indexes = await q(`select indexname, indexdef from pg_indexes where tablename='legal_articles' and indexdef ilike '%is_excerpt%'`)
  out.constraints = await q(`select conname, pg_get_constraintdef(oid) def from pg_constraint where conrelid='public.legal_articles'::regclass and pg_get_constraintdef(oid) ilike '%excerpt%'`)
  out.policies = await q(`select policyname, qual, with_check from pg_policies where tablename='legal_articles'`)
  await c.end()
  const file = path.join(process.cwd(), "scripts", "out", "excerpt-live-schema-2026-12-02.json")
  if (fs.existsSync(file)) throw new Error("exists")
  fs.writeFileSync(file, JSON.stringify(out, null, 1))
  console.log("column", JSON.stringify(out.column, null, 1))
  for (const f of out.functions) console.log("FUNCTION", f.schema + "." + f.name + "(" + f.args.slice(0, 120) + ")", f.def.length, "chars")
  console.log("views", out.views.map((v: any) => v.viewname), "triggers", out.triggers.map((t: any) => t.tgname), "indexes", out.indexes, "constraints", out.constraints)
}
main().catch((e) => { console.error(e.message); process.exit(1) })

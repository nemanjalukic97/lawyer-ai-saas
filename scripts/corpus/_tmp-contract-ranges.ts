/**
 * READ-ONLY. For each candidate contract range: rows stored, distinct integer articles, lettered
 * articles inside the range (an integer .in() list would skip them), excerpt rows, characters of
 * text_local (prompt cost), and whether the range's first article opens with the type's definition.
 * Runs on both copies where FBiH/RS hold the obligations act twice.
 */
import path from "path"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })

const FB1 = "Zakon o obligacionim odnosima FBiH – neslužbeni%"
const FB2 = 'ZAKON O OBLIGACIONIM ODNOSIMA("Sl. list SFRJ"%'
const RS1 = "Zakon o obligacionim odnosima RS – neslužbeni%"
const RS2 = "ZAKON O OBLIGACIONIM ODNOSIMA"
const R: Array<[string, string, string, number, number]> = [
  ["serbia", "employment", "ЗАКОН о раду", 24, 43],
  ["serbia", "service", "ЗАКОН о облигационим односима", 600, 629],
  ["serbia", "sales", "ЗАКОН о облигационим односима", 454, 550],
  ["serbia", "lease", "ЗАКОН о облигационим односима", 567, 599],
  ["serbia", "nda", "ЗАКОН о заштити пословне тајне", 1, 9999],
  ["croatia", "employment", "Zakon o radu", 10, 25],
  ["croatia", "service", "Zakon o obveznim odnosima", 590, 619],
  ["croatia", "sales", "Zakon o obveznim odnosima", 376, 473],
  ["croatia", "lease", "Zakon o obveznim odnosima", 550, 578],
  ["croatia", "partnership", "Zakon o obveznim odnosima", 637, 660],
  ["croatia", "nda", "Zakon o zaštiti neobjavljenih informacija s tržišnom vrijednosti", 1, 9999],
  ["bih_fbih", "employment", 'ZAKON O RADU("Sl. novine FBiH"%', 20, 34],
  ["bih_fbih", "service", FB1, 600, 629], ["bih_fbih", "service", FB2, 600, 629],
  ["bih_fbih", "sales", FB1, 454, 550], ["bih_fbih", "sales", FB2, 454, 550],
  ["bih_fbih", "lease", FB1, 567, 599], ["bih_fbih", "lease", FB2, 567, 599],
  ["bih_rs", "employment", "Закон о раду", 29, 42],
  ["bih_rs", "service", RS1, 600, 629], ["bih_rs", "service", RS2, 600, 629],
  ["bih_rs", "sales", RS1, 454, 550], ["bih_rs", "sales", RS2, 454, 550],
  ["bih_rs", "lease", RS1, 567, 599], ["bih_rs", "lease", RS2, 567, 599],
  ["bih_brcko", "employment", "ZAKON O RADU BRČKO DISTRIKTA BOSNE I HERCEGOVINE", 17, 33],
  ["montenegro", "employment", "ZAKON O RADU", 20, 39],
  ["montenegro", "service", "ZAKON O OBLIGACIONIM ODNOSIMA", 669, 697],
  ["montenegro", "sales", "ZAKON O OBLIGACIONIM ODNOSIMA", 463, 560],
  ["montenegro", "lease", "ZAKON O OBLIGACIONIM ODNOSIMA", 595, 636],
  ["montenegro", "partnership", "ZAKON O OBLIGACIONIM ODNOSIMA", 716, 738],
  ["slovenia", "employment", "Zakon o delovnih razmerjih (ZDR-1)", 11, 35],
  ["slovenia", "service", "Obligacijski zakonik (OZ)", 619, 648],
  ["slovenia", "sales", "Obligacijski zakonik (OZ)", 435, 527],
  ["slovenia", "lease", "Obligacijski zakonik (OZ)", 587, 618],
  ["slovenia", "lease (housing)", "Stanovanjski zakon (SZ-1)", 83, 130],
  ["slovenia", "partnership", "Obligacijski zakonik (OZ)", 990, 1002],
  ["slovenia", "nda", "Zakon o poslovni skrivnosti (ZPosS)", 1, 9999],
]

async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  await c.query("SET statement_timeout = '600s'")
  for (const [j, t, law, lo, hi] of R) {
    const r = (
      await c.query(
        `with x as (
           select law_name_local, article_num, is_excerpt, coalesce(text_local, '') tl,
                  nullif(substring(article_num from '^[0-9]+'), '')::int n
             from legal_articles where jurisdiction = $1 and law_name_local like $2)
         select count(*)::int rows,
                count(distinct n) filter (where article_num ~ '^[0-9]+$')::int ints,
                string_agg(distinct article_num, ',') filter (where article_num !~ '^[0-9]+$') lettered,
                count(*) filter (where is_excerpt)::int exc,
                sum(length(tl))::int chars,
                min(law_name_local) law,
                (select left(regexp_replace(tl, '\\s+', ' ', 'g'), 90) from x where n = $3 order by article_num limit 1) first_text
           from x where n between $3 and $4`,
        [j, law, lo, hi],
      )
    ).rows[0]
    const span = hi === 9999 ? "whole act" : `čl. ${lo}–${hi} (${hi - lo + 1})`
    console.log(`${j.padEnd(10)} ${t.padEnd(15)} ${span.padEnd(20)} rows ${String(r.rows).padStart(3)} ints ${String(r.ints).padStart(3)} exc ${r.exc} chars ${r.chars ?? 0} lettered [${r.lettered ?? ""}] | ${String(r.law ?? "NOT STORED").slice(0, 40)} | ${r.first_text ?? ""}`)
  }
  await c.end()
}
main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

/**
 * READ-ONLY. Verifies lib/limitationTerms.ts LIMITATION_ARTICLES against the live stored acts (the
 * anchor law of each jurisdiction): the invocation paragraph, the first article of the suspension and
 * interruption sections (the heading may sit in the previous row's tail), the waiver heading, and the
 * commercial article's per-delivery paragraph. Exits 1 on a mismatch.
 * Usage: ENV_DIR=<repo root> tsx scripts/corpus/_tmp-defence-terms-check.ts
 */
import path from "path"
import dotenv from "dotenv"

dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })

async function main() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { LIMITATION_ANCHORS } = require("../../lib/limitationAnchor")
  const { LIMITATION_ARTICLES } = require("../../lib/limitationTerms")
  const { supabaseAdmin } = require("../../lib/supabase/admin")
  /* eslint-enable @typescript-eslint/no-require-imports */
  let bad = 0
  for (const [j, x] of Object.entries<any>(LIMITATION_ARTICLES)) {
    const law = LIMITATION_ANCHORS[j].law
    const want = [x.invoke, x.suspension[0], x.interruption[0], x.waiver, x.commercial]
    const nums = [...new Set(want.flatMap((n: string) => [n, String(Number(n) - 1)]))]
    const { data, error } = await supabaseAdmin.from("legal_articles").select("article_num, text_local, text").eq("jurisdiction", j).eq("law_name_local", law).in("article_num", nums)
    if (error) throw new Error(error.message)
    const body = (n: string) => ((data as any[]).filter((r) => r.article_num === n).map((r) => r.text_local ?? r.text).join(" ") || "").replace(/\s+/g, " ")
    const withPrev = (n: string) => `${body(String(Number(n) - 1)).slice(-200)} ${body(n).slice(0, 300)}`
    const checks: Array<[string, boolean]> = [
      [`invoke ${x.invoke}(3)`, /\(3\)[^()]*(pozva|позва|sklicuje)/iu.test(body(x.invoke))],
      [`suspension ${x.suspension[0]}`, /(zastoj|застој|zadržanje)/iu.test(withPrev(x.suspension[0]))],
      [`interruption ${x.interruption[0]}`, /(prekid|прекид|pretrganje)/iu.test(withPrev(x.interruption[0]))],
      [`waiver ${x.waiver}`, /(priznanje|признање|pripoznava)[^.]{0,60}(zastar|застар)/iu.test(body(x.waiver).slice(0, 200))],
      [`commercial ${x.commercial}(2)`, /\(2\)[^()]*(odvojeno|одвојено|posebej)[^()]*(isporuk|испорук|dobav)/iu.test(body(x.commercial))],
    ]
    for (const [label, ok] of checks) {
      if (!ok) bad++
      console.log(`${j.padEnd(11)} ${label.padEnd(20)} ${ok ? "OK" : "MISMATCH"}`)
    }
  }
  process.exit(bad ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })

/**
 * READ-ONLY, no model call. The shipped configuration through the real code: the route's own
 * contractRetrievalPlan, then retrieveLegalContext with restrictTo (match_legal_articles_in_ranges),
 * for the 42 wizard pairs, on the stored English prompts. Acceptance:
 *   a. target at rank 1 >= 15 and returned >= 29 (30 old targets)
 *   b. the 8 unmapped pairs return the same chunk ids as the stored run of 2026-12-07
 *   c. FBiH employment returns ZR 20a
 * Output: scripts/out/contract-shipped-2026-12-08.json (refuses to overwrite).
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"
const IN = path.join(process.cwd(), "scripts", "out", "contract-retrieval-2026-12-07.json")
const OUT = path.join(process.cwd(), "scripts", "out", "contract-shipped-2026-12-08.json")
const CATEGORY: Record<string, string> = { employment: "labor", sales: "civil", nda: "confidentiality", service: "civil", lease: "civil", partnership: "commercial" }

const ZOO_SR = /^ЗАКОН о облигационим односима$/
const ZOO_HR = /^Zakon o obveznim odnosima$/
const ZOO_FB = /^(Zakon o obligacionim odnosima FBiH|ZAKON O OBLIGACIONIM ODNOSIMA\("Sl\. list SFRJ")/
const ZOO_RS = /^(Zakon o obligacionim odnosima RS|ZAKON O OBLIGACIONIM ODNOSIMA$)/
const ZOO_ME = /^ZAKON O OBLIGACIONIM ODNOSIMA$/
const OZ_SI = /^Obligacijski zakonik \((OZ|uradno prečiščeno besedilo\) \(OZ-UPB1)\)$/
type Tg = { acts: RegExp; art: string }[]
const TARGET: Record<string, Record<string, Tg>> = {
  serbia: { employment: [{ acts: /^ЗАКОН о раду$/, art: "33" }], service: [{ acts: ZOO_SR, art: "600" }], sales: [{ acts: ZOO_SR, art: "454" }], lease: [{ acts: ZOO_SR, art: "567" }], nda: [{ acts: /^ЗАКОН о заштити пословне тајне$/, art: "2" }] },
  croatia: { employment: [{ acts: /^Zakon o radu$/, art: "15" }], service: [{ acts: ZOO_HR, art: "590" }], sales: [{ acts: ZOO_HR, art: "376" }], lease: [{ acts: ZOO_HR, art: "550" }], partnership: [{ acts: ZOO_HR, art: "637" }], nda: [{ acts: /^Zakon o zaštiti neobjavljenih informacija/, art: "2" }] },
  bih_fbih: { employment: [{ acts: /^ZAKON O RADU\("Sl\. novine FBiH"/, art: "24" }], service: [{ acts: ZOO_FB, art: "600" }], sales: [{ acts: ZOO_FB, art: "454" }], lease: [{ acts: ZOO_FB, art: "567" }] },
  bih_rs: { employment: [{ acts: /^Закон о раду$/, art: "35" }], service: [{ acts: ZOO_RS, art: "600" }], sales: [{ acts: ZOO_RS, art: "454" }], lease: [{ acts: ZOO_RS, art: "567" }] },
  bih_brcko: { employment: [{ acts: /^ZAKON O RADU BRČKO DISTRIKTA BOSNE I HERCEGOVINE$/, art: "24" }] },
  montenegro: { employment: [{ acts: /^ZAKON O RADU$/, art: "31" }], service: [{ acts: ZOO_ME, art: "669" }], sales: [{ acts: ZOO_ME, art: "463" }], lease: [{ acts: ZOO_ME, art: "595" }, { acts: ZOO_ME, art: "628" }], partnership: [{ acts: ZOO_ME, art: "716" }] },
  slovenia: { employment: [{ acts: /^Zakon o delovnih razmerjih \(ZDR-1\)$/, art: "31" }], service: [{ acts: OZ_SI, art: "619" }], sales: [{ acts: OZ_SI, art: "435" }], lease: [{ acts: OZ_SI, art: "587" }], nda: [{ acts: /^Zakon o poslovni skrivnosti \(ZPosS\)$/, art: "3" }], partnership: [{ acts: OZ_SI, art: "990" }] },
}

async function main() {
  if (fs.existsSync(OUT)) throw new Error("refusing to overwrite " + OUT)
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { retrieveLegalContext, formatContextBlock } = require("../../lib/legalRag")
  const { contractRetrievalPlan } = require("../../lib/contractAnchor")
  /* eslint-enable @typescript-eslint/no-require-imports */
  const today = JSON.parse(fs.readFileSync(IN, "utf8")).filter((r: any) => r.path === "wizard")
  const out: any[] = []
  const s30 = { t1: 0, tin: 0, n: 0 }
  const s31 = { t1: 0, tin: 0, n: 0 }
  const byType: Record<string, { t1: number; tin: number; n: number }> = {}
  const byJur: Record<string, { t1: number; tin: number; n: number }> = {}
  const unmapped: string[] = []
  let unmappedSame = 0
  let fbihHas20a = false
  for (const r of today) {
    const plan = contractRetrievalPlan(r.type, r.jurisdiction, r.query)
    const t0 = Date.now()
    const res = await retrieveLegalContext(plan.query, r.jurisdiction, {
      category: CATEGORY[r.type],
      categoryMode: "hint",
      k: 7,
      ...(plan.restrictTo ? { restrictTo: plan.restrictTo, fallbackQuery: r.query } : {}),
    })
    const ms = Date.now() - t0
    const chunks = res.chunks.map((c: any, i: number) => ({ rank: i + 1, id: c.id, law: c.law_name_local, art: c.article_num, exc: c.is_excerpt ?? null, sim: Math.round(c.similarity * 1000) / 1000 }))
    const tg = TARGET[r.jurisdiction]?.[r.type]
    let idx = -1
    if (tg) {
      idx = chunks.findIndex((x: any) => tg.some((g) => g.acts.test(x.law) && x.art === g.art))
      const buckets = [s31, (byType[r.type] ??= { t1: 0, tin: 0, n: 0 }), (byJur[r.jurisdiction] ??= { t1: 0, tin: 0, n: 0 })]
      if (!(r.jurisdiction === "croatia" && r.type === "nda")) buckets.push(s30)
      for (const b of buckets) { b.n++; if (idx === 0) b.t1++; if (idx >= 0) b.tin++ }
    }
    if (!plan.anchored) {
      unmapped.push(`${r.jurisdiction}/${r.type}`)
      const same = JSON.stringify(chunks.map((x: any) => x.id)) === JSON.stringify(r.chunks.map((x: any) => x.id))
      if (same) unmappedSame++
    }
    if (r.jurisdiction === "bih_fbih" && r.type === "employment") fbihHas20a = chunks.some((x: any) => x.art === "20a")
    out.push({ jurisdiction: r.jurisdiction, type: r.type, anchored: plan.anchored, query: plan.anchored ? plan.query : "(full prompt)", fellBack: res.restrictedFellBack ?? null, ms, chars: formatContextBlock(res.chunks).length, target: tg ? (idx >= 0 ? idx + 1 : 0) : null, chunks })
    console.log(`${r.jurisdiction.padEnd(10)} ${r.type.padEnd(11)} ${plan.anchored ? "anchored" : "today   "} fb=${res.restrictedFellBack ?? "-"} ${String(ms).padStart(5)}ms target ${tg ? (idx >= 0 ? "@" + (idx + 1) : "-") : "n/a"}  top: ${chunks.slice(0, 3).map((x: any) => `${String(x.law).slice(0, 18)} ${x.art}`).join(" | ")}`)
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  console.log("")
  console.log(`a. target @1 / returned, 30 old targets: ${s30.t1} / ${s30.tin} of ${s30.n}  (with HR NDA: ${s31.t1} / ${s31.tin} of ${s31.n})  gate >=15 / >=29: ${s30.t1 >= 15 && s30.tin >= 29 ? "PASS" : "FAIL"}`)
  console.log("   by type", JSON.stringify(byType))
  console.log("   by jurisdiction", JSON.stringify(byJur))
  console.log(`b. unmapped pairs with today's ids: ${unmappedSame} of ${unmapped.length} (${unmapped.join(", ")})`)
  console.log(`c. FBiH employment returns 20a: ${fbihHas20a}`)
  const ms = out.filter((x) => x.anchored).map((x) => x.ms).sort((a, b) => a - b)
  const ch = out.filter((x) => x.anchored).map((x) => x.chars)
  console.log(`anchored retrieval ms median ${ms[Math.floor(ms.length / 2)]} max ${ms[ms.length - 1]}; context chars mean ${Math.round(ch.reduce((a, b) => a + b, 0) / ch.length)} max ${Math.max(...ch)}; fell back: ${out.filter((x) => x.fellBack).length}`)
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })

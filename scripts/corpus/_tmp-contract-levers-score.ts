/**
 * READ-ONLY (reads scripts/out/contract-levers-2026-12-08.json). Scores today / lang / filter / both.
 *   chapter verdict: as yesterday (RIGHT = rank 1 inside the governing range; PARTIAL / WRONG / NONE).
 *   target: the one article a drafter needs first — the definition article ("Pojam") for the
 *     obligations types, the mandatory-content article for employment, the definitions article of
 *     the trade-secret act for NDA where one is stored. Reported as rank 1 and as anywhere returned.
 */
import fs from "fs"
import path from "path"

const ZOO_SR = /^ЗАКОН о облигационим односима$/
const ZOO_HR = /^Zakon o obveznim odnosima$/
const ZOO_FB = /^(Zakon o obligacionim odnosima FBiH|ZAKON O OBLIGACIONIM ODNOSIMA\("Sl\. list SFRJ")/
const ZOO_RS = /^(Zakon o obligacionim odnosima RS|ZAKON O OBLIGACIONIM ODNOSIMA$)/
const ZOO_ME = /^ZAKON O OBLIGACIONIM ODNOSIMA$/
const OZ_SI = /^Obligacijski zakonik \((OZ|uradno prečiščeno besedilo\) \(OZ-UPB1)\)$/
const ALL = 1e6
type G = { acts: RegExp; lo: number; hi: number }
const GOV: Record<string, Record<string, G[]>> = {
  serbia: { employment: [{ acts: /^ЗАКОН о раду$/, lo: 24, hi: 43 }], service: [{ acts: ZOO_SR, lo: 600, hi: 629 }], sales: [{ acts: ZOO_SR, lo: 454, hi: 550 }], lease: [{ acts: ZOO_SR, lo: 567, hi: 599 }], nda: [{ acts: /^ЗАКОН о заштити пословне тајне$/, lo: 1, hi: ALL }, { acts: ZOO_SR, lo: 1, hi: 452 }] },
  croatia: { employment: [{ acts: /^Zakon o radu$/, lo: 10, hi: 25 }], service: [{ acts: ZOO_HR, lo: 590, hi: 619 }], sales: [{ acts: ZOO_HR, lo: 376, hi: 473 }], lease: [{ acts: ZOO_HR, lo: 550, hi: 578 }], nda: [{ acts: ZOO_HR, lo: 1, hi: 375 }], partnership: [{ acts: ZOO_HR, lo: 637, hi: 660 }] },
  bih_fbih: { employment: [{ acts: /^ZAKON O RADU\("Sl\. novine FBiH"/, lo: 20, hi: 34 }], service: [{ acts: ZOO_FB, lo: 600, hi: 629 }], sales: [{ acts: ZOO_FB, lo: 454, hi: 550 }], lease: [{ acts: ZOO_FB, lo: 567, hi: 599 }], nda: [{ acts: ZOO_FB, lo: 1, hi: 452 }] },
  bih_rs: { employment: [{ acts: /^Закон о раду$/, lo: 29, hi: 42 }], service: [{ acts: ZOO_RS, lo: 600, hi: 629 }], sales: [{ acts: ZOO_RS, lo: 454, hi: 550 }], lease: [{ acts: ZOO_RS, lo: 567, hi: 599 }], nda: [{ acts: ZOO_RS, lo: 1, hi: 452 }] },
  bih_brcko: { employment: [{ acts: /^ZAKON O RADU BRČKO DISTRIKTA BOSNE I HERCEGOVINE$/, lo: 17, hi: 33 }] },
  montenegro: { employment: [{ acts: /^ZAKON O RADU$/, lo: 20, hi: 39 }], service: [{ acts: ZOO_ME, lo: 669, hi: 697 }], sales: [{ acts: ZOO_ME, lo: 463, hi: 560 }], lease: [{ acts: ZOO_ME, lo: 595, hi: 636 }], nda: [{ acts: ZOO_ME, lo: 1, hi: 461 }], partnership: [{ acts: ZOO_ME, lo: 716, hi: 738 }] },
  slovenia: { employment: [{ acts: /^Zakon o delovnih razmerjih \(ZDR-1\)$/, lo: 11, hi: 35 }], service: [{ acts: OZ_SI, lo: 619, hi: 648 }], sales: [{ acts: OZ_SI, lo: 435, hi: 527 }], lease: [{ acts: OZ_SI, lo: 587, hi: 618 }, { acts: /^Stanovanjski zakon \(SZ-1\)$/, lo: 83, hi: ALL }], nda: [{ acts: /^Zakon o poslovni skrivnosti \(ZPosS\)$/, lo: 1, hi: ALL }, { acts: OZ_SI, lo: 1, hi: 434 }], partnership: [{ acts: OZ_SI, lo: 990, hi: 1002 }] },
}
type Tg = { acts: RegExp; art: string }
const TARGET: Record<string, Record<string, Tg>> = {
  serbia: { employment: { acts: /^ЗАКОН о раду$/, art: "33" }, service: { acts: ZOO_SR, art: "600" }, sales: { acts: ZOO_SR, art: "454" }, lease: { acts: ZOO_SR, art: "567" }, nda: { acts: /^ЗАКОН о заштити пословне тајне$/, art: "2" } },
  croatia: { employment: { acts: /^Zakon o radu$/, art: "15" }, service: { acts: ZOO_HR, art: "590" }, sales: { acts: ZOO_HR, art: "376" }, lease: { acts: ZOO_HR, art: "550" }, partnership: { acts: ZOO_HR, art: "637" } },
  bih_fbih: { employment: { acts: /^ZAKON O RADU\("Sl\. novine FBiH"/, art: "24" }, service: { acts: ZOO_FB, art: "600" }, sales: { acts: ZOO_FB, art: "454" }, lease: { acts: ZOO_FB, art: "567" } },
  bih_rs: { employment: { acts: /^Закон о раду$/, art: "35" }, service: { acts: ZOO_RS, art: "600" }, sales: { acts: ZOO_RS, art: "454" }, lease: { acts: ZOO_RS, art: "567" } },
  bih_brcko: { employment: { acts: /^ZAKON O RADU BRČKO DISTRIKTA BOSNE I HERCEGOVINE$/, art: "24" } },
  montenegro: { employment: { acts: /^ZAKON O RADU$/, art: "31" }, service: { acts: ZOO_ME, art: "669" }, sales: { acts: ZOO_ME, art: "463" }, lease: { acts: ZOO_ME, art: "595" }, partnership: { acts: ZOO_ME, art: "716" } },
  slovenia: { employment: { acts: /^Zakon o delovnih razmerjih \(ZDR-1\)$/, art: "31" }, service: { acts: OZ_SI, art: "619" }, sales: { acts: OZ_SI, art: "435" }, lease: { acts: OZ_SI, art: "587" }, nda: { acts: /^Zakon o poslovni skrivnosti \(ZPosS\)$/, art: "3" }, partnership: { acts: OZ_SI, art: "990" } },
}
// Montenegro lease: the flat-lease definition 628 counts as well.
const ALT: Record<string, Tg> = { "montenegro/lease": { acts: ZOO_ME, art: "628" } }

const num = (a: string) => Number((a.match(/^\d+/) ?? ["NaN"])[0])
const inG = (c: any, g: G) => g.acts.test(c.law) && num(c.art) >= g.lo && num(c.art) <= g.hi
const isT = (c: any, t: Tg) => t.acts.test(c.law) && c.art === t.art

const data = JSON.parse(fs.readFileSync(path.join("scripts", "out", "contract-levers-2026-12-08.json"), "utf8"))
const CONFIGS = ["today", "lang", "filter", "both"] as const
const tally: Record<string, Record<string, Record<string, number>>> = {}
const add = (cfg: string, k: string, v: string) => (((tally[cfg] ??= {})[k] ??= {}), (tally[cfg][k][v] = (tally[cfg][k][v] ?? 0) + 1))

const lines: string[] = []
for (const r of data.runs) {
  const gs = GOV[r.jurisdiction]?.[r.type]
  const tg = TARGET[r.jurisdiction]?.[r.type]
  const alt = ALT[`${r.jurisdiction}/${r.type}`]
  const cells: string[] = []
  for (const cfg of CONFIGS) {
    const ch = r[cfg].chunks as any[]
    let v: string
    if (!gs) v = "NONE"
    else v = ch[0] && gs.some((g) => inG(ch[0], g)) ? "RIGHT" : ch.some((c) => gs.some((g) => g.acts.test(c.law))) ? "PARTIAL" : "WRONG"
    add(cfg, "all", v); add(cfg, `type:${r.type}`, v); add(cfg, `jur:${r.jurisdiction}`, v)
    let tcell = "  -  "
    if (tg) {
      const idx = ch.findIndex((c) => isT(c, tg) || (alt && isT(c, alt)))
      const t1 = idx === 0 ? "T1" : idx > 0 ? "Tin" : "Tmiss"
      add(cfg, "target", t1); add(cfg, `target-type:${r.type}`, t1); add(cfg, `target-jur:${r.jurisdiction}`, t1)
      tcell = idx >= 0 ? `t@${idx + 1}` : "t-"
    }
    const fb = r[cfg].fallback ? "*" : ""
    cells.push(`${(v[0] + fb).padEnd(2)} ${tcell.padEnd(5)} ${ch.slice(0, 1).map((c) => `${String(c.law).slice(0, 18)} ${c.art}`).join("").padEnd(24)}`)
  }
  lines.push(`${r.jurisdiction.padEnd(10)} ${r.type.padEnd(11)} ${cells.join(" ‖ ")}`)
}
console.log("pair                   " + CONFIGS.map((c) => c.padEnd(32)).join(" ‖ "))
for (const l of lines) console.log(l)
console.log("")
for (const cfg of CONFIGS) {
  console.log(`== ${cfg}`)
  for (const [k, v] of Object.entries(tally[cfg]).sort()) console.log("  ", k.padEnd(26), JSON.stringify(v))
}
const cal = data.calibration as any[]
const d = cal.map((x) => Math.abs(x.stored - x.exact))
console.log("\ncalibration: |stored - exact| max", Math.max(...d).toFixed(3), "mean", (d.reduce((a, b) => a + b, 0) / d.length).toFixed(3), "n", d.length)
console.log("fallbacks: filter", data.runs.filter((r: any) => r.filter.fallback).map((r: any) => `${r.jurisdiction}/${r.type}`).join(","))
console.log("fallbacks: both  ", data.runs.filter((r: any) => r.both.fallback).map((r: any) => `${r.jurisdiction}/${r.type}`).join(","))

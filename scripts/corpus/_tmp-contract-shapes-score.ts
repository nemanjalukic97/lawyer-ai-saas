/** READ-ONLY. Scores scripts/out/contract-shapes-2026-12-08.json: target at rank 1 / returned, per shape. */
import fs from "fs"
import path from "path"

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
const data = JSON.parse(fs.readFileSync(path.join("scripts", "out", "contract-shapes-2026-12-08.json"), "utf8"))
const shapes = ["a", "b", "c", "arm2"] as const
const t: Record<string, { t1: number; tin: number; n: number }> = {}
const t30: Record<string, { t1: number; tin: number; n: number }> = {}
for (const s of shapes) { t[s] = { t1: 0, tin: 0, n: 0 }; t30[s] = { t1: 0, tin: 0, n: 0 } }
const per: string[] = []
for (const r of data) {
  const tg = TARGET[r.jurisdiction]?.[r.type]
  if (!tg) continue
  const cells: string[] = []
  for (const s of shapes) {
    const ch = (r[s] ?? r.arm2) as any[]
    const idx = ch.findIndex((x) => tg.some((g) => g.acts.test(x.law) && x.art === g.art))
    for (const bucket of r.jurisdiction === "croatia" && r.type === "nda" ? [t] : [t, t30]) {
      bucket[s].n++
      if (idx === 0) bucket[s].t1++
      if (idx >= 0) bucket[s].tin++
    }
    cells.push(`${s}:${idx >= 0 ? "@" + (idx + 1) : "-"}`.padEnd(9))
  }
  per.push(`${r.jurisdiction.padEnd(10)} ${r.type.padEnd(11)} ${cells.join(" ")}`)
}
for (const l of per) console.log(l)
console.log("\nshape   on the 30 old targets (t@1 / returned)   with HR nda (31)")
for (const s of shapes) console.log(s.padEnd(6), `${t30[s].t1} / ${t30[s].tin} of ${t30[s].n}`.padEnd(34), `${t[s].t1} / ${t[s].tin} of ${t[s].n}`)
const ms = data.map((r: any) => r.arm2Ms).sort((a: number, b: number) => a - b)
console.log("\narm2 (second retrieval, real path) ms: median", ms[Math.floor(ms.length / 2)], "p90", ms[Math.floor(ms.length * 0.9)], "max", ms[ms.length - 1])
const mapped = data.filter((r: any) => r.mapped)
const avg = (k: string) => Math.round(mapped.reduce((s: number, r: any) => s + (r.chars[k] ?? 0), 0) / mapped.length)
const mx = (k: string) => Math.max(...mapped.map((r: any) => r.chars[k] ?? 0))
console.log("context chars on mapped pairs, mean/max: today", avg("today"), mx("today"), "| a", avg("a"), mx("a"), "| b", avg("b"), mx("b"), "| c", avg("c"), mx("c"))
// What arm 2 adds in c: rows outside the governing act(s), by act.
const extra: Record<string, number> = {}
let rowsAdded = 0
for (const r of mapped) {
  const aIds = new Set((r.a ?? []).map((x: any) => x.id))
  for (const x of r.c) if (!aIds.has(x.id)) { rowsAdded++; extra[x.law.slice(0, 40)] = (extra[x.law.slice(0, 40)] ?? 0) + 1 }
}
console.log("c: rows added by arm 2 on mapped pairs", rowsAdded, "top acts", Object.entries(extra).sort((a, b) => b[1] - a[1]).slice(0, 12))

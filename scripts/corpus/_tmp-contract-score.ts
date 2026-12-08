/**
 * READ-ONLY (reads scripts/out/contract-retrieval-2026-12-07.json only). Scores each retrieval run
 * against the governing act and chapter read from the stored corpus (_tmp-contract-chapters.ts,
 * _tmp-contract-glava.ts). Writes nothing.
 *
 *   RIGHT    rank 1 is in the governing act's chapter for the type
 *   PARTIAL  the governing act is in the list, but rank 1 is not in the chapter
 *   WRONG    the governing act is not in the list at all
 *   NONE     no governing act for the pair is stored (nothing could be right)
 */
import fs from "fs"
import path from "path"

type Gov = { acts: RegExp; lo: number; hi: number; second?: { acts: RegExp; lo: number; hi: number } } | null
const ZOO_SR = /^ЗАКОН о облигационим односима$/
const ZOO_HR = /^Zakon o obveznim odnosima$/
const ZOO_FB = /^(Zakon o obligacionim odnosima FBiH|ZAKON O OBLIGACIONIM ODNOSIMA\("Sl\. list SFRJ")/
const ZOO_RS = /^(Zakon o obligacionim odnosima RS|ZAKON O OBLIGACIONIM ODNOSIMA$)/
const ZOO_ME = /^ZAKON O OBLIGACIONIM ODNOSIMA$/
const OZ_SI = /^Obligacijski zakonik \((OZ|uradno prečiščeno besedilo\) \(OZ-UPB1)\)$/
const ALL = 1e6

// Employment: the contract-formation section of each labour act (stored headings).
// NDA: the trade-secret act where stored; otherwise the obligations act's general part (čl. 1–452).
const G: Record<string, Record<string, Gov>> = {
  serbia: {
    employment: { acts: /^ЗАКОН о раду$/, lo: 24, hi: 43 },
    service: { acts: ZOO_SR, lo: 600, hi: 629 },
    sales: { acts: ZOO_SR, lo: 454, hi: 550 },
    lease: { acts: ZOO_SR, lo: 567, hi: 599 },
    nda: { acts: /^ЗАКОН о заштити пословне тајне$/, lo: 1, hi: ALL, second: { acts: ZOO_SR, lo: 1, hi: 452 } },
    partnership: null,
  },
  croatia: {
    employment: { acts: /^Zakon o radu$/, lo: 10, hi: 25 },
    service: { acts: ZOO_HR, lo: 590, hi: 619 },
    sales: { acts: ZOO_HR, lo: 376, hi: 473 },
    lease: { acts: ZOO_HR, lo: 550, hi: 578 },
    nda: { acts: ZOO_HR, lo: 1, hi: 375 },
    partnership: { acts: ZOO_HR, lo: 637, hi: 660 },
  },
  bih_fbih: {
    employment: { acts: /^ZAKON O RADU\("Sl\. novine FBiH"/, lo: 20, hi: 34 },
    service: { acts: ZOO_FB, lo: 600, hi: 629 },
    sales: { acts: ZOO_FB, lo: 454, hi: 550 },
    lease: { acts: ZOO_FB, lo: 567, hi: 599 },
    nda: { acts: ZOO_FB, lo: 1, hi: 452 },
    partnership: null,
  },
  bih_rs: {
    employment: { acts: /^Закон о раду$/, lo: 29, hi: 42 },
    service: { acts: ZOO_RS, lo: 600, hi: 629 },
    sales: { acts: ZOO_RS, lo: 454, hi: 550 },
    lease: { acts: ZOO_RS, lo: 567, hi: 599 },
    nda: { acts: ZOO_RS, lo: 1, hi: 452 },
    partnership: null,
  },
  bih_brcko: {
    employment: { acts: /^ZAKON O RADU BRČKO DISTRIKTA BOSNE I HERCEGOVINE$/, lo: 17, hi: 33 },
    service: null, sales: null, lease: null, nda: null, partnership: null,
  },
  montenegro: {
    employment: { acts: /^ZAKON O RADU$/, lo: 20, hi: 39 },
    service: { acts: ZOO_ME, lo: 669, hi: 697 },
    sales: { acts: ZOO_ME, lo: 463, hi: 560 },
    lease: { acts: ZOO_ME, lo: 628, hi: 636, second: { acts: ZOO_ME, lo: 595, hi: 627 } },
    nda: { acts: ZOO_ME, lo: 1, hi: 461 },
    partnership: { acts: ZOO_ME, lo: 716, hi: 738 },
  },
  slovenia: {
    employment: { acts: /^Zakon o delovnih razmerjih \(ZDR-1\)$/, lo: 11, hi: 35 },
    service: { acts: OZ_SI, lo: 619, hi: 648 },
    sales: { acts: OZ_SI, lo: 435, hi: 527 },
    lease: { acts: OZ_SI, lo: 587, hi: 618, second: { acts: /^Stanovanjski zakon \(SZ-1\)$/, lo: 83, hi: ALL } },
    nda: { acts: /^Zakon o poslovni skrivnosti \(ZPosS\)$/, lo: 1, hi: ALL, second: { acts: OZ_SI, lo: 1, hi: 434 } },
    partnership: { acts: OZ_SI, lo: 990, hi: 1002 },
  },
}

const num = (a: string) => Number((a.match(/^\d+/) ?? ["NaN"])[0])
function inG(c: { law: string; art: string }, g: { acts: RegExp; lo: number; hi: number }) {
  return g.acts.test(c.law) && num(c.art) >= g.lo && num(c.art) <= g.hi
}

const runs = JSON.parse(fs.readFileSync(path.join("scripts", "out", "contract-retrieval-2026-12-07.json"), "utf8"))
const tally: Record<string, Record<string, number>> = {}
const add = (k: string, v: string) => ((tally[k] ??= {}), (tally[k][v] = (tally[k][v] ?? 0) + 1))
for (const r of runs) {
  const g = G[r.jurisdiction]?.[r.type] ?? null
  let verdict: string
  let detail = ""
  if (!g) verdict = "NONE"
  else {
    const gs = [g, ...(g.second ? [g.second] : [])]
    const inCh = r.chunks.filter((c: any) => gs.some((x) => inG(c, x)))
    const inAct = r.chunks.filter((c: any) => gs.some((x) => x.acts.test(c.law)))
    const top = r.chunks[0]
    verdict = top && gs.some((x) => inG(top, x)) ? "RIGHT" : inAct.length ? "PARTIAL" : "WRONG"
    detail = `in chapter ${inCh.length}/${r.chunks.length}, in act ${inAct.length}/${r.chunks.length}, first in chapter at rank ${inCh[0]?.rank ?? "-"}`
  }
  const top3 = r.chunks.slice(0, 3).map((c: any) => `${c.law.slice(0, 28)} ${c.art}`).join(" | ")
  console.log(`${r.path.padEnd(14)} ${r.jurisdiction.padEnd(10)} ${r.type.padEnd(11)} ${verdict.padEnd(7)} ${detail.padEnd(62)} ${top3}`)
  if (r.path === "wizard") {
    add(`type:${r.type}`, verdict)
    add(`jur:${r.jurisdiction}`, verdict)
    add("all", verdict)
  } else add("generate-short", verdict)
}
console.log("")
for (const [k, v] of Object.entries(tally)) console.log(k.padEnd(22), JSON.stringify(v))

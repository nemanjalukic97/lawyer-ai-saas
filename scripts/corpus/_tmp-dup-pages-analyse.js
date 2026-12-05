// READ-ONLY. Reads the page files written by the two runs; prints per-page duplicate occupancy
// and what collapsing cross-name copies would bring up from below rank 10.
// Writes scripts/out/dup-law-pages-analysis-2026-12-01.json.
const fs = require("fs")
const path = require("path")
const OUT = path.join(__dirname, "..", "out")
const corpus = require(path.join(OUT, "dup-law-corpus-2026-12-01.json"))
const full = require(path.join(OUT, "dup-law-pages-full-2026-12-01.json"))
const committed = require(path.join(OUT, "research-pages-dupmeasure-20261201.json"))

// Groups rejected by text comparison (mean token Jaccard < 0.3) or placeholder names.
const REJECT = [
  ["bih_fbih", "ZAKON O UPRAVNOM POSTUPKU"],
  ["bih_fbih", "ZAKON O PREKRŠAJIMA"],
]
const nameKey = new Map()
for (const g of corpus.groups) {
  if (g.jurisdiction === "serbia") continue
  for (const n of g.names) nameKey.set(g.jurisdiction + "\0" + n.name, g.jurisdiction + "\0" + g.key)
}
for (const [j, n] of REJECT) nameKey.delete(j + "\0" + n)
const lawKey = (j, law) => nameKey.get(j + "\0" + law) ?? j + "\0=" + law

const report = {}
let mismatch = 0
for (const [key, page] of Object.entries(full)) {
  const j = key.split("|")[1]
  const prim = page.primary
  const p1 = prim.slice(0, 10)
  const committedIds = committed[key]?.page1 ?? []
  const same = JSON.stringify(committedIds) === JSON.stringify(p1.map((r) => r.id))
  if (!same) mismatch++
  // Occupancy on page 1
  const seenArt = new Map() // artKey -> first law name
  let crossCopies = 0, sameNameRepeats = 0
  const copyRows = []
  for (const r of p1) {
    const ak = lawKey(j, r.law) + "\0" + r.art
    if (seenArt.has(ak)) {
      if (seenArt.get(ak).has(r.law)) sameNameRepeats++
      else { crossCopies++; copyRows.push(r) }
      seenArt.get(ak).add(r.law)
    } else seenArt.set(ak, new Set([r.law]))
  }
  // Collapse cross-name copies only (keep the higher-ranked copy), refill from below.
  const kept = [], keptArt = new Map()
  for (const r of prim) {
    const ak = lawKey(j, r.law) + "\0" + r.art
    const prev = keptArt.get(ak)
    if (prev && !prev.has(r.law)) continue
    if (prev) prev.add(r.law); else keptArt.set(ak, new Set([r.law]))
    kept.push(r)
    if (kept.length === 10) break
  }
  const p1ids = new Set(p1.map((r) => r.id))
  const entering = kept.filter((r) => !p1ids.has(r.id))
  report[key] = {
    set: page.set,
    committed_page1_identical: same,
    page_rows: p1.length,
    primary_depth: prim.length,
    distinct_articles: seenArt.size,
    cross_name_copies: crossCopies,
    same_name_repeats: sameNameRepeats,
    copy_rows: copyRows.map((r) => ({ pos: r.pos, law: r.law.slice(0, 90), art: r.art, para: r.para, sim: r.sim })),
    pushed_off: entering.map((r) => ({ pos: r.pos, law: r.law.slice(0, 90), art: r.art, sim: r.sim, ch: r.ch })),
    unfilled_after_collapse: Math.max(0, p1.length - kept.length),
    copy_rows_para_null: copyRows.filter((r) => r.para == null || r.para === "").length,
  }
}
const file = path.join(OUT, "dup-law-pages-analysis-2026-12-01.json")
if (fs.existsSync(file)) throw new Error("exists " + file)
fs.writeFileSync(file, JSON.stringify(report, null, 1))
let tot = 0, totPushed = 0, pagesHit = 0
for (const [k, r] of Object.entries(report)) {
  tot += r.cross_name_copies; totPushed += r.pushed_off.length; if (r.cross_name_copies) pagesHit++
  console.log(`${r.set ? "set  " : "extra"} ${k.padEnd(58)} rows ${r.page_rows} distinct ${r.distinct_articles} copies ${r.cross_name_copies} sameName ${r.same_name_repeats} depth ${r.primary_depth} pushedOff ${r.pushed_off.length} unfilled ${r.unfilled_after_collapse} committedSame ${r.committed_page1_identical}`)
  for (const c of r.copy_rows) console.log(`      copy  #${c.pos} čl.${c.art} ${c.sim} para=${c.para} ${c.law}`)
  for (const p of r.pushed_off) console.log(`      OFF   #${p.pos} čl.${p.art} ${p.sim} ${p.ch} ${p.law}`)
}
console.log(`\npages with copies ${pagesHit}/${Object.keys(report).length}; copy slots ${tot}; rows pushed off ${totPushed}; committed page1 mismatches ${mismatch}`)

// READ-ONLY. Wording screen over dup-law-substance-2026-12-02-v2.json: token Jaccard after
// publisher-noise cleaning and an ijekavian->ekavian fold, so dialect does not count as a change.
// Also counts cross-entity publisher notes. Writes scripts/out/dup-law-wording-2026-12-02.json.
const fs = require("fs"), path = require("path")
const OUT = path.join(__dirname, "..", "out")
const o = require(path.join(OUT, "dup-law-substance-2026-12-02-v2.json"))
const fold = (t) => t.toLowerCase().replace(/^.*?\bčlan(ak)?\s+\d+[a-z]?\.?/u, "").replace(/ije/g, "e").replace(/je/g, "e")
const toks = (t) => new Set(fold(t).split(/[^a-zčćšđž0-9]+/u).filter((w) => w.length > 2))
const jac = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1) }
const buckets = {}, byLaw = {}, low = []
let rsNoteInFbih = 0, fbihNoteInRs = 0
for (const p of o.pairs) {
  const j = jac(toks(p.textA), toks(p.textB))
  const b = p.langVariant ? "language_variant" : j >= 0.95 ? ">=0.95" : j >= 0.8 ? "0.80-0.95" : j >= 0.5 ? "0.50-0.80" : "<0.50"
  const k = p.jurisdiction + " " + b
  buckets[k] = (buckets[k] || 0) + 1
  if (b === "<0.50") {
    const lk = p.jurisdiction + "|" + p.law
    byLaw[lk] = (byLaw[lk] || 0) + 1
    low.push({ jurisdiction: p.jurisdiction, law: p.law, article: p.article, jaccard: Math.round(j * 100) / 100, lenA: p.lenA, lenB: p.lenB, headA: p.textA.slice(0, 140), headB: p.textB.slice(0, 140) })
  }
  if (p.jurisdiction === "bih_fbih" && /napomena\s*\(rs\)/i.test(p.textA)) rsNoteInFbih++
  if (p.jurisdiction === "bih_rs" && /napomena\s*\(f\s*bih\)/i.test(p.textA)) fbihNoteInRs++
}
// Is the legalist ZOO "FBiH" document the same text as the legalist ZOO "RS" one?
const zA = new Map(o.pairs.filter((p) => p.jurisdiction === "bih_fbih" && p.law.includes("obligacionim")).map((p) => [p.article, p.textA]))
let same = 0, shared = 0
for (const p of o.pairs.filter((p) => p.jurisdiction === "bih_rs" && p.law.includes("obligacionim"))) {
  if (!zA.has(p.article)) continue
  shared++
  if (zA.get(p.article) === p.textA) same++
}
const file = path.join(OUT, "dup-law-wording-2026-12-02.json")
if (fs.existsSync(file)) throw new Error("exists")
fs.writeFileSync(file, JSON.stringify({ buckets, lowByLaw: byLaw, low, rsNoteInFbih, fbihNoteInRs, legalistZooFbihVsRs: { shared, identical: same } }, null, 1))
console.log(buckets, "\nlow by law", byLaw, "\nRS notes inside FBiH legalist copies:", rsNoteInFbih, " FBiH notes inside RS copies:", fbihNoteInRs, "\nlegalist ZOO FBiH vs RS identical:", same, "/", shared)

/**
 * READ-ONLY. Substance diff between the two copies of a BiH law (FBiH, RS).
 *
 * Input: scripts/out/dup-law-corpus-2026-12-01.json (pairs found by
 * _tmp-dup-corpus.ts). Session is SET default_transaction_read_only = on.
 * Output: scripts/out/dup-law-substance-2026-12-02-v4.json (refuses to overwrite).
 *
 * Per article pair:
 *  1. clean publisher noise (legalist.ba page footers "NN Priprema: www.legalist.ba",
 *     ñ for đ, quotes, whitespace) — formatting, not meaning;
 *  2. extract numbers bound to a unit: periods (year, month, week, day, hour),
 *     amounts (KM, dinar, kuna, euro, DEM), percentages, fractions/majorities,
 *     ages, counts of members/votes. Digits and number words both, cases folded;
 *  3. diff per unit: CONFLICT when both copies carry the unit and the value sets
 *     differ; ONE_SIDED when only one copy carries the unit;
 *  4. classify language variant (Croatian vs Bosnian/Serbian lexis) and dialect
 *     variant (ekavian vs ijekavian) per copy.
 * Slovenia is out of scope: article numbers are not stable across UPBs.
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
const OUT = path.join(process.cwd(), "scripts", "out")

/** Name groups the text comparison rejected (different laws, Jaccard < 0.3). */
export const REJECTED_NAMES = new Set([
  "bih_fbih\0ZAKON O UPRAVNOM POSTUPKU",
  "bih_fbih\0ZAKON O PREKRŠAJIMA",
])

// ---------- cleaning ----------
export function clean(t: string): string {
  return t
    .replace(/\b\d{1,4}\s*Priprema:\s*www\.legalist\.ba\b/giu, " ")
    .replace(/Priprema:\s*www\.legalist\.ba/giu, " ")
    .replace(/ñ/g, "đ")
    .replace(/Ñ/g, "Đ")
    .replace(/[“”„«»″]/g, '"')
    .replace(/[‘’‚]/g, "'")
    .replace(/­/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

// ---------- number words ----------
const UNITS_W: Array<[RegExp, number]> = [
  [/^(jedan|jedna|jedno|jednu|jednog|jednoga|jedne|jednom|jednoj|jednim)$/, 1],
  [/^(dva|dvije|dve|dvaju|dvjema|dvema|dvoje)$/, 2],
  [/^(tri|triju|trima|troje)$/, 3],
  [/^(četiri|četiriju|četvoro)$/, 4],
  [/^pet$/, 5], [/^šest$/, 6], [/^sedam$/, 7], [/^osam$/, 8], [/^devet$/, 9],
  [/^deset$/, 10], [/^jedanaest$/, 11], [/^dvanaest$/, 12], [/^trinaest$/, 13],
  [/^četrnaest$/, 14], [/^petnaest$/, 15], [/^šesnaest$/, 16], [/^sedamnaest$/, 17],
  [/^osamnaest$/, 18], [/^devetnaest$/, 19],
]
const TENS_W: Array<[RegExp, number]> = [
  [/^dvadeset$/, 20], [/^trideset$/, 30], [/^četrdeset$/, 40], [/^pedeset$/, 50],
  [/^šezdeset$/, 60], [/^sedamdeset$/, 70], [/^osamdeset$/, 80], [/^devedeset$/, 90],
]
const HUND_W: Array<[RegExp, number]> = [
  [/^(sto|stotinu|stotine)$/, 100], [/^(dvjesta|dvesta|dvjesto|dvesto)$/, 200],
  [/^(trista|tristo)$/, 300], [/^(četiristo|četiri stotine)$/, 400], [/^(petsto|pet stotina)$/, 500],
]
const THOUS_W = /^(hiljadu|hiljada|hiljade|tisuću|tisuća|tisuće)$/
const MILL_W = /^(milion|miliona|milijun|milijuna)$/
function wordVal(w: string): number | null {
  for (const [re, v] of [...UNITS_W, ...TENS_W, ...HUND_W]) if (re.test(w)) return v
  return null
}

/** Parse a run of number words ending right before index; returns value or null. */
function parseWordRun(words: string[]): number | null {
  if (!words.length) return null
  let total = 0, cur = 0, any = false
  for (const w of words) {
    if (THOUS_W.test(w)) { total += (cur || 1) * 1000; cur = 0; any = true; continue }
    if (MILL_W.test(w)) { total += (cur || 1) * 1_000_000; cur = 0; any = true; continue }
    if (w === "i") continue
    const v = wordVal(w)
    if (v == null) return null
    cur += v; any = true
  }
  return any ? total + cur : null
}

function parseDigits(s: string): number {
  // 1.000.000,50 | 1,000 | 0,5 | 10.5
  let x = s.replace(/\s/g, "")
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(x)) x = x.replace(/\./g, "").replace(",", ".")
  else if (/^\d+,\d+$/.test(x)) x = x.replace(",", ".")
  return Number(x)
}

// ---------- units ----------
type Unit =
  | "year" | "month" | "week" | "day" | "hour" | "minute"
  | "KM" | "dinar" | "kuna" | "euro" | "DEM" | "percent" | "fraction"
  | "age" | "members" | "votes"
const UNIT_RES: Array<[Unit, RegExp]> = [
  ["year", /^(godin[aeiu]|godinu|godinama|god\.)$/],
  ["month", /^(mjesec[aeiu]?|mesec[aeiu]?|mjesecima|mesecima|mj\.)$/],
  ["week", /^(sedmic[aeiu]|sedmicu|nedjelj[aeiu]|nedelj[aeiu]|tjed(an|na|ana|nu|nima))$/],
  ["day", /^(dan|dana|dane|danima)$/],
  ["hour", /^(sat|sata|sati|satima|časova|časa)$/],
  ["minute", /^(minut|minuta|minute|minutu)$/],
  ["KM", /^(km)$/],
  ["dinar", /^(dinar\w*)$/],
  ["kuna", /^(kun[aeiu])$/],
  ["euro", /^(eur|eura|evra|eur[ao]|€)$/],
  ["DEM", /^(dem|maraka|marke|marka)$/],
  ["percent", /^(%|posto|procen\w*|postot\w*)$/],
  ["members", /^(član(ova|a)|sudij\w*|sudi\w*)$/],
  ["votes", /^(glas(ova|a)?)$/],
]
const FRACTION_RE =
  /\b(polovin[aeiu]|polovic[aeiu]|(dvije|dve|tri)\s+(trećine|četvrtine|petine)|trećin[aeiu]|četvrtin[aeiu])\b/giu
const FRACTION_VAL: Record<string, number> = {
  polovina: 0.5, polovine: 0.5, polovinu: 0.5, polovini: 0.5, pola: 0.5, polovica: 0.5, polovice: 0.5, polovicu: 0.5, polovici: 0.5,
  trećina: 1 / 3, trećine: 1 / 3, trećinu: 1 / 3, trećini: 1 / 3,
  četvrtina: 0.25, četvrtine: 0.25, četvrtinu: 0.25, četvrtini: 0.25,
}

export type Hit = { unit: Unit; value: number; at: number; surface: string }

export function extract(text: string): Hit[] {
  const hits: Hit[] = []
  const lower = text.toLowerCase()
  // tokenize with offsets
  const toks: Array<{ w: string; at: number; end: number }> = []
  const re = /\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?|%|€|[a-zčćšđž]+\.?/giu
  let m: RegExpExecArray | null
  while ((m = re.exec(lower))) toks.push({ w: m[0].replace(/\.$/, (d) => (/^(god|mj)$/.test(m![0].slice(0, -1)) ? d : "")), at: m.index, end: m.index + m[0].length })
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!
    let unit: Unit | null = null
    for (const [u, r] of UNIT_RES) if (r.test(t.w)) { unit = u; break }
    if (!unit) continue
    // number immediately before (allow one adjective between, e.g. "30 kalendarskih dana", "5.000 konvertibilnih maraka")
    let j = i - 1
    const skipAdj = (k: number) => k >= 0 && /^(kalendarsk\w*|radn\w*|punih|pune|uzastopn\w*|konvertibiln\w*|novčan\w*|njemačk\w*|nemačk\w*)$/.test(toks[k]!.w)
    if (unit === "DEM" && j >= 0 && /^konvertibiln/.test(toks[j]!.w)) unit = "KM"
    if (unit === "day" && j >= 0 && /^(mjesec|mesec|godinu|godine|sedmicu|nedjelju|nedelju|tjedan)$/.test(toks[j]!.w)) {
      const w = toks[j]!.w
      hits.push({ unit: /^(mjesec|mesec)$/.test(w) ? "month" : /^godin/.test(w) ? "year" : "week", value: 1, at: toks[j]!.at, surface: text.slice(toks[j]!.at, t.end) })
      continue
    }
    if (skipAdj(j)) j--
    if (j < 0) continue
    let value: number | null = null
    let start = toks[j]!.at
    if (/^\d/.test(toks[j]!.w)) {
      // "15. god." / "1993. godine" / "stav 2. člana": an ordinal or a date, not a quantity.
      if (lower[toks[j]!.end] === "." && !/^\d/.test(lower.slice(toks[j]!.end + 1, toks[j]!.end + 2))) continue
      value = parseDigits(toks[j]!.w)
    } else {
      const run: string[] = []
      let k = j
      while (k >= 0 && (wordVal(toks[k]!.w) != null || THOUS_W.test(toks[k]!.w) || MILL_W.test(toks[k]!.w) || (toks[k]!.w === "i" && k < j))) { run.unshift(toks[k]!.w); k-- }
      while (run[0] === "i") run.shift()
      value = parseWordRun(run)
      if (value != null) start = toks[k + 1]!.at
    }
    if (value == null || !Number.isFinite(value)) continue
    // ages: "18 godina života/starosti", "navršenih 65 godina"
    const next = toks[i + 1]?.w ?? ""
    const prev2 = toks[j - 1]?.w ?? ""
    if (unit === "year" && (/^(života|starosti)$/.test(next) || /^navrš\w*$/.test(prev2))) unit = "age"
    // Calendar years are dates, not periods. "members" is dropped: it is almost
    // always "stav 2. člana", an internal reference.
    if (unit === "year" && value >= 1900) continue
    if (unit === "members") continue
    hits.push({ unit, value, at: start, surface: text.slice(start, t.end) })
    // "od 2.000,00 do 5.000,00 KM": the lower bound carries the same unit.
    if (toks[j - 1]?.w === "do" && j - 2 >= 0 && /^\d/.test(toks[j - 2]!.w) && toks[j - 3]?.w === "od") {
      hits.push({ unit, value: parseDigits(toks[j - 2]!.w), at: toks[j - 3]!.at, surface: text.slice(toks[j - 3]!.at, t.end) })
    }
  }
  FRACTION_RE.lastIndex = 0
  while ((m = FRACTION_RE.exec(lower))) {
    const parts = m[0].split(/\s+/)
    let v: number
    if (parts.length === 2) v = (parseWordRun([parts[0]!]) ?? 1) * (FRACTION_VAL[parts[1]!.replace(/e$/, "a")] ?? FRACTION_VAL[parts[1]!] ?? NaN)
    else v = FRACTION_VAL[parts[0]!] ?? NaN
    if (Number.isFinite(v)) hits.push({ unit: "fraction", value: Math.round(v * 1000) / 1000, at: m.index, surface: text.slice(m.index, m.index + m[0].length) })
  }
  return hits
}

// ---------- language / dialect ----------
// Croatian vs Bosnian/Serbian lexis. Words both standards use (tražbina, izvršiti,
// potraživanje, uvjet) are left out. Text is Cyrillic-a-folded first: some legalist
// rows mix Cyrillic а/е/о into Latin words.
const HR = /\b(članak|članka|članku|stavak|stavka|stavku|ovoga|sukladno|tijekom|ovisno|predujam\w*|jamstv\w*|izvješć\w*|izvješ\w*|financijsk\w*|tisuć\w*|tjed(an|na|ana|nu)|glede|svezi|drukčij\w*|uporab\w*|izvanparnič\w*|ovrh\w*|ovršn\w*|kaznen\w*|vjerovnik\w*|dražb\w*|polovic\w*)\b/giu
const BS = /\b(član|stav|stava|stavu|ovog|u skladu|tokom|zavisno|avans\w*|izvještaj\w*|finansijsk\w*|hiljad\w*|sedmic\w*|vezi|drugačij\w*|upotreb\w*|vanparnič\w*|krivičn\w*|povjerilac|povjerioc\w*|poverilac|licitacij\w*|polovin\w*)\b/giu
const CYR_IN_LATIN = /[A-Za-zčćšđžČĆŠĐŽ][аеорсухАЕОРСХ]|[аеорсухАЕОРСХ][A-Za-zčćšđžČĆŠĐŽ]/u
const latinise = (t: string) =>
  t.replace(/[аеорсухАЕОРСХ]/g, (c) => ({ а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", А: "A", Е: "E", О: "O", Р: "P", С: "C", Х: "X" } as Record<string, string>)[c] ?? c)
/** Another article's heading inside this copy: a cutter weld, not a second version. */
export function weldedHeadings(t: string, article: string): string[] {
  const out = new Set<string>()
  const re = /(?:^|[.)\]:;]\s+|\s)Čl[aа]n(?:[aа]k)?\s+(\d+[a-z]?)\.?(?=\s|$)/gu
  let m: RegExpExecArray | null
  while ((m = re.exec(t))) if (m[1] !== article) out.add(m[1]!)
  const re2 = /(?:^|\s)Član\s+(\d+)\.([a-z])\b/gu
  while ((m = re2.exec(t))) if (`${m[1]}${m[2]}` !== article) out.add(`${m[1]}.${m[2]}`)
  return [...out]
}
const EK = /\b(vreme\w*|mesec\w*|reč\w*|dete|deca|deteta|zastarel\w*|zastarev\w*|odelj\w*|prenet\w*|celin\w*|sledeć\w*|poverilac|poverioc\w*|uslovljen\w*|primeren\w*|primen\w*|obavešt\w*|lekar\w*)\b/giu
const IJ = /\b(vrijeme\w*|mjesec\w*|riječ\w*|dijete|djeca|djeteta|zastarjel\w*|zastarijev\w*|odjelj\w*|prenijet\w*|cjelin\w*|sljedeć\w*|povjerilac|povjerioc\w*|primjeren\w*|primjen\w*|obavješt\w*|ljekar\w*)\b/giu
const count = (re: RegExp, t: string) => (t.match(re) ?? []).length
export function variantOf(t: string) {
  const l = latinise(t)
  const hr = count(HR, l), bs = count(BS, l), ek = count(EK, l), ij = count(IJ, l)
  const lang = hr >= 2 && hr >= 2 * bs ? "hr" : bs >= 2 && bs >= 2 * hr ? "bs/sr" : hr + bs === 0 ? "?" : "mixed"
  return { hr, bs, ek, ij, lang, mixedScript: CYR_IN_LATIN.test(t), dialect: ek > ij ? "ekavian" : ij > ek ? "ijekavian" : "?" }
}

// ---------- sentences ----------
export function sentences(t: string): Array<{ s: string; at: number }> {
  const out: Array<{ s: string; at: number }> = []
  const re = /[^.;:]+[.;:]?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(t))) if (m[0].trim().length > 2) out.push({ s: m[0].trim(), at: m.index })
  return out
}
const toks = (s: string) => new Set(s.toLowerCase().replace(/ije/g, "e").replace(/je/g, "e").split(/[^a-zčćšđž0-9]+/u).filter((w) => w.length > 2))
function jacc(a: Set<string>, b: Set<string>) { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1) }
function sentenceAt(t: string, at: number) {
  const ss = sentences(t)
  return ss.filter((x) => x.at <= at).pop()?.s ?? ss[0]?.s ?? ""
}
function bestMatch(t: string, s: string) {
  const ts = toks(s)
  let best = "", bj = -1
  for (const x of sentences(t)) { const j = jacc(ts, toks(x.s)); if (j > bj) { bj = j; best = x.s } }
  return { s: best, j: Math.round(bj * 100) / 100 }
}

const fmt = (h: Hit) => `${Math.round(h.value * 1000) / 1000} ${h.unit}`

async function main() {
  const corpus = JSON.parse(fs.readFileSync(path.join(OUT, "dup-law-corpus-2026-12-01.json"), "utf8"))
  const groups = corpus.groups
    .filter((g: any) => g.jurisdiction === "bih_fbih" || g.jurisdiction === "bih_rs")
    .map((g: any) => ({ ...g, names: g.names.filter((n: any) => !REJECTED_NAMES.has(`${g.jurisdiction}\0${n.name}`)) }))
    .filter((g: any) => g.names.length === 2)
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  const pairs: any[] = []
  const lawStats: Record<string, any> = {}
  for (const g of groups) {
    const names: string[] = g.names.map((n: any) => n.name)
    const res = await c.query(
      `select id, law_name_local, article_num, paragraph_num, source_url, coalesce(text_local, text) t
         from legal_articles where jurisdiction = $1 and law_name_local = any($2)
        order by law_name_local, article_num, paragraph_num nulls first, id`,
      [g.jurisdiction, names],
    )
    const by = new Map<string, Map<string, { ids: string[]; url: string; t: string }>>()
    for (const r of res.rows) {
      const m = by.get(r.law_name_local) ?? by.set(r.law_name_local, new Map()).get(r.law_name_local)!
      const e = m.get(r.article_num)
      if (e) { e.ids.push(r.id); e.t += " " + r.t } else m.set(r.article_num, { ids: [r.id], url: r.source_url, t: r.t })
    }
    // Copy A = the "neslužbeni prečišćeni tekst"/legalist copy when there is one.
    const [n1, n2] = names
    const isA = (n: string, url: string) => /neslužbeni prečišćeni tekst/i.test(n) || /legalist\.ba/.test(url)
    const u1 = [...by.get(n1!)!.values()][0]!.url, u2 = [...by.get(n2!)!.values()][0]!.url
    const [nameA, nameB] = isA(n1!, u1) && !isA(n2!, u2) ? [n1!, n2!] : isA(n2!, u2) && !isA(n1!, u1) ? [n2!, n1!] : [n1!, n2!]
    const A = by.get(nameA)!, B = by.get(nameB)!
    const lawKey = `${g.jurisdiction}|${g.key}`
    const ls = (lawStats[lawKey] = { jurisdiction: g.jurisdiction, nameA, nameB, pairs: 0, conflict: 0, one_sided: 0, numbers_equal: 0, no_numbers: 0, lang_variant: 0, dialect_variant: 0 })
    for (const [art, a] of A) {
      const b = B.get(art)
      if (!b) continue
      ls.pairs++
      const ta = clean(a.t), tb = clean(b.t)
      const va = variantOf(ta), vb = variantOf(tb)
      const langVariant = new Set([va.lang, vb.lang]).size === 2 && [va.lang, vb.lang].includes("hr") && [va.lang, vb.lang].includes("bs/sr")
      const weldA = weldedHeadings(ta, art), weldB = weldedHeadings(tb, art)
      const dialectVariant = va.dialect !== vb.dialect && va.dialect !== "?" && vb.dialect !== "?"
      if (langVariant) ls.lang_variant++
      if (dialectVariant) ls.dialect_variant++
      const ha = extract(ta), hb = extract(tb)
      const units = new Set([...ha, ...hb].map((h) => h.unit))
      const conflicts: any[] = []
      const oneSided: any[] = []
      for (const u of units) {
        const sa = new Set(ha.filter((h) => h.unit === u).map((h) => h.value))
        const sb = new Set(hb.filter((h) => h.unit === u).map((h) => h.value))
        const onlyA = [...sa].filter((v) => !sb.has(v)), onlyB = [...sb].filter((v) => !sa.has(v))
        if (!onlyA.length && !onlyB.length) continue
        const entry = { unit: u, a: [...sa].sort((x, y) => x - y), b: [...sb].sort((x, y) => x - y), onlyA, onlyB }
        if (sa.size && sb.size) conflicts.push(entry); else oneSided.push(entry)
      }
      // side-by-side sentences for each differing value
      const sideBySide: any[] = []
      const seen = new Set<string>()
      for (const e of [...conflicts, ...oneSided]) {
        for (const v of e.onlyA) {
          const h = ha.find((x) => x.unit === e.unit && x.value === v)!
          const sa = sentenceAt(ta, h.at)
          if (seen.has(sa)) continue
          seen.add(sa)
          const mb = bestMatch(tb, sa)
          sideBySide.push({ unit: e.unit, value_in: "A", surface: h.surface, a: sa, b: mb.s, match: mb.j })
        }
        for (const v of e.onlyB) {
          const h = hb.find((x) => x.unit === e.unit && x.value === v)!
          const sb = sentenceAt(tb, h.at)
          if (seen.has("B" + sb)) continue
          seen.add("B" + sb)
          const ma = bestMatch(ta, sb)
          sideBySide.push({ unit: e.unit, value_in: "B", surface: h.surface, a: ma.s, b: sb, match: ma.j })
        }
      }
      const status = conflicts.length ? "conflict" : oneSided.length ? "one_sided" : ha.length || hb.length ? "numbers_equal" : "no_numbers"
      ls[status]++
      pairs.push({
        jurisdiction: g.jurisdiction, law: g.key, article: art, status, langVariant, dialectVariant,
        lang: [va.lang, vb.lang], dialect: [va.dialect, vb.dialect], mixedScript: [va.mixedScript, vb.mixedScript], weldA, weldB,
        nameA, nameB, urlA: a.url, urlB: b.url, idsA: a.ids, idsB: b.ids,
        lenA: ta.length, lenB: tb.length,
        editorNoteA: /\b(napomena|op\.\s*a|prim\.\s*a)\b/i.test(ta), editorNoteB: /\b(napomena|op\.\s*a|prim\.\s*a)\b/i.test(tb),
        conflicts, oneSided, sideBySide,
        textA: ta, textB: tb,
      })
    }
  }
  await c.end()
  const file = path.join(OUT, "dup-law-substance-2026-12-02-v4.json")
  if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
  fs.writeFileSync(file, JSON.stringify({ generated: new Date().toISOString(), lawStats, pairs }, null, 1))
  const tot: Record<string, number> = {}
  for (const p of pairs) { tot[p.jurisdiction + " " + p.status] = (tot[p.jurisdiction + " " + p.status] ?? 0) + 1; if (p.langVariant) tot[p.jurisdiction + " langVariant"] = (tot[p.jurisdiction + " langVariant"] ?? 0) + 1; if (p.dialectVariant) tot[p.jurisdiction + " dialectVariant"] = (tot[p.jurisdiction + " dialectVariant"] ?? 0) + 1 }
  console.log(tot)
  console.table(Object.entries(lawStats).map(([k, v]: any) => ({ law: k.slice(0, 60), pairs: v.pairs, conflict: v.conflict, one_sided: v.one_sided, eq: v.numbers_equal, none: v.no_numbers, lang: v.lang_variant, dial: v.dialect_variant })))
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1) })

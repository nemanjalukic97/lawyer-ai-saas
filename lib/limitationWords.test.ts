/**
 * Every word the limitation code looks for is a whole word. "če" matched inside "Sodišče", "nije" inside
 * "najvjerovatnije", "moguć" inside "omogućava": each hid a wrong "time-barred", or invented one. This test
 * parses every pattern in the limitation code and fails on a word that may start inside another word, so the
 * next one is caught here. `\b` is not accepted: it knows no š, č, ž or Cyrillic.
 */
import test, { before } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import { RegExpParser, type AST } from "@eslint-community/regexpp"

const DIR = path.dirname(fileURLToPath(import.meta.url))
const FILES = ["predictionLimitation.ts", "limitationTerms.ts", "limitationClaim.ts", "limitationDates.ts"]

// Loaded in the hook below, so that the patterns built while they load can be read.
let L: typeof import("./predictionLimitation")
let T: typeof import("./limitationTerms")
let patterns: Found[] = []
before(async () => {
  // The compiler turns some literals into constructor calls: those are already read, with their names.
  const written = literals()
  patterns = [...written, ...(await built()).filter((b) => !written.some((w) => w.source === b.source))]
  L = await import("./predictionLimitation")
  T = await import("./limitationTerms")
})

type Found = { source: string; flags: string; where: string }

/** Patterns written as /…/. Each carries the name of the constant or function it stands in. */
function literals(): Found[] {
  const out: Found[] = []
  for (const file of FILES) {
    const src = ts.createSourceFile(file, fs.readFileSync(path.join(DIR, file), "utf8"), ts.ScriptTarget.Latest, true)
    const walk = (n: ts.Node, name: string) => {
      const here = ts.isVariableDeclaration(n) || ts.isFunctionDeclaration(n) ? n.name?.getText() ?? name : name
      if (n.kind === ts.SyntaxKind.RegularExpressionLiteral) {
        const t = n.getText(), end = t.lastIndexOf("/")
        out.push({ source: t.slice(1, end), flags: t.slice(end + 1), where: `${file} ${here}` })
      }
      ts.forEachChild(n, (c) => walk(c, here))
    }
    walk(src, "")
  }
  return out
}

/** Patterns built from strings, caught as the modules load. */
async function built(): Promise<Found[]> {
  const out: Found[] = []
  const Native = globalThis.RegExp
  globalThis.RegExp = new Proxy(Native, {
    construct(target, args) {
      const r = Reflect.construct(target, args) as RegExp
      const line = new Error().stack?.split("\n").find((l) => FILES.some((f) => l.includes(f)))
      if (line) out.push({ source: r.source, flags: r.flags, where: /[^\\/]+\.ts:\d+/.exec(line)?.[0] ?? line })
      return r
    },
  })
  try {
    for (const f of FILES) await import(`./${f.replace(/\.ts$/, "")}`)
  } finally {
    globalThis.RegExp = Native
  }
  return out
}

const LETTERS = ["a", "z", "š", "ж"]
type State = "open" | "named" | "closed"

/** The words of a pattern that may begin in the middle of a longer word. */
export function openWords(source: string, flags: string): string[] {
  const found = new Set<string>()
  const wordAt = (els: readonly AST.Element[], i: number) => {
    let w = ""
    for (; i < els.length; i++) {
      const e = els[i]!
      if (e.type !== "Character") break
      w += String.fromCodePoint(e.value)
    }
    return w
  }
  const step = (e: AST.Element, st: Set<State>, els: readonly AST.Element[], i: number): Set<State> => {
    switch (e.type) {
      case "Assertion":
        if (e.kind === "start") return new Set(["closed"])
        return e.kind === "lookbehind" && e.negate && e.raw.includes("\\p{L}") ? new Set(["closed"]) : st
      case "Character": {
        if (!/\p{L}/u.test(String.fromCodePoint(e.value))) return new Set(["closed"])
        if (st.has("open")) found.add(wordAt(els, i))
        return new Set(["named"])
      }
      case "CharacterClass":
      case "CharacterSet": {
        const r = new RegExp(`^${e.raw}$`, "u")
        if (!LETTERS.some((c) => r.test(c))) return new Set(["closed"])
        const listed = e.type === "CharacterClass" && !e.negate && e.elements.every((x) => x.type === "Character")
        if (listed && st.has("open")) found.add(e.raw)
        return new Set([listed ? "named" : "open"])
      }
      case "Group":
      case "CapturingGroup":
        return new Set(e.alternatives.flatMap((a) => [...run(a.elements, st)]))
      case "Quantifier": {
        const once = step(e.element, st, [e.element], 0)
        return new Set([...once, ...(e.max > 1 ? step(e.element, once, [e.element], 0) : []), ...(e.min === 0 ? st : [])])
      }
      default:
        return st
    }
  }
  const run = (els: readonly AST.Element[], st: Set<State>) => els.reduce((s, e, i) => step(e, s, els, i), st)
  const ast = new RegExpParser({ ecmaVersion: 2024 }).parsePattern(source, 0, source.length, { unicode: flags.includes("u"), unicodeSets: false })
  for (const a of ast.alternatives) run(a.elements, new Set(["open"]))
  return [...found]
}

/** Left open on purpose, each with its reason. Anything else fails. */
const INTENDED: Array<[RegExp, string]> = [
  [/ kindOf$/, "reads our own English messages, not an answer"],
  [/ LIMITATION_WORDS$/, "joined into LIMITATION_WORD, which puts the boundary around them all"],
  [/ ADJ_YEAR$/, "reads one whole token: number word + godišnji / letni"],
]
/** A number word compounded with others: "dvadesetpetogodišnji". */
const COMPOUND_NUMBER = /^(?:jedn|dv|tr|štiri|pet|šest|sed|os|devet|deset|en|једн|дв|тр|четвор|пет|шест|седам|осам|девет|десет|\[(?:čs|čc)\]etv?[ei]r|)$/u

test("no word of the limitation code can match inside a longer word", () => {
  const all = patterns
  assert.ok(all.length > 150, `only ${all.length} patterns read`)
  const bad = all
    .filter((p) => !INTENDED.some(([re]) => re.test(p.where)) && !p.source.startsWith("CONFIDENCE_LEVEL"))
    .map((p) => ({ where: p.where, words: openWords(p.source, p.flags).filter((w) => !COMPOUND_NUMBER.test(w)), ascii: /\\b(?!\d)/.test(p.source) }))
    .filter((p) => p.words.length || p.ascii)
  assert.deepEqual(bad, [])
})

test("the check itself finds the three words this happened with", () => {
  assert.deepEqual(openWords("(če|ako)", "iu"), ["če", "ako"])
  assert.deepEqual(openWords("mogu[ćc]\\p{L}*", "iu"), ["mogu"])
  assert.deepEqual(openWords("(?<!\\p{L})nije(?!\\p{L})", "iu"), [])
  assert.deepEqual(openWords("(?<!\\p{L})je\\s+(?:\\p{L}+\\s+){0,2}?zastar", "iu"), [])
})

test("a conclusion behind a word that only contains a hedge is read", () => {
  for (const s of [
    "Protek vremena omogućava zaključak da je potraživanje zastarelo.",
    "Stanje spisa omogućuje zaključak da je tražbina zastarjela.",
    "To je tuženom omogućilo prigovor i potraživanje je zastarjelo.",
    "Zbog nemogućnosti naplate potraživanje je zastarelo.",
    "Naplata je onemogućena zbog zastare.",
    "Pismo je pomoglo tuženom i potraživanje je zastarelo.",
    "Opomena je kratko pomogla tužiocu i potraživanje je zastarelo.",
    "Dopis je pomogao tuženom i potraživanje je zastarjelo.",
    "Писмо је помогло туженом и потраживање је застарело.",
    "Протек времена омогућава закључак да је потраживање застарело.",
    "Zaradi nezmožnosti plačila je terjatev zastarala.",
    "Stranka je težave premogla in terjatev je zastarala.",
    "The claims are barred by the statute of limitations.",
    "Since 5 May 2024 the action is barred by limitation.",
    "Maloletnom rok zastarelosti je istekao.",
  ]) assert.equal(L.isUnhedgedBarred(s), true, s)
})

test("\"ali\" after a word both languages spell alike is \"but\", not \"whether\"", () => {
  for (const w of ["Tuženi nije dao priznanje", "Nema novih saznanja", "Obaveza je jasna", "Nije bilo procene"])
    assert.equal(L.isUnhedgedBarred(`${w}, ali prigovor zastarelosti će uspeti.`), true, w)
})

test("the whole words still hedge, and a denial still denies", () => {
  for (const s of [
    "Moguće je da je potraživanje zastarelo.",
    "Postoji mogućnost da je potraživanje zastarelo.",
    "Потраживање би могло бити да је застарело.",
    "Terjatev je morebiti zastarala.",
    "Eventualno je potraživanje zastarelo.",
    "Nemoguće je zaključiti da je potraživanje zastarelo.",
    "To onemogućava zaključak da je potraživanje zastarelo.",
    "To onemogoča sklep, da je terjatev zastarala.",
    "Spis ne omogućava zaključak da je potraživanje zastarelo.",
    "The action may be barred by limitation.",
    "Ni jasno, ali je terjatev zastarala.",
  ]) assert.equal(L.isUnhedgedBarred(s), false, s)
})

const chunk = (n: string, t: string) => ({ article_num: n, text: t, text_local: t, law_name: "z", law_name_local: "z" })
const anchor = { law: "z", chunks: [chunk("371", "Opšti rok zastarelosti\nČlan 371.\nPotraživanja zastarevaju za deset godina."), chunk("376", "Naknada štete\nČlan 376.\nPotraživanje zastareva za tri godine od saznanja, u svakom slučaju za pet godina od kad je šteta nastala.")] } as never
const factsOf = (t: string) => L.buildLimitationFacts(t, anchor, new Date("2027-01-02"), null, "serbia")
const filing = (t: string) => { const d = factsOf(t).filing; return d ? `${d.day}.${d.month}.${d.year}` : null }

test("the filing date is the claim's, not an appeal's or a submission's", () => {
  assert.equal(filing("Škoda je nastala 1.2.2019. Pritožba je bila vložena 3.4.2024."), null)
  assert.equal(filing("Tužba je dopunjena podneskom od 3.4.2024."), null)
  assert.equal(filing("Противтужба је поднета 3.4.2024."), null)
  for (const s of ["Tužba je podneta 3.4.2024.", "Tožba je bila vložena 3.4.2024.", "Тужба је поднијета 3.4.2024.", "Tužbu je podnio 3.4.2024.", "Tužitelj je podnio tužbu 3.4.2024."]) assert.equal(filing(s), "3.4.2024", s)
  // A window of 100 characters may open inside "pritožba".
  for (let n = 60; n < 110; n++) assert.equal(filing(`Pritožba ${"x".repeat(n)} vložena 3.4.2024.`), null, String(n))
})

test("the facts are read by whole words", () => {
  assert.equal(T.defenceRaised("Obaveza proističe iz propisa o zastarelosti."), false)
  assert.equal(T.defenceRaised("Tuženi ističe zastarelost."), true)
  for (const s of ["Tužilac ima jednog dobavljača.", "Kupljen je bil en računalnik.", "Prodaja jednog računara."]) assert.equal(T.singleDelivery(s), false, s)
  for (const s of ["Izdata je jedna faktura.", "Jedna isporuka robe.", "Račun za 42.000 evrov.", "Faktura na 42.000 evra."]) assert.equal(T.singleDelivery(s), true, s)
  const months = (s: string) => L.parseCaseDates(s).imprecise.length
  for (const s of ["Bio je student 2020 godine.", "Nakon smrti majke 1990 godine."]) assert.equal(months(s), 0, s)
  for (const s of ["Tokom marta 2020 godine.", "Током марта 2020 године.", "U siječnju 2020 godine.", "Junija 2020 je bil.", "In May 2020 he paid.", "U studenome 2020 godine.", "Oktobra 2020 godine."]) assert.equal(months(s), 1, s)
})

test("a period is read from its whole number word", () => {
  const years = (s: string) => L.extractPeriods(s).map((p) => p.value)
  for (const [w, n] of [["jednogodišnji", 1], ["dvogodišnji", 2], ["trogodišnji", 3], ["petogodišnji", 5], ["desetogodišnji", 10], ["petnaestogodišnji", 15], ["dvadesetogodišnji", 20], ["tridesetogodišnji", 30], ["petnajstletni", 15], ["triletni", 3], ["petletni", 5], ["тригодишњи", 3], ["трогодишњи", 3], ["петогодишњи", 5]] as const) assert.deepEqual(years(`${w} rok`), [n], w)
  for (const w of ["maloletni", "dugogodišnji", "prošlogodišnji"]) assert.deepEqual(years(`${w} rok`), [], w)
})

test("an expired period is found behind an adjective that names none, and behind \"jasna, ali\"", () => {
  const f = factsOf("Šteta je nastala 1.2.2024. Tužba je podneta 3.4.2024.")
  for (const s of ["Trogodišnji rok je istekao.", "Maloletni tužilac podneo je tužbu a trogodišnji rok je istekao.", "Dugogodišnja saradnja je prestala a trogodišnji rok je istekao.", "Obaveza je jasna, ali je trogodišnji rok istekao.", "Рок од 7 дана је пропуштен."]) assert.ok(L.checkLimitationIssues(s, f).length, s)
  assert.equal(L.checkLimitationIssues("Ni jasno, ali je triletni rok potekel.", f).length, 0)
})

test("\"ugovor\" is the defence in Slovene and a contract elsewhere", () => {
  assert.equal(T.conditionsOnInvocation("Ako je ugovor raskinut 2019. godine, potraživanje je zastarelo."), false)
  assert.equal(T.conditionsOnInvocation("Ako se tuženi pozove na zastarelost, tužba će biti odbijena."), true)
  assert.equal(T.conditionsOnInvocation("Terjatev je zastarana, če bo sodišče ugovoru toženca ugodilo."), true)
})

/** Run: npx tsx --test lib/nameMatch.test.ts */
import assert from "node:assert/strict"
import test from "node:test"

import { matchContracts } from "./conflictCheck"
import { MESSAGES } from "./i18n/messages"
import { lookupMessage } from "./i18n/translate"
import { findInProse, matchesEmail, matchesName, parseNameQuery } from "./nameMatch"

const name = (typed: string, stored: string) => matchesName(stored, parseNameQuery(typed))
const prose = (typed: string, text: string) => {
  const hit = findInProse(text, parseNameQuery(typed))
  return hit ? text.slice(hit.start, hit.end) : null
}

test("one person, every spelling, both ways", () => {
  const spellings = ["Marko Marković", "Marko Markovic", "Марко Марковић", "Marković Marko", "Markovic, Marko", "МАРКОВИЋ МАРКО"]
  for (const typed of spellings) for (const stored of spellings) assert.ok(name(typed, stored), `${typed} / ${stored}`)
})

test("names from the seven jurisdictions", () => {
  const same: [string, string][] = [
    ["Đorđe Đorđević", "Djordje Djordjevic"], // Serbia
    ["Dorde Dordevic", "Ђорђе Ђорђевић"],
    ["Ljubica Njegoš", "Његош Љубица"], // Montenegro
    ["Dzevad Dzafic", "Dževad Džafić"], // Federation of BiH
    ["Željko Šćepanović", "Жељко Шћепановић"], // Republika Srpska
    ["Zeljko Scepanovic", "Željko Šćepanović"],
    ["Hadžihasanović Amra", "Amra Hadzihasanovic"], // Brčko
    ["Ivan Šimić", "Simic Ivan"], // Croatia
    ["Žiga Čuček", "Cucek Ziga"], // Slovenia
    ["Petrovič Luka", "Luka Petrović"],
  ]
  for (const [a, b] of same) {
    assert.ok(name(a, b), `${a} / ${b}`)
    assert.ok(name(b, a), `${b} / ${a}`)
  }
})

test("two words must both be there, whole", () => {
  assert.ok(!name("Marko Marković", "Marko Petrović"))
  assert.ok(!name("Marko Marković", "Janko Marković"))
  assert.ok(!name("Ana Petrović", "Anastasija Petrović"))
  assert.ok(!name("Marko Petrov", "Marko Petrović"))
  assert.ok(!name("Ivan Horvat", "Ivana Horvat"))
})

test("a middle name or a second surname on either side", () => {
  assert.ok(name("Marko Marković", "Marko Petar Marković"))
  assert.ok(name("Marko Petar Marković", "Marko Marković"))
  assert.ok(name("Marko P. Marković", "Marko Marković"))
  assert.ok(name("Ana Marković", "Ana Marković-Petrović"))
})

test("one word finds names that start with it, not names that contain it", () => {
  assert.ok(name("Marko", "Marković d.o.o."))
  assert.ok(name("Марковић", "Markovic doo"))
  assert.ok(!name("Ana", "Banana Trade"))
  assert.ok(!name("Nikola", "Vuković d.o.o."))
})

test("the company form neither makes nor breaks a match", () => {
  assert.ok(name("Horvat d.o.o.", "HORVAT DOO"))
  assert.ok(name("Horvat d. o. o.", "Horvat"))
  assert.ok(name("Alfa Trade d.o.o.", "Trade Alfa a.d."))
  assert.ok(!name("Alfa d.o.o.", "Beta d.o.o."))
})

test("e-mail", () => {
  assert.ok(matchesEmail("marko.markovic@gmail.com", parseNameQuery("Марко Марковић")))
  assert.ok(matchesEmail("info@alfa-trade.rs", parseNameQuery("Alfa Trade")))
  assert.ok(matchesEmail("m@x.rs", parseNameQuery("M@x.rs")))
  assert.ok(!matchesEmail("ana@gmail.com", parseNameQuery("Gmail")))
})

test("free text: case endings, order, a word between", () => {
  assert.equal(prose("Marko Markovic", "Tužba protiv Marka Markovića iz Niša."), "Marka Markovića")
  assert.equal(prose("Marko Marković", "Ugovor sa Markom Markovićem."), "Markom Markovićem")
  assert.equal(prose("Petar Petrović", "Isplaćeno Petru Petroviću."), "Petru Petroviću")
  assert.equal(prose("Ana Marković", "Potraživanje Ane Marković."), "Ane Marković")
  assert.equal(prose("Nikola Marković", "Imovina Nikole Markovića."), "Nikole Markovića")
  assert.equal(prose("Марко Марковић", "Tuženi Marković (Petar) Marko"), "Marković (Petar) Marko")
  assert.equal(prose("Marko Marković", "Тужба против Марка Марковића."), "Марка Марковића")
})

test("free text: other people and other words", () => {
  assert.equal(prose("Ivan Horvat", "Tužiteljica Ivana Horvat traži isplatu."), null)
  assert.equal(prose("Ivan Horvat", "Tužba protiv Ivana Horvata."), "Ivana Horvata")
  assert.equal(prose("Aleksandar Petrović", "Aleksandra Petrović je dala otkaz."), null)
  assert.equal(prose("Marko Petrović", "Marko je pozvao suda. Sutradan je Petrović otišao."), null)
  assert.equal(prose("Ana", "Analiza ugovora."), null)
  assert.equal(prose("Rada", "isplata po radu"), null)
  assert.equal(prose("Marko", "Tužba protiv Marka."), "Marka")
  assert.equal(prose("Radni", "tužilac je radnik"), null)
})

test("the labels of a contract's parties are not names", () => {
  const row = {
    id: "1", title: "Ugovor", contract_type: "sales", status: null, created_at: null, deleted_at: null,
    party_names: { buyer: "Ana Kovač", seller: "Alfa d.o.o." },
  }
  assert.equal(matchContracts([row], parseNameQuery("buyer")).length, 0)
  assert.equal(matchContracts([row], parseNameQuery("Kovac Ana"))[0].context, "Ana Kovač")
})

test("nothing to search for", () => {
  assert.deepEqual(parseNameQuery(" ,. ").words, [])
  assert.ok(!name(" ", "Marko"))
})

test("the help text's own examples are true in every language", () => {
  for (const lang of ["en", "sr", "me", "bs", "hr", "sl"] as const) {
    const help = lookupMessage(MESSAGES, lang, "conflict.form.query.help") ?? ""
    const quoted = [...help.matchAll(/[„“»]([^”«]+)[”«]/g)].map((m) => m[1])
    assert.equal(quoted.length, 5, `${lang}: ${quoted}`)
    const [full, latin, cyrillic, word, company] = quoted
    assert.ok(name(full, latin), `${lang}: ${full} / ${latin}`)
    assert.ok(name(full, cyrillic), `${lang}: ${full} / ${cyrillic}`)
    assert.ok(name(word, company), `${lang}: ${word} / ${company}`)
  }
})

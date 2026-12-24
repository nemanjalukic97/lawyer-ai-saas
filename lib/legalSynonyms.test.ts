/**
 * The keyword search keeps 16 synonym phrases. Until December 2026 it built every combination first,
 * so a property dispute of 1,500 characters ran the server out of memory.
 * Run: npx tsx --test lib/legalSynonyms.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { buildKeywordIlikePatterns, stemWord } from "./keywordVariants"
import { MAX_SYNONYM_PHRASE_EXPANSIONS, expandQueryWithLegalSynonyms } from "./legalSynonyms"

/** Invented. Every sentence is ordinary; more than twenty words have a one-word synonym. */
const PROPERTY_DISPUTE =
  "Tužilac i tuženi su braća i suvlasnici porodične kuće. Predmet spora je nepokretnost upisana kao svojina njihovog oca. " +
  "Tužilac tvrdi da je nepokretnost od tada držao sam, savesno i bez smetnje. Tuženi tvrdi da svojina nikada nije prešla na tužioca i da suvlasništvo postoji i danas. " +
  "Tužilac je 2011. godine nepokretnost renovirao i plaćao porez. Tuženi navodi da nije pristao da se svojina prenese. " +
  "Ta nepokretnost je data u zakup trećem licu. Tuženi traži polovinu zakupnine i ističe potraživanje iz tog osnova. Tužilac ističe da potraživanje nije dokazano. " +
  "Ta službenost nije upisana. Tuženi tvrdi da službenost umanjuje vrednost zemljišta. Veštak je procenio da nepokretnost vredi 90.000 evra. " +
  "Tuženi traži da se suvlasništvo razvrgne prodajom. Ako se nepokretnost proda, tuženi traži polovinu cene. " +
  "Smatra da obaveza isplate dospeva tek po pravnosnažnosti. Tuženi smatra da ta obaveza dospeva odmah. Obaveza prema banci iznosi 12.000 evra. " +
  "Traži da se potraživanje banke uračuna u obračun. Svedoci su potvrdili da je nepokretnost svih godina bila u državini tužioca. " +
  "Jedan svedok navodi da je svojina bila sporna još 2010. godine. Tuženi je tražio da se suvlasništvo uredi ugovorom. " +
  "Tužilac smatra da je nepokretnost u celini njegova i da svojina treba da se upiše na njegovo ime."

/** The rule, spelled out the expensive way: all combinations, most substitutions first, original before synonym. */
function everyCombination(words: string[], synonyms: Record<string, string[]>): string[] {
  let all: Array<{ text: string[]; swaps: number }> = [{ text: [], swaps: 0 }]
  for (const word of words) {
    all = all.flatMap((c) => [
      { text: [...c.text, word], swaps: c.swaps },
      ...(synonyms[word] ?? []).map((s) => ({ text: [...c.text, s], swaps: c.swaps + 1 })),
    ])
  }
  return all
    .filter((c) => c.swaps > 0)
    .sort((a, b) => b.swaps - a.swaps)
    .map((c) => c.text.join(" "))
}

test("the kept phrases are the first ones of the full ordered list", () => {
  // Longer dictionary words are placed first, so this sentence has them in that order.
  const synonyms = { potraživanje: ["tražbina"], službenost: ["služnost"], sticanje: ["stjecanje"], obaveza: ["obveza"] }
  const words = "potraživanje ili službenost ili sticanje ili obaveza i još jedna obaveza".split(" ")
  const all = everyCombination(words, synonyms)
  assert.equal(all.length, 2 ** 5 - 1)
  for (const cap of [1, 2, 7, 16, 31, 200]) {
    assert.deepEqual(expandQueryWithLegalSynonyms(words.join(" "), cap, stemWord), all.slice(0, cap), `cap ${cap}`)
  }
})

test("an ordinary property dispute gives its 16 phrases instead of running out of memory", () => {
  const phrases = expandQueryWithLegalSynonyms(PROPERTY_DISPUTE, MAX_SYNONYM_PHRASE_EXPANSIONS, stemWord)
  assert.equal(phrases.length, 16)
  assert.equal(new Set(phrases).size, 16)
  // First every word is swapped, then all but the first.
  assert.equal(/ nepokretnost /.test(phrases[0]!), false)
  assert.equal(phrases[1]!.match(/ nepokretnost /g)?.length, 1)
  assert.ok(buildKeywordIlikePatterns(PROPERTY_DISPUTE).exactPatterns.length > 0)
})

test("the work stays small when a text repeats these words hundreds of times", () => {
  const text = Array.from({ length: 40 }, () => PROPERTY_DISPUTE).join(" ")
  const started = performance.now()
  assert.equal(expandQueryWithLegalSynonyms(text, MAX_SYNONYM_PHRASE_EXPANSIONS, stemWord).length, 16)
  assert.ok(performance.now() - started < 5000)
})

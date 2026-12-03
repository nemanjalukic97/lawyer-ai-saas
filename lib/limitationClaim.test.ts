/**
 * The detector that makes the claim kind required. The 21 audit cases are the facts and
 * additional context the page sent on 2026-12-02 (scripts/out/prediction-audit-cases-2026-12-02.json).
 */
import test from "node:test"
import assert from "node:assert/strict"
import fs from "fs"
import path from "path"
import { limitationMentions, mentionsLimitation } from "./limitationClaim"

const casesFile = path.join(__dirname, "..", "scripts", "out", "prediction-audit-cases-2026-12-02.json")

test("the 21 audit cases: facts alone 0/21, facts with additional context 21/21", { skip: !fs.existsSync(casesFile) }, () => {
  const cases = JSON.parse(fs.readFileSync(casesFile, "utf8")) as Array<{ id: string; facts: string; context: string }>
  assert.equal(cases.length, 21)
  const factsOnly = cases.filter((c) => mentionsLimitation(c.facts)).map((c) => c.id)
  assert.deepEqual(factsOnly, [])
  const both = cases.map((c) => ({ id: c.id, words: limitationMentions(`${c.facts}\n${c.context}`) }))
  for (const b of both) console.log(`${b.id.padEnd(7)} ${b.words.join(", ")}`)
  assert.equal(both.filter((b) => b.words.length).length, 21)
})

test("the six languages, both scripts, ekavian and ijekavian", () => {
  for (const s of [
    "Tuženi ističe prigovor zastarelosti potraživanja.",
    "Tuženi ističe prigovor zastarjelosti potraživanja.",
    "Туженик истиче приговор застарелости.",
    "Тужени истиче приговор застарјелости.",
    "Tuženik ističe prigovor zastare tražbine.",
    "Tražbina zastarijeva za tri godine.",
    "Potraživanje zastareva za tri godine.",
    "Potraživanje застарева за три године.",
    "Toženec uveljavlja ugovor zastaranja terjatve.",
    "Zastaralni rok je pet let.",
    "Terjatev zastara v petih letih.",
    "The defendant pleads the statute of limitations.",
    "The claim is time-barred.",
    "The limitation period has run.",
  ]) assert.ok(mentionsLimitation(s), s)
})

test("not limitation: obsolete things, limitation of liability, a contract-interpretation case", () => {
  for (const s of [
    "Tuženi je isporučio zastarelu opremu i zastareli softver.",
    "Oprema je zastarjela.",
    "Ugovor sadrži odredbu o ograničenju odgovornosti (limitation of liability).",
    "Stranke se spore o tumačenju člana 5 ugovora o zakupu: da li zakupodavac snosi troškove održavanja krova.",
  ]) assert.equal(mentionsLimitation(s), false, s)
})

test("known misses: limitation described without the root stays optional (the guard is the net)", () => {
  for (const s of ["Rok za podnošenje tužbe je istekao.", "Tuženi tvrdi da je tužilac prekasno tužio.", "The claim is subject to prescription."]) {
    assert.equal(mentionsLimitation(s), false, s)
  }
})

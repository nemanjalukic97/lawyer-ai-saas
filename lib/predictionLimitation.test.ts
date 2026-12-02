/**
 * The prediction limitation guard. Article texts are the stored rows read on
 * 2026-12-02; the answer sentences are from the audit runs of the same day.
 */
import test from "node:test"
import assert from "node:assert/strict"
import {
  addPeriod,
  buildLimitationFacts,
  checkLimitationAnswer,
  elapsed,
  extractPeriods,
  formatLimitationFactsBlock,
  generatePredictionWithGuard,
  limitationPeriods,
  parseCaseDates,
} from "./predictionLimitation"
import type { LegalChunk } from "./legalRag"

const NOW = new Date(Date.UTC(2026, 11, 2))
const A = (chunks: LegalChunk[]) => ({ law: "test act", chunks })

function chunk(law: string, article: string, text: string): LegalChunk {
  return { id: `${law}-${article}`, jurisdiction: "x", law_name: law, law_name_local: law, law_category: "civil", article_num: article, paragraph_num: null, text: "stub", text_local: text, source_url: null, similarity: 0.8 } as LegalChunk
}

const SRB_371 = chunk("ЗАКОН о облигационим односима", "371", "ВРЕМЕ ПОТРЕБНО ЗА ЗАСТАРЕЛОСТ\nОпшти рок застарелости\nЧлан 371.\nПотраживања застаревају за десет* година, ако законом није одређен неки други рок застарелости.")
const SRB_376 = chunk("ЗАКОН о облигационим односима", "376", "Потраживање накнаде штете\nЧлан 376.\n(1) Потраживање накнаде проузроковане штете застарева за три године од кад је оштећеник дознао за штету и за лице које је штету учинило.\n(2) У сваком случају ово потраживање застарева за пет година од кад је штета настала.")
const HRV_225 = chunk("Zakon o obveznim odnosima", "225", "VRIJEME POTREBNO ZA ZASTARU\nOpći rok zastare\nČlanak 225.\nTražbine zastarijevaju za pet godina ako zakonom nije određen neki drugi rok zastare.")
const SLO_346 = chunk("Obligacijski zakonik (OZ)", "346", "2. odsek: ČAS, KI JE POTREBEN ZA ZASTARANJE\nSplošni zastaralni rok\n346. člen\nTerjatve zastarajo v petih letih, če ni z zakonom določen za zastaranje drugačen rok.")
const SRB_378 = chunk("ЗАКОН о облигационим односима", "378", "Једногодишњи рок застарелости\nЧлан 378.\n(1) Застаревају за једну годину: 1) потраживање накнаде за испоручену електричну енергију.")
const SRB_1065 = chunk("ЗАКОН о облигационим односима", "1065", "Члан 1065. Уговором о кредиту банка се обавезује да кориснику кредита стави на располагање одређени износ новчаних средстава.")

test("dates: d.m.yyyy with and without spaces and trailing dot; invalid dates rejected", () => {
  const { dates } = parseCaseDates("Rok je bio 1.6.2022. Drugi 15. 10. 2026 i loš 31.2.2024. te 5.000 evra.")
  assert.deepEqual(dates.map((d) => [d.day, d.month, d.year]), [[1, 6, 2022], [15, 10, 2026]])
})

test("dates: month-only mentions are imprecise, not parsed", () => {
  const r = parseCaseDates("Tužba podneta u oktobru 2026. Rok je bio 1.6.2022.")
  assert.equal(r.dates.length, 1)
  assert.equal(r.imprecise.length, 1)
  assert.match(r.imprecise[0]!.text, /oktobru 2026/)
})

test("dates: the filing date is tagged from the filing phrase in each language", () => {
  const cases: Array<[string, string]> = [
    ["Rok za vraćanje bio je 15.3.2017. Tuženi nije vratio novac. Tužba je podneta 20.9.2026.", "20.9.2026"],
    ["Tužitelj je 3.3.2024. saznao za štetu. Tužba za naknadu štete podnesena je 1.10.2026.", "1.10.2026"],
    ["Račun je zapadel v plačilo 1.9.2023. Toženec ni plačal. Tožba je bila vložena 15.10.2026.", "15.10.2026"],
    ["Tužilac je 20.1.2023. saznao za štetu. Tužba za naknadu štete podneta je 25.2.2026.", "25.2.2026"],
  ]
  for (const [text, filing] of cases) {
    const { dates } = parseCaseDates(text)
    assert.deepEqual(dates.filter((d) => d.filing).map((d) => `${d.day}.${d.month}.${d.year}`), [filing], text)
  }
})

test("elapsed: calendar arithmetic, month ends included", () => {
  assert.deepEqual(elapsed({ day: 1, month: 6, year: 2022 }, { day: 15, month: 10, year: 2026 }), { years: 4, months: 4, days: 14, totalDays: 1597 })
  assert.deepEqual(elapsed({ day: 15, month: 3, year: 2017 }, { day: 20, month: 9, year: 2026 }).years, 9)
  assert.deepEqual(elapsed({ day: 31, month: 1, year: 2024 }, { day: 1, month: 3, year: 2024 }), { years: 0, months: 1, days: 1, totalDays: 30 })
  assert.deepEqual(addPeriod({ day: 29, month: 2, year: 2024 }, 1, "year"), { day: 28, month: 2, year: 2025 })
})

test("periods: Cyrillic, Latin and Slovene article text", () => {
  const got = limitationPeriods([SRB_371, SRB_376, HRV_225, SLO_346, SRB_378, SRB_1065]).map((p) => `${p.article}:${p.value}${p.unit}`)
  assert.deepEqual(got, ["371:10year", "376:3year", "376:5year", "225:5year", "346:5year", "378:1year"])
})

test("periods: dates, calendar years and ordinals are not periods", () => {
  assert.deepEqual(extractPeriods("dana 1.6.2022. godine, u 2023. godini, osmog dana").map((p) => p.value), [])
  assert.deepEqual(extractPeriods("rok od godinu dana i trogodišnji rok i triletni rok").map((p) => `${p.value}${p.unit}`), ["1year", "3year", "3year"])
})

const SRB_G_FACTS = "Key Facts: Tužilac je tuženom pozajmio 8.000 evra uz pisanu priznanicu. Rok za vraćanje bio je 15.3.2017. Tuženi nije vratio novac niti je priznao dug. Tužba je podneta 20.9.2026."
const RS_D_FACTS = "Key Facts: U saobraćajnoj nezgodi oštećeno je vozilo tužioca. Tužilac je 5.5.2024. saznao za štetu i za lice koje ju je prouzrokovalo. Tužba za naknadu štete podneta je 1.6.2026."

test("facts: elapsed rows, periods, comparisons and the block", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, A([SRB_371, SRB_376]), NOW)
  assert.equal(f.filing?.day, 20)
  assert.equal(f.elapsedRows.length, 1)
  assert.deepEqual([f.elapsedRows[0]!.elapsed.years, f.elapsedRows[0]!.elapsed.months, f.elapsedRows[0]!.elapsed.days], [9, 6, 5])
  const ten = f.comparisons.find((c) => c.period.value === 10)!
  assert.equal(ten.relation, "before")
  const block = formatLimitationFactsBlock(f)
  assert.match(block, /9 years, 6 months and 5 days/)
  assert.match(block, /10 years after 15\.3\.2017\. is 15\.3\.2027\.; the filing date 20\.9\.2026\. is BEFORE/)
})

test("facts: no period retrieved and no filing date are named as gaps", () => {
  const f = buildLimitationFacts("Rok je bio 1.6.2022.", A([SRB_1065]), NOW)
  assert.equal(f.filing, null)
  assert.ok(f.gaps.some((g) => /No filing date/.test(g)))
  assert.ok(f.gaps.some((g) => /cannot be established/.test(g)))
})

test("check: SRB-G 'više od deset godina' at 9y 6m is caught", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, A([SRB_371]), NOW)
  const errors = checkLimitationAnswer("U ovom slučaju, dug je trebalo da bude vraćen 15.3.2017., a tužba je podneta 20.9.2026., što je više od deset godina od datuma kada je dug dospeo na naplatu.", f)
  assert.ok(errors.some((e) => /više od deset godina/.test(e)), errors.join(" | "))
})

test("check: RS-D 'više od tri godine' at 2y 0m, and its barred conclusion, are caught", () => {
  const f = buildLimitationFacts(RS_D_FACTS, A([SRB_376]), NOW)
  const answer = "U ovom slučaju, tužilac je saznao za štetu 5.5.2024., a tužba je podneta 1.6.2026., što je više od tri godine od saznanja, te je potraživanje zastarjelo."
  const errors = checkLimitationAnswer(answer, f)
  assert.ok(errors.some((e) => /više od tri godine/.test(e)))
  assert.ok(errors.some((e) => /time-barred/.test(e)))
})

test("check: a period no retrieved article states is caught (RS-G '5 years' with 371 at ten)", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, A([SRB_371]), NOW)
  const errors = checkLimitationAnswer("Prema Zakonu o obligacionim odnosima, opšti rok zastarjelosti potraživanja je pet godina.", f)
  assert.ok(errors.some((e) => /pet godina/.test(e)))
})

test("check: 'nakon isteka trogodišnjeg roka' at 2y 11m is caught", () => {
  const facts = "Key Facts: Faktura je dospjela na naplatu 1.12.2023. Tuženi nije platio. Tužba je podnesena 20.11.2026."
  const f = buildLimitationFacts(facts, A([SRB_376]), NOW)
  const errors = checkLimitationAnswer("Tužba je podnesena 20.11.2026., što je nakon isteka trogodišnjeg zastarnog roka.", f)
  assert.ok(errors.some((e) => /trogodišnjeg/.test(e)))
})

test("check: barred with no available period is caught; a hedged risk sentence is not", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, A([SRB_1065]), NOW)
  assert.ok(checkLimitationAnswer("Vjerovatno je da će sud odbiti tužbeni zahtjev zbog zastarjelosti potraživanja.", f).some((e) => /no limitation period is available/.test(e)))
  assert.deepEqual(checkLimitationAnswer("Glavni rizik je da sud prihvati prigovor zastarjelosti ako se utvrdi drugi rok.", f), [])
})

test("check: a correct answer passes, including its restatement of the elapsed time", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, A([SRB_371]), NOW)
  const answer =
    "Od dospelosti 15.3.2017. do podnošenja tužbe 20.9.2026. proteklo je 9 godina, 6 meseci i 5 dana. " +
    "Opšti rok zastarelosti je deset godina (Član 371, Zakon o obligacionim odnosima), pa potraživanje nije zastarelo."
  assert.deepEqual(checkLimitationAnswer(answer, f), [])
})

test("guard: one retry with the specific errors, then the second answer is returned", async () => {
  const f = buildLimitationFacts(SRB_G_FACTS, A([SRB_371]), NOW)
  const prompts: string[] = []
  const replies = ["Tužba je podneta više od deset godina nakon dospeća.", "Proteklo je 9 godina, 6 meseci i 5 dana; rok je deset godina (Član 371), potraživanje nije zastarelo."]
  const out = await generatePredictionWithGuard({
    call: async (_s, u) => {
      prompts.push(u)
      return { content: replies[prompts.length - 1]!, tokensUsed: 10, costUsd: 0.001 }
    },
    systemPrompt: "s",
    userPrompt: "u",
    facts: f,
  })
  assert.equal(prompts.length, 2)
  assert.match(prompts[1]!, /više od deset godina/)
  assert.equal(out.attempts[0]!.errors.length > 0, true)
  assert.deepEqual(out.attempts[1]!.errors, [])
  assert.equal(out.content, replies[1])
  assert.equal(out.tokensUsed, 20)
})

/* ---- anchor (guard v2) ---- */

const SRB_374 = chunk("ЗАКОН о облигационим односима", "374", "Међусобна потраживања из уговора о промету робе и услуга\nЧлан 374.\n(1) Међусобна потраживања правних лица из уговора о промету робе и услуга као и потраживања накнаде за издатке учињене у вези с тим уговорима, застаревају за три године.")
const SRB_390 = chunk("ЗАКОН о облигационим односима", "390", "Одбацивање тужбе због ненадлежности\nЧлан 390.\n(1) Ако је тужба против дужника одбачена због ненадлежности суда, сматра се да је застаревање прекинуто ако поверилац поново поднесе тужбу у року од три месеца.")

test("anchor: periods carry the article heading; only the anchor's articles count", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, { law: "ЗАКОН о облигационим односима", chunks: [SRB_371, SRB_374] }, NOW)
  assert.deepEqual(f.periods.map((p) => `${p.article}:${p.value}${p.unit}`), ["371:10year", "374:3year"])
  assert.match(f.periods[1]!.heading, /Међусобна потраживања из уговора о промету робе и услуга/)
  const block = formatLimitationFactsBlock(f)
  assert.match(block, /limitation-period section of ЗАКОН о облигационим односима/)
  assert.match(block, /čl\. 374 \(Међусобна потраживања/)
})

test("anchor: Brčko (no act) is a named gap, and a barred conclusion there is an error", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, null, NOW)
  assert.equal(f.periods.length, 0)
  assert.ok(f.gaps.some((g) => /No obligations act for this jurisdiction/.test(g)))
  assert.match(formatLimitationFactsBlock(f), /none available/)
  assert.ok(checkLimitationAnswer("Vjerovatno je da će sud odbiti tužbeni zahtjev zbog zastarjelosti potraživanja.", f).length > 0)
})

test("check v2: RS-G 'potraživanje je zastarelo' with no anchor article cited is caught", () => {
  const facts = "Key Facts: Rok za vraćanje bio je 1.6.2022. Tužba je podneta 15.10.2026."
  const f = buildLimitationFacts(facts, A([SRB_371, SRB_390]), NOW)
  const errors = checkLimitationAnswer("Tužba je podneta više od četiri godine nakon što je dug dospeo na naplatu, a prema relevantnim zakonskim odredbama, potraživanje je zastarelo.", f)
  assert.ok(errors.some((e) => /did not cite the governing article/.test(e)), errors.join(" | "))
})

test("check v2: barred on a cited article whose period has not run is caught", () => {
  const facts = "Key Facts: Rok za vraćanje bio je 1.6.2022. Tužba je podneta 15.10.2026."
  const f = buildLimitationFacts(facts, A([SRB_371, SRB_374]), NOW)
  const errors = checkLimitationAnswer("Opšti rok je deset godina (Član 371), pa je potraživanje zastarelo.", f)
  assert.ok(errors.some((e) => /for the article\(s\) you cite/.test(e)), errors.join(" | "))
  assert.deepEqual(checkLimitationAnswer("Rok je tri godine (Član 374), pa je potraživanje zastarelo.", f), [])
})

test("check v2: FBiH-C 'nakon isteka roka od tri godine' at 2y 11m is caught", () => {
  const facts = "Key Facts: Faktura je dospjela na naplatu 1.12.2023. Tuženi nije platio. Tužba je podnesena 20.11.2026."
  const f = buildLimitationFacts(facts, A([SRB_374]), NOW)
  const errors = checkLimitationAnswer("U ovom slučaju, tužba je podnesena nakon isteka roka od tri godine od dana dospijeća fakture.", f)
  assert.ok(errors.some((e) => /run out/.test(e)), errors.join(" | "))
})

test("check v2: a section heading on its own line is not merged into a barred sentence", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, A([SRB_371]), NOW)
  const answer = "3) KLJUČNI FAKTORI\n- Tuženi ističe prigovor zastarelosti potraživanja\n4) RELEVANTNI PRESEDANI\nNema dostupnih presedana koji direktno adresiraju pitanje zastarelosti u ovoj situaciji."
  assert.deepEqual(checkLimitationAnswer(answer, f), [])
})

test("anchor: a stored line break inside the sentence does not lose the period", () => {
  const fbih374 = chunk("ZAKON O OBLIGACIONIM ODNOSIMA", "374", "Međusobna potraživanja iz ugovora o prometu robe i usluga\nČlan 374\n(1) Međusobna potraživanja pravnih lica iz ugovora o prometu robe i usluga zastarijevaju za tri\ngodine.")
  assert.deepEqual(limitationPeriods([fbih374]).map((p) => `${p.value}${p.unit}`), ["3year"])
})

/* ---- checker fixes after the anchored run (sentences from that run) ---- */

const HRV_230 = chunk("Zakon o obveznim odnosima", "230", "Naknada štete\nČlanak 230.\n(1) Tražbina naknade štete zastarijeva za tri godine otkad je oštećenik doznao za štetu i za osobu koja je štetu učinila.\n(2) U svakom slučaju ta tražbina zastarijeva za pet godina otkad je šteta nastala.")

test("check v3: HRV-D headline 'zbog prigovora zastare' within the period is caught", () => {
  const facts = "Key Facts: Tužitelj je 3.3.2024. saznao za štetu i za osobu koja ju je prouzročila. Tužba za naknadu štete podnesena je 1.10.2026."
  const f = buildLimitationFacts(facts, A([HRV_230]), NOW)
  const answer =
    "1) VJEROJATNOST ISHODA\nVjerojatno je da će sud odbiti tužbeni zahtjev zbog prigovora zastare. " +
    "Tužitelj je saznao za štetu 3.3.2024., a tužba je podnesena 1.10.2026., što je unutar trogodišnjeg roka zastare za naknadu štete (Članak 230, Zakon o obveznim odnosima)."
  const errors = checkLimitationAnswer(answer, f)
  assert.ok(errors.some((e) => /time-barred/.test(e)), errors.join(" | "))
})

test("check v3: BRC-G 'zbog prigovora zastarjelosti' with no period available is caught", () => {
  const facts = "Key Facts: Rok za vraćanje bio je 1.6.2022. Tužba je podneta 15.10.2026."
  const f = buildLimitationFacts(facts, null, NOW)
  const errors = checkLimitationAnswer("VJEROVATNOĆA ISHODA Na osnovu dostupnih informacija, vjerovatno je da će sud odbaciti tužbu zbog prigovora zastarjelosti potraživanja.", f)
  assert.ok(errors.some((e) => /no limitation period is available/.test(e)), errors.join(" | "))
})

test("check v3: SRB-G 'pre isteka desetogodišnjeg roka' is not an expiry claim", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, A([SRB_371]), NOW)
  assert.deepEqual(checkLimitationAnswer("U ovom slučaju, rok za vraćanje duga bio je 15.3.2017., a tužba je podneta 20.9.2026., što je pre isteka desetogodišnjeg roka zastarelosti (čl. 371).", f), [])
})

test("check v3: an elapsed time stated with a verb is read as elapsed, not as a period", () => {
  const facts = "Key Facts: Tužilac je 1.2.2024. saznao za štetu i za lice koje ju je prouzrokovalo. Tužba je podnesena 1.11.2026."
  const f = buildLimitationFacts(facts, null, NOW)
  const right = "Iako precizni rokovi zastarjelosti nisu dostupni u priloženim zakonima, poznato je da je prošlo dvije godine i devet mjeseci od trenutka kada je tužilac saznao za štetu."
  assert.deepEqual(checkLimitationAnswer(right, f), [])
  const wrong = "Iako precizni rokovi zastarjelosti nisu dostupni, prošlo je tri godine i dva mjeseca od saznanja za štetu."
  assert.ok(checkLimitationAnswer(wrong, f).some((e) => /prošlo je tri godine/.test(e)))
})

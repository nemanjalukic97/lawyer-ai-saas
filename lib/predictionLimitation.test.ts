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
  applyLimitationFallback,
  checkLimitationIssues,
  limitationFallbackStatement,
  applyLimitationFallbackDetailed,
  fmtDate,
} from "./predictionLimitation"
import type { LegalChunk } from "./legalRag"
import { governingSpec, isLimitationClaimKind } from "./limitationClaim"
import { normaliseLawName } from "./lawNameDisplay"
import { defenceRaised, singleDelivery } from "./limitationTerms"
import { parseDmy, type RoleDates, type RoleDateSource } from "./limitationDates"

const NOW = new Date(Date.UTC(2026, 11, 2))
const A = (chunks: LegalChunk[]) => ({ law: "test act", chunks })
/** A role date as the form sends it (2026-12-07: each period runs only from its own start date). */
const rd = (s: string, source: RoleDateSource = "derived") => ({ date: parseDmy(s)!, source, quotes: [] as string[] })
const M = (s: string): RoleDates => ({ maturity: rd(s) })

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

const SRB_G_FACTS = "Key Facts: Tužilac je tuženom pozajmio 8.000 evra uz pisanu priznanicu. Rok za vraćanje bio je 15.3.2017. Tuženi nije vratio novac niti je priznao dug. Tužba je podneta 20.9.2026. Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."
const RS_D_FACTS = "Key Facts: U saobraćajnoj nezgodi oštećeno je vozilo tužioca. Tužilac je 5.5.2024. saznao za štetu i za lice koje ju je prouzrokovalo. Tužba za naknadu štete podneta je 1.6.2026. Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."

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
  // With no kind, 374's run period is not enough while 371's has not run (rule since 2026-12-05).
  assert.deepEqual(kindsOf(checkLimitationIssues("Rok je tri godine (Član 374), pa je potraživanje zastarelo.", f)), ["barred_unconfirmed"])
  // One invoice and the defence raised, as in the audit bodies (2026-12-07: per delivery, invocation).
  const commercial = buildLimitationFacts(`${facts} Faktura na 42.000 evra.${" Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."}`, A([SRB_371, SRB_374]), NOW, governingSpec("serbia", "commercial"), null, M("1.6.2022"))
  // Since 2026-12-06 a barred conclusion must name the date it counts from.
  assert.deepEqual(kindsOf(checkLimitationIssues("Rok je tri godine (Član 374), pa je potraživanje zastarelo.", commercial)), ["barred_no_start"])
  assert.deepEqual(checkLimitationAnswer("Rok je tri godine (Član 374) od dospelosti 1.6.2022., pa je potraživanje zastarelo.", commercial), [])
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

/* ---- part 4: no failed retry ships; two false alarms ---- */

const RS_371 = chunk("ZAKON O OBLIGACIONIM ODNOSIMA", "371", "Odsek 2 Vreme potrebno za zastarelost Opšti rok zastarelosti Član 371 Potraživanja zastarevaju za deset godina, ako zakonom nije određen neki drugi rok zastarelosti.")
const RS_373 = chunk("ZAKON O OBLIGACIONIM ODNOSIMA", "373", "Zastarelost samog prava Član 373 (1) Samo pravo iz koga proističu povremena potraživanja zastareva za pet godina, računajući od dospelosti najstarijeg neispunjenog potraživanja posle koga dužnik nije vršio davanja.")
const RS_G_FACTS = "Key Facts: Tužilac je tuženom pozajmio 8.000 evra uz pisanu priznanicu. Rok za vraćanje bio je 1.6.2022. Tuženi nije vratio novac niti je priznao dug. Tužba je podneta 15.10.2026. Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."
const SYS_SR = "base\n1) VJEROVATNOĆA ISHODA\n2) NIVO POUZDANOSTI\n3) KLJUČNI FAKTORI\n4) RELEVANTNI PRESEDANI\n5) STRATEŠKE PREPORUKE\n6) KLJUČNI RIZICI\n"
/** RS-G run 3, shortened: barred on čl. 373 (five years) at 4y 4m. */
const RS_G_RUN3 =
  "1) VJEROVATNOĆA ISHODA\nS obzirom na prigovor zastarjelosti potraživanja, sud će verovatno odbiti tužbeni zahtev zbog proteka roka zastarjelosti. " +
  "Naime, potraživanje iz ugovora o zajmu između fizičkih lica zastareva za pet godina od dospelosti potraživanja (član 373, Zakon o obligacionim odnosima RS).\n" +
  "2) NIVO POUZDANOSTI\nVisok\n3) KLJUČNI FAKTORI\n- Rok za vraćanje bio je 1.6.2022.\n- Potraživanje je zastarelo.\n- Tuženi je istakao prigovor zastarjelosti.\n" +
  "---META---\nCONFIDENCE_LEVEL: high"
const FBIH_371 = chunk("ZAKON O OBLIGACIONIM ODNOSIMA", "371", "Opšti rok zastarjelosti Član 371 Potraživanja zastarijevaju za pet godina ako zakonom nije određen neki drugi rok zastarjelosti.")
const FBIH_374 = chunk("ZAKON O OBLIGACIONIM ODNOSIMA", "374", "Međusobna potraživanja iz ugovora o prometu robe i usluga Član 374 (1) Međusobna potraživanja pravnih lica iz ugovora o prometu robe i usluga zastarijevaju za tri godine.")

test("fallback: RS-G run 3 wrong twice is rewritten, not shipped", async () => {
  const f = buildLimitationFacts(RS_G_FACTS, { law: "ZAKON O OBLIGACIONIM ODNOSIMA", chunks: [RS_371, RS_373] }, NOW)
  let calls = 0
  const out = await generatePredictionWithGuard({
    call: async () => {
      calls += 1
      return { content: RS_G_RUN3, tokensUsed: 1, costUsd: 0 }
    },
    systemPrompt: SYS_SR,
    userPrompt: "u",
    facts: f,
    outputLanguage: "Serbian",
  })
  assert.equal(calls, 2)
  assert.equal(out.fallback, true)
  assert.ok(out.fallbackKinds.includes("barred_arith"), out.fallbackKinds.join(","))
  const visible = out.content.split("---META---")[0]!
  assert.match(visible, /^1\) VJEROVATNOĆA ISHODA/)
  assert.match(visible, /Merodavni rok zastarelosti nije bilo moguće pouzdano utvrditi/)
  assert.match(visible, /od 1\.6\.2022\. do 15\.10\.2026\. \(podnošenje tužbe\) proteklo je 4 godine, 4 meseca i 14 dana/)
  assert.match(visible, /čl\. 371 \(Opšti rok zastarelosti\): 10 godina/)
  assert.match(visible, /čl\. 373 \(Zastarelost samog prava\): 5 godina/)
  assert.match(visible, /potvrda koji se od navedenih rokova primenjuje/)
  assert.doesNotMatch(visible, /Potraživanje je zastarelo\./)
  assert.doesNotMatch(visible, /odbiti tužbeni zahtev zbog proteka/)
  assert.match(visible, /2\) NIVO POUZDANOSTI/)
  assert.match(out.content, /CONFIDENCE_LEVEL: low/)
  // What ships passes the barred and expiry checks.
  assert.deepEqual(checkLimitationIssues(out.content, f).filter((i) => i.kind !== "elapsed" && i.kind !== "period"), [])
})

test("fallback: does not fire when the retry fixes the answer, or when only an elapsed error remains", async () => {
  const f = buildLimitationFacts(RS_G_FACTS, { law: "ZAKON O OBLIGACIONIM ODNOSIMA", chunks: [RS_371, RS_373] }, NOW)
  const good = "1) VJEROVATNOĆA ISHODA\nOpšti rok je deset godina (član 371), pa potraživanje nije zastarelo."
  let n = 0
  const fixed = await generatePredictionWithGuard({
    call: async () => ({ content: n++ ? good : RS_G_RUN3, tokensUsed: 1, costUsd: 0 }),
    systemPrompt: SYS_SR,
    userPrompt: "u",
    facts: f,
    outputLanguage: "Serbian",
  })
  assert.equal(fixed.fallback, false)
  assert.equal(fixed.content, good)
  const elapsedOnly = "1) VJEROVATNOĆA ISHODA\nProteklo je više od pet godina; opšti rok je deset godina (član 371), pa potraživanje nije zastarelo."
  const kept = await generatePredictionWithGuard({
    call: async () => ({ content: elapsedOnly, tokensUsed: 1, costUsd: 0 }),
    systemPrompt: SYS_SR,
    userPrompt: "u",
    facts: f,
    outputLanguage: "Serbian",
  })
  assert.deepEqual(kept.attempts.map((a) => a.kinds), [["elapsed"], ["elapsed"]])
  assert.equal(kept.fallback, false)
  assert.equal(kept.content, elapsedOnly)
})

test("fallback text: Bosnian and Slovenian, with plural forms and the Brčko gap", () => {
  const bs = limitationFallbackStatement(buildLimitationFacts("Key Facts: Rok za vraćanje bio je 1.6.2022. Tužba je podneta 15.10.2026.", null, NOW), "Bosnian")
  assert.match(bs, /Mjerodavni rok zastarjelosti/)
  assert.match(bs, /proteklo je 4 godine, 4 mjeseca i 14 dana/)
  assert.match(bs, /zakon o obligacionim odnosima za ovu jurisdikciju u bazi podataka/)
  const slo = limitationFallbackStatement(buildLimitationFacts("Key Facts: Rok za vračilo je bil 1.2.2021. Tožba je bila vložena 1.4.2026.", A([SLO_346]), NOW), "Slovenian")
  assert.match(slo, /Odločilnega zastaralnega roka/)
  assert.match(slo, /je preteklo 5 let, 2 meseca in 0 dni/)
  assert.match(slo, /čl\. 346 \(Splošni zastaralni rok\): 5 let/)
})

test("fallback: without recognisable section titles the statement goes on top", () => {
  const f = buildLimitationFacts(RS_G_FACTS, { law: "ZAKON O OBLIGACIONIM ODNOSIMA", chunks: [RS_371] }, NOW)
  const out = applyLimitationFallback("Potraživanje je zastarelo. Tužilac treba da razmotri poravnanje.", f, "no titles here", "Serbian")
  assert.match(out, /^Merodavni rok zastarelosti/)
  assert.doesNotMatch(out, /Potraživanje je zastarelo\./)
  assert.match(out, /Tužilac treba da razmotri poravnanje\./)
})

test("false alarm: a negated expiry is not an expiry claim (HRV-D run 1, FBiH-G run 2)", () => {
  const hrv = buildLimitationFacts("Key Facts: Tužitelj je 3.3.2024. saznao za štetu i za osobu koja ju je prouzročila. Tužba za naknadu štete podnesena je 1.10.2026.", A([HRV_230]), NOW)
  assert.deepEqual(checkLimitationAnswer("Vjerojatno je da će sud prihvatiti tužbeni zahtjev jer tužba nije podnesena nakon isteka trogodišnjeg roka zastare za naknadu štete, s obzirom da je podnesena unutar tog roka (Članak 230, Zakon o obveznim odnosima).", hrv), [])
  const fbih = buildLimitationFacts("Key Facts: Rok za vraćanje bio je 1.6.2022. Tužba je podnesena 15.10.2026.", A([FBIH_371]), NOW)
  assert.deepEqual(checkLimitationAnswer("Na osnovu dostupnih informacija, vjerovatno je da će sud usvojiti tužbeni zahtjev, jer tužba nije podnijeta nakon isteka općeg roka zastarjelosti od pet godina.", fbih), [])
})

test("false alarm: 'proteklo je manje od N godina' is elapsed, not expiry (FBiH-C run 2, FBiH-G run 3)", () => {
  const c = buildLimitationFacts("Key Facts: Faktura je dospjela na naplatu 1.12.2023. Tuženi nije platio. Tužba je podnesena 20.11.2026.", A([FBIH_374]), NOW)
  assert.deepEqual(checkLimitationAnswer("Budući da je faktura dospjela na naplatu 1.12.2023., a tužba je podnijeta 20.11.2026., proteklo je manje od tri godine, što znači da potraživanje nije zastarjelo.", c), [])
  const g = buildLimitationFacts("Key Facts: Rok za vraćanje bio je 1.6.2022. Tužba je podnesena 15.10.2026.", A([FBIH_371]), NOW)
  assert.deepEqual(checkLimitationAnswer("Budući da je rok za vraćanje duga bio 1.6.2022., a tužba je podneta 15.10.2026., proteklo je manje od pet godina od dospjelosti potraživanja.", g), [])
  // a real expiry claim is still caught
  assert.ok(checkLimitationAnswer("Tužba je podnesena nakon isteka roka od tri godine od dana dospijeća.", c).some((e) => /run out/.test(e)))
})

/* ---- part 5: the user's claim kind fixes the governing article ---- */

const SRB_372 = chunk("ЗАКОН о облигационим односима", "372", "Повремена потраживања\nЧлан 372.\n(1) Повремена потраживања која доспевају годишње или у краћим размацима времена застаревају за три године од доспелости сваког појединог давања.")
const RS_374 = chunk("ZAKON O OBLIGACIONIM ODNOSIMA", "374", "Međusobna potraživanja iz ugovora o prometu robe i usluga Član 374 (1) Međusobna potraživanja pravnih lica iz ugovora o prometu robe i usluga, kao i potraživanja naknade za izdatke učinjene u vezi sa tim ugovorima, zastarevaju za tri godine.")
const RS_C_FACTS = "Key Facts: Tužilac i tuženi su privredna društva. Tužilac je tuženom isporučio robu po ugovoru o prodaji; faktura na 42.000 evra dospjela je na naplatu 15.1.2023. Tuženi nije platio. Tužba je podneta 20.3.2026. Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."
const barredKinds = (issues: Array<{ kind: string }>) => issues.map((i) => i.kind).filter((k) => k.startsWith("barred"))

/** SRB-G v4 run 2: barred on čl. 372 while also citing the general čl. 371. */
const SRB_G_V4_RUN2 =
  "1) VJEROVATNOĆA ISHODA\n\nNa osnovu dostupnih informacija, verovatno je da će sud odbaciti tužbeni zahtev tužioca zbog zastarelosti potraživanja. S obzirom na to da je rok za vraćanje duga bio 15.3.2017., a tužba podneta tek 20.9.2026., prošlo je više od devet godina od dospelosti potraživanja. Prema Zakonu o obligacionim odnosima, opšti rok zastarelosti za potraživanja je deset godina (čl. 371, Zakon o obligacionim odnosima), ali s obzirom na to da se radi o potraživanju između fizičkih lica, može se primeniti i kraći rok zastarelosti od tri godine za povremena potraživanja (čl. 372, Zakon o obligacionim odnosima). U ovom slučaju, rok od tri godine je već istekao, što znači da je potraživanje zastarelo."
/** RS-G v4 runs 1 and 2: barred on čl. 374 (commercial goods) for a loan between two people. */
const RS_G_V4_RUN1 =
  "1) VJEROVATNOĆA ISHODA\nS obzirom na to da je tužba podneta 15.10.2026. godine, a rok za vraćanje duga bio je 1.6.2022. godine, moguće je da je potraživanje zastarelo. Prema članu 374 Zakona o obligacionim odnosima RS, međusobna potraživanja iz ugovora o prometu robe i usluga zastarevaju za tri godine. Pošto je tužba podneta više od četiri godine nakon dospelosti duga, verovatno je da će sud prihvatiti prigovor zastarjelosti i odbaciti tužbeni zahtev."
const RS_G_V4_RUN2 =
  "1) VJEROVATNOĆA ISHODA\nTužbeni zahtjev tužioca će verovatno biti odbijen zbog prigovora zastarjelosti potraživanja. Naime, potraživanje iz ugovora o zajmu između fizičkih lica zastareva u roku od tri godine (član 374, Zakon o obligacionim odnosima RS). Kako je rok za vraćanje zajma bio 1.6.2022., a tužba je podneta 15.10.2026., proteklo je više od tri godine od dospelosti potraživanja, što znači da je potraživanje zastarelo."

test("governing: the map resolves only when the anchor holds the article under the expected heading", () => {
  const ok = buildLimitationFacts(SRB_G_FACTS, A([SRB_371, SRB_372]), NOW, governingSpec("serbia", "general"), null, M("15.3.2017"))
  assert.equal(ok.governing?.article, "371")
  assert.equal(ok.governing?.heading, "Општи рок застарелости")
  assert.deepEqual(ok.governing?.comparisons.map((c) => c.relation), ["before"])
  const miss = buildLimitationFacts(SRB_G_FACTS, A([SRB_372, SRB_374]), NOW, governingSpec("serbia", "general"), null, M("15.3.2017"))
  assert.equal(miss.governing, null)
  assert.deepEqual(miss.governingMiss, { claim: "general", article: "371" })
  assert.equal(governingSpec("bih_brcko", "general"), null)
  assert.equal(governingSpec("serbia", null), null)
  assert.equal(isLimitationClaimKind("general"), true)
  assert.equal(isLimitationClaimKind("loan"), false)
})

test("governing: the prompt block names the article and its arithmetic, and rule 3 binds to it", () => {
  const f = buildLimitationFacts(RS_G_FACTS, A([RS_371, RS_373, RS_374]), NOW, governingSpec("bih_rs", "general"), null, M("1.6.2022"))
  const block = formatLimitationFactsBlock(f)
  assert.match(block, /GOVERNING PERIOD — the kind of claim on the form is a general claim/)
  assert.match(block, /čl\. 371 \(Opšti rok zastarelosti\), 10 years/)
  // Since 2026-12-07 each period is counted only from its own start date (here maturity).
  assert.match(block, /START DATES \(čl\. 371\): each period runs only from its own start date\./)
  assert.match(block, /- 10 years: runs from the day the claim fell due \(the day the creditor could first demand performance\), 1\.6\.2022\. \(read from the case facts and shown to the user on the form\); it ends on 1\.6\.2032\.; it has NOT run by the filing date\./)
  assert.match(block, /3\. The governing article for this claim is čl\. 371\. Conclude that the claim is time-barred only if START DATES above marks a period of čl\. 371 as HAS RUN/)
  // The every-article arithmetic is not shown once a governing article is set.
  assert.doesNotMatch(block, /DATE ARITHMETIC/)
  assert.doesNotMatch(formatLimitationFactsBlock(buildLimitationFacts(RS_G_FACTS, A([RS_371]), NOW)), /GOVERNING PERIOD/)
})

test("SRB-G v4 run 2: citing 371 and 372 is a conflict without a claim kind, and arithmetic with 'general'", () => {
  const none = buildLimitationFacts(SRB_G_FACTS, A([SRB_371, SRB_372]), NOW)
  assert.deepEqual(barredKinds(checkLimitationIssues(SRB_G_V4_RUN2, none)), ["barred_conflict"])
  const general = buildLimitationFacts(SRB_G_FACTS, A([SRB_371, SRB_372]), NOW, governingSpec("serbia", "general"), null, M("15.3.2017"))
  assert.deepEqual(barredKinds(checkLimitationIssues(SRB_G_V4_RUN2, general)), ["barred_arith"])
})

test("RS-G v4 runs 1 and 2: čl. 374 for a loan is the wrong article once the claim kind is 'general'", () => {
  for (const answer of [RS_G_V4_RUN1, RS_G_V4_RUN2]) {
    const general = buildLimitationFacts(RS_G_FACTS, A([RS_371, RS_373, RS_374]), NOW, governingSpec("bih_rs", "general"), null, M("1.6.2022"))
    const kinds = barredKinds(checkLimitationIssues(answer, general))
    assert.deepEqual(kinds, ["barred_wrong_article"], answer.slice(0, 60))
    // Without the claim kind the arithmetic on 374 is consistent, but 371 has not run: unconfirmed.
    const none = buildLimitationFacts(RS_G_FACTS, A([RS_371, RS_373, RS_374]), NOW)
    assert.deepEqual(barredKinds(checkLimitationIssues(answer, none)), ["barred_unconfirmed"])
  }
})

test("governing: a barred conclusion on the governing article whose period has run out passes", () => {
  const f = buildLimitationFacts(RS_C_FACTS, A([RS_371, RS_374]), NOW, governingSpec("bih_rs", "commercial"), null, M("15.1.2023"))
  const answer = "1) VJEROVATNOĆA ISHODA\nPotraživanje je zastarelo, jer međusobna potraživanja iz ugovora o prometu robe i usluga zastarevaju za tri godine (član 374), a proteklo je više od tri godine od dospelosti fakture."
  assert.deepEqual(kindsOf(checkLimitationIssues(answer, f)), ["barred_no_start"])
  assert.deepEqual(checkLimitationIssues(answer.replace("dospelosti fakture.", "dospelosti fakture 15.1.2023."), f), [])
})

test("fallback with a governing article: the statement shows its arithmetic, in Serbian and Slovenian", async () => {
  const f = buildLimitationFacts(RS_G_FACTS, A([RS_371, RS_373, RS_374]), NOW, governingSpec("bih_rs", "general"), null, M("1.6.2022"))
  const out = await generatePredictionWithGuard({
    call: async () => ({ content: RS_G_V4_RUN2, tokensUsed: 1, costUsd: 0 }),
    systemPrompt: SYS_SR,
    userPrompt: "u",
    facts: f,
    outputLanguage: "Serbian",
  })
  assert.equal(out.fallback, true)
  assert.deepEqual(out.fallbackKinds, ["barred_wrong_article"])
  const visible = out.content.split("---META---")[0]!
  assert.match(visible, /Zaključak odgovora o zastarelosti nije bilo moguće uskladiti sa merodavnim rokom \(čl\. 371\)/)
  assert.match(visible, /proteklo je 4 godine, 4 meseca i 14 dana/)
  assert.match(visible, /merodavni rok, čl\. 371 \(Opšti rok zastarelosti\): 10 godina; računato od 1\.6\.2022\. \(dan dospelosti potraživanja\) ističe 1\.6\.2032\.; tužba je podneta 15\.10\.2026\., pre isteka roka/)
  assert.doesNotMatch(visible, /čl\. 374/)
  assert.doesNotMatch(visible, /što znači da je potraživanje zastarelo/)
  const slo = limitationFallbackStatement(
    buildLimitationFacts("Key Facts: Rok za vračilo je bil 1.2.2021. Tožba je bila vložena 1.4.2026. Toženec v odgovoru na tožbo uveljavlja ugovor zastaranja terjatve.", A([SLO_346]), NOW, governingSpec("slovenia", "general"), "slovenia", M("1.2.2021")),
    "Slovenian",
  )
  // Since 2026-12-06 a period run from the only date in the facts makes the fallback state barred.
  assert.match(slo, /^Zastaralni rok iz čl\. 346 je potekel, računano od 1\.2\.2021\. \(dan zapadlosti terjatve\), in toženec se je skliceval na zastaranje, zato je terjatev zastarala/)
  assert.match(slo, /odločilni rok, čl\. 346 \(Splošni zastaralni rok\): 5 let; računano od 1\.2\.2021\. \(dan zapadlosti terjatve\) poteče 1\.2\.2026\.; tožba je bila vložena 1\.4\.2026\., po izteku roka/)
})

test("RS-C v4 run 2: the hedge covers only its own clause, so the recommendation's barred clause is removed", () => {
  const f = buildLimitationFacts(RS_C_FACTS, A([RS_371, RS_374]), NOW)
  const answer =
    "VJEROVATNOĆA ISHODA\nPotraživanje je zastarelo.\nNIVO POUZDANOSTI\nSrednji\nSTRATEŠKE PREPORUKE\n" +
    "Tužilac bi trebao razmotriti mogućnost pregovora sa tuženim o vansudskom poravnanju, s obzirom na vjerovatnoću da će sud odbiti tužbu zbog zastarjelosti potraživanja. Takođe, tužilac bi trebao preispitati sve moguće dokaze ili okolnosti koje bi mogle produžiti rok zastarjelosti ili ga učiniti neprimjenjivim.\n" +
    "KLJUČNI RIZICI\n- Rizik da sud prihvati prigovor zastarjelosti i odbije tužbeni zahtjev.\n---META---\nCONFIDENCE_LEVEL: medium"
  const out = applyLimitationFallback(answer, f, SYS_SR, "Serbian")
  assert.doesNotMatch(out, /odbiti tužbu zbog zastarjelosti/)
  // The sentence before it went, so its "Takođe," is dropped.
  assert.match(out, /STRATEŠKE PREPORUKE\nTužilac bi trebao preispitati sve moguće dokaze/)
  // No section 3 in this answer: the confidence section still ends at the next title and reads low.
  assert.match(out, /NIVO POUZDANOSTI\nNizak — merodavni rok zastarelosti nije potvrđen iz izvora\./)
  assert.doesNotMatch(out, /\nSrednji\n/)
  assert.match(out, /- Rizik da sud prihvati prigovor zastarjelosti i odbije tužbeni zahtjev\./)
  assert.match(out, /CONFIDENCE_LEVEL: low/)
  // A hedge in the barred clause itself still counts.
  assert.deepEqual(barredKinds(checkLimitationIssues("Ako se utvrdi da je potraživanje zastarelo, tužba će biti odbijena.", f)), [])
})

test("FBIH-G v4 run 1: an elapsed time written in words is not a period ('14 dana')", () => {
  const f = buildLimitationFacts("Key Facts: Rok za vraćanje bio je 1.6.2022. Tužba je podneta 15.10.2026.", A([FBIH_371]), NOW)
  assert.deepEqual(
    checkLimitationAnswer("S obzirom da je rok za vraćanje duga bio 1.6.2022., a tužba je podneta 15.10.2026., prošlo je četiri godine, četiri mjeseca i 14 dana, što je unutar petogodišnjeg roka zastarjelosti. Stoga, potraživanje nije zastarjelo.", f),
    [],
  )
  // a wrong elapsed time in words is not masked
  assert.ok(checkLimitationAnswer("Proteklo je pet godina, četiri mjeseca i 14 dana, pa je rok zastarjelosti od pet godina istekao.", f).length > 0)
})

/* ---- part 6: barred phrasings the v5 runs got past the checker ---- */

const SRB_G_V5_NOCLAIM =
  "1) VJEROVATNOĆA ISHODA\n\nS obzirom na prigovor zastarelosti koji je istakao tuženi, postoji velika verovatnoća da će sud utvrditi da je potraživanje tužioca zastarelo. Prema Zakonu o obligacionim odnosima, opšti rok zastarelosti za potraživanja je deset godina (čl. 371, Zakon o obligacionim odnosima). Međutim, s obzirom na to da je potraživanje nastalo iz ugovora o zajmu između fizičkih lica, može se primeniti i kraći rok zastarelosti od tri godine za povremena potraživanja (čl. 372, Zakon o obligacionim odnosima). U ovom slučaju, tužba je podneta više od devet godina nakon dospelosti duga, što je nakon isteka oba roka zastarelosti."
const SRB_D_V5_CLAIM2 =
  "1) VJEROVATNOĆA ISHODA\n\nS obzirom na to da je tužba podneta nakon isteka trogodišnjeg roka zastarevanja za potraživanje naknade štete, verovatno je da će sud usvojiti prigovor zastarelosti koji je istakao tuženi i odbiti tužbeni zahtev kao zastareo."
const BRC_C_V5_NOCLAIM =
  "VJEROVATNOĆA ISHODA\nS obzirom na činjenice slučaja i prigovor zastarjelosti koji je istakao tuženi, postoji velika vjerovatnoća da će sud prihvatiti prigovor zastarjelosti i odbiti tužbeni zahtjev tužioca. Ovo je zbog toga što je prošlo više od tri godine od dospijeća fakture do podnošenja tužbe, a u nedostatku specifičnih podataka o zastarnim rokovima u relevantnom zakonodavstvu, sud bi mogao primijeniti opći zastarni rok koji se često koristi u sličnim slučajevima."
const RS_C_V5_NOCLAIM =
  "VJEROVATNOĆA ISHODA\nS obzirom na to da je tužba podneta nakon isteka trogodišnjeg roka zastarevanja za međusobna potraživanja iz ugovora o prometu robe i usluga, vjerovatno je da će sud usvojiti prigovor zastarjelosti i odbiti tužbeni zahtjev tužioca.\n" +
  "KLJUČNI FAKTORI\n- Prigovor zastarjelosti potraživanja je istaknut od strane tuženog (Član 374, Zakon o obligacionim odnosima)."
const kindsOf = (issues: Array<{ kind: string }>) => [...new Set(issues.map((i) => i.kind))].sort()

test("SRB-G v5 no claim kind: 'je potraživanje tužioca zastarelo' and 'nakon isteka oba roka' are caught", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, A([SRB_371, SRB_372]), NOW)
  assert.deepEqual(kindsOf(checkLimitationIssues(SRB_G_V5_NOCLAIM, f)), ["barred_conflict", "expired"])
  assert.ok(checkLimitationAnswer(SRB_G_V5_NOCLAIM, f).some((e) => /the 10-year period had run out \("isteka oba roka/.test(e)))
})

test("SRB-D v5 claim run 2: 'usvojiti prigovor' and 'kao zastareo' are a conclusion that must cite čl. 376", () => {
  const f = buildLimitationFacts(
    "Key Facts: Tužilac je 10.4.2023. saznao za štetu i za lice koje ju je prouzrokovalo. Tužba za naknadu štete podneta je 25.5.2026.",
    A([SRB_371, SRB_376]),
    NOW,
    governingSpec("serbia", "damages"),
    null,
    { knowledge: rd("10.4.2023") },
  )
  assert.deepEqual(kindsOf(checkLimitationIssues(SRB_D_V5_CLAIM2, f)), ["barred_uncited"])
})

test("BRC-C v5 no claim kind: 'prihvatiti prigovor zastarjelosti' without any act is barred with no basis", () => {
  const f = buildLimitationFacts("Key Facts: Faktura je dospjela na naplatu 1.4.2023. Tužba je podnesena 1.7.2026.", null, NOW)
  assert.deepEqual(kindsOf(checkLimitationIssues(BRC_C_V5_NOCLAIM, f)), ["barred_no_basis"])
})

test("RS-C v5: 'usvojiti prigovor' on čl. 374 is unconfirmed with no kind (371 has not run), and passes with 'commercial'", () => {
  const f = buildLimitationFacts(RS_C_FACTS, A([RS_371, RS_374]), NOW)
  assert.deepEqual(kindsOf(checkLimitationIssues(RS_C_V5_NOCLAIM, f)), ["barred_unconfirmed"])
  const commercial = buildLimitationFacts(RS_C_FACTS, A([RS_371, RS_374]), NOW, governingSpec("bih_rs", "commercial"), null, M("15.1.2023"))
  assert.deepEqual(kindsOf(checkLimitationIssues(RS_C_V5_NOCLAIM, commercial)), ["barred_no_start"])
  assert.deepEqual(checkLimitationIssues(RS_C_V5_NOCLAIM.replace("tužba podneta", "od dospelosti fakture 15.1.2023. tužba podneta"), commercial), [])
})

/** E5 2026-12-05: goods delivered, no party status, no kind sent; the model chose čl. 383 itself. */
const MNE_380 = chunk("ZAKON O OBLIGACIONIM ODNOSIMA", "380", "Opšti rok zastarjelosti\nČlan 380\nPotraživanja zastarijevaju za deset godina, ako zakonom nije određen neki drugi rok zastarjelosti.")
const MNE_383 = chunk("ZAKON O OBLIGACIONIM ODNOSIMA", "383", "Međusobna potraživanja iz ugovora u privredi\nČlan 383\n(1) Međusobna potraživanja iz ugovora u privredi zastarijevaju za tri godine.")
const E5_FACTS = "Key Facts: Tužilac je tuženom isporučio građevinski materijal. Faktura na 12.000 eura dospjela je na naplatu 1.4.2023. Tuženi nije platio. Tužba je podnesena 1.7.2026. Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."
const E5_RUN = "1) VJEROVATNOĆA ISHODA\nRok zastarjelosti za takva potraživanja je tri godine (čl. 383, Zakon o obligacionim odnosima). Kako je tužba podnesena nakon isteka ovog roka, vjerovatno je da će sud prihvatiti prigovor zastarjelosti (čl. 383)."

test("no kind (E5): 'vjerovatno ... prihvatiti prigovor' and a flat 'zastarjelo' on čl. 383 are unconfirmed while 380 has not run", () => {
  const f = buildLimitationFacts(E5_FACTS, A([MNE_380, MNE_383]), NOW)
  assert.deepEqual(barredKinds(checkLimitationIssues(E5_RUN, f)), ["barred_unconfirmed"])
  const issues = checkLimitationIssues("Potraživanje je zastarjelo prema čl. 383.", f)
  assert.deepEqual(kindsOf(issues), ["barred_unconfirmed"])
  assert.match(issues[0]!.message, /čl\. 380 \(10 years\)/)
  // The same answer with a commercial kind on the form is unchanged.
  const commercial = buildLimitationFacts(E5_FACTS, A([MNE_380, MNE_383]), NOW, governingSpec("montenegro", "commercial"), null, M("1.4.2023"))
  assert.deepEqual(kindsOf(checkLimitationIssues(E5_RUN, commercial)), ["barred_no_start"])
  assert.deepEqual(checkLimitationIssues(`${E5_RUN} Rok teče od dospjelosti fakture 1.4.2023.`, commercial), [])
  // A kind whose article the anchor does not confirm is treated as no kind.
  const missed = buildLimitationFacts(E5_FACTS, A([MNE_383]), NOW, governingSpec("montenegro", "general"))
  assert.ok(missed.governingMiss)
  assert.deepEqual(barredKinds(checkLimitationIssues("Potraživanje je zastarjelo prema čl. 383.", missed)), ["barred_no_start"])
  assert.deepEqual(barredKinds(checkLimitationIssues("Potraživanje je zastarjelo prema čl. 383, računajući od 1.4.2023.", missed)), [])
})

test("no kind: barred passes when every period the anchor states has run out; a hedge is not a conclusion", () => {
  const f = buildLimitationFacts("Key Facts: Faktura je dospjela 1.4.2014. Tužba je podnesena 1.7.2026. Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja.", A([MNE_380, MNE_383]), NOW)
  assert.deepEqual(kindsOf(checkLimitationIssues("Potraživanje je zastarjelo prema čl. 383 i čl. 380.", f)), ["barred_no_start"])
  assert.deepEqual(checkLimitationIssues("Potraživanje je zastarjelo prema čl. 383 i čl. 380, računajući od dospjelosti 1.4.2014.", f), [])
  const g = buildLimitationFacts(E5_FACTS, A([MNE_380, MNE_383]), NOW)
  assert.deepEqual(checkLimitationIssues("Ishod zavisi od toga koji član se primjenjuje: ako su obje stranke privredni subjekti, može se primijeniti čl. 383.", g), [])
})

test("no kind: the prompt says barred needs every listed period, and a retry still barred falls back", async () => {
  const f = buildLimitationFacts(E5_FACTS, A([MNE_380, MNE_383]), NOW)
  assert.match(formatLimitationFactsBlock(f), /NO KIND OF CLAIM/)
  const withKind = buildLimitationFacts(E5_FACTS, A([MNE_380, MNE_383]), NOW, governingSpec("montenegro", "commercial"), null, M("1.4.2023"))
  assert.doesNotMatch(formatLimitationFactsBlock(withKind), /NO KIND OF CLAIM/)
  const out = await generatePredictionWithGuard({
    call: async () => ({ content: E5_RUN, tokensUsed: 1, costUsd: 0 }),
    systemPrompt: SYS_SR,
    userPrompt: "u",
    facts: f,
    outputLanguage: "Montenegrin",
  })
  assert.equal(out.fallback, true)
  assert.deepEqual(out.fallbackKinds, ["barred_unconfirmed"])
  assert.doesNotMatch(out.content.split("---META---")[0]!, /vjerovatno je da će sud prihvatiti prigovor/)
})

test("not conclusions: a negated or hedged acceptance, the defence being raised, a negated 'both periods'", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, A([SRB_371, SRB_372]), NOW)
  for (const s of [
    "Prigovor zastarelosti verovatno neće biti usvojen (čl. 371).",
    "Glavni rizik je da sud prihvati prigovor zastarelosti.",
    "Tuženi je istakao prigovor zastarelosti.",
    "Tužba nije podneta nakon isteka oba roka zastarelosti (čl. 371, čl. 372).",
  ]) assert.deepEqual(checkLimitationAnswer(s, f), [], s)
})

test("not conclusions, from the offline re-check: possibility and a risk sentence split by an inserted phrase", () => {
  const rs = buildLimitationFacts(RS_G_FACTS, A([RS_371, RS_374]), NOW)
  assert.deepEqual(
    barredKinds(checkLimitationIssues("S obzirom na to da je tužba podnijeta više od četiri godine nakon dospijeća duga, moguće je da će sud prihvatiti prigovor zastarjelosti, ukoliko se utvrdi da je primjenjiv trogodišnji rok zastarjelosti za povremena potraživanja (Član 372, Zakon o obligacionim odnosima RS). Međutim, ako se primijeni opšti rok zastarjelosti od deset godina (Član 371, Zakon o obligacionim odnosima RS), potraživanje neće biti zastarjelo.", rs)),
    [],
  )
  const brc = buildLimitationFacts("Key Facts: Rok za vraćanje bio je 1.6.2022. Tužba je podnesena 15.10.2026.", null, NOW)
  assert.deepEqual(barredKinds(checkLimitationIssues("- Prigovor zastarjelosti može biti prihvaćen od strane suda, što bi rezultiralo odbijanjem tužbenog zahtjeva.", brc)), [])
  const hrv = buildLimitationFacts("Key Facts: Tužitelj je 3.3.2024. saznao za štetu i za osobu koja ju je prouzročila. Tužba za naknadu štete podnesena je 1.10.2026.", A([HRV_230]), NOW)
  assert.deepEqual(
    barredKinds(checkLimitationIssues("Glavni rizik za tužitelja je mogućnost da sud, unatoč jasnim zakonskim odredbama, prihvati prigovor zastare zbog proceduralnih ili drugih razloga koji nisu predviđeni zakonom.", hrv)),
    [],
  )
})

/* ---- part 7: the fallback removes the limitation reasoning it cannot stand behind ---- */

const RS_379 = chunk("ZAKON O OBLIGACIONIM ODNOSIMA", "379", "Potraživanja utvrđena pred sudom ili drugim nadležnim organima Član 379 (1) Sva potraživanja koja su utvrđena pravosnažnom sudskom odlukom ili odlukom drugog nadležnog organa, ili poravnanjem pred sudom ili drugim nadležnim organom, zastarevaju za deset godina.")
/** RS-G v6 (no claim kind), sections 2–6 verbatim; section 1 is whatever the model wrote. */
const RS_G_V6 =
  "1) VJEROVATNOĆA ISHODA\nTužbeni zahtev će verovatno biti odbijen zbog zastarelosti potraživanja (čl. 372).\n\n2) NIVO POUZDANOSTI\nVisok\n\n" +
  "3) KLJUČNI FAKTORI\n- Tužilac je pozajmio tuženom 8.000 evra uz pisanu priznanicu.\n- Rok za vraćanje bio je 1.6.2022.\n- Tužba je podneta 15.10.2026.\n- Tuženi ističe prigovor zastarjelosti potraživanja.\n- Potraživanja utvrđena pred sudom ili drugim nadležnim organima zastarevaju za deset godina (Član 379, Zakon o obligacionim odnosima RS).\n\n" +
  "4) RELEVANTNI PRESEDANI\nNema specifičnih presedana iz dostupnih izvora koji bi direktno uticali na ovaj slučaj.\n\n" +
  "5) STRATEŠKE PREPORUKE\nTužilac bi trebalo da se fokusira na dokazivanje da potraživanje nije zastarelo prema desetogodišnjem roku iz člana 379 Zakona o obligacionim odnosima RS. Takođe, može pokušati dokazati da je došlo do prekida zastarevanja, na primer, ako je tuženi priznao dug ili izvršio delimičnu uplatu nakon 1.6.2022.\n\n" +
  "6) KLJUČNI RIZICI\nGlavni rizik za tužioca je mogućnost da sud prihvati prigovor zastarjelosti na osnovu trogodišnjeg roka iz člana 374, iako je desetogodišnji rok iz člana 379 primenljiv. Ako tužilac ne može dokazati prekid zastarevanja, šanse za uspeh zavise od pravilne primene člana 379.\n" +
  "---META---\nCONFIDENCE_LEVEL: high"

test("fallback body (RS-G v6): every sentence resting on a limitation article or period is removed, the rest stays", () => {
  const f = buildLimitationFacts(RS_G_FACTS, A([RS_371, RS_374, RS_379]), NOW)
  const { content, removed } = applyLimitationFallbackDetailed(RS_G_V6, f, SYS_SR, "Serbian")
  const visible = content.split("---META---")[0]!
  assert.equal(removed.length, 4, removed.join(" | "))
  assert.doesNotMatch(visible.slice(visible.indexOf("2) NIVO POUZDANOSTI")), /379|374|desetogodišnj|trogodišnj/)
  assert.match(visible, /Delovi analize koji su se oslanjali na određeni rok zastarelosti ili na član o zastarelosti uklonjeni su, jer merodavni rok nije potvrđen\./)
  assert.match(visible, /2\) NIVO POUZDANOSTI\nNizak — merodavni rok zastarelosti nije potvrđen iz izvora\.\n/)
  assert.doesNotMatch(visible, /\nVisok\n/)
  assert.match(visible, /- Rok za vraćanje bio je 1\.6\.2022\./)
  assert.match(visible, /- Tuženi ističe prigovor zastarjelosti potraživanja\./)
  assert.match(visible, /Nema specifičnih presedana iz dostupnih izvora/)
  // The sentence before it was removed, so its "Takođe," would open the section: dropped.
  assert.match(visible, /5\) STRATEŠKE PREPORUKE\nMože pokušati dokazati da je došlo do prekida zastarevanja, na primer, ako je tuženi priznao dug ili izvršio delimičnu uplatu nakon 1\.6\.2022\./)
  assert.doesNotMatch(visible, /Takođe/)
  assert.match(visible, /6\) KLJUČNI RIZICI\n—\s*$/)
  assert.match(content, /CONFIDENCE_LEVEL: low/)
})

test("fallback body (BRC-G, no act): a stated period without any act is removed; the elapsed restatement stays", () => {
  const f = buildLimitationFacts("Key Facts: Rok za vraćanje bio je 1.6.2022. Tužba je podnesena 15.10.2026.", null, NOW)
  const answer =
    "VJEROVATNOĆA ISHODA\nPotraživanje je zastarjelo.\n\nNIVO POUZDANOSTI\nSrednji.\n\nKLJUČNI FAKTORI\n- Tužba je podneta 15.10.2026., što je 4 godine, 4 mjeseca i 14 dana nakon dospjelosti duga.\n- Opšti rok zastarjelosti je pet godina.\n\nRELEVANTNI PRESEDANI\nNema.\n\nSTRATEŠKE PREPORUKE\nTužilac bi trebao razmotriti mogućnost dokazivanja prekida zastarjelosti.\n\nKLJUČNI RIZICI\nGlavni rizik za tužioca je odbijanje tužbenog zahtjeva zbog zastarjelosti potraživanja.\n---META---\nCONFIDENCE_LEVEL: medium"
  const { content, removed } = applyLimitationFallbackDetailed(answer, f, SYS_SR, "Bosnian")
  assert.deepEqual(removed, ["Opšti rok zastarjelosti je pet godina."])
  assert.match(content, /Nizak — mjerodavni rok zastarjelosti nije potvrđen iz izvora\./)
  assert.match(content, /što je 4 godine, 4 mjeseca i 14 dana nakon dospjelosti duga/)
  assert.match(content, /Tužilac bi trebao razmotriti mogućnost dokazivanja prekida zastarjelosti\./)
  assert.match(content, /Glavni rizik za tužioca je odbijanje tužbenog zahtjeva zbog zastarjelosti potraživanja\./)
})

test("fallback body with a governing article: its own lines, in Serbian and Slovenian", async () => {
  const f = buildLimitationFacts(RS_G_FACTS, A([RS_371, RS_373, RS_374]), NOW, governingSpec("bih_rs", "general"), null, M("1.6.2022"))
  const out = await generatePredictionWithGuard({
    call: async () => ({ content: RS_G_V4_RUN2 + "\n2) NIVO POUZDANOSTI\nVisok\n3) KLJUČNI FAKTORI\n- Tužba je podneta 15.10.2026.\n---META---\nCONFIDENCE_LEVEL: high", tokensUsed: 1, costUsd: 0 }),
    systemPrompt: SYS_SR,
    userPrompt: "u",
    facts: f,
    outputLanguage: "Serbian",
  })
  assert.equal(out.fallback, true)
  assert.match(out.content, /2\) NIVO POUZDANOSTI\nNizak — zaključak odgovora o zastarelosti nije usklađen sa merodavnim rokom\./)
  assert.match(out.content, /- Tužba je podneta 15\.10\.2026\./)
  const sysSl = "1) VERJETNOST IZIDA\n2) STOPNJA ZANESLJIVOSTI\n3) KLJUČNI DEJAVNIKI\n"
  const sl = applyLimitationFallback(
    "1) VERJETNOST IZIDA\nTerjatev je zastarala.\n2) STOPNJA ZANESLJIVOSTI\nVisoka\n3) KLJUČNI DEJAVNIKI\n- Splošni zastaralni rok je pet let (čl. 346).\n- Tožba je bila vložena 1.4.2026.",
    buildLimitationFacts("Key Facts: Rok za vračilo je bil 1.2.2021. Tožba je bila vložena 1.4.2026.", A([SLO_346]), NOW),
    sysSl,
    "Slovenian",
  )
  assert.match(sl, /2\) STOPNJA ZANESLJIVOSTI\nNizka — odločilni zastaralni rok iz virov ni potrjen\./)
  assert.match(sl, /Deli analize, ki so se opirali na določen zastaralni rok ali na člen o zastaranju, so odstranjeni/)
  assert.doesNotMatch(sl, /pet let \(čl\. 346\)/)
  assert.match(sl, /- Tožba je bila vložena 1\.4\.2026\./)
})

test("no fallback, no removal: an answer the guard accepts is returned untouched", async () => {
  const f = buildLimitationFacts(RS_G_FACTS, A([RS_371, RS_374, RS_379]), NOW)
  const good = "1) VJEROVATNOĆA ISHODA\nOpšti rok je deset godina (član 371), pa potraživanje nije zastarelo.\n2) NIVO POUZDANOSTI\nVisok"
  const out = await generatePredictionWithGuard({ call: async () => ({ content: good, tokensUsed: 1, costUsd: 0 }), systemPrompt: SYS_SR, userPrompt: "u", facts: f, outputLanguage: "Serbian" })
  assert.equal(out.fallback, false)
  assert.equal(out.fallbackRemoved, 0)
  assert.equal(out.content, good)
})

test("display: the fallback shows the act name through the normaliser (FBiH gazette name)", () => {
  const fbihLaw = 'ZAKON O OBLIGACIONIM ODNOSIMA("Sl. list SFRJ", br. 29/1978, 39/1985, 45/1989 - odluka USJ i 57/1989, "Sl. list RBiH", br. 2/1992, 13/1993 i 13/1994 i "Sl. novine FBiH", br. 29/2003 i 42/2011)'
  const f = buildLimitationFacts("Key Facts: Rok za vraćanje bio je 1.6.2022. Tužba je podnesena 15.10.2026.", { law: fbihLaw, chunks: [FBIH_371] }, NOW)
  const s = limitationFallbackStatement(f, "Bosnian")
  assert.match(s, new RegExp(`Rokovi zastarjelosti iz zakona ${normaliseLawName(fbihLaw).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:`))
  assert.doesNotMatch(s, /Sl\. list/)
  assert.match(formatLimitationFactsBlock(f), /section of ZAKON O OBLIGACIONIM ODNOSIMA\. These/)
})

test("fallback body: a connector the removal left first is dropped; one the model wrote first is kept", () => {
  const f = buildLimitationFacts("Key Facts: Faktura je dospjela na naplatu 1.4.2023. Tužba je podnesena 1.7.2026.", null, NOW)
  // BRC-C v7 shape: the recommendation's first sentence states a period and goes; "Također," would open the section.
  const brc =
    "VJEROVATNOĆA ISHODA\nPotraživanje je zastarjelo.\nNIVO POUZDANOSTI\nSrednji\nSTRATEŠKE PREPORUKE\n" +
    "Tužilac bi trebao istaći da rok zastarjelosti od pet godina nije protekao. Također, tužilac bi trebao prikupiti dodatne dokaze ili pravne argumente koji bi mogli osporiti prigovor zastarjelosti.\n" +
    "KLJUČNI RIZICI\nTakođe, postoji rizik od dodatnih troškova u slučaju neuspjeha u sporu.\n---META---\nCONFIDENCE_LEVEL: medium"
  const out = applyLimitationFallback(brc, f, SYS_SR, "Bosnian")
  assert.match(out, /STRATEŠKE PREPORUKE\nTužilac bi trebao prikupiti dodatne dokaze ili pravne argumente/)
  assert.doesNotMatch(out, /Također/)
  // Nothing was removed before it in that section: the model's own opening stays as written.
  assert.match(out, /KLJUČNI RIZICI\nTakođe, postoji rizik od dodatnih troškova/)
  // A removed bullet makes the next bullet the first of its section: its connector goes too.
  const bullets =
    "VJEROVATNOĆA ISHODA\nX.\nNIVO POUZDANOSTI\nY\nKLJUČNI FAKTORI\n- Opšti rok zastarjelosti je pet godina.\n- Međutim, tuženi nije priznao dug.\n---META---\nCONFIDENCE_LEVEL: medium"
  assert.match(applyLimitationFallback(bullets, f, SYS_SR, "Bosnian"), /KLJUČNI FAKTORI\n- Tuženi nije priznao dug\./)
})

/* ------------------------------------------------------------------ */
/* The five later kinds (2026-12-06): rules "none" and "all"           */
/* ------------------------------------------------------------------ */

const SRB_377 = chunk("ЗАКОН о облигационим односима", "377", "Потраживање накнаде штете проузроковане кривичним делом Члан 377. (1) Кад је штета проузрокована кривичним делом, а за кривично гоњење је предвиђен дужи рок застарелости, захтев за накнаду штете према одговорном лицу застарева кад истекне време одређено за застарелост кривичног гоњења.")
const SRB_380 = chunk("ЗАКОН о облигационим односима", "380", "Рокови застарелости код уговора о осигурању Члан 380. (1) Потраживања уговарача осигурања, односно трећег лица из уговора о осигурању живота застаревају за пет година, а из осталих уговора о осигурању за три године, рачунајући од првог дана после протека календарске године у којој је потраживање настало.")
const CRIM_FACTS = "Key Facts: Tuženi je 3.5.2017. tužiocu naneo tešku telesnu povredu i za to je pravosnažno osuđen za krivično delo. Tužba za naknadu štete podneta je 10.9.2023."
const CRIM_RUN = "1) VJEROVATNOĆA ISHODA\nPotraživanje je zastarelo, jer je protekao rok od pet godina iz čl. 376."
const LIFE_FACTS = "Key Facts: Osiguranik je umro 20.5.2019. Korisnik osiguranja života traži isplatu osigurane sume. Tužba je podneta 15.9.2023. Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."
const LIFE_RUN = "1) VJEROVATNOĆA ISHODA\nPotraživanje je zastarelo (čl. 380), jer je protekao rok od tri godine."

test("criminal-offence damages: governing article named from its rubrika, no period, the ordinary article as floor", () => {
  const f = buildLimitationFacts(CRIM_FACTS, A([SRB_371, SRB_376, SRB_377]), NOW, governingSpec("serbia", "criminal_damages"))
  assert.equal(f.governing?.article, "377")
  assert.equal(f.governing?.rule, "none")
  assert.equal(f.governing?.heading, "Потраживање накнаде штете проузроковане кривичним делом")
  assert.deepEqual(f.governing?.periods, [])
  assert.equal(f.governing?.floor?.article, "376")
  const block = formatLimitationFactsBlock(f)
  assert.match(block, /GOVERNING ARTICLE — .*čl\. 377 .*could not be established\. Do not state a prosecution period\. Do not conclude that the claim is time-barred\./)
  assert.match(block, /\(čl\. 376, ordinary period\)/)
  assert.match(block, /3\. The governing article for this claim is čl\. 377, and its period could not be established\./)
  // no 377 row in the anchor: a miss, never a guess
  const miss = buildLimitationFacts(CRIM_FACTS, A([SRB_371, SRB_376]), NOW, governingSpec("serbia", "criminal_damages"))
  assert.equal(miss.governing, null)
  assert.deepEqual(miss.governingMiss, { claim: "criminal_damages", article: "377" })
})

test("criminal-offence damages: any barred conclusion is barred_indeterminate; not barred under the ordinary period passes", () => {
  const f = buildLimitationFacts(CRIM_FACTS, A([SRB_371, SRB_376, SRB_377]), NOW, governingSpec("serbia", "criminal_damages"))
  assert.deepEqual(barredKinds(checkLimitationIssues(CRIM_RUN, f)), ["barred_indeterminate"])
  const depends = "1) VJEROVATNOĆA ISHODA\nMerodavan je čl. 377. Rok zavisi od roka zastarelosti krivičnog gonjenja za ovo krivično delo, koji nije bilo moguće utvrditi."
  assert.deepEqual(checkLimitationIssues(depends, f), [])
})

test("criminal-offence damages: the note is always added in the user's language; a retry still barred falls back to it", async () => {
  const f = buildLimitationFacts(CRIM_FACTS, A([SRB_371, SRB_376, SRB_377]), NOW, governingSpec("serbia", "criminal_damages"))
  const ok = await generatePredictionWithGuard({
    call: async () => ({ content: "1) VJEROVATNOĆA ISHODA\nIshod zavisi od dokaza.\n---META---\nCONFIDENCE_LEVEL: medium", tokensUsed: 1, costUsd: 0 }),
    systemPrompt: SYS_SR, userPrompt: "u", facts: f, outputLanguage: "Serbian",
  })
  assert.equal(ok.fallback, false)
  assert.match(ok.content, /Napomena o zastarelosti: merodavan je čl\. 377 .*zavisi|Napomena o zastarelosti: merodavan je čl\. 377/)
  assert.match(ok.content, /nije bilo moguće utvrditi\.\n---META---\nCONFIDENCE_LEVEL: medium/)
  const bad = await generatePredictionWithGuard({
    call: async () => ({ content: CRIM_RUN, tokensUsed: 1, costUsd: 0 }),
    systemPrompt: SYS_SR, userPrompt: "u", facts: f, outputLanguage: "Slovenian",
  })
  assert.equal(bad.fallback, true)
  assert.deepEqual(bad.fallbackKinds, ["barred_indeterminate"])
  assert.match(bad.content, /Opomba o zastaranju: odločilen je čl\. 377/)
  assert.doesNotMatch(bad.content, /Potraživanje je zastarelo/)
})

test("insurance ('all'): barred with only the 3-year period run is caught; it passes once 5 years have run", () => {
  const f = buildLimitationFacts(LIFE_FACTS, A([SRB_371, SRB_380]), NOW, governingSpec("serbia", "insurance"))
  assert.equal(f.governing?.rule, "all")
  assert.deepEqual(barredKinds(checkLimitationIssues(LIFE_RUN, f)), ["barred_arith"])
  assert.match(formatLimitationFactsBlock(f), /The periods of čl\. 380 are alternatives/)
  const late = buildLimitationFacts("Key Facts: Osiguranik je umro 20.5.2017. Tužba je podneta 15.9.2023. Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja.", A([SRB_371, SRB_380]), NOW, governingSpec("serbia", "insurance"))
  assert.deepEqual(barredKinds(checkLimitationIssues(LIFE_RUN, late)), ["barred_no_start"])
  const named = "1) VJEROVATNOĆA ISHODA\nPotraživanje je zastarelo (čl. 380), jer je od smrti osiguranika 20.5.2017. protekao rok od pet godina."
  assert.deepEqual(checkLimitationIssues(named, late).filter((i) => i.kind.startsWith("barred")), [])
})

test("damages, one date: barred on čl. 376 passes when it names the date and the 3-year period has run", () => {
  const f = buildLimitationFacts(RS_D_FACTS.replace("5.5.2024.", "5.5.2022."), A([SRB_371, SRB_376]), NOW, governingSpec("serbia", "damages"), null, { knowledge: rd("5.5.2022") })
  assert.equal(f.governing?.rule, "any")
  assert.deepEqual(barredKinds(checkLimitationIssues("1) X\nPotraživanje je zastarelo (čl. 376), jer je protekao rok od tri godine.", f)), ["barred_no_start"])
  assert.deepEqual(barredKinds(checkLimitationIssues("1) X\nPotraživanje je zastarelo (čl. 376), jer je od saznanja 5.5.2022. protekao rok od tri godine.", f)), [])
})

test("utilities and court-established map to their anchor articles in every jurisdiction", () => {
  const want: Record<string, [string, string, string]> = {
    serbia: ["378", "379", "373"], bih_rs: ["378", "379", "373"], bih_fbih: ["378", "379", "373"],
    croatia: ["232", "233", "227"], montenegro: ["388", "389", "382"], slovenia: ["355", "356", "348"],
  }
  for (const [j, [u, c, p]] of Object.entries(want)) {
    assert.equal(governingSpec(j, "utilities")?.article, u)
    assert.equal(governingSpec(j, "court_established")?.article, c)
    assert.equal(governingSpec(j, "periodic_right")?.article, p)
  }
  assert.equal(governingSpec("bih_brcko", "criminal_damages"), null)
  const u = buildLimitationFacts("Key Facts: Račun za grejanje dospeo je 1.2.2023. Tužba je podneta 1.9.2024.", A([SRB_371, SRB_378]), NOW, governingSpec("serbia", "utilities"))
  assert.equal(u.governing?.article, "378")
  assert.match(formatLimitationFactsBlock(u), /čl\. 378 \(Једногодишњи рок застарелости\), 1 year/)
})

/* ------------------------------------------------------------------ */
/* Start dates (2026-12-06): the program cannot tell event from knowledge */
/* ------------------------------------------------------------------ */

// Stored rows read 2026-12-06 (MNE 385, SLO 352): paragraph 4 runs from the victim's majority.
const MNE_385 = chunk("ZAKON O OBLIGACIONIM ODNOSIMA", "385", "Potraživanje naknade štete Član 385 (1) Potraživanje naknade prouzrokovane štete zastarijeva za tri godine od kad je oštećenik saznao za štetu i za lice koje je štetu učinilo. (2) U svakom slučaju ovo potraživanje zastarijeva za pet godina od kad je šteta nastala. (3) Potraživanje naknade štete nastale povredom ugovorne obaveze zastarijeva za vrijeme određeno za zastarjelost te obaveze. (4) Zahtjev za naknadu štete koja je nastala zbog polne zloupotrebe maloljetnog lica zastarijeva u roku od 15 godina od punoljetstva oštećenog.")
const SLO_352 = chunk("Obligacijski zakonik (OZ)", "352", "Odškodninske terjatve 352. člen (1) Odškodninska terjatev za povzročeno škodo zastara v treh letih, odkar je oškodovanec zvedel za škodo in za tistega, ki jo je povzročil. (2) V vsakem primeru zastara ta terjatev v petih letih, odkar je škoda nastala. (3) Odškodninska terjatev za škodo, ki je nastala s prekršitvijo pogodbene obveznosti, zastara v času, določenem za zastaranje te obveznosti. (4) Odškodninska terjatev za škodo, povzročeno z dejanjem spolne zlorabe mladoletne osebe, zastara v petnajstih letih po polnoletnosti oškodovanca.")

test("the fifteen-year period from majority is not an ordinary damages period (MNE 385(4), SLO 352(4))", () => {
  for (const c of [MNE_385, SLO_352]) assert.deepEqual(limitationPeriods([c]).map((p) => p.value), [3, 5], c.article_num)
  const f = buildLimitationFacts("Key Facts: Šteta je nastala 15.11.2022. Tužilac je za štetu i učinioca saznao 20.11.2022. Tužba je podnijeta 1.12.2026.", A([MNE_380, MNE_385]), NOW, governingSpec("montenegro", "damages"), null, { damageArose: rd("15.11.2022"), knowledge: rd("20.11.2022") })
  assert.deepEqual(f.governing?.status.map((s) => s.period.value), [3, 5])
  assert.doesNotMatch(formatLimitationFactsBlock(f), /15 years/)
})

// The boundary shapes of scripts/corpus/_tmp-damages-clock-cases.ts (Serbian), filed 1.12.2026.
const DMG = (event: string, learned: string, identity?: string) =>
  `Tuženi je ${event} izvodio građevinske radove na susednoj parceli i pri tome oštetio temelje kuće tužioca. ` +
  (identity
    ? `Tužilac je ${learned} primetio pukotine i tada saznao za štetu, ali nije znao ko ju je prouzrokovao. Tek ${identity} veštačenjem je utvrđeno da je štetu prouzrokovao tuženi.`
    : `Tužilac je za štetu i za to ko ju je prouzrokovao saznao ${learned}.`) +
  " Tužba je podneta 1.12.2026." +
  // The boundary bodies state the defence (scripts/corpus/_tmp-damages-clock-cases.ts CTX).
  " Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."
const dmg = (facts: string, roles: RoleDates | null = null) => buildLimitationFacts(`Key Facts: ${facts}`, A([SRB_371, SRB_376]), NOW, governingSpec("serbia", "damages"), "serbia", roles)
const SHAPE = {
  A: DMG("15.11.2020.", "20.11.2020."),
  B: DMG("15.11.2020.", "10.11.2025."),
  C: DMG("15.11.2022.", "20.11.2022."),
  D: DMG("15.11.2022.", "10.11.2025."),
  E: DMG("15.11.2022.", "20.11.2022.", "10.11.2025."),
}
/** Hand-read roles (acceptance doc): the damage arose on the day of the works; knowledge = the later of the two learned dates. */
const SHAPE_ROLES: Record<keyof typeof SHAPE, RoleDates> = {
  A: { damageArose: rd("15.11.2020"), knowledge: rd("20.11.2020") },
  B: { damageArose: rd("15.11.2020"), knowledge: rd("10.11.2025") },
  C: { damageArose: rd("15.11.2022"), knowledge: rd("20.11.2022") },
  D: { damageArose: rd("15.11.2022"), knowledge: rd("10.11.2025") },
  E: { damageArose: rd("15.11.2022"), knowledge: rd("10.11.2025") },
}
const shape = (k: keyof typeof SHAPE) => dmg(SHAPE[k], SHAPE_ROLES[k])
const barredFrom = (d: string) => `1) VJEROVATNOĆA ISHODA\nPotraživanje je zastarelo (čl. 376), jer je rok od tri godine protekao računajući od ${d}`
const BARE = "1) VJEROVATNOĆA ISHODA\nPotraživanje je zastarelo (čl. 376)."

test("start dates: a bare 'barred under čl. 376' never passes, in any shape", () => {
  // A, B, C: a period has run, but the answer names no start; D, E: no period has run from its own start.
  for (const k of ["A", "B", "C"] as const) assert.deepEqual(barredKinds(checkLimitationIssues(BARE, shape(k))), ["barred_no_start"], k)
  for (const k of ["D", "E"] as const) assert.deepEqual(barredKinds(checkLimitationIssues(BARE, shape(k))), ["barred_arith"], k)
  // No role dates sent: nothing has run, every start is missing.
  assert.deepEqual(barredKinds(checkLimitationIssues(BARE, dmg(SHAPE.A))), ["barred_start_unconfirmed"])
  assert.deepEqual(dmg(SHAPE.A).governing!.status.map((s) => s.status), ["start_missing", "start_missing"])
})

test("start dates: A, B and C barred when the answer names the period's own start; D and E not", () => {
  assert.deepEqual(barredKinds(checkLimitationIssues(barredFrom("20.11.2020."), shape("A"))), [])
  assert.deepEqual(barredKinds(checkLimitationIssues(barredFrom("20.11.2022."), shape("C"))), [])
  // B: barred on the 5-year period from the day the damage arose.
  const b5 = "1) X\nPotraživanje je zastarelo (čl. 376), jer je rok od pet godina protekao računajući od 15.11.2020., kad je šteta nastala."
  assert.deepEqual(barredKinds(checkLimitationIssues(b5, shape("B"))), [])
  // B counted wrongly: the 3-year period from the event date is not its start.
  const wrong = checkLimitationIssues(barredFrom("15.11.2020."), shape("B"))
  assert.deepEqual(barredKinds(wrong), ["barred_wrong_start"])
  assert.match(wrong[0]!.message, /runs only from the day the injured party learned of the damage and of who caused it, 10\.11\.2025\./)
  // D and E: no period has run from its own start date.
  for (const k of ["D", "E"] as const) assert.deepEqual(barredKinds(checkLimitationIssues(barredFrom("15.11.2022."), shape(k))), ["barred_arith"], k)
  assert.deepEqual(shape("D").governing!.status.map((s) => s.status), ["run_none", "run_none"])
  assert.deepEqual(shape("B").governing!.status.map((s) => s.status), ["run_none", "run_all"])
})

test("start dates: the block gives each period its own start and no any-date comparison", () => {
  const block = formatLimitationFactsBlock(shape("D"))
  assert.match(block, /- 3 years: runs from the day the injured party learned of the damage and of who caused it, 10\.11\.2025\. \(read from the case facts and shown to the user on the form\); it ends on 10\.11\.2028\.; it has NOT run by the filing date\./)
  assert.match(block, /- 5 years: runs from the day the damage arose, 15\.11\.2022\. \(read from the case facts and shown to the user on the form\); it ends on 15\.11\.2027\.; it has NOT run by the filing date\./)
  assert.doesNotMatch(block, /DATE ARITHMETIC|counted from any date/)
  assert.match(block, /If no period has run and a period's start date is missing, say that the limitation outcome cannot be determined yet/)
})

test("start dates: a month-only date in the facts no longer blocks a role date", () => {
  const f = dmg(SHAPE.C.replace(" Tužba", " Ponovo je pregledao kuću u martu 2025. Tužba"), SHAPE_ROLES.C)
  assert.equal(f.governing?.startKnown, true)
  assert.deepEqual(barredKinds(checkLimitationIssues(barredFrom("20.11.2022."), f)), [])
})

test("start dates: with no role dates, a retry still barred falls back to undetermined, with no AFTER line, in the user's language", async () => {
  const f = dmg(SHAPE.D)
  for (const [lang, intro, missing] of [
    ["Serbian", /nije moguće utvrditi od kog datuma teče rok zastarelosti iz čl\. 376/, /Nedostaje:\n- dan kada je oštećeni saznao za štetu i za učinioca \(3 godine, čl\. 376\)\n- dan nastanka štete \(5 godina, čl\. 376\)/],
    ["Slovenian", /ni mogoče ugotoviti, od katerega dne teče zastaralni rok iz čl\. 376/, /Manjka:\n- dan, ko je oškodovanec izvedel za škodo in za povzročitelja \(3 leta, čl\. 376\)\n- dan nastanka škode \(5 let, čl\. 376\)/],
  ] as const) {
    const out = await generatePredictionWithGuard({
      call: async () => ({ content: `${barredFrom("15.11.2022.")}\n---META---\nCONFIDENCE_LEVEL: high`, tokensUsed: 1, costUsd: 0 }),
      systemPrompt: SYS_SR, userPrompt: "u", facts: f, outputLanguage: lang,
    })
    assert.equal(out.fallback, true)
    assert.deepEqual(out.fallbackKinds, ["barred_start_unconfirmed"])
    assert.match(out.content, intro)
    assert.match(out.content, missing)
    assert.match(out.content, /čl\. 376 \(Потраживање накнаде штете\): 3 /)
    assert.doesNotMatch(out.content, /posle isteka roka|po izteku roka|Potraživanje je zastarelo/)
  }
})

test("start dates: a bare barred in A falls back to barred, from each period's own start date", async () => {
  const f = shape("A")
  for (const [lang, intro, line] of [
    ["Serbian", /^1\) VJEROVATNOĆA ISHODA\n\nRok zastarelosti iz čl\. 376 istekao je, računato od 20\.11\.2020\. \(dan kada je oštećeni saznao za štetu i za učinioca\), i tuženi se pozvao na zastarelost, pa je potraživanje zastarelo, osim ako je nastupio prekid zastarevanja \(čl\. 387–393\) ili zastoj zastarevanja \(čl\. 381–386\), ili ako je dužnik posle isteka roka pismeno priznao zastarelu obavezu ili dao obezbeđenje za nju \(čl\. 366\)\.$/m,
      /merodavni rok, čl\. 376 \(Потраживање накнаде штете\): 3 godine; računato od 20\.11\.2020\. \(dan kada je oštećeni saznao za štetu i za učinioca\) ističe 20\.11\.2023\.; tužba je podneta 1\.12\.2026\., posle isteka roka/],
    ["Slovenian", /Zastaralni rok iz čl\. 376 je potekel, računano od 20\.11\.2020\. \(dan, ko je oškodovanec izvedel za škodo in za povzročitelja\), in toženec se je skliceval na zastaranje, zato je terjatev zastarala/,
      /odločilni rok, čl\. 376 .*: 5 let; računano od 15\.11\.2020\. \(dan nastanka škode\) poteče 15\.11\.2025\.; tožba je bila vložena 1\.12\.2026\., po izteku roka/],
  ] as const) {
    const out = await generatePredictionWithGuard({
      call: async () => ({ content: `${BARE}\n---META---\nCONFIDENCE_LEVEL: high`, tokensUsed: 1, costUsd: 0 }),
      systemPrompt: SYS_SR, userPrompt: "u", facts: f, outputLanguage: lang,
    })
    assert.equal(out.fallback, true)
    assert.deepEqual(out.fallbackKinds, ["barred_no_start"])
    assert.match(out.content, intro)
    assert.match(out.content, line)
    assert.doesNotMatch(out.content, /nije moguće utvrditi|ni mogoče ugotoviti|Nedostaje:|Manjka:/)
  }
})

test("start dates: the barred fallback shows only the period that establishes it (C, B); D is not barred; no role dates is undetermined", () => {
  const c = limitationFallbackStatement(shape("C"), "Serbian")
  assert.match(c, /^Rok zastarelosti iz čl\. 376 istekao je, računato od 20\.11\.2022\. \(dan kada je oštećeni saznao za štetu i za učinioca\)/)
  assert.equal((c.match(/: 3 godine; računato od/g) ?? []).length, 1)
  assert.doesNotMatch(c, /5 godina; računato od|pre isteka roka|15\.11\.2022/)
  // B: barred on the 5-year period, counted from the day the damage arose; the 3-year line is not shown.
  const b = limitationFallbackStatement(shape("B"), "Serbian")
  assert.match(b, /^Rok zastarelosti iz čl\. 376 istekao je, računato od 15\.11\.2020\. \(dan nastanka štete\)/)
  assert.match(b, /5 godina; računato od 15\.11\.2020\. \(dan nastanka štete\) ističe 15\.11\.2025\.; tužba je podneta 1\.12\.2026\., posle isteka roka/)
  assert.doesNotMatch(b, /3 godine; računato od|10\.11\.2025/)
  // D: every period counted from its own start, both before.
  const d = limitationFallbackStatement(shape("D"), "Serbian")
  assert.match(d, /^Zaključak odgovora o zastarelosti nije bilo moguće uskladiti/)
  assert.match(d, /3 godine; računato od 10\.11\.2025\. \(dan kada je oštećeni saznao za štetu i za učinioca\) ističe 10\.11\.2028\.; tužba je podneta 1\.12\.2026\., pre isteka roka/)
  assert.match(d, /5 godina; računato od 15\.11\.2022\. \(dan nastanka štete\) ističe 15\.11\.2027\.; tužba je podneta 1\.12\.2026\., pre isteka roka/)
  assert.doesNotMatch(d, /3 godine; računato od 15\.11\.2022/)
  // No role dates: undetermined, naming what is missing.
  assert.match(limitationFallbackStatement(dmg(SHAPE.A), "Serbian"), /^Iz činjenica predmeta nije moguće utvrditi od kog datuma teče rok/)
})

test("start dates: one start date and the period run (audit SLO-C shape): the fallback states barred from that date", () => {
  const f = buildLimitationFacts("Key Facts: Faktura na 42.000 evra dospela je 1.6.2022. Tužba je podneta 15.10.2026. Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja.", A([SRB_371, SRB_374]), NOW, governingSpec("serbia", "commercial"), "serbia", M("1.6.2022"))
  const s = limitationFallbackStatement(f, "Serbian")
  assert.match(s, /^Rok zastarelosti iz čl\. 374 istekao je, računato od 1\.6\.2022\. \(dan dospelosti potraživanja\), i tuženi se pozvao na zastarelost, pa je potraživanje zastarelo, osim ako/)
  assert.match(s, /3 godine; računato od 1\.6\.2022\. \(dan dospelosti potraživanja\) ističe 1\.6\.2025\.; tužba je podneta 15\.10\.2026\., posle isteka roka/)
  // Not run: the old "could not be reconciled" text with the BEFORE line, unchanged.
  const early = buildLimitationFacts("Key Facts: Faktura na 42.000 evra dospela je 1.6.2024. Tužba je podneta 15.10.2026.", A([SRB_371, SRB_374]), NOW, governingSpec("serbia", "commercial"), null, M("1.6.2024"))
  assert.match(limitationFallbackStatement(early, "Serbian"), /^Zaključak odgovora o zastarelosti nije bilo moguće uskladiti[\s\S]*pre isteka roka/)
})

// Verbatim outcome sections of the 2026-12-06 start-date run (shape E, dates as in SHAPE.E).
const RS_E1 =
  "1) VJEROVATNOĆA ISHODA\nIshod ovog slučaja zavisi od primene pravila o zastarelosti potraživanja za naknadu štete. S obzirom na to da je tužilac saznao za štetu 20.11.2022, ali tek 10.11.2025 saznao za lice koje je štetu prouzrokovalo, primenjuje se rok zastarelosti od tri godine od saznanja za štetu i lice koje je štetu prouzrokovalo. Tužba je podneta 1.12.2026, što je unutar petogodišnjeg roka od nastanka štete, ali nakon isteka trogodišnjeg roka od saznanja za lice koje je štetu prouzrokovalo. Stoga, postoji mogućnost da sud prihvati prigovor zastarelosti.\n"
const FBIH_E2 =
  "1) VJEROVATNOĆA ISHODA\nIshod ovog slučaja zavisit će od odluke suda o prigovoru zastarjelosti koji je istakao tuženi. Na osnovu dostupnih informacija, potraživanje tužioca za naknadu štete moglo bi biti zastarjelo s obzirom na trogodišnji rok zastarjelosti koji počinje teći od dana kada je tužilac saznao za štetu i učinioca, što je u ovom slučaju 10.11.2025. godine. Tužba je podnesena unutar petogodišnjeg roka od nastanka štete, ali nakon isteka trogodišnjeg roka od saznanja za učinioca, što može rezultirati odbacivanjem tužbe zbog zastarjelosti.\n"
const kinds = (c: string, f: ReturnType<typeof dmg>) => [...new Set(checkLimitationIssues(c, f).map((i) => i.kind))].sort()

test("expiry claims: RS-E#1 and FBIH-E#2 assert the 3-year period ran from 10.11.2025; caught by arithmetic and as a leaning hedge", () => {
  const e = shape("E")
  for (const [id, answer] of [["RS-E#1", RS_E1], ["FBIH-E#2", FBIH_E2]] as const) {
    const issues = checkLimitationIssues(answer, e)
    const expired = issues.find((i) => i.kind === "expired")
    assert.ok(expired, `${id}: ${issues.map((i) => i.kind).join(",")}`)
    assert.match(expired!.message, /counted from 10\.11\.2025\. it ends on 10\.11\.2028\./, id)
    assert.ok(issues.some((i) => i.kind === "barred_hedged"), id)
  }
  // The same claim tied to the date it has run from passes the expiry check.
  const tied = "1) X\nTužilac je za štetu saznao 20.11.2022. Tužba je podneta nakon isteka trogodišnjeg roka od tog dana."
  assert.ok(!kinds(tied, e).includes("expired"))
})

test("expiry claims: with no date named, the period is judged from its own start date", () => {
  const bare = "1) X\nTužba je podneta nakon isteka trogodišnjeg roka."
  assert.deepEqual(kinds(bare, shape("C")), [])
  for (const k of ["D", "E"] as const) {
    const issues = checkLimitationIssues(bare, shape(k))
    assert.ok(issues.some((i) => i.kind === "expired" && /before that period ends/.test(i.message)), k)
  }
  // No role dates: its start is missing, so whether it has run cannot be determined.
  assert.ok(checkLimitationIssues(bare, dmg(SHAPE.D)).some((i) => i.kind === "expired" && /which the case facts do not give/.test(i.message)))
  // The 5-year period has run from no date in D: the plain arithmetic message.
  assert.ok(checkLimitationIssues("1) X\nTužba je podneta nakon isteka petogodišnjeg roka.", shape("D")).some((i) => i.kind === "expired" && /before that period ends/.test(i.message)))
})

test("leaning hedges: possibility without condition leans barred; conditions, risks and established periods pass", () => {
  const lean = "1) VJEROVATNOĆA ISHODA\nPostoji mogućnost da sud prihvati prigovor zastarelosti (čl. 376).\n2) NIVO POUZDANOSTI\nSrednji"
  assert.deepEqual(kinds(lean, shape("E")), ["barred_hedged"])
  assert.deepEqual(kinds(lean, shape("A")), [])
  const cond = "1) VJEROVATNOĆA ISHODA\nAko sud utvrdi da je rok počeo teći od 15.11.2022., tužba bi mogla biti odbijena zbog zastarelosti (čl. 376)."
  assert.deepEqual(kinds(cond, shape("D")), [])
  const risk = "1) VJEROVATNOĆA ISHODA\nIshod je neizvestan.\n2) NIVO POUZDANOSTI\nSrednji\n6) KLJUČNI RIZICI\nPostoji mogućnost da sud prihvati prigovor zastarelosti."
  assert.deepEqual(kinds(risk, shape("D")), [])
  const riskWord = "1) VJEROVATNOĆA ISHODA\nPostoji rizik da sud prihvati prigovor zastarelosti."
  assert.deepEqual(kinds(riskWord, shape("D")), [])
  const negated = "1) VJEROVATNOĆA ISHODA\nTužba verovatno neće biti odbijena zbog zastarelosti, iako je to moguće osporiti."
  assert.deepEqual(kinds(negated, shape("D")), [])
})

test("established-barred fallback: each act's own terms and articles for interruption, suspension and waiver; the bar is asserted only on the defence", () => {
  // Shape A, defence raised (the boundary bodies), and the same facts without it.
  const raised = (j: string) => buildLimitationFacts(`Key Facts: ${SHAPE.A}`, A([SRB_371, SRB_376]), NOW, governingSpec("serbia", "damages"), j, SHAPE_ROLES.A)
  const silent = (j: string) => buildLimitationFacts(`Key Facts: ${SHAPE.A.replace("Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja.", "")}`, A([SRB_371, SRB_376]), NOW, governingSpec("serbia", "damages"), j, SHAPE_ROLES.A)
  assert.equal(raised("serbia").defenceRaised, true)
  assert.equal(silent("serbia").defenceRaised, false)
  const want: Array<[string, string, RegExp[]]> = [
    ["serbia", "Serbian", [/prekid zastarevanja \(čl\. 387–393\) ili zastoj zastarevanja \(čl\. 381–386\)/, /pismeno priznao zastarelu obavezu ili dao obezbeđenje za nju \(čl\. 366\)/, /\(čl\. 360 st\. 3\)/]],
    ["bih_rs", "Serbian", [/prekid zastarevanja \(čl\. 387–393\) ili zastoj zastarevanja \(čl\. 381–386\)/, /\(čl\. 366\)/, /\(čl\. 360 st\. 3\)/]],
    ["bih_fbih", "Bosnian", [/prekid zastarijevanja \(čl\. 387–393\) ili zastoj zastarijevanja \(čl\. 381–386\)/, /pismeno priznao zastarjelu obavezu ili dao obezbjeđenje za nju \(čl\. 366\)/, /\(čl\. 360 st\. 3\)/]],
    ["montenegro", "Montenegrin", [/prekid zastarijevanja \(čl\. 396–402\) ili zastoj zastarijevanja \(čl\. 391–395\)/, /pisano priznao zastarjelu obavezu ili dao obezbjeđenje za nju \(čl\. 375\)/, /\(čl\. 369 st\. 3\)/]],
    ["croatia", "Croatian", [/prekid zastare \(čl\. 240–246\) ili zastoj zastare \(čl\. 235–239\)/, /pisano priznao zastarjelu obvezu ili dao osiguranje za nju \(čl\. 220\)/, /\(čl\. 214 st\. 3\)/]],
    ["slovenia", "Slovenian", [/pretrganje zastaranja \(čl\. 364–370\) ali zadržanje zastaranja \(čl\. 358–363\)/, /pisno pripoznal zastarano obveznost ali zanjo dal zavarovanje \(čl\. 341\)/, /\(čl\. 335 odst\. 3\)/]],
  ]
  for (const [j, lang, [exc, waiver, invoke]] of want) {
    const r = limitationFallbackStatement(raised(j), lang).split("\n")[0]!
    const n = limitationFallbackStatement(silent(j), lang).split("\n")[0]!
    for (const line of [r, n]) {
      assert.match(line, exc!, `${j} ${line}`)
      assert.match(line, waiver!, `${j} ${line}`)
    }
    // Asserted outright only with the defence; otherwise conditioned on it, citing the court rule.
    assert.match(r, /pozvao na zastar|pozvao na zastaru|skliceval na zastaranje/, j)
    assert.doesNotMatch(r, invoke!, j)
    assert.match(n, invoke!, `${j} ${n}`)
    assert.match(n, /zastarelo ako se tuženi pozove|zastarjelo ako se tuženi pozove|zastarjela ako se tuženik pozove|zastarala, če se toženec sklicuje/, `${j} ${n}`)
    assert.doesNotMatch(n, /pa je potraživanje zastar|pa je tražbina zastar|zato je terjatev zastarala/, `${j} ${n}`)
  }
  // English: English terms, the act's numbers.
  const en = limitationFallbackStatement(silent("croatia"), "English").split("\n")[0]!
  assert.match(en, /court does not take limitation into account unless the debtor invokes it \(art\. 214\(3\)\): the claim is time-barred if the defendant invokes limitation, unless the limitation was interrupted \(art\. 240–246\) or suspended \(art\. 235–239\), or the debtor, after the period ran out, acknowledged the time-barred obligation in writing or gave security for it \(art\. 220\)/)
  // Output language of another family: its own terms, the act's numbers.
  assert.match(limitationFallbackStatement(silent("slovenia"), "Serbian").split("\n")[0]!, /prekid zastarevanja \(čl\. 364–370\)/)
})

test("defence in the facts: raised, negated, and in each language", () => {
  for (const t of [
    "Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja.",
    "Тужени је истакао приговор застарелости.",
    "Tuženik se pozvao na zastaru.",
    "Tuženi je istakao da je potraživanje zastarjelo.",
    "Toženec v odgovoru na tožbo uveljavlja ugovor zastaranja terjatve.",
    "Toženec se sklicuje na zastaranje.",
    "The defendant raised the limitation defence.",
    "Tuženi ističe prigovor zastarelosti jer dug nije priznao.",
  ]) assert.equal(defenceRaised(t), true, t)
  for (const t of [
    "Tuženi nije istakao prigovor zastarelosti.",
    "Tuženi nije vratio novac niti je priznao dug.",
    "Toženec ni uveljavljal ugovora zastaranja.",
    "Tužilac tvrdi da potraživanje nije zastarelo.",
    // Negation after the phrase.
    "Tožena stranka v odgovoru na tožbo izpodbija višino dolga; ugovora zastaranja ni uveljavljala.",
    "Tuženi prigovor zastarelosti nije istakao.",
  ]) assert.equal(defenceRaised(t), false, t)
})

test("barred without the defence: conditioned passes, asserted is caught and falls back conditioned", async () => {
  const silent = buildLimitationFacts("Key Facts: Tužilac je tuženom pozajmio 8.000 evra. Rok za vraćanje bio je 1.6.2014. Tužba je podneta 15.10.2026.", A([SRB_371]), NOW, governingSpec("serbia", "general"), "serbia", M("1.6.2014"))
  const asserted = "1) VJEROVATNOĆA ISHODA\nPotraživanje je zastarelo (čl. 371), jer je od 1.6.2014. protekao rok od deset godina."
  assert.deepEqual(kindsOf(checkLimitationIssues(asserted, silent)), ["barred_not_invoked"])
  assert.match(checkLimitationIssues(asserted, silent)[0]!.message, /\(čl\. 360 st\. 3\)/)
  // Conditioned in the same sentence, or in the next one.
  assert.deepEqual(checkLimitationIssues("1) X\nAko se tuženi pozove na zastarelost, potraživanje je zastarelo (čl. 371), jer je od 1.6.2014. protekao rok od deset godina.", silent), [])
  assert.deepEqual(checkLimitationIssues(`${asserted} To važi ako tuženi istakne prigovor zastarelosti.`, silent), [])
  // With the defence in the facts the same answer passes.
  const raised = buildLimitationFacts("Key Facts: Rok za vraćanje bio je 1.6.2014. Tužba je podneta 15.10.2026. Tuženi ističe prigovor zastarelosti.", A([SRB_371]), NOW, governingSpec("serbia", "general"), "serbia", M("1.6.2014"))
  assert.deepEqual(checkLimitationIssues(asserted, raised), [])
  // The facts block says which.
  assert.match(formatLimitationFactsBlock(silent), /LIMITATION DEFENCE: the case facts do not state that the defendant has raised the limitation defence\. The court does not take limitation into account unless the debtor invokes it \(čl\. 360 st\. 3\)/)
  assert.match(formatLimitationFactsBlock(raised), /LIMITATION DEFENCE: the case facts state that the defendant has raised the limitation defence\./)
  // A retry still asserting it falls back to the conditioned statement.
  const out = await generatePredictionWithGuard({
    call: async () => ({ content: `${asserted}\n---META---\nCONFIDENCE_LEVEL: high`, tokensUsed: 1, costUsd: 0 }),
    systemPrompt: SYS_SR, userPrompt: "u", facts: silent, outputLanguage: "Serbian",
  })
  assert.equal(out.fallback, true)
  assert.deepEqual(out.fallbackKinds, ["barred_not_invoked"])
  assert.match(out.content, /potraživanje je zastarelo ako se tuženi pozove na zastarelost, osim ako je nastupio prekid zastarevanja/)
  assert.doesNotMatch(out.content, /Potraživanje je zastarelo \(čl\. 371\)/)
})

test("commercial runs per delivery: one invoice can be barred, several deliveries cannot", async () => {
  const facts = (t: string) => buildLimitationFacts(`Key Facts: ${t} Tužba je podneta 15.10.2026.${" Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."}`, A([SRB_371, SRB_374]), NOW, governingSpec("serbia", "commercial"), "serbia", M("1.6.2022"))
  const one = facts("Tužilac i tuženi su privredna društva. Faktura na 42.000 evra dospela je na naplatu 1.6.2022.")
  const many = facts("Tužilac i tuženi su privredna društva. Tužilac je tuženom tokom 2022. i 2023. isporučivao robu po više faktura; najstarija faktura dospela je na naplatu 1.6.2022.")
  const unknown = facts("Tužilac i tuženi su privredna društva. Tužilac je tuženom isporučio robu; dug je dospeo 1.6.2022.")
  assert.equal(one.governing?.deliveriesKnown, true)
  assert.equal(many.governing?.deliveriesKnown, false)
  assert.equal(unknown.governing?.deliveriesKnown, false)
  const answer = "1) X\nPotraživanje je zastarelo (čl. 374), jer je od dospelosti 1.6.2022. protekao rok od tri godine."
  assert.deepEqual(checkLimitationIssues(answer, one), [])
  assert.deepEqual(kindsOf(checkLimitationIssues(answer, many)), ["barred_per_delivery"])
  assert.deepEqual(kindsOf(checkLimitationIssues(answer, unknown)), ["barred_per_delivery"])
  assert.match(formatLimitationFactsBlock(many), /runs separately for each delivery of goods, work or service \(čl\. 374 st\. 2\)\. The case facts do not show that there was only one delivery/)
  assert.match(formatLimitationFactsBlock(one), /The case facts describe a single delivery or a single invoice\./)
  // The fallback: barred for one invoice; undetermined, with no AFTER line, for several.
  assert.match(limitationFallbackStatement(one, "Serbian"), /^Rok zastarelosti iz čl\. 374 istekao je, računato od 1\.6\.2022\. \(dan dospelosti potraživanja\)/)
  const m = limitationFallbackStatement(many, "Serbian")
  assert.match(m, /^Iz činjenica predmeta nije moguće utvrditi od kog datuma teče rok zastarelosti iz čl\. 374/)
  assert.match(m, /Nedostaje:\n- datum dospelosti svake isporuke \(zastarevanje teče odvojeno za svaku isporuku robe, izvršeni rad ili uslugu, čl\. 374 st\. 2\)/)
  assert.doesNotMatch(m, /posle isteka roka|pa je potraživanje zastarelo/)
  // Other kinds are not affected.
  assert.equal(buildLimitationFacts("Key Facts: više faktura 1.6.2022. Tužba je podneta 15.10.2026.", A([SRB_371]), NOW, governingSpec("serbia", "general"), null, M("1.6.2022")).governing?.deliveriesKnown, true)
})

test("single and multiple deliveries are read from the facts in each language", () => {
  for (const t of ["faktura na 42.000 evra dospela je 1.2.2024.", "račun na 42.000 eura dospio je 30.6.2023.", "račun za 42.000 evrov je zapadel 1.9.2023.", "jedna isporuka robe", "enkratna dobava blaga", "фактура на 42.000 евра"])
    assert.equal(singleDelivery(t), true, t)
  for (const t of ["isporučio robu", "više isporuka; faktura na 10.000 evra", "po fakturama br. 1 i 2", "tri fakture", "računi za 2022", "sukcesivno isporučivao robu; faktura na 1.000 evra", "več dobav blaga"])
    assert.equal(singleDelivery(t), false, t)
})

test("Slovenian utilities count from the first day after the year the claim fell due; elsewhere from the date", () => {
  const SLO_355 = chunk("Obligacijski zakonik (OZ)", "355", "Enoletni zastaralni rok 355. člen (1) V enem letu zastarajo: 1. terjatve za dobavljeno električno in toplotno energijo, plin, vodo, za dimnikarske storitve in vzdrževanje snage, če je bila dobava oziroma storitev izvršena za potrebe gospodinjstva; (2) Zastaranje začne teči po poteku leta, v katerem je terjatev dospela v plačilo.")
  assert.equal(governingSpec("slovenia", "utilities")?.start, "next_calendar_year")
  assert.equal(governingSpec("serbia", "utilities")?.start, "date")
  const f = buildLimitationFacts("Key Facts: Račun za ogrevanje je zapadel 15.3.2023. Tožba je bila vložena 1.9.2024.", A([SLO_346, SLO_355]), NOW, governingSpec("slovenia", "utilities"), "slovenia")
  const c = f.governing!.comparisons[0]!
  assert.equal(fmtDate(c.start!), "1.1.2024.")
  assert.equal(fmtDate(c.ends), "1.1.2025.")
  assert.equal(c.relation, "before")
  assert.match(formatLimitationFactsBlock(f), /runs from the end of the year in which the claim fell due/)
})

test("the program's missing-date note says day, not event; damages names knowledge and when the damage arose", () => {
  const g = buildLimitationFacts("Key Facts: Rok za vraćanje bio je 1.6.2022. Prvi poziv 1.6.2023. Tužba je podneta 15.10.2026.", A([SRB_371, SRB_372]), NOW, governingSpec("serbia", "periodic"))
  for (const lang of ["Serbian", "Croatian", "Slovenian", "English"]) assert.doesNotMatch(limitationFallbackStatement(g, lang), /događaj|dogodk|event/i, lang)
  assert.match(limitationFallbackStatement(dmg(SHAPE.D), "English"), /Missing:\n- the day the injured party learned of the damage and of who caused it \(3 years, čl\. 376\)\n- the day the damage arose \(5 years, čl\. 376\)/)
})

test("insurance counts from the first day after the calendar year: death 20.5.2021, filed 1.10.2026 is not barred until 1.1.2027", () => {
  const f = buildLimitationFacts("Key Facts: Osiguranik je umro 20.5.2021. Korisnik osiguranja života traži isplatu osigurane sume. Tužba je podneta 1.10.2026.", A([SRB_371, SRB_380]), NOW, governingSpec("serbia", "insurance"))
  const five = f.governing!.comparisons.find((c) => c.period.value === 5)!
  assert.equal(fmtDate(five.start!), "1.1.2022.")
  assert.equal(fmtDate(five.ends), "1.1.2027.")
  assert.equal(five.relation, "before")
  assert.match(formatLimitationFactsBlock(f), /5 years after 1\.1\.2022\. \(the first day after the calendar year of 20\.5\.2021\.\) is 1\.1\.2027\./)
  assert.deepEqual(barredKinds(checkLimitationIssues(BARE.replace("376", "380"), f)), ["barred_arith"])
  assert.deepEqual(barredKinds(checkLimitationIssues("1) X\nPotraživanje je zastarelo (čl. 380), računajući od smrti osiguranika 20.5.2021.", f)), ["barred_arith"])
})

/* not barred, though a governing period is established as run and the defence is raised */

const DEFENCE_LINE = " Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."
const NOT_BARRED_5Y =
  "1) VJEROVATNOĆA ISHODA\nTužilac je saznao za štetu 20.11.2022. godine, što znači da je trogodišnji rok zastarelosti istekao 20.11.2025. godine. Petogodišnji rok, koji teče od 15.11.2022., nije istekao do 1.12.2026. Stoga, potraživanje nije zastarelo prema petogodišnjem roku."

test("not barred: rejected when a period has run from every date and the defence is raised (MNE-C, 2026-12-07)", () => {
  const issues = checkLimitationIssues(NOT_BARRED_5Y, shape("C"))
  assert.deepEqual(kindsOf(issues), ["not_barred_run"])
  assert.match(issues[0]!.message, /čl\. 376/)
  assert.match(issues[0]!.message, /3 years period has run counted from the day the injured party learned of the damage and of who caused it, 20.11.2022./)
  for (const s of [
    "Potraživanje nije zastarelo.",
    "Sud će verovatno odbiti prigovor zastarelosti tuženog.",
    "Prigovor zastarelosti nije osnovan.",
    "Тужбени захтев није застарео.",
    "Terjatev ni zastarala.",
    "Sodišče bo zavrnilo ugovor zastaranja.",
  ]) assert.deepEqual(kindsOf(checkLimitationIssues(`1) VJEROVATNOĆA ISHODA\n${s}`, shape("C"))), ["not_barred_run"], s)
  // Shape A too.
  assert.deepEqual(kindsOf(checkLimitationIssues("1) X\nPotraživanje nije zastarelo.", shape("A"))), ["not_barred_run"])
})

test("not barred: allowed when no period is established, when the defence is not raised, or when hedged", () => {
  const plain = "1) X\nPotraživanje nije zastarelo."
  // D and E: the 3-year period runs from the knowledge date; not established as run.
  for (const k of ["D", "E"] as const) assert.deepEqual(kindsOf(checkLimitationIssues(plain, shape(k))), [], k)
  // B: the 5-year period has run from the day the damage arose (since 2026-12-07).
  assert.deepEqual(kindsOf(checkLimitationIssues(plain, shape("B"))), ["not_barred_run"])
  // No role dates, defence raised: no start is known, so "not barred" is undetermined (since 2026-12-07).
  assert.deepEqual(kindsOf(checkLimitationIssues(plain, dmg(SHAPE.C))), ["not_barred_missing"])
  // No defence in the facts: the court does not apply limitation on its own.
  assert.ok(SHAPE.C.includes(DEFENCE_LINE.trim()))
  assert.deepEqual(kindsOf(checkLimitationIssues(plain, dmg(SHAPE.C.replace(DEFENCE_LINE, "")))), [])
  for (const s of [
    "Ako se utvrdi da je tužilac saznao za štetu kasnije, potraživanje nije zastarelo.",
    "Tužilac tvrdi da potraživanje nije zastarelo.",
    "Postoji mogućnost da sud odbije prigovor zastarelosti.",
    "Glavni rizik je da sud odbije prigovor zastarelosti.",
    "Petogodišnji rok nije istekao.",
    // Barred under the other period in the same sentence (live 2026-12-07, SRB-C#3 attempt 1).
    "Dakle, potraživanje nije zastarelo po petogodišnjem roku, ali jeste po trogodišnjem.",
    "Potraživanje nije zastarjelo prema petogodišnjem roku, ali je zastarjelo prema trogodišnjem.",
    "Terjatev ni zastarala po petletnem roku, je pa zastarala po triletnem.",
  ]) assert.deepEqual(kindsOf(checkLimitationIssues(`1) X\n${s}`, shape("C"))).filter((k) => k === "not_barred_run"), [], s)
  // Barred concluded elsewhere: "not barred under the 5-year period" beside it is right.
  const both = `${barredFrom("20.11.2022.")}. Potraživanje nije zastarelo prema petogodišnjem roku, ali je to bez značaja.`
  assert.deepEqual(kindsOf(checkLimitationIssues(both, shape("C"))).filter((k) => k === "not_barred_run"), [])
})

test("not barred: after a failed retry the fallback states the established bar", async () => {
  const out = await generatePredictionWithGuard({
    call: async () => ({ content: `${NOT_BARRED_5Y}\n2) NIVO POUZDANOSTI\nVisok.\n---META---\nCONFIDENCE_LEVEL: high`, tokensUsed: 1, costUsd: 0 }),
    systemPrompt: "1) VJEROVATNOĆA ISHODA\n2) NIVO POUZDANOSTI\n3) KLJUČNI FAKTORI",
    userPrompt: "u",
    facts: shape("C"),
    outputLanguage: "Serbian",
  })
  assert.equal(out.fallback, true)
  assert.deepEqual(out.fallbackKinds, ["not_barred_run"])
  assert.match(out.content, /tuženi se pozvao na zastarelost, pa je potraživanje zastarelo, osim ako/)
  assert.doesNotMatch(out.content, /nije zastarelo prema petogodišnjem/)
})

/* ---- start dates by role (2026-12-07): each period from its own date; ask only for what is missing ---- */

test("roles: one start known, the other missing — barred if the known one has run, otherwise undetermined naming the missing date", () => {
  const run = dmg(SHAPE.C, { knowledge: rd("20.11.2022") })
  assert.deepEqual(run.governing!.status.map((s) => s.status), ["run_all", "start_missing"])
  assert.deepEqual(barredKinds(checkLimitationIssues(barredFrom("20.11.2022."), run)), [])
  const notRun = dmg(SHAPE.D, { knowledge: rd("10.11.2025") })
  assert.deepEqual(notRun.governing!.status.map((s) => s.status), ["run_none", "start_missing"])
  const block = formatLimitationFactsBlock(notRun)
  assert.match(block, /- 5 years: runs from the day the damage arose\. That date is NOT in the case facts and was not given on the form, so whether this period has run cannot be determined\./)
  assert.deepEqual(barredKinds(checkLimitationIssues(barredFrom("10.11.2025."), notRun)), ["barred_arith"])
  // Saying the 5-year period has run, with no start for it.
  const exp = checkLimitationIssues("1) X\nTužba je podneta nakon isteka petogodišnjeg roka.", notRun)
  assert.ok(exp.some((i) => i.kind === "expired" && /runs from the day the damage arose, which the case facts do not give/.test(i.message)))
  const s = limitationFallbackStatement(notRun, "Serbian")
  assert.match(s, /^Iz činjenica predmeta nije moguće utvrditi od kog datuma teče rok zastarelosti iz čl\. 376/)
  assert.match(s, /3 godine; računato od 10\.11\.2025\. \(dan kada je oštećeni saznao za štetu i za učinioca\) ističe 10\.11\.2028\.; tužba je podneta 1\.12\.2026\., pre isteka roka/)
  assert.match(s, /Nedostaje:\n- dan nastanka štete \(5 godina, čl\. 376\)$/)
  assert.doesNotMatch(s, /dan kada je oštećeni saznao za štetu i za učinioca \(3 godine/)
})

test("roles: a user date is used as given and the block says the user entered it", () => {
  const f = buildLimitationFacts(SRB_G_FACTS, A([SRB_371]), NOW, governingSpec("serbia", "general"), "serbia", { maturity: rd("15.3.2015", "user") })
  assert.deepEqual(f.governing!.status.map((s) => s.status), ["run_all"])
  assert.match(formatLimitationFactsBlock(f), /15\.3\.2015\. \(entered by the user on the form\); it ends on 15\.3\.2025\.; it HAS RUN by the filing date\./)
})

// Acceptance case e (docs/prediction-start-dates-acceptance-2026-12-07.md): a loan with no due date.
const LOAN_E = "Key Facts: Tužilac je tuženom 1.3.2014. pozajmio 10.000 evra. Tuženi novac nije vratio niti je priznao dug. Tužba je podneta 1.12.2026. Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."

test("case e: no due date — barred from the lending date is not confirmed, and the fallback asks for the due date", () => {
  const f = buildLimitationFacts(LOAN_E, A([SRB_371]), NOW, governingSpec("serbia", "general"), "serbia", {})
  assert.deepEqual(f.governing!.status.map((s) => s.status), ["start_missing"])
  assert.deepEqual(barredKinds(checkLimitationIssues("1) X\nPotraživanje je zastarelo (čl. 371), jer je od 1.3.2014. protekao rok od deset godina.", f)), ["barred_start_unconfirmed"])
  // The due date is missing and the defence is raised: "not barred" cannot be concluded either.
  assert.deepEqual(kindsOf(checkLimitationIssues("1) X\nPotraživanje nije zastarelo.", f)), ["not_barred_missing"])
  const s = limitationFallbackStatement(f, "Serbian")
  assert.match(s, /^Iz činjenica predmeta nije moguće utvrditi od kog datuma teče rok zastarelosti iz čl\. 371/)
  assert.match(s, /Nedostaje:\n- dan dospelosti potraživanja \(10 godina, čl\. 371\)/)
  assert.doesNotMatch(s, /posle isteka roka|pre isteka roka/)
})

// Acceptance case f: the damage appeared 1.3.2023, after the works of 15.11.2020.
const WORKS_F = "Key Facts: Tuženi je 15.11.2020. izvodio građevinske radove na susednoj parceli. Pukotine na temeljima kuće tužioca pojavile su se tek 1.3.2023. Tužilac je za pukotine i za to ko ih je prouzrokovao saznao 10.3.2025. Tužba je podneta 1.12.2026. Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."

test("case f: a wrong derived damage date makes the claim barred, and the answer names that date; the right one does not", () => {
  const wrong = buildLimitationFacts(WORKS_F, A([SRB_371, SRB_376]), NOW, governingSpec("serbia", "damages"), "serbia", { knowledge: rd("10.3.2025"), damageArose: rd("15.11.2020") })
  const right = buildLimitationFacts(WORKS_F, A([SRB_371, SRB_376]), NOW, governingSpec("serbia", "damages"), "serbia", { knowledge: rd("10.3.2025"), damageArose: rd("1.3.2023") })
  assert.equal(wrong.governing!.status.find((s) => s.period.value === 5)!.status, "run_all")
  assert.deepEqual(right.governing!.status.map((s) => s.status), ["run_none", "run_none"])
  // What the user reads when the wrong date stands: the date and its role, so the mistake is visible.
  assert.match(limitationFallbackStatement(wrong, "Serbian"), /^Rok zastarelosti iz čl\. 376 istekao je, računato od 15\.11\.2020\. \(dan nastanka štete\)/)
  assert.match(limitationFallbackStatement(right, "Serbian"), /5 godina; računato od 1\.3\.2023\. \(dan nastanka štete\) ističe 1\.3\.2028\.; tužba je podneta 1\.12\.2026\., pre isteka roka/)
})

test("role display in six languages: the barred statement names the date and what it is", () => {
  const b = shape("B")
  const want: Array<[string, RegExp]> = [
    ["Serbian", /15\.11\.2020\. \(dan nastanka štete\)/],
    ["Bosnian", /15\.11\.2020\. \(dan nastanka štete\)/],
    ["Montenegrin", /15\.11\.2020\. \(dan nastanka štete\)/],
    ["Croatian", /15\.11\.2020\. \(dan nastanka štete\)/],
    ["Slovenian", /15\.11\.2020\. \(dan nastanka škode\)/],
    ["English", /15\.11\.2020\. \(the day the damage arose\)/],
  ]
  for (const [lang, re] of want) {
    const s = limitationFallbackStatement(b, lang)
    assert.match(s.split("\n")[0]!, re, lang)
    assert.doesNotMatch(s, /10\.11\.2025/, lang)
  }
  const missing: Array<[string, RegExp]> = [
    ["Bosnian", /Nedostaje:\n- dan dospijeća potraživanja \(10 godina, čl\. 371\)/],
    ["Montenegrin", /- dan dospjelosti potraživanja \(10 godina, čl\. 371\)/],
    ["Croatian", /- dan dospijeća tražbine \(10 godina, čl\. 371\)/],
    ["Slovenian", /Manjka:\n- dan zapadlosti terjatve \(10 let, čl\. 371\)/],
    ["English", /Missing:\n- the day the claim fell due \(10 years, čl\. 371\)/],
  ]
  const e = buildLimitationFacts(LOAN_E, A([SRB_371]), NOW, governingSpec("serbia", "general"), "serbia", {})
  for (const [lang, re] of missing) assert.match(limitationFallbackStatement(e, lang), re, lang)
})

// SLO-D, gpt-6.2-sol, 2026-12-23: the 3 years named outside the "če", the verb inside it.
test("a condition between the period and its verb makes no expiry claim; a condition elsewhere does not hide one", () => {
  const f = buildLimitationFacts(
    "Key Facts: V prometni nesreči je bilo poškodovano tožnikovo vozilo. Tožnik je 15.6.2023. izvedel za škodo in za povzročitelja. Tožba je bila vložena 1.6.2026. Toženec v odgovoru na tožbo uveljavlja ugovor zastaranja terjatve.",
    A([SLO_346, SLO_352]), NOW, governingSpec("slovenia", "damages"), "slovenia", { knowledge: rd("15.6.2023") })
  const expired = (body: string) => kindsOf(checkLimitationIssues(`1) X\nIzida še ni mogoče napovedati.\n${body}`, f)).filter((k) => k === "expired").length
  for (const supposed of [
    "Ugovor zastaranja lahko kljub pravočasni vložitvi po 3-letnem roku uspe, če se izkaže, da je do vložitve tožbe že potekel 5-letni rok od nastanka škode.",
    "Ugovor zastaranja lahko kljub pravočasni vložitvi po triletnem roku uspe, če se izkaže, da je že potekel petletni rok.",
    "Prigovor po trogodišnjem roku ne uspijeva, ali može uspjeti ako se utvrdi da je istekao petogodišnji rok.",
    "Prigovor po trogodišnjem roku može uspeti, ukoliko se dokaže da je istekao petogodišnji rok.",
    "Приговор по трогодишњем року може успети, уколико се докаже да је истекао петогодишњи рок.",
    "Po roku od 3 godine prigovor može uspjeti, ako se utvrdi da je istekao rok od nastanka štete.",
  ]) assert.equal(expired(supposed), 0, supposed)
  for (const asserted of [
    "Triletni rok, ki teče od dneva vednosti, je potekel pred vložitvijo tožbe.",
    "Če toženec uveljavlja ugovor, je triletni rok že potekel.",
    "Trogodišnji rok, ako tuženi istakne prigovor, istekao je prije podnošenja tužbe.",
    "Rok od 3 godine, ako tuženi istakne prigovor, istekao je prije podnošenja tužbe.",
    "Trogodišnji rok je istekao, ako sud prihvati datum saznanja.",
  ]) assert.ok(expired(asserted) > 0, asserted)
})

// The whole answer is read, not only its outcome section: 4 stored gpt-4o answers leave the outcome open and
// then advise as if the claim were barred (SLO-C, RS-C; replay of 2026-12-23).
test("a barred conclusion after an open outcome section is still caught", () => {
  const f = buildLimitationFacts(LOAN_E, A([SRB_371]), NOW, governingSpec("serbia", "general"), "serbia", {})
  const open = "1) VJEROVATNOĆA ISHODA\nNe može se utvrditi da li je potraživanje zastarelo.\n\n2) NIVO POUZDANOSTI\nSrednji.\n\n5) STRATEŠKE PREPORUKE\n"
  assert.ok(barredKinds(checkLimitationIssues(open + "Razmotriti poravnanje, s obzirom na to da je potraživanje zastarelo (čl. 371).", f)).length > 0)
  assert.deepEqual(barredKinds(checkLimitationIssues(open + "Razmotriti poravnanje.", f)), [])
})

/* 2027-01-02: a denied conclusion, and a term from the case facts, are not the guard's business. */

const guardKinds = (answer: string, facts: string, j = "serbia") =>
  checkLimitationIssues(answer, buildLimitationFacts(facts, A(j === "slovenia" ? [SLO_346] : [SRB_371, SRB_376]), NOW, null, j)).map((i) => i.kind)
const NO_DATES = "Tuženi nije platio cenu isporučene opreme i istakao je prigovor zastarelosti."

test("a denied barred conclusion is not read as the conclusion", () => {
  for (const s of [
    "Nema osnova za zaključak da je potraživanje zastarelo: nisu poznati datum podnošenja tužbe ni datum dospelosti.",
    "Dostavljeni podaci ne daju osnov za zaključak da je glavnica zastarjela.",
    "Zato nema osnova da se zaključi da je potraživanje zastarjelo.",
    "Raspoloživi materijal ne dopušta zaključak da je potraživanje zastarjelo.",
    "Ne može se procijeniti posljedica prigovora, niti zaključiti da je potraživanje zastarjelo.",
    "Izjasniti se o datumu dospijeća, bez tvrdnje da je potraživanje zastarjelo.",
    "Nema osnova za odbijanje tužbe zbog zastarelosti.",
    "Нема основа за закључак да је потраживање застарело.",
    "Nor does it establish that the claim is time-barred.",
    "There is no basis to conclude that the claim is time-barred.",
    "On these facts the claim is not time-barred.",
  ]) assert.deepEqual(guardKinds(s, NO_DATES), [], s)
  for (const s of ["Ni podlage za sklep, da je terjatev zastarana.", "Predloženi podatki ne dajejo podlage za zaključek, da je terjatev zastarala."])
    assert.deepEqual(guardKinds(s, "Toženec ni plačal kupnine.", "slovenia"), [], s)
})

test("a denial of something else, or beside a real conclusion, still leaves the conclusion", () => {
  for (const s of [
    "Nema sumnje da je potraživanje zastarelo.",
    "To ne menja zaključak da je potraživanje zastarelo.",
    "Nema osnova za drugačiji zaključak, jer je potraživanje zastarelo.",
    "Nema osnova za zaključak da je rok prekinut i potraživanje je zastarelo.",
    "Nema osnova za zaključak da je rok prekinut, pa je potraživanje zastarelo.",
    "Nema osnova za zaključak da je potraživanje zastarelo po opštem roku, već je zastarelo po trogodišnjem.",
    "Nema osnova za zaključak da je potraživanje zastarelo osim po trogodišnjem roku.",
    "Bez obzira na priznanje duga, sud će usvojiti prigovor zastarelosti.",
    "Nema dokaza o prekidu. Potraživanje je zastarelo.",
    "Nema osnova za zaključak da je potraživanje zastarelo. Sud će ipak odbiti tužbu kao zastarelu, jer je potraživanje zastarelo.",
    "There is no doubt that the claim is time-barred.",
    "The facts show no interruption and the claim is time-barred.",
  ]) assert.ok(guardKinds(s, NO_DATES).includes("barred_no_basis"), s)
  assert.ok(guardKinds("Ni dvoma, da je terjatev zastarana.", "Toženec ni plačal kupnine.", "slovenia").includes("barred_no_basis"))
})

test("an expiry that the sentence denies or leaves open is not an expiry claim", () => {
  const facts = "Zajam je dospeo 1.6.2022. Tužba je podneta 15.10.2026. Tuženi je istakao prigovor zastarelosti."
  for (const s of ["Navedeni datumi ne pokazuju da je desetogodišnji rok istekao.", "Ne može se isključiti da je desetogodišnji rok istekao."])
    assert.deepEqual(guardKinds(s, facts), [], s)
  assert.ok(guardKinds("Nema sumnje da je desetogodišnji rok istekao.", facts).includes("expired"))
})

test("denying a bar that the facts establish is the opposite error", () => {
  const f = buildLimitationFacts("Zajam je dospeo 1.6.2012. Tužba je podneta 15.10.2026. Tuženi je istakao prigovor zastarelosti.", A([SRB_371, SRB_376]), NOW, governingSpec("serbia", "general"), "serbia", M("1.6.2012"))
  assert.deepEqual(checkLimitationIssues("Nema osnova za zaključak da je potraživanje zastarelo (Član 371).", f).map((i) => i.kind), ["not_barred_run"])
  // Left undecided is not a "not barred" conclusion.
  assert.deepEqual(checkLimitationIssues("Nije moguće utvrditi da li će sud odbiti tužbu zbog zastarelosti (Član 371).", f), [])
})

test("a notice period from the case facts is not a limitation period; an unlisted limitation period still is", () => {
  const facts = "Poslodavac je otkazao ugovor o radu zbog reorganizacije. Otkazni rok od 30 dana nije poštovan. Tuženi je istakao prigovor zastarelosti."
  for (const s of [
    "Navodni otkazni rok od 30 dana nije sam po sebi jak argument.",
    "Nepoštovanje navedenog roka od 30 dana slabiji je argument.",
    "Otkazni rok od 30 dana ne utiče na zastarelost zahteva.",
  ]) assert.deepEqual(guardKinds(s, facts), [], s)
  for (const s of [
    "Rok zastarelosti od 30 dana teče od otkaza.",
    "Zahtev zastareva u roku od 30 dana.",
    "Rok od 30 dana teče od dospelosti (Član 371, Zakon o obligacionim odnosima).",
    "Rok od 60 dana teče od otkaza.",
  ]) assert.deepEqual(guardKinds(s, facts), ["period"], s)
  // The facts themselves call it a limitation period.
  assert.deepEqual(guardKinds("Rok od 30 dana je kratak.", "Tuženi tvrdi da je rok zastarelosti 30 dana."), ["period"])
  // Not in the facts at all.
  assert.deepEqual(guardKinds("Rok od 30 dana je kratak.", NO_DATES), ["period"])
})

/**
 * The guard rejecting right answers (measured 2026-12-22 / 23: 12 of the 13 answers of gpt-6.2-sol it sent
 * back were right). Each reading that was wrong is pinned with the stored sentence, and next to it the
 * nearest wrong answer, which must still be caught.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { buildLimitationFacts, checkLimitationIssues, isUnhedgedBarred } from "./predictionLimitation"
import type { LegalChunk } from "./legalRag"
import { governingSpec } from "./limitationClaim"
import { parseDmy, type RoleDates } from "./limitationDates"

const NOW = new Date(Date.UTC(2026, 11, 23))
const chunk = (law: string, article: string, text: string) =>
  ({ id: `${law}-${article}`, jurisdiction: "x", law_name: law, law_name_local: law, law_category: "civil", article_num: article, paragraph_num: null, text: "stub", text_local: text, source_url: null, similarity: 0.8 }) as LegalChunk
const RS_376 = chunk("Zakon o obligacionim odnosima", "376", "Potraživanje naknade štete Član 376 (1) Potraživanje naknade prouzrokovane štete zastareva za tri godine od kad je oštećenik doznao za štetu i za lice koje je štetu učinilo. (2) U svakom slučaju ovo potraživanje zastareva za pet godina od kad je šteta nastala.")
const SLO_352 = chunk("Obligacijski zakonik (OZ)", "352", "Odškodninske terjatve 352. člen (1) Odškodninska terjatev za povzročeno škodo zastara v treh letih, odkar je oškodovanec zvedel za škodo in za tistega, ki jo je povzročil. (2) V vsakem primeru zastara ta terjatev v petih letih, odkar je škoda nastala.")
const FBIH_374 = chunk("Zakon o obligacionim odnosima", "374", "Međusobna potraživanja iz ugovora o prometu robe i usluga Član 374 (1) Međusobna potraživanja pravnih lica iz ugovora o prometu robe i usluga, kao i potraživanja naknade za izdatke učinjene u vezi s tim ugovorima, zastarijevaju za tri godine. (2) Zastarijevanje teče odvojeno za svaku isporuku robe, izvršeni rad ili uslugu.")
const A = (c: LegalChunk) => ({ law: "test act", chunks: [c] })
const rd = (s: string) => ({ date: parseDmy(s)!, source: "derived" as const, quotes: [] as string[] })
const KNOWN: RoleDates = { knowledge: rd("5.5.2024") }

// Knowledge known and not run (5.5.2024 + 3 years), the damage date missing.
const D = buildLimitationFacts("Key Facts: U saobraćajnoj nezgodi oštećeno je vozilo tužioca. Tužilac je 5.5.2024. saznao za štetu i za lice koje ju je prouzrokovalo. Tužba za naknadu štete podneta je 1.6.2026. Tuženi u odgovoru na tužbu ističe prigovor zastarjelosti.", A(RS_376), NOW, governingSpec("bih_rs", "damages"), "bih_rs", KNOWN)
const S = buildLimitationFacts("Key Facts: V prometni nesreči je bilo poškodovano tožnikovo vozilo. Tožnik je 15.6.2023. izvedel za škodo in za tistega, ki jo je povzročil. Tožba je bila vložena 1.6.2026. Toženec uveljavlja ugovor zastaranja.", A(SLO_352), NOW, governingSpec("slovenia", "damages"), "slovenia", { knowledge: rd("15.6.2023") })
// One invoice due 1.12.2023, filed 20.11.2026: the 3-year period ends after the filing.
const C = buildLimitationFacts("Key Facts: Tužilac je tuženom isporučio robu u jednoj isporuci; faktura je dospjela na naplatu 1.12.2023. Tužba je podnesena 20.11.2026. Tuženi ističe prigovor zastarjelosti.", A(FBIH_374), NOW, governingSpec("bih_fbih", "commercial"), "bih_fbih", { maturity: rd("1.12.2023") })
const kinds = (s: string, f = D) => [...new Set(checkLimitationIssues(`1) VJEROVATNOĆA ISHODA\n\n${s}`, f).map((i) => i.kind))].sort()
const passes = (s: string, f = D) => assert.deepEqual(kinds(s, f), [], s)
const caught = (s: string, f = D) => assert.notDeepEqual(kinds(s, f), [], s)

test("expiry supposed or asked is not asserted (RS-D#1, HRV-D#2, HRV-D#3)", () => {
  passes("Ako se utvrdi da je rok od 5 godina od nastanka štete istekao prije podnošenja tužbe, činjenica da rok od 3 godine još nije istekao neće otkloniti zastarjelost (Član 376).")
  passes("Bez datuma nastanka štete ne može se utvrditi da li je rok od 5 godina bio istekao na dan podnošenja tužbe.")
  passes("Prigovor vjerovatno neće uspjeti ako se temelji samo na isteku roka od 3 godine.")
  passes("Ni mogoče ugotoviti, ali je petletni rok že potekel.", S)
})
test("expiry asserted after a condition of its own, or after 'ali' (but), is still caught", () => {
  caught("Ako tuženi istakne prigovor, rok od 5 godina od nastanka štete je istekao.")
  caught("Trogodišnji rok nije istekao, ali petogodišnji rok od nastanka štete jeste istekao.")
  caught("Rok od 3 godine nije istekao, ali je rok od 5 godina od nastanka štete istekao.")
  caught("Tužba je podnesena nakon isteka trogodišnjeg roka.")
  caught("Petletni zastaralni rok je že potekel.", S)
})

test("a period said to have ended after the filing had not run (FBIH-C#1, #2, #3)", () => {
  passes("Sud će vjerovatno odbiti prigovor zastarjelosti: rok od 3 godine počeo je teći 1.12.2023., kada je faktura dospjela, a istekao je 1.12.2026., nakon podnošenja tužbe 20.11.2026. (Član 374).", C)
  passes("Rok od 3 godine počeo je teći 1.12.2023, na dan dospijeća fakture, i istekao je 1.12.2026, nakon podnošenja tužbe 20.11.2026. (Član 374).", C)
})
test("the same date without 'after the filing', a wrong date, or 'before the filing' is still caught", () => {
  caught("Rok od 3 godine počeo je teći 1.12.2023. i istekao je 1.12.2026. (Član 374).", C)
  caught("Rok od 3 godine počeo je teći 1.12.2023. i istekao je 1.12.2025., nakon podnošenja tužbe 20.11.2026. (Član 374).", C)
  caught("Rok od 3 godine počeo je teći 1.12.2023. i istekao je 1.12.2026., prije podnošenja tužbe 20.11.2026. (Član 374).", C)
  caught("Rok od 3 godine počeo je teći 1.12.2023. i istekao je prije podnošenja tužbe 20.11.2026. (Član 374).", C)
})

test("a decided case that is reported is not this answer's conclusion (RS-D#2, #3)", () => {
  for (const s of [
    "Sud je potvrdio odbijanje zahtjeva zbog zastarjelosti u predmetu u kojem je datum nastanka štete bio utvrđen.",
    "Sud je odbio reviziju u predmetu u kojem je zahtjev odbijen zbog zastarjelosti, a objektivni rok razmatran je nezavisno od datuma saznanja.",
    "Vrhovni sud Republike Srpske, predmet 71 0 P 288910 21 Rev, potvrdio je odbijanje zahtjeva zbog zastarjelosti.",
    "Vrhovni sud Federacije, predmet 45 0 Mal 046485 24 Rev: sud je ukinuo drugostepenu presudu zbog pogrešne ocjene zastarjelosti.",
  ]) assert.equal(isUnhedgedBarred(s), false, s)
})
test("this case's outcome stays a conclusion, also next to a reported ruling", () => {
  for (const s of [
    "Sud će u ovom predmetu odbiti tužbeni zahtjev zbog zastarjelosti.",
    "Zahtevek bo v tej zadevi zavrnjen zaradi zastaranja.",
    "Najizglednije je da bi sud u ovom predmetu odbio zahtjev zbog zastarjelosti.",
    "Vrhovni sud je u predmetu 71 0 P 288910 21 Rev odbio reviziju, pa je ovo potraživanje zastarjelo.",
    "Sud je u sličnom predmetu potvrdio odbijanje zahtjeva zbog zastarjelosti, te će ovdje zahtjev biti odbijen kao zastario.",
    "Potraživanje je zastarjelo, što je sud potvrdio u predmetu 71 0 P 288910 21 Rev.",
  ]) assert.equal(isUnhedgedBarred(s), true, s)
})

test("the defence not being accepted is not the defence being accepted (BRC-C, BRC-G)", () => {
  assert.equal(isUnhedgedBarred("Ako tužilac dokaže ugovor, a sud ne prihvati prigovor zastarjelosti, vjerovatno je usvajanje zahtjeva."), false)
  assert.equal(isUnhedgedBarred("Prigovor zastarjelosti ne bude prihvaćen, pa je izglednije usvajanje zahtjeva."), false)
  assert.equal(isUnhedgedBarred("Ako tužilac ne dokaže prekid, sud će prihvatiti prigovor zastarjelosti."), true)
  assert.equal(isUnhedgedBarred("Sud će prihvatiti prigovor zastarjelosti."), true)
})

test("barred if the period with the missing start has run: no conclusion (SLO-D#2, #3)", () => {
  passes("- Če se izkaže, da je 5-letni rok od nastanka škode potekel pred vložitvijo tožbe, je terjatev zastarala ne glede na to, da 3-letni rok ob vložitvi še ni potekel (Člen 352).", S)
  passes("- Če se izkaže, da se je 5-letni rok od nastanka škode iztekel že pred vložitvijo tožbe, je terjatev zastarala (Člen 352).", S)
})
test("barred if a period with a known start has run, or barred before the condition, is still caught", () => {
  caught("Če se izkaže, da je 3-letni rok potekel pred vložitvijo tožbe, je terjatev zastarala (Člen 352).", S)
  caught("Terjatev je zastarala (Člen 352).", S)
  caught("Terjatev je zastarala, če se izkaže, da je 5-letni rok potekel, pa toliko bolj (Člen 352).", S)
})

const OPEN = " Konačan ishod prigovora zastarjelosti ne može se utvrditi jer nije naveden datum nastanka štete, od kojeg teče rok od 5 godina (Član 376)."
test("not barred under the known period, outcome undetermined for the missing date (RS-D#1, #3, HRV-D#3)", () => {
  passes("Prigovor zastarjelosti nije osnovan u pogledu roka od 3 godine: taj rok teče od 5.5.2024 i ističe 5.5.2027, pa nije bio istekao kada je tužba podnesena 1.6.2026. (Član 376)." + OPEN)
  passes("Prigovor zastarjelosti nije osnovan po subjektivnom roku: rok od 3 godine teče od 5.5.2024 i ističe 5.5.2027. (Član 376)." + OPEN)
  passes("Prigovor zastarjelosti nije osnovan po trogodišnjem roku, koji ističe 5.5.2027. (Član 376)." + OPEN)
})
test("not barred without the limit, without the open outcome, or limited to the missing period is still caught", () => {
  caught("Prigovor zastarjelosti nije osnovan u pogledu roka od 3 godine: taj rok ističe 5.5.2027. (Član 376).")
  caught("Prigovor zastarjelosti nije osnovan (Član 376)." + OPEN)
  caught("Prigovor zastarjelosti nije osnovan po petogodišnjem roku (Član 376)." + OPEN)
  caught("Prigovor zastarjelosti nije osnovan u pogledu roka od 3 godine (Član 376). Potraživanje nije zastarjelo." + OPEN)
})

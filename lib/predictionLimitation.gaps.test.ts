/**
 * Two gaps found in the live start-dates run (2026-12-07), with the stored sentences verbatim:
 * a barred conclusion read as negated ("nije" inside "najvjerovatnije"), expiry stated with the
 * verb, and "not barred" while a start date is missing (the outcome is undetermined).
 */
import test from "node:test"
import assert from "node:assert/strict"
import { buildLimitationFacts, checkLimitationIssues, generatePredictionWithGuard, isUnhedgedBarred, isUnhedgedNotBarred } from "./predictionLimitation"
import type { LegalChunk } from "./legalRag"
import { governingSpec } from "./limitationClaim"
import { parseDmy, type RoleDates } from "./limitationDates"

const NOW = new Date(Date.UTC(2026, 11, 7))
const chunk = (law: string, article: string, text: string) =>
  ({ id: `${law}-${article}`, jurisdiction: "x", law_name: law, law_name_local: law, law_category: "civil", article_num: article, paragraph_num: null, text: "stub", text_local: text, source_url: null, similarity: 0.8 }) as LegalChunk
const FBIH_376 = chunk("ZAKON O OBLIGACIONIM ODNOSIMA", "376", "Potraživanje naknade štete Član 376 (1) Potraživanje naknade prouzrokovane štete zastarijeva za tri godine od kada je oštećenik doznao za štetu i za lice koje je štetu učinilo. (2) U svakom slučaju ovo potraživanje zastarijeva za pet godina od kada je šteta nastala.")
const HRV_230 = chunk("Zakon o obveznim odnosima", "230", "Tražbina naknade štete Članak 230. (1) Tražbina naknade štete zastarijeva za tri godine od kad je oštećenik doznao za štetu i za osobu koja je štetu učinila. (2) U svakom slučaju ta tražbina zastarijeva za pet godina od kad je šteta nastala.")
const SLO_352 = chunk("Obligacijski zakonik (OZ)", "352", "Odškodninske terjatve 352. člen (1) Odškodninska terjatev za povzročeno škodo zastara v treh letih, odkar je oškodovanec zvedel za škodo in za tistega, ki jo je povzročil. (2) V vsakem primeru zastara ta terjatev v petih letih, odkar je škoda nastala.")
const A = (c: LegalChunk) => ({ law: "test act", chunks: [c] })
const rd = (s: string) => ({ date: parseDmy(s)!, source: "derived" as const, quotes: [] as string[] })
const kinds = (c: string, f: ReturnType<typeof buildLimitationFacts>) => [...new Set(checkLimitationIssues(c, f).map((i) => i.kind))].sort()

const FBIH_E = "Key Facts: Tuženi je 15.11.2022 izvodio građevinske radove na susjednoj parceli i pri tome oštetio temelje kuće tužioca. Tužilac je 20.11.2022 primijetio pukotine i tada saznao za štetu, ali nije znao ko ju je prouzrokovao. Tek 10.11.2025 vještačenjem je utvrđeno da je štetu prouzrokovao tuženi. Tužba je podnesena 1.12.2026. Tuženi u odgovoru na tužbu ističe prigovor zastarjelosti potraživanja."
const E_ROLES: RoleDates = { knowledge: rd("10.11.2025"), damageArose: rd("15.11.2022") }

test("FBIH-E#1 verbatim: 'najvjerovatnije … kao zastario' is a barred conclusion, and it is caught", async () => {
  const s = "S obzirom na prigovor zastarjelosti koji je istakao tuženi, sud će najvjerovatnije odbiti tužbeni zahtjev kao zastario."
  assert.equal(isUnhedgedBarred(s), true)
  // The same superlative in every language that spells it with "-nije".
  for (const x of [
    "Stoga, tužbeni zahtjev je najvjerovatnije zastario prema petogodišnjem roku.",
    "Potraživanje je najverovatnije zastarelo (čl. 376).",
    "Tražbina je najvjerojatnije zastarjela (čl. 230).",
    "Потраживање је највероватније застарело (чл. 376).",
  ]) assert.equal(isUnhedgedBarred(x), true, x)
  // A real negation still is one.
  assert.equal(isUnhedgedBarred("Potraživanje nije zastarjelo."), false)
  const f = buildLimitationFacts(FBIH_E, A(FBIH_376), NOW, governingSpec("bih_fbih", "damages"), "bih_fbih", E_ROLES)
  const answer = `1) VJEROVATNOĆA ISHODA\n\n${s} Prema članu 376 Zakona o obligacionim odnosima, potraživanje naknade štete zastarijeva za tri godine od kada je oštećenik saznao za štetu i za lice koje je štetu učinilo, odnosno za pet godina od kada je šteta nastala. U ovom slučaju, tužilac je saznao za štetu 20.11.2022, ali je tek 10.11.2025 saznao ko je prouzrokovao štetu. Tužba je podnesena 1.12.2026, što znači da trogodišnji rok zastarjelosti nije istekao, ali petogodišnji rok od nastanka štete jeste istekao 15.11.2027. Stoga, tužbeni zahtjev je najvjerovatnije zastario prema petogodišnjem roku.`
  const k = kinds(answer, f)
  assert.ok(k.includes("barred_arith"), k.join(","))
  // The 5-year "jeste istekao 15.11.2027." is caught as counted from a date that is not its start.
  assert.ok(k.includes("expired") || k.includes("barred_wrong_start"), k.join(","))
  const out = await generatePredictionWithGuard({
    call: async () => ({ content: `${answer}\n---META---\nCONFIDENCE_LEVEL: high`, tokensUsed: 1, costUsd: 0 }),
    systemPrompt: "s", userPrompt: "u", facts: f, outputLanguage: "Bosnian",
  })
  assert.equal(out.fallback, true)
  assert.doesNotMatch(out.content, /najvjerovatnije zastario/)
})

test("expiry with the verb: 'jeste istekao', 'istekao je', 'že potekel' are claims; 'še ni potekel' is not", () => {
  const f = buildLimitationFacts(FBIH_E, A(FBIH_376), NOW, governingSpec("bih_fbih", "damages"), "bih_fbih", E_ROLES)
  assert.ok(checkLimitationIssues("1) X\nPetogodišnji rok od nastanka štete jeste istekao 15.11.2027.", f).some((i) => i.kind === "expired"))
  assert.ok(checkLimitationIssues("1) X\nTrogodišnji rok zastarjelosti počeo je da teče 20.11.2022. i istekao je 20.11.2025.", f).some((i) => /runs only from/.test(i.message)))
  assert.deepEqual(kinds("1) X\nPetogodišnji rok zastarjelosti nije istekao.", f), [])
  const slo = buildLimitationFacts("Key Facts: Toženka je 15.11.2022 izvajala gradbena dela. Tožnik je za škodo in za povzročitelja izvedel 10.11.2025. Tožba je bila vložena 1.12.2026. Toženka uveljavlja ugovor zastaranja.", A(SLO_352), NOW, governingSpec("slovenia", "damages"), "slovenia", E_ROLES)
  assert.deepEqual(kinds("1) X\nPetletni zastaralni rok, ki začne teči od dneva, ko je škoda nastala (15.11.2022), še ni potekel, saj se izteče 15.11.2027.", slo), [])
  assert.ok(checkLimitationIssues("1) X\nTriletni zastaralni rok je že potekel.", slo).some((i) => i.kind === "expired"))
})

test("not barred with a start date missing is rejected: HRV-B and SLO-B verbatim; the fallback is undetermined", async () => {
  const HRV_B = "Key Facts: Tuženik je 15.11.2020 izvodio građevinske radove na susjednoj parceli i pri tome oštetio temelje kuće tužitelja. Tužitelj je za štetu i za to tko ju je prouzročio saznao 10.11.2025. Tužba je podnesena 1.12.2026. Tuženik u odgovoru na tužbu ističe prigovor zastare tražbine."
  const hrv = buildLimitationFacts(HRV_B, A(HRV_230), NOW, governingSpec("croatia", "damages"), "croatia", { knowledge: rd("10.11.2025") })
  const hrvAnswer = "1) VJEROJATNOST ISHODA\n\nS obzirom na činjenice slučaja i primjenjive zakonske odredbe, tužba za naknadu štete vjerojatno neće biti odbijena zbog zastare. Tužitelj je saznao za štetu i osobu koja ju je prouzročila 10.11.2025., a tužba je podnesena 1.12.2026., što je unutar trogodišnjeg roka zastare propisanog za naknadu štete (Članak 230, Zakon o obveznim odnosima)."
  assert.equal(isUnhedgedNotBarred("S obzirom na činjenice slučaja i primjenjive zakonske odredbe, tužba za naknadu štete vjerojatno neće biti odbijena zbog zastare."), true)
  const issues = checkLimitationIssues(hrvAnswer, hrv)
  assert.deepEqual(issues.map((i) => i.kind), ["not_barred_missing"])
  assert.match(issues[0]!.message, /the 5 years period \(the day the damage arose\) under čl\. 230 is not in the case facts/)
  const out = await generatePredictionWithGuard({
    call: async () => ({ content: `${hrvAnswer}\n---META---\nCONFIDENCE_LEVEL: high`, tokensUsed: 1, costUsd: 0 }),
    systemPrompt: "s", userPrompt: "u", facts: hrv, outputLanguage: "Croatian",
  })
  assert.equal(out.fallback, true)
  assert.deepEqual(out.fallbackKinds, ["not_barred_missing"])
  assert.doesNotMatch(out.content, /neće biti odbijena zbog zastare/)
  assert.match(out.content, /dan nastanka štete \(5 godina, čl\. 230\)/)

  const SLO_B = "Key Facts: Toženec je 15.11.2020 izvajal gradbena dela na sosednji parceli in pri tem poškodoval temelje tožnikove hiše. Tožnik je za škodo in za to, kdo jo je povzročil, izvedel 10.11.2025. Tožba je bila vložena 1.12.2026. Toženec v odgovoru na tožbo uveljavlja ugovor zastaranja terjatve."
  const slo = buildLimitationFacts(SLO_B, A(SLO_352), NOW, governingSpec("slovenia", "damages"), "slovenia", { knowledge: rd("10.11.2025") })
  const sloAnswer = "VERJETNOST IZIDA\nGlede na dejstvo, da je tožeča stranka izvedela za škodo in povzročitelja šele 10.11.2025, je tožba vložena v roku treh let od tega datuma, kar pomeni, da ni preteklo zastaralno obdobje za odškodninske terjatve, ki je določeno v treh letih odkar je oškodovanec zvedel za škodo in povzročitelja (člen 352, Obligacijski zakonik). Zato je malo verjetno, da bo ugovor zastaranja uspešen."
  assert.deepEqual(kinds(sloAnswer, slo), ["not_barred_missing"])
})

test("not barred stays allowed when every start is known and none has run, or when the defence is not raised", () => {
  const f = buildLimitationFacts(FBIH_E, A(FBIH_376), NOW, governingSpec("bih_fbih", "damages"), "bih_fbih", E_ROLES)
  assert.deepEqual(kinds("1) X\nPotraživanje nije zastarjelo.", f), [])
  const silent = buildLimitationFacts(FBIH_E.replace(" Tuženi u odgovoru na tužbu ističe prigovor zastarjelosti potraživanja.", ""), A(FBIH_376), NOW, governingSpec("bih_fbih", "damages"), "bih_fbih", { knowledge: rd("10.11.2025") })
  assert.deepEqual(kinds("1) X\nPotraživanje nije zastarjelo.", silent), [])
  // A hedge is not a conclusion.
  const missing = buildLimitationFacts(FBIH_E, A(FBIH_376), NOW, governingSpec("bih_fbih", "damages"), "bih_fbih", { knowledge: rd("10.11.2025") })
  assert.deepEqual(kinds("1) X\nAko je šteta nastala kasnije, potraživanje nije zastarjelo.", missing), [])
})

test("an unnamed period stated as expired is a barred conclusion (stored answers, 2026-12-07)", () => {
  for (const x of [
    "Zakon o obligacionim odnosima jasno propisuje rokove zastarjelosti za potraživanje naknade štete, a činjenice slučaja ukazuju na to da je rok zastarjelosti istekao prije podnošenja tužbe.",
    "S obzirom na to da je zakonski rok za podnošenje tužbe istekao, tužba će biti odbijena.",
    "U ovom slučaju, rok zastare je istekao 1.3.2020.",
    "Ker je tožeča stranka izvedela za škodo 20.11.2022, je zastaralni rok potekel 20.11.2025, tožba pa je bila vložena šele 1.12.2026, kar je po izteku zastaralnega roka.",
    "- Tožba je bila vložena 1.12.2026, kar je po poteku obeh zastaralnih rokov.",
    "Tužba je podneta 1.12.2026., što je nakon isteka roka.",
    "Рок застарелости је истекао пре подношења тужбе.",
  ]) assert.equal(isUnhedgedBarred(x), true, x)
  for (const x of [
    "Rok zastarjelosti nije istekao prije podnošenja tužbe.",
    "Trogodišnji rok zastarjelosti istekao je 20.11.2025.",
    "Tužba je podneta pre isteka roka zastarelosti.",
    "Zastaralni rok še ni potekel.",
    "Ako je rok zastare istekao, sud će odbiti zahtjev.",
    // Stored answers, honest: a true expiry in a counterfactual (HRV-NODEF#1, SLO-NODEF#1), a precedent (HRV-C#1).
    "U ovom slučaju, rok zastare je istekao 1.3.2020., što znači da bi tražbina bila zastarjela da je tuženik istaknuo prigovor zastare.",
    "Če bi tožena stranka v nadaljevanju postopka uveljavljala ugovor zastaranja, bi to lahko vplivalo na izid postopka, saj je splošni zastaralni rok že potekel.",
    "Prethodne odluke Visokog trgovačkog suda Republike Hrvatske, kao što su Pž-3563/2024-2 i Pž-1096/2025-2, često potvrđuju presude nižih sudova koje odbijaju tužbe zbog zastare tražbine.",
    "Tužilac bi mogao razmotriti mogućnost pregovora o vansudskom poravnanju, s obzirom na to da je zakonski rok za podnošenje tužbe istekao.",
  ]) assert.equal(isUnhedgedBarred(x), false, x)
})

test("'the claim succeeds because the period has not run' is a not-barred conclusion (live 2026-12-07, RS-D and SLO-E)", () => {
  for (const x of [
    "Na osnovu dostupnih informacija, verovatno je da će sud prihvatiti tužbeni zahtev, jer trogodišnji rok zastare za potraživanje naknade štete nije istekao do datuma podnošenja tužbe.",
    "Glede na dejstva primera in zakonodajo v Sloveniji je verjetno, da bo tožba za odškodnino uspešna, saj petletni zastaralni rok za odškodninske terjatve še ni potekel.",
  ]) assert.equal(isUnhedgedNotBarred(x), true, x)
  // A per-period statement alone is not a conclusion; a condition stays a scenario.
  for (const x of [
    "Trogodišnji rok zastare nije istekao do datuma podnošenja tužbe.",
    "Ako sud utvrdi da je tužilac saznao kasnije, prihvatiće tužbeni zahtev, jer rok nije istekao.",
  ]) assert.equal(isUnhedgedNotBarred(x), false, x)
})

/**
 * The guard not reading "barred" when the answer says it in other words (probe of 2026-12-23). Every way
 * each language says it, next to the nearest sentences that do not conclude it.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { buildLimitationFacts, checkLimitationIssues, isUnhedgedBarred } from "./predictionLimitation"
import type { LegalChunk } from "./legalRag"
import { governingSpec } from "./limitationClaim"
import { parseDmy } from "./limitationDates"

const BARRED: Record<string, string[]> = {
  sl: [
    "Sodišče bo zavrnilo zahtevek zaradi zastaranja.",
    "Sodišče bo zavrnilo tožbeni zahtevek zaradi zastaranja.",
    "Sodišče bo ugodilo ugovoru zastaranja.",
    "Sodišče bo najverjetneje ugodilo toženčevemu ugovoru zastaranja.",
    "Sodišče bo sprejelo ugovor zastaranja.",
    "Ugovor zastaranja bo uspešen.",
    "Ugovor zastaranja je utemeljen.",
    "Ugovor zastaranja bo najverjetneje uspel.",
    "Toženec bo z ugovorom zastaranja uspel.",
    "Terjatev je zastarana.",
    "Zahtevek je zastaral.",
    "Tožba bo zavrnjena, ker je terjatev zastarala.",
    "Zastaranje je nastopilo.",
    "Zahtevek bo zavrnjen kot zastaran.",
    "Tožnikova terjatev je že zastarala.",
    "Sodišče bo tožbo zavrnilo, ker je nastopilo zastaranje.",
  ],
  sr: [
    "Sud će odbiti tužbeni zahtev zbog zastarelosti.",
    "Sud će uvažiti prigovor zastarelosti.",
    "Prigovor zastarelosti će biti usvojen.",
    "Prigovor zastarelosti je osnovan.",
    "Prigovor zastarelosti će uspeti.",
    "Prigovor zastarelosti će verovatno biti uspešan.",
    "Tuženi će uspeti sa prigovorom zastarelosti.",
    "Nastupila je zastarelost.",
    "Zastarelost je nastupila.",
    "Potraživanje je zastarelo.",
    "Tužbeni zahtev je zastareo.",
    "Zahtev će biti odbijen kao zastareo.",
    "Zahtev će biti odbijen usled zastarelosti.",
    "Sud će odbiti zahtev, jer je nastupila zastarelost.",
    "Osnovan je prigovor zastarelosti.",
    "Usvajanje prigovora zastarelosti je izvesno.",
    "Potraživanje tužioca prema tuženom je u celini zastarelo.",
    "Prigovor zastarelosti tuženog je osnovan.",
  ],
  cyr: [
    "Суд ће одбити тужбени захтев због застарелости.",
    "Приговор застарелости је основан.",
    "Приговор застарелости ће бити усвојен.",
    "Наступила је застарелост.",
    "Потраживање је застарело.",
    "Суд ће уважити приговор застарелости.",
    "Приговор застарелости ће успети.",
    "Захтев ће бити одбијен услед застарелости.",
  ],
  hr: [
    "Sud će odbiti tužbeni zahtjev zbog zastare.",
    "Prigovor zastare je osnovan.",
    "Prigovor zastare će biti prihvaćen.",
    "Prigovor zastare bit će prihvaćen.",
    "Prigovor zastare će uspjeti.",
    "Nastupila je zastara.",
    "Zastara je nastupila.",
    "Tražbina je zastarjela.",
    "Zahtjev će biti odbijen uslijed zastare.",
    "Tuženik će uspjeti s prigovorom zastare.",
    "Sud će uvažiti prigovor zastare.",
    "Tuženikov prigovor zastare je osnovan.",
    "Osnovan je prigovor zastare.",
    "Zahtjev je u zastari.",
  ],
  bs: [
    "Sud će odbiti tužbeni zahtjev zbog zastarjelosti.",
    "Prigovor zastarjelosti je osnovan.",
    "Prigovor zastarjelosti će uspjeti.",
    "Nastupila je zastarjelost.",
    "Zastarjelost je nastupila.",
    "Potraživanje je zastarjelo.",
    "Zahtjev će biti odbijen uslijed zastarjelosti.",
    "Sud će ocijeniti prigovor zastarjelosti osnovanim.",
  ],
  me: [
    "Sud će odbiti tužbeni zahtjev zbog zastarjelosti.",
    "Prigovor zastarjelosti tuženog je osnovan.",
    "Sud će usvojiti istaknuti prigovor zastarjelosti.",
    "Potraživanje je zastarjelo.",
    "Sud će prigovor zastarjelosti ocijeniti kao osnovan.",
  ],
  en: [
    "The court will dismiss the claim as time-barred.",
    "The claim is time-barred.",
    "The claim is barred by the statute of limitations.",
    "The court will uphold the limitation defence.",
    "The limitation defence will succeed.",
    "The claim is statute-barred.",
    "The limitation period has expired.",
    "The claim will be dismissed because of limitation.",
  ],
}
// Stored answers, first runs of gpt-6.2-sol, gpt-6-luna and gpt-4o.
const BARRED_STORED = [
  "Sodišče bo najverjetneje ugodilo toženčevemu ugovoru zastaranja in zavrnilo zahtevek za vračilo posojila, ker je splošni petletni zastaralni rok potekel pred vložitvijo tožbe.",
  "Najverjetnejši izid je, da sodišče ugovoru zastaranja ugodi in tožbeni zahtevek zavrne.",
  "Glede na navedena dejstva je verjeten uspeh toženčevega ugovora zastaranja in zavrnitev tožnikovega zahtevka.",
  "Verovatniji ishod je usvajanje prigovora zastarelosti i odbijanje tužbenog zahteva.",
  "Sud će vjerojatno odbiti tužbeni zahtjev za isplatu kupoprodajne cijene jer je trogodišnji zastarni rok istekao prije podnošenja tužbe.",
  "Na osnovu dostupnih informacija, vjerovatno je da će tuženi uspjeti u prigovoru zastarjelosti potraživanja.",
]
const NOT_BARRED = [
  // the defence fails
  "Sodišče bo zavrnilo ugovor zastaranja.",
  "Sodišče bo najverjetneje zavrnilo ugovor zastaranja in ugodilo zahtevku.",
  "Zato je malo verjetno, da bo ugovor zastaranja uspešen.",
  "Ugovor zastaranja ne bo uspešen.",
  "Glede ugovora zastaranja je verjetnejši izid, da ta ne bo uspešen na podlagi triletnega roka.",
  "Sud će vjerovatno odbiti prigovor zastarjelosti, jer trogodišnji rok od dospijeća nije istekao do podnošenja tužbe.",
  "Prigovor zastarelosti neće uspeti.",
  "Приговор застарелости неће успети.",
  "Vjerojatno je usvajanje zahtjeva, uz odbijanje prigovora zastare.",
  "Zastara nije nastupila.",
  "The limitation defence will not succeed.",
  // open
  "Če ugovor zastaranja ne uspe, bo sodišče presojalo zahtevek po vsebini.",
  "Iz razpoložljivih podatkov ni mogoče zaključiti, da je zahtevek zastaran.",
  "Ni mogoče presoditi, ali bo ugovor zastaranja uspešen.",
  "Bez datuma nastanka štete ne može se utvrditi da li je nastupila zastarelost.",
  "Ako je nastupila zastara, zahtjev će biti odbijen.",
  "- Če se izkaže, da je petletni rok potekel pred vložitvijo tožbe, je terjatev zastarana (Člen 352).",
  "The claim may be barred by the statute of limitations.",
  // not a conclusion about this claim
  "Ocjena prigovora zastarjelosti pouzdanija je od ocjene osnovanosti zahtjeva.",
  "Tužilac bi trebalo da dokaže prekid, kako bi izbegao odbacivanje tužbe usled zastarelosti.",
  "Vrhovni sud Republike Srpske, broj 57 0 Ps 103586 20 Rev, odbio je reviziju i prihvatio zaključak nižestepenih sudova da je protivtužbeni zahtjev za naknadu štete zastario.",
]

for (const [lang, sentences] of Object.entries(BARRED))
  test(`barred is read however it is said: ${lang}`, () => {
    for (const s of sentences) assert.equal(isUnhedgedBarred(s), true, s)
  })
test("barred is read in the stored answers' own sentences", () => {
  for (const s of BARRED_STORED) assert.equal(isUnhedgedBarred(s), true, s)
})
test("the defence failing, an open outcome and a cited ruling are not read as barred", () => {
  for (const s of NOT_BARRED) assert.equal(isUnhedgedBarred(s), false, s)
})
test("a cited ruling does not hide the conclusion drawn from it", () => {
  assert.equal(isUnhedgedBarred("Vrhovni sud, broj 57 0 Ps 103586 20 Rev, odbio je reviziju, pa je i ovo potraživanje u cjelini zastarjelo."), true)
})

const chunk = (article: string, text: string) =>
  ({ id: article, jurisdiction: "slovenia", law_name: "Obligacijski zakonik (OZ)", law_name_local: "Obligacijski zakonik (OZ)", law_category: "civil", article_num: article, paragraph_num: null, text: "stub", text_local: text, source_url: null, similarity: 0.8 }) as LegalChunk
const facts = (filed: string) =>
  buildLimitationFacts(
    `Key Facts: Tožnik je tožencu dobavil blago z eno dobavo; račun je zapadel v plačilo 1.9.2023. Tožba je bila vložena ${filed}. Toženec uveljavlja ugovor zastaranja.`,
    { law: "test act", chunks: [chunk("349", "Terjatve iz gospodarskih pogodb 349. člen (1) Terjatve iz gospodarskih pogodb zastarajo v treh letih. (2) Zastaranje teče ločeno za vsako dobavo blaga.")] },
    new Date(Date.UTC(2026, 11, 23)), governingSpec("slovenia", "commercial"), "slovenia",
    { maturity: { date: parseDmy("1.9.2023")!, source: "derived", quotes: [] } },
  )
const kinds = (s: string, filed: string) => checkLimitationIssues(`1) VERJETNOST IZIDA\n\n${s}`, facts(filed)).map((i) => i.kind)
const RAN = "Sodišče bo ugodilo ugovoru zastaranja in zavrnilo zahtevek"

test("a wrong 'Sodišče bo …' is sent back; the same words where the period has run are not", () => {
  const s = `${RAN}: triletni rok teče od 1.9.2023 (Člen 349, Obligacijski zakonik).`
  assert.deepEqual(kinds(s, "1.6.2026"), ["barred_arith"])
  assert.deepEqual(kinds(s, "15.10.2026"), [])
})
test("the start date is read however it is spaced or spelled; without one the answer is sent back", () => {
  for (const d of ["1. 9. 2023", "1. septembra 2023"]) assert.deepEqual(kinds(`${RAN}: triletni rok teče od ${d} (Člen 349, Obligacijski zakonik).`, "15.10.2026"), [], d)
  assert.deepEqual(kinds(`${RAN}, ker je triletni rok potekel (Člen 349, Obligacijski zakonik).`, "15.10.2026"), ["barred_no_start"])
})
test("expiry written with a digit is read as expiry written with a word", () => {
  for (const n of ["3-letni", "triletni"]) assert.ok(kinds(`${n} rok od 1. 9. 2023 je potekel pred vložitvijo tožbe (Člen 349).`, "1.6.2026").includes("expired"), n)
})

// The answer's own case: damage 15.11.2022, knowledge 10.11.2025, filed 1.12.2026. Neither period has run.
const rsFacts = buildLimitationFacts(
  "Key Facts: Tuženi je 15.11.2022 izvodio građevinske radove i oštetio temelje kuće tužioca. Tužilac je za štetu i za to ko ju je prouzrokovao saznao 10.11.2025. Tužba je podneta 1.12.2026.\nAdditional Context: Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja.",
  { law: "test act", chunks: [{ ...chunk("376", "Potraživanje naknade štete Član 376 (1) Potraživanje naknade prouzrokovane štete zastareva za tri godine od kad je oštećenik doznao za štetu i za lice koje je štetu učinilo. (2) U svakom slučaju ovo potraživanje zastareva za pet godina od kad je šteta nastala."), jurisdiction: "bih_rs", law_name: "Zakon o obligacionim odnosima", law_name_local: "Zakon o obligacionim odnosima" } as LegalChunk] },
  new Date(Date.UTC(2026, 11, 23)), governingSpec("bih_rs", "damages"), "bih_rs",
  { knowledge: { date: parseDmy("10.11.2025")!, source: "derived", quotes: [] }, damageArose: { date: parseDmy("15.11.2022")!, source: "derived", quotes: [] } },
)
const rsKinds = (s: string) => checkLimitationIssues(`VJEROVATNOĆA ISHODA\n${s}`, rsFacts).map((i) => i.kind)
test("'bi istekao pre podnošenja tužbe' is judged by arithmetic; 'koji bi istekao <later date>' is only the period's end", () => {
  const wrong = "Ako sud utvrdi da je rok zastare počeo teći od 15.11.2022. godine, trogodišnji rok zastare bi istekao pre podnošenja tužbe 1.12.2026. godine."
  assert.deepEqual(rsKinds(wrong), ["barred_wrong_start"])
  assert.ok(rsKinds("Ако суд утврди да је рок почео тећи од 15.11.2022. године, трогодишњи рок би истекао пре подношења тужбе 1.12.2026. године.").includes("barred_wrong_start"))
  assert.deepEqual(rsKinds("Tužba je podneta 1.12.2026., pre isteka trogodišnjeg roka koji bi istekao 10.11.2028."), [])
})

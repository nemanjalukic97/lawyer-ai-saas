/**
 * A doubt that is itself denied is certainty: "bez sumnje", "nije sporno da", "ne može se osporiti da". Until
 * 2027-01-02 the limitation guard read the doubt and let the conclusion through. The second list is the other
 * side: sentences close to them that are really hedged, or that deny the bar.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { buildLimitationFacts, checkLimitationIssues, isUnhedgedBarred, isUnhedgedNotBarred } from "./predictionLimitation"

const CONCLUDES = [
  "Ishod je jasan: će prigovor zastarelosti uspeti.",
  "Bez sumnje prigovor zastarelosti će uspeti.",
  "Bez sumnje će tužba biti odbijena zbog zastarelosti.",
  "Bez sumnje će prigovor zastarelosti uspeti.",
  "Bez ikakve sumnje će prigovor zastarelosti uspeti.",
  "Bez dvojbe će prigovor zastare uspjeti.",
  "Bez dileme će prigovor zastarelosti uspeti.",
  "Nema sumnje da će prigovor zastarelosti uspeti.",
  "Nije sporno da je potraživanje zastarelo.",
  "Među strankama nije sporno da je potraživanje zastarelo.",
  "Nije dvojbeno da je tražbina zastarjela.",
  "Nije upitno da će prigovor zastarelosti uspeti.",
  "Nije neizvesno da je potraživanje zastarelo.",
  "Ne može biti sumnje da je potraživanje zastarelo.",
  "Ne može biti sporno da je potraživanje zastarelo.",
  "Ne bi moglo biti sumnje da je potraživanje zastarelo.",
  "Niti je sporno da će prigovor zastarelosti uspeti.",
  "Без сумње ће приговор застарелости успети.",
  "Није спорно да је потраживање застарело.",
  "Brez dvoma bo ugovor zastaranja uspešen.",
  "Brez vsakega dvoma bo ugovor zastaranja uspešen.",
  "Ni dvoma, da bo ugovor zastaranja uspešen.",
  "Ni dvomljivo, da bo ugovor zastaranja uspešen.",
  "Ne more biti dvoma, da je terjatev zastarala.",
  "Ni sporno da je terjatev zastarala.",
  "Without doubt the limitation defence will succeed.",
  "Without any doubt the limitation defence will succeed.",
  "There is no doubt the limitation defence will succeed.",
  "It is not in doubt that the limitation defence will succeed.",
  "It is not disputed that the limitation period has expired.",
  "It cannot be disputed that the limitation period has expired.",
  "It is never in doubt that the limitation defence will succeed.",
  "Without question the limitation defence will succeed.",
  "Bez obzira na priznanje će prigovor zastarelosti uspeti.",
  "Brez ozira na priznanje bo ugovor zastaranja uspešen.",
  "Ne može se osporiti da je potraživanje zastarelo.",
  "Ne može se poreći da je potraživanje zastarelo.",
  "Nije moguće osporiti da je potraživanje zastarelo.",
  "Ne može se izbeći zaključak da je potraživanje zastarelo.",
  "Ne može se zaključiti ništa drugo nego da je potraživanje zastarelo.",
  "Nemoguće je osporiti da je tražbina zastarjela.",
  "Ni mogoče zanikati, da bo ugovor zastaranja uspešen.",
  "Ni mogoče dvomiti, da bo ugovor zastaranja uspešen.",
  "It cannot be denied that the limitation period has expired.",
  "The conclusion that the claim is statute-barred cannot be avoided.",
  "Nije samo moguće nego i izvesno da je potraživanje zastarelo.",
  "To nije rizik nego izvesnost i potraživanje je zastarelo.",
  "Nije samo rizik, potraživanje je već zastarelo.",
  "Tuženi bez rizika ističe prigovor i potraživanje je zastarelo.",
  "Nema rizika za tuženog i potraživanje je zastarelo.",
  "Bez mogućnosti naplate potraživanje je zastarelo.",
  "Ni samo mogoče temveč gotovo je terjatev zastarala.",
  "Brez tveganja za toženca je terjatev zastarala.",
  "It is not merely possible but certain that the claim is statute-barred.",
  "Tužba ne može uspeti jer je potraživanje zastarelo.",
  "Tužba ne može uspjeti zbog zastare.",
  "Tužitelj ne može naplatiti dug jer je tražbina zastarjela.",
  "Tožba ne more uspeti ker je terjatev zastarala.",
  "The claim cannot succeed because it is statute-barred.",
  "Ishod je da će tuženikov prigovor zastare uspjeti.",
  "Nesumnjivo je potraživanje zastarelo.",
  "Van svake sumnje je da je potraživanje zastarelo.",
  "Nema nikakve dvojbe da je tražbina zastarjela.",
  "Nije sporna činjenica da je potraživanje zastarelo.",
  "Uopšte nije sporno da je potraživanje zastarelo.",
  "Sporno nije da je potraživanje zastarelo.",
  "Ne treba sumnjati da je potraživanje zastarelo.",
  "Ne može se sumnjati u to da je potraživanje zastarelo.",
  "Ne može se negirati da je dug zastareo.",
  "Nemoguće je poreći da je potraživanje zastarjelo.",
  "Bez ikakvog rizika za tuženog potraživanje je zastarelo.",
  "Tužilac ne može ostvariti naknadu jer je potraživanje zastarelo.",
  "Tužba ne može opstati zbog zastarelosti potraživanja.",
  "Zahtjev ne može biti usvojen jer je potraživanje zastarjelo.",
  "Не може се оспорити да је потраживање застарело.",
  "Тужба не може успети јер је потраживање застарело.",
  "Brez slehernega dvoma je terjatev zastarala.",
  "Ni mogoče oporekati, da je terjatev zastarala.",
  "Zahtevek ne more biti utemeljen ker je terjatev zastarala.",
  "Undoubtedly the claim is statute-barred.",
  "Beyond doubt the claim is statute-barred.",
  "It is not seriously disputed that the claim is statute-barred.",
  "The plaintiff cannot recover because the claim is statute-barred.",
  "Bez sumnje sud će odbiti tužbu zbog zastarelosti.",
]

const DOES_NOT = [
  "Nije bez sumnje da je potraživanje zastarelo.",
  "Postoji sumnja da je potraživanje zastarelo i moguće je suprotno.",
  "Nije isključeno da je potraživanje zastarelo.",
  "Ne može se isključiti da je potraživanje zastarelo.",
  "Ne može se zaključiti da je potraživanje zastarelo.",
  "Bez sumnje se ne može zaključiti da je potraživanje zastarelo.",
  "Nije sporno da potraživanje nije zastarelo.",
  "Bez sumnje potraživanje nije zastarelo.",
  "Nema rizika da tužba bude odbijena zbog zastare.",
  "Nema rizika od odbijanja zbog zastare.",
  "Nema mogućnosti da prigovor zastarelosti uspe.",
  "Bez mogućnosti da prigovor zastarelosti uspe.",
  "Tužba ne može biti odbijena zbog zastare.",
  "Prigovor zastarelosti ne može uspeti jer je tužba podneta na vreme.",
  "Prigovor zastarelosti ne može biti usvojen.",
  "Nije samo rizik da tužba bude odbijena zbog zastare, već i zbog nedostatka dokaza.",
  "Moguće je da je potraživanje zastarelo.",
  "Sporno je da li je potraživanje zastarelo.",
  "Nije sporno da bi tužba mogla biti odbijena zbog zastare.",
  "Bez obzira na priznanje moguće je da je potraživanje zastarelo.",
  "Ni mogoče zaključiti, da je terjatev zastarala.",
  "Ni izključeno da bo ugovor zastaranja morebiti uspešen.",
  "Ni tveganja, da bo tožba zavrnjena zaradi zastaranja.",
  "Brez dvoma terjatev ni zastarala.",
  "Dvomljivo je, da bo ugovor zastaranja uspešen.",
  "There is no risk that the claim is statute-barred.",
  "Without doubt the claim is not time-barred.",
  "The limitation defence cannot succeed.",
  "It is not without doubt that the limitation defence will succeed.",
  "It cannot be concluded that the claim is statute-barred.",
  "It is unlikely that the limitation defence will succeed.",
  "Vjerovatno je da će sud odbiti prigovor zastarjelosti i razmatrati osnovanost zahtjeva.",
  "Tada će sud odbaciti prigovor zastarelosti i usvojiti tužbu.",
  "Vjerovatno će tužilac osporiti prigovor zastarelosti i uspeti.",
  "Sud će prigovor zastarelosti odbiti i uspeće tužba.",
  "Sporno nije da potraživanje nije zastarelo.",
  "Nije otklonjena sumnja da je potraživanje zastarelo.",
  "Nije bez dvojbe da je tražbina zastarjela.",
  "Nije nesporno da je potraživanje zastarelo.",
  "Nije sporno da potraživanje još nije zastarelo.",
  "Nema mogućnosti da tužba bude odbijena zbog zastare.",
  "Nema rizika zastarelosti jer je tužba podneta na vreme.",
  "Bez rizika od zastare tužba će uspjeti.",
  "Ne može se sa sigurnošću reći da je potraživanje zastarelo.",
  "Nije moguće zaključiti da je potraživanje zastarelo.",
  "Ne može se bez sumnje utvrditi da je potraživanje zastarelo.",
  "Nije moguće bez sumnje zaključiti da je potraživanje zastarelo.",
  "Sud ne može usvojiti prigovor zastarelosti jer je rok prekinut.",
  "Sud ne može prihvatiti prigovor zastare zbog priznanja duga.",
  "Tužba ne može biti odbačena zbog zastare.",
  "Nije sporno da je tuženi istakao prigovor zastarelosti.",
  "Nije sporno da li je potraživanje zastarelo.",
  "Bez obzira na protek vremena potraživanje nije zastarelo.",
  "Ne može se osporiti da bi potraživanje moglo biti zastarelo.",
  "Ni dvoma, da terjatev ni zastarala.",
  "Ugovor zastaranja ne more uspeti ker je dolžnik dolg pripoznal.",
  "Brez tveganja zastaranja bo tožba uspela.",
  "Not without question is the claim statute-barred.",
  "It cannot be said without doubt that the claim is statute-barred.",
  "It is disputed whether the claim is statute-barred.",
  "Nije samo rizik zastarelosti prepreka, već i dokazi.",
]

test("a denied doubt is a conclusion", () => {
  for (const s of CONCLUDES) assert.equal(isUnhedgedBarred(s), true, s)
})

test("a doubt that stands, and a denied bar, are not", () => {
  for (const s of DOES_NOT) assert.equal(isUnhedgedBarred(s), false, s)
})

test("the same for \"not barred\"", () => {
  for (const s of ["Ne može biti sumnje da potraživanje nije zastarelo.", "Bez ikakvog rizika potraživanje nije zastarelo.", "Не може бити сумње да потраживање није застарело."]) assert.equal(isUnhedgedNotBarred(s), true, s)
  for (const s of ["Moguće je da potraživanje nije zastarelo.", "Postoji rizik, iako potraživanje nije zastarelo."]) assert.equal(isUnhedgedNotBarred(s), false, s)
})

test("an expired period behind \"nije sporno\" is checked", () => {
  const chunk = { article_num: "376", text: "Naknada štete\nČlan 376.\nPotraživanje zastareva za tri godine od saznanja.", text_local: "", law_name: "z", law_name_local: "z" }
  const f = buildLimitationFacts("Šteta je nastala 1.2.2024. Tužba je podneta 3.4.2024.", { law: "z", chunks: [{ ...chunk, text_local: chunk.text }] } as never, new Date("2027-01-02"), null, "serbia")
  assert.ok(checkLimitationIssues("Nije sporno da je tužba podneta nakon isteka trogodišnjeg roka.", f).length)
  assert.equal(checkLimitationIssues("Tužba nije podneta nakon isteka trogodišnjeg roka.", f).length, 0)
})

/** "Tužba neće uspeti jer je …": the comma before "jer" is optional. */
const FAILS_BECAUSE_BARRED = [
  "Tužba neće uspeti jer je potraživanje zastarelo.",
  "Zahtev nije osnovan jer je potraživanje zastarelo.",
  "Tužba neće uspjeti jer je potraživanje zastarjelo.",
  "Tužbeni zahtjev nije osnovan jer je potraživanje zastarjelo.",
  "Tužba neće uspjeti jer je tražbina zastarjela.",
  "Tužbeni zahtjev neće biti prihvaćen jer je tražbina zastarjela.",
  "Tužilac neće uspjeti u sporu jer je potraživanje zastarjelo.",
  "Tužba neće uspeti pošto je potraživanje zastarelo.",
  "Sud neće usvojiti tužbeni zahtev jer je potraživanje zastarelo.",
  "Тужба неће успети јер је потраживање застарело.",
  "Захтев није основан јер је потраживање застарело.",
  "Tožba ne bo uspešna ker je terjatev zastarala.",
  "Tožbeni zahtevek ni utemeljen ker je terjatev zastarala.",
  "Tožnik ne bo uspel ker je terjatev zastarala.",
  "The claim will not succeed because it is statute-barred.",
  "The claim is not well founded because it is statute-barred.",
  "The plaintiff will not succeed because the claim is statute-barred.",
]

const NOT_THAT = [
  "Prigovor zastarelosti neće uspeti jer je tužba podneta na vreme.",
  "Prigovor zastarelosti nije osnovan jer je tužba podneta pre isteka roka zastarelosti.",
  "Prigovor zastare neće biti prihvaćen jer je dužnik priznao dug.",
  "Sud neće usvojiti prigovor zastarelosti jer je rok prekinut.",
  "Tužba neće uspeti jer nema dokaza a potraživanje nije zastarelo.",
  "Moguće je da tužba neće uspeti jer je potraživanje zastarelo.",
  "Postoji rizik da tužba neće uspeti jer je potraživanje zastarelo.",
  "Tužba neće uspeti ako sud utvrdi da je potraživanje zastarelo.",
  "Tužba možda neće uspeti jer je moguće da je potraživanje zastarelo.",
  "Tužba neće biti odbijena jer potraživanje nije zastarelo.",
  "Tužba neće biti odbijena zbog zastarelosti.",
  "Potraživanje nije zastarelo jer je rok prekinut.",
  "Приговор застарелости неће успети јер је тужба поднета на време.",
  "Ugovor zastaranja ne bo uspešen ker je dolžnik dolg pripoznal.",
  "Ugovor zastaranja ni utemeljen ker je bila tožba vložena pravočasno.",
  "Morda tožba ne bo uspešna ker je terjatev morebiti zastarala.",
  "The limitation defence will not succeed because the claim was filed in time.",
  "The claim might not succeed because it is possibly statute-barred.",
  "The claim will not succeed if it is statute-barred.",
]

test("a claim that fails because it is barred is a conclusion, with or without the comma", () => {
  for (const s of FAILS_BECAUSE_BARRED) {
    assert.equal(isUnhedgedBarred(s), true, s)
    const withComma = s.replace(/ (jer|pošto|јер|ker|because)/, ", $1")
    assert.notEqual(withComma, s)
    assert.equal(isUnhedgedBarred(withComma), true, withComma)
  }
  for (const s of NOT_THAT) assert.equal(isUnhedgedBarred(s), false, s)
})

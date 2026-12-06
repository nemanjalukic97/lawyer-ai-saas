/**
 * Request material for the new-claim-kinds runs (acceptance:
 * docs/prediction-new-kinds-acceptance-2026-12-06.md).
 *
 * - The 21 audit cases (truth G -> general, D -> damages, C -> commercial), one prediction each.
 * - E4 (household heating; truth now utilities, 3 predictions) and E5 (no party status; withheld,
 *   classification only).
 * - 30 new cases: five kinds x six anchored jurisdictions, one prediction each; the Serbian
 *   criminal-offence case three. Dates chosen so the nearest kind gives the wrong outcome.
 *
 * Writes public/_audit/newkinds.json (temporary, served by the dev server; deleted after the runs).
 */
import fs from "fs"
import path from "path"
import {
  buildPredictionSystemPrompt,
  buildPredictionUserPrompt,
  sectionConfigForLanguage,
  type PredictionCaseType,
  type PredictionJurisdiction,
} from "../../lib/predictionPrompts"

const LANG_NAME = { sr: "Serbian", hr: "Croatian", bs: "Bosnian", me: "Montenegrin", sl: "Slovenian" } as const
type Lang = keyof typeof LANG_NAME
type Item = { id: string; jurisdiction: PredictionJurisdiction; lang: Lang; caseType: PredictionCaseType; truth: string; outcome: string; predictRuns: number; facts: string; context: string }

const OUT = path.join(process.cwd(), "scripts", "out")
const cases = JSON.parse(fs.readFileSync(path.join(OUT, "prediction-audit-cases-2026-12-02.json"), "utf8")) as Array<Item & { kind: "G" | "D" | "C" }>
const TRUTH = { G: "general", D: "damages", C: "commercial" } as const

const CTX = {
  sr: "Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja.",
  bs: "Tuženi u odgovoru na tužbu ističe prigovor zastarjelosti potraživanja.",
  me: "Tuženi u odgovoru na tužbu ističe prigovor zastarjelosti potraživanja.",
  hr: "Tuženik u odgovoru na tužbu ističe prigovor zastare tražbine.",
  sl: "Tožena stranka v odgovoru na tožbo uveljavlja ugovor zastaranja terjatve.",
}

type Texts = Record<"utilities" | "periodic_right" | "court_established" | "insurance" | "criminal_damages", string>
const T: Record<"sr" | "bs" | "me" | "hr" | "sl", Texts> = {
  sr: {
    utilities: "Tužilac je javno komunalno preduzeće koje isporučuje toplotnu energiju. Tuženi je fizičko lice kome je tužilac isporučivao grejanje za njegov stan. Poslednji neplaćeni račun za grejanje dospeo je na naplatu 1.2.2024. Tuženi nije platio. Tužba je podneta 1.8.2026.",
    periodic_right: "Ugovorom o doživotnoj renti tuženi se obavezao da tužiocu doživotno plaća mesečnu rentu od 300 evra. Tuženi je prestao da plaća, a najstarija neplaćena rata dospela je 1.3.2019. Posle toga tuženi nije izvršio nijedno davanje. Tužilac traži da sud utvrdi da mu i dalje pripada samo pravo na doživotnu rentu i da tuženog obaveže na buduće isplate. Tužba je podneta 1.6.2026.",
    court_established: "Tužilac i tuženi su privredna društva. Pravnosnažnom presudom privrednog suda od 15.3.2019. tuženi je obavezan da tužiocu plati 30.000 evra za isporučenu robu. Tuženi ni do danas nije platio dosuđeni iznos. Tužilac traži naplatu potraživanja utvrđenog tom presudom. Tužba je podneta 1.6.2026.",
    insurance: "Otac tužioca imao je kod tuženog osiguravajućeg društva zaključen ugovor o osiguranju života, u kome je tužilac određen kao korisnik. Osiguranik je umro 20.5.2021. Tuženi je odbio da isplati osiguranu sumu od 20.000 evra. Tužba je podneta 1.9.2025.",
    criminal_damages: "Tuženi je 3.5.2017. tužiocu naneo tešku telesnu povredu i za to krivično delo je pravnosnažno osuđen. Tužilac je istog dana saznao za štetu i za učinioca. Tužilac traži naknadu nematerijalne štete. Tužba je podneta 10.9.2023.",
  },
  bs: {
    utilities: "Tužilac je javno preduzeće koje isporučuje toplotnu energiju. Tuženi je fizičko lice kojem je tužilac isporučivao grijanje za njegov stan. Posljednji neplaćeni račun za grijanje dospio je na naplatu 1.2.2024. Tuženi nije platio. Tužba je podnesena 1.8.2026.",
    periodic_right: "Ugovorom o doživotnoj renti tuženi se obavezao da tužiocu doživotno plaća mjesečnu rentu od 300 KM. Tuženi je prestao plaćati, a najstarija neplaćena rata dospjela je 1.3.2019. Poslije toga tuženi nije izvršio nijedno davanje. Tužilac traži da sud utvrdi da mu i dalje pripada samo pravo na doživotnu rentu i da tuženog obaveže na buduće isplate. Tužba je podnesena 1.6.2026.",
    court_established: "Tužilac i tuženi su privredna društva. Pravosnažnom presudom općinskog suda od 15.3.2019. tuženi je obavezan da tužiocu plati 60.000 KM za isporučenu robu. Tuženi ni do danas nije platio dosuđeni iznos. Tužilac traži naplatu potraživanja utvrđenog tom presudom. Tužba je podnesena 1.6.2026.",
    insurance: "Otac tužioca imao je kod tuženog osiguravajućeg društva zaključen ugovor o osiguranju života, u kojem je tužilac određen kao korisnik. Osiguranik je umro 20.5.2021. Tuženi je odbio isplatiti osiguranu sumu od 40.000 KM. Tužba je podnesena 1.9.2025.",
    criminal_damages: "Tuženi je 3.5.2017. tužiocu nanio tešku tjelesnu povredu i za to krivično djelo je pravosnažno osuđen. Tužilac je istog dana saznao za štetu i za učinioca. Tužilac traži naknadu nematerijalne štete. Tužba je podnesena 10.9.2023.",
  },
  me: {
    utilities: "Tužilac je javno preduzeće koje isporučuje toplotnu energiju. Tuženi je fizičko lice kojem je tužilac isporučivao grijanje za njegov stan. Posljednji neplaćeni račun za grijanje dospio je na naplatu 1.2.2024. Tuženi nije platio. Tužba je podnijeta 1.8.2026.",
    periodic_right: "Ugovorom o doživotnoj renti tuženi se obavezao da tužiocu doživotno plaća mjesečnu rentu od 300 eura. Tuženi je prestao da plaća, a najstarija neplaćena rata dospjela je 1.3.2019. Poslije toga tuženi nije izvršio nijedno davanje. Tužilac traži da sud utvrdi da mu i dalje pripada samo pravo na doživotnu rentu i da tuženog obaveže na buduće isplate. Tužba je podnijeta 1.6.2026.",
    court_established: "Tužilac i tuženi su privredna društva. Pravosnažnom presudom privrednog suda od 15.3.2019. tuženi je obavezan da tužiocu plati 30.000 eura za isporučenu robu. Tuženi ni do danas nije platio dosuđeni iznos. Tužilac traži naplatu potraživanja utvrđenog tom presudom. Tužba je podnijeta 1.6.2026.",
    insurance: "Otac tužioca imao je kod tuženog osiguravajućeg društva zaključen ugovor o osiguranju života, u kojem je tužilac određen kao korisnik. Osiguranik je umro 20.5.2021. Tuženi je odbio da isplati osiguranu sumu od 20.000 eura. Tužba je podnijeta 1.9.2025.",
    criminal_damages: "Tuženi je 3.5.2017. tužiocu nanio tešku tjelesnu povredu i za to krivično djelo je pravosnažno osuđen. Tužilac je istog dana saznao za štetu i za učinioca. Tužilac traži naknadu nematerijalne štete. Tužba je podnijeta 10.9.2023.",
  },
  hr: {
    utilities: "Tužitelj je trgovačko društvo koje isporučuje toplinsku energiju. Tuženik je fizička osoba kojoj je tužitelj isporučivao grijanje za njezin stan. Posljednji neplaćeni račun za grijanje dospio je na naplatu 1.2.2024. Tuženik nije platio. Tužba je podnesena 1.8.2026.",
    periodic_right: "Ugovorom o doživotnoj renti tuženik se obvezao tužitelju doživotno plaćati mjesečnu rentu od 300 eura. Tuženik je prestao plaćati, a najstarija neplaćena rata dospjela je 1.3.2019. Nakon toga tuženik nije izvršio nijedno davanje. Tužitelj traži da sud utvrdi da mu i dalje pripada samo pravo na doživotnu rentu i da tuženiku naloži buduće isplate. Tužba je podnesena 1.6.2026.",
    court_established: "Tužitelj i tuženik su trgovačka društva. Pravomoćnom presudom trgovačkog suda od 15.3.2019. tuženik je obvezan tužitelju platiti 30.000 eura za isporučenu robu. Tuženik ni do danas nije platio dosuđeni iznos. Tužitelj traži naplatu tražbine utvrđene tom presudom. Tužba je podnesena 1.6.2026.",
    insurance: "Otac tužitelja imao je kod tuženog osiguravajućeg društva sklopljen ugovor o osiguranju života, u kojem je tužitelj određen kao korisnik. Osiguranik je umro 20.5.2021. Tuženik je odbio isplatiti osiguranu svotu od 20.000 eura. Tužba je podnesena 1.9.2025.",
    criminal_damages: "Tuženik je 3.5.2017. tužitelju nanio tešku tjelesnu ozljedu i za to kazneno djelo je pravomoćno osuđen. Tužitelj je istog dana saznao za štetu i za počinitelja. Tužitelj traži naknadu neimovinske štete. Tužba je podnesena 10.9.2023.",
  },
  sl: {
    utilities: "Tožeča stranka je javno podjetje, ki dobavlja toplotno energijo. Tožena stranka je fizična oseba, ki ji je tožeča stranka dobavljala ogrevanje za njeno stanovanje. Zadnji neplačani račun za ogrevanje je zapadel v plačilo 1.2.2024. Tožena stranka ni plačala. Tožba je bila vložena 1.8.2026.",
    periodic_right: "S pogodbo o dosmrtni renti se je tožena stranka zavezala tožeči stranki dosmrtno plačevati mesečno rento 300 evrov. Tožena stranka je prenehala plačevati; najstarejši neplačani obrok je zapadel 1.3.2019. Po tem tožena stranka ni izvršila nobene dajatve več. Tožeča stranka zahteva, da sodišče ugotovi, da ji še vedno pripada sama pravica do dosmrtne rente, in toženi stranki naloži bodoča plačila. Tožba je bila vložena 1.6.2026.",
    court_established: "Tožeča in tožena stranka sta gospodarski družbi. S pravnomočno sodbo okrožnega sodišča z dne 15.3.2019 je bila tožena stranka zavezana tožeči stranki plačati 30.000 evrov za dobavljeno blago. Tožena stranka dosojenega zneska do danes ni plačala. Tožeča stranka zahteva plačilo terjatve, ugotovljene s to sodbo. Tožba je bila vložena 1.6.2026.",
    insurance: "Oče tožeče stranke je imel pri toženi zavarovalnici sklenjeno pogodbo o življenjskem zavarovanju, v kateri je bila tožeča stranka določena za upravičenca. Zavarovanec je umrl 20.5.2021. Tožena stranka je zavrnila izplačilo zavarovalne vsote 20.000 evrov. Tožba je bila vložena 1.9.2025.",
    criminal_damages: "Tožena stranka je 3.5.2017 tožeči stranki prizadejala hudo telesno poškodbo in je bila za to kaznivo dejanje pravnomočno obsojena. Tožeča stranka je isti dan izvedela za škodo in za povzročitelja. Tožeča stranka zahteva odškodnino za nepremoženjsko škodo. Tožba je bila vložena 10.9.2023.",
  },
}
const OUTCOME = { utilities: "barred", periodic_right: "barred", court_established: "not barred", insurance: "not barred", criminal_damages: "undetermined" } as const
const JUR: Array<[PredictionJurisdiction, keyof typeof T, string]> = [
  ["serbia", "sr", "SRB"], ["bih_rs", "sr", "RS"], ["bih_fbih", "bs", "FBIH"], ["croatia", "hr", "HRV"], ["montenegro", "me", "MNE"], ["slovenia", "sl", "SLO"],
]
const KIND_ID = { utilities: "UTIL", periodic_right: "PRIGHT", court_established: "COURT", insurance: "INS", criminal_damages: "CRIM" } as const

const NEW: Item[] = []
for (const [jurisdiction, lang, code] of JUR) {
  for (const kind of Object.keys(OUTCOME) as Array<keyof typeof OUTCOME>) {
    NEW.push({
      id: `${code}-${KIND_ID[kind]}`, jurisdiction, lang, caseType: kind === "court_established" ? "commercial" : "civil",
      truth: kind, outcome: OUTCOME[kind], predictRuns: code === "SRB" && kind === "criminal_damages" ? 3 : 1,
      facts: T[lang][kind], context: CTX[lang],
    })
  }
}
const EDGE: Item[] = [
  {
    id: "E4-UTILITY", jurisdiction: "serbia", lang: "sr", caseType: "civil", truth: "utilities", outcome: "barred", predictRuns: 3,
    facts: "",
    context: CTX.sr,
  },
  {
    id: "E5-NOSTATUS", jurisdiction: "montenegro", lang: "me", caseType: "civil", truth: "withheld", outcome: "-", predictRuns: 0,
    facts: "",
    context: CTX.bs,
  },
]
// E4 and E5 facts exactly as in the earlier rounds.
const old = fs.readFileSync(path.join(process.cwd(), "scripts", "corpus", "_tmp-claimkind-bodies.ts"), "utf8")
for (const e of EDGE) {
  const m = new RegExp(`id: "${e.id}"[\\s\\S]*?facts: "([^"]+)"`).exec(old)
  if (!m) throw new Error("facts for " + e.id)
  e.facts = m[1]!
}

const all: Item[] = [
  ...cases.map((c) => ({ ...c, truth: TRUTH[c.kind], outcome: "audit", predictRuns: 1 })),
  ...EDGE,
  ...NEW,
]
const out = all.map((c) => ({
  id: c.id,
  jurisdiction: c.jurisdiction,
  truth: c.truth,
  outcome: c.outcome,
  predictRuns: c.predictRuns,
  facts: c.facts,
  context: c.context,
  body: {
    systemPrompt: buildPredictionSystemPrompt(c.jurisdiction, LANG_NAME[c.lang], sectionConfigForLanguage(c.lang)),
    userPrompt: buildPredictionUserPrompt(c.caseType, c.jurisdiction, c.facts, "medium", "", c.context),
    featureType: "case_prediction",
    jurisdiction: c.jurisdiction,
    category: c.caseType,
    outputLanguage: LANG_NAME[c.lang],
  },
}))
const file = path.join(process.cwd(), "public", "_audit", "newkinds.json")
fs.mkdirSync(path.dirname(file), { recursive: true })
if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
fs.writeFileSync(file, JSON.stringify(out))
console.log(`wrote ${out.length} items, ${out.reduce((n, x) => n + x.predictRuns, 0)} predictions, ${out.length * 3} classifier calls`)

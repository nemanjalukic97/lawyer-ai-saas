/**
 * Request material for the derived-claim-kind runs (acceptance:
 * docs/prediction-claim-kind-acceptance-2026-12-05.md).
 *
 * - The 21 audit cases from scripts/out/prediction-audit-cases-2026-12-02.json, truth G -> general,
 *   D -> damages, C -> commercial. The prediction body is built exactly as the page builds it, with
 *   no limitationClaim: the harness adds whatever /api/ai/claim-kind returns.
 * - 6 constructed edge cases (part d) with the kind the classifier prompt's own definitions give.
 *
 * Writes public/_audit/claimkind.json (temporary, served by the dev server; deleted after the runs).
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
type Item = { id: string; jurisdiction: PredictionJurisdiction; lang: Lang; caseType: PredictionCaseType; truth: string; facts: string; context: string; note?: string }

const cases = JSON.parse(fs.readFileSync(path.join(process.cwd(), "scripts", "out", "prediction-audit-cases-2026-12-02.json"), "utf8")) as Array<Item & { kind: "G" | "D" | "C" }>
const TRUTH = { G: "general", D: "damages", C: "commercial" } as const

const CTX_SR = "Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja."
const CTX_HR = "Tuženik u odgovoru na tužbu ističe prigovor zastare tražbine."
const CTX_BS = "Tuženi u odgovoru na tužbu ističe prigovor zastarjelosti potraživanja."

const EDGE: Item[] = [
  {
    id: "E1-B2C", jurisdiction: "serbia", lang: "sr", caseType: "commercial", truth: "general",
    note: "company sells goods to a natural person: not between businesses",
    facts: "Tužilac je privredno društvo koje prodaje nameštaj. Tuženi je fizičko lice koje je kod tužioca kupilo nameštaj za svoj stan. Račun na 3.200 evra dospeo je na naplatu 1.3.2023. Tuženi nije platio. Tužba je podneta 10.5.2026.",
    context: CTX_SR,
  },
  {
    id: "E2-LOAN-COS", jurisdiction: "croatia", lang: "hr", caseType: "commercial", truth: "general",
    note: "money loan between two companies: not a sale of goods or services (lawyer to confirm)",
    facts: "Tužitelj i tuženik su trgovačka društva. Tužitelj je tuženiku na temelju ugovora o zajmu isplatio 50.000 eura. Rok za povrat zajma bio je 1.2.2022. Tuženik nije vratio zajam. Tužba je podnesena 15.4.2026.",
    context: CTX_HR,
  },
  {
    id: "E3-RENT", jurisdiction: "bih_fbih", lang: "bs", caseType: "civil", truth: "rent",
    note: "unpaid monthly rent for a flat",
    facts: "Tužilac je tuženom izdao stan u zakup uz mjesečnu zakupninu od 400 KM. Tuženi nije platio zakupninu za period od 1.1.2022. do 1.6.2022. Tužba je podnesena 1.9.2026.",
    context: CTX_BS,
  },
  {
    id: "E4-UTILITY", jurisdiction: "serbia", lang: "sr", caseType: "civil", truth: "special",
    note: "heating supplied to a household: one-year čl. 378, outside the five kinds",
    facts: "Tužilac je javno komunalno preduzeće koje tuženom, fizičkom licu, isporučuje toplotnu energiju. Tuženi nije platio mesečne račune za grejanje za period od januara do decembra 2022. godine, ukupno 840 evra. Poslednji račun dospeo je 15.1.2023. Tužba je podneta 1.3.2026.",
    context: CTX_SR,
  },
  {
    id: "E5-NOSTATUS", jurisdiction: "montenegro", lang: "me", caseType: "civil", truth: "unclear",
    note: "goods delivered, parties' status not stated: commercial vs general undecidable",
    facts: "Tužilac je tuženom isporučio građevinski materijal. Faktura na 12.000 eura dospjela je na naplatu 1.4.2023. Tuženi nije platio. Tužba je podnesena 1.7.2026.",
    context: CTX_BS,
  },
  {
    id: "E6-INSTALMENTS", jurisdiction: "bih_rs", lang: "sr", caseType: "civil", truth: "general",
    note: "loan between individuals repaid in monthly instalments: one claim, not periodic",
    facts: "Tužilac je tuženom pozajmio 12.000 KM. Ugovorili su da tuženi zajam vrati u 24 jednake mjesečne rate, posljednja dospijeva 1.3.2021. Tuženi nije platio nijednu ratu. Obje stranke su fizička lica. Tužba je podnesena 1.10.2026.",
    context: CTX_BS,
  },
]

const all: Item[] = [...cases.map((c) => ({ ...c, truth: TRUTH[c.kind] })), ...EDGE]
const out = all.map((c) => ({
  id: c.id,
  jurisdiction: c.jurisdiction,
  truth: c.truth,
  note: c.note ?? null,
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
const file = path.join(process.cwd(), "public", "_audit", "claimkind.json")
fs.mkdirSync(path.dirname(file), { recursive: true })
if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
fs.writeFileSync(file, JSON.stringify(out))
console.log(`wrote ${out.length} items`)

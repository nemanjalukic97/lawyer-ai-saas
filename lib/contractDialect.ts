/**
 * Dialect of a generated contract, decided ONCE from language AND
 * jurisdiction. The same decision drives the generation prompt, the
 * amount-in-words rule set and the validator's mixing check, so "prije" in
 * the text and "dvjesta" in the words always agree.
 *
 *   Serbian in Serbia (and anywhere not listed below)  ekavian    pre, dve, dvesta
 *   Serbian in Republika Srpska, FBiH, Brčko, Montenegro  ijekavian  prije, dvije, dvjesta
 *   Bosnian, Montenegrin, Croatian                       ijekavian
 *   Slovenian, English                                    no reflex check
 */

import type { AmountLocale } from "./amountInWords"
import type { ContractLanguage } from "./contractDocument"
import type { ContractJurisdiction } from "./contractGeneration"

export type Reflex = "ekavian" | "ijekavian"

export type ContractDialect = {
  language: ContractLanguage
  /** null: no jat reflex to enforce (Slovenian, English) */
  reflex: Reflex | null
  amountLocale: AmountLocale
  /** How the prompt names the output language. */
  promptLanguage: string
  /** Extra prompt rule pinning the reflex, or null. */
  promptRule: string | null
  rubrikaExample: string
}

/** Serbian is written ijekavian in these jurisdictions. */
const IJEKAVIAN_SERBIAN: ReadonlySet<ContractJurisdiction> = new Set<ContractJurisdiction>([
  "bih_rs",
  "bih_fbih",
  "bih_brcko",
  "montenegro",
])

const EKAVIAN_RULE =
  `Use the EKAVIAN pronunciation throughout: pre, posle, mesec, primerak, dve, obaveštenje, izmene, cena, vreme, rešavanje, mesto. ` +
  `Never write ijekavian forms (prije, mjesec, primjerak, dvije, obavještenje, izmjene, cijena, vrijeme, rješavanje, mjesto). ` +
  `Rewrite descriptive values from the details into ekavian (a duration "12 mjeseci" becomes "12 meseci"); keep names and addresses exactly as given.`

const IJEKAVIAN_RULE =
  `Use the IJEKAVIAN pronunciation throughout: prije, poslije, mjesec, primjerak, dvije, obavještenje, izmjene, cijena, vrijeme, rješavanje, mjesto. ` +
  `Never write ekavian forms (pre, mesec, primerak, dve, obaveštenje, izmene, cena, vreme, rešavanje, mesto). ` +
  `Rewrite descriptive values from the details into ijekavian (a duration "12 meseci" becomes "12 mjeseci"); keep names and addresses exactly as given.`

export function resolveContractDialect(
  language: ContractLanguage,
  jurisdiction: ContractJurisdiction,
): ContractDialect {
  switch (language) {
    case "sr": {
      const ijekavian = IJEKAVIAN_SERBIAN.has(jurisdiction)
      return ijekavian
        ? {
            language,
            reflex: "ijekavian",
            amountLocale: "sr-ijekavian",
            promptLanguage: "Serbian, ijekavian pronunciation, Latin script",
            promptRule: IJEKAVIAN_RULE,
            rubrikaExample: `"Rješavanje sporova", not "Rješavanje Sporova"; "Viša sila", not "Viša Sila"`,
          }
        : {
            language,
            reflex: "ekavian",
            amountLocale: "sr",
            promptLanguage: "Serbian, ekavian pronunciation, Latin script",
            promptRule: EKAVIAN_RULE,
            rubrikaExample: `"Rešavanje sporova", not "Rešavanje Sporova"; "Viša sila", not "Viša Sila"`,
          }
    }
    case "bs":
    case "me":
      return {
        language,
        reflex: "ijekavian",
        amountLocale: language,
        promptLanguage: `${language === "bs" ? "Bosnian" : "Montenegrin"}, ijekavian pronunciation, Latin script`,
        promptRule: IJEKAVIAN_RULE,
        rubrikaExample: `"Rješavanje sporova", not "Rješavanje Sporova"; "Viša sila", not "Viša Sila"`,
      }
    case "hr":
      return {
        language,
        reflex: "ijekavian",
        amountLocale: "hr",
        promptLanguage: "Croatian, Latin script",
        promptRule: null,
        rubrikaExample: `"Rješavanje sporova", not "Rješavanje Sporova"; "Viša sila", not "Viša Sila"`,
      }
    case "sl":
      return {
        language,
        reflex: null,
        amountLocale: "sl",
        promptLanguage: "Slovenian",
        promptRule: null,
        rubrikaExample: `"Reševanje sporov", not "Reševanje Sporov"; "Višja sila", not "Višja Sila"`,
      }
    default:
      return {
        language,
        reflex: null,
        amountLocale: "en",
        promptLanguage: "English",
        promptRule: null,
        rubrikaExample: `"Dispute resolution", not "Dispute Resolution"`,
      }
  }
}

/* ------------------------------------------------------------------ */
/* Mixing check                                                        */
/* ------------------------------------------------------------------ */

/**
 * [ekavian word pattern, ijekavian pattern, ekavian hint, ijekavian hint].
 * Patterns match a whole lower-cased word. Only words whose reflex differs
 * and that contracts actually use; nothing that exists in both variants
 * ("vremena", "procenat", "uslovi").
 */
const REFLEX_PAIRS: Array<[string, string, string, string]> = [
  ["pre", "prije", "pre", "prije"],
  ["posle", "poslije", "posle", "poslije"],
  ["mese[cč]\\p{L}*", "mjese[cč]\\p{L}*", "mesec…", "mjesec…"],
  ["primer\\p{L}*", "primjer\\p{L}*", "primer…", "primjer…"],
  ["primen\\p{L}*", "primjen\\p{L}*", "primen…", "primjen…"],
  ["istovetn\\p{L}*", "istovjetn\\p{L}*", "istovetn…", "istovjetn…"],
  ["dve", "dvije", "dve", "dvije"],
  ["obavešt\\p{L}*", "obavješt\\p{L}*", "obavešt…", "obavješt…"],
  ["izmen\\p{L}*", "izmjen\\p{L}*", "izmen…", "izmjen…"],
  ["promen\\p{L}*", "promjen\\p{L}*", "promen…", "promjen…"],
  ["zamen\\p{L}*", "zamjen\\p{L}*", "zamen…", "zamjen…"],
  ["mest(?:o|a|u|om|ima)", "mjest(?:o|a|u|om|ima)", "mesto", "mjesto"],
  ["cen(?:a|e|i|u|om|ama)", "cijen(?:a|e|i|u|om|ama)", "cena", "cijena"],
  ["vreme", "vrijeme", "vreme", "vrijeme"],
  ["svedo\\p{L}*", "svjedo\\p{L}*", "svedok", "svjedok"],
  ["sedišt\\p{L}*", "sjedišt\\p{L}*", "sedište", "sjedište"],
  ["uvek", "uvijek", "uvek", "uvijek"],
  ["zahtev\\p{L}*", "zahtjev\\p{L}*", "zahtev", "zahtjev"],
  ["reš(?:ava|enj|i|en)\\p{L}*", "rješ(?:ava|enj|i|en)\\p{L}*", "rešavanje", "rješavanje"],
  ["deo", "dio", "deo", "dio"],
  ["delimičn\\p{L}*", "djelimičn\\p{L}*", "delimično", "djelimično"],
  ["delatn\\p{L}*", "djelatn\\p{L}*", "delatnost", "djelatnost"],
  ["nedelj\\p{L}*", "nedjelj\\p{L}*", "nedelja", "nedjelja"],
  ["celokupn\\p{L}*", "cjelokupn\\p{L}*", "celokupan", "cjelokupan"],
  ["lekar\\p{L}*", "ljekar\\p{L}*", "lekar", "ljekar"],
  ["pover\\p{L}*", "povjer\\p{L}*", "pover…", "povjer…"],
  ["odelj\\p{L}*", "odjelj\\p{L}*", "odeljenje", "odjeljenje"],
  ["podel\\p{L}*", "podjel\\p{L}*", "podela", "podjela"],
  ["posed\\p{L}*", "posjed\\p{L}*", "posed", "posjed"],
  ["sme(?:ju)?", "smij(?:e|u)", "sme", "smije"],
  ["ocen\\p{L}*", "ocjen\\p{L}*", "ocena", "ocjena"],
  ["mer(?:a|e|i|u|om|ama)", "mjer(?:a|e|i|u|om|ama)", "mera", "mjera"],
  ["(?:telo|tela|telu)", "(?:tijelo|tijela|tijelu)", "telo", "tijelo"],
  ["(?:dete|deteta|deca|dece)", "(?:dijete|djeteta|djeca|djece)", "dete", "dijete"],
  ["spreč\\p{L}*", "spr(?:ij|j)eč\\p{L}*", "sprečen", "spriječen"],
  ["verovat\\p{L}*", "vjerovat\\p{L}*", "verovatno", "vjerovatno"],
  ["(?:vek|veka)", "(?:vijek|vijeka)", "vek", "vijek"],
]

const EKAVIAN_RES = REFLEX_PAIRS.map(([e, , eh, ih]) => ({ re: new RegExp(`^(?:${e})$`, "u"), found: eh, use: ih }))
const IJEKAVIAN_RES = REFLEX_PAIRS.map(([, i, eh, ih]) => ({ re: new RegExp(`^(?:${i})$`, "u"), found: ih, use: eh }))

export type ReflexMismatch = { word: string; use: string }

/**
 * Words of the wrong reflex in `text`. `allow` holds lower-cased words the
 * user typed (names, addresses), which are never flagged.
 */
export function findReflexMismatches(text: string, reflex: Reflex, allow: ReadonlySet<string> = new Set()): ReflexMismatch[] {
  const wrong = reflex === "ijekavian" ? EKAVIAN_RES : IJEKAVIAN_RES
  const out: ReflexMismatch[] = []
  const seen = new Set<string>()
  for (const m of text.matchAll(/\p{L}+/gu)) {
    const word = m[0].toLocaleLowerCase()
    if (seen.has(word) || allow.has(word)) continue
    const hit = wrong.find((w) => w.re.test(word))
    if (hit) {
      seen.add(word)
      out.push({ word: m[0], use: hit.use })
    }
  }
  return out
}

/** Lower-cased words of user-typed names and addresses, exempt from the reflex check. */
export function reflexAllowList(values: string[]): string[] {
  const words = new Set<string>()
  for (const v of values) {
    for (const m of v.matchAll(/\p{L}+/gu)) words.add(m[0].toLocaleLowerCase())
  }
  return [...words]
}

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
 *
 * A second, separate axis is the VARIETY's morphology (Serbian vs Bosnian vs
 * Croatian), independent of the reflex:
 *   future tense   Serbian merges (rješavaće se, platiće); Bosnian and Croatian
 *                  split (rješavat će se, platit će). Enforced for Serbian only.
 *   št / šć        korišćenje / korištenje, opšti / opći, izvještaj / izvješće.
 *   Montenegrin gets neither check: its norm was not verified here.
 *
 * The euro's NAME follows the jurisdiction (euro in Croatia and Montenegro,
 * evro in Slovenia); elsewhere it is the language's default.
 */

import type { AmountLocale, AmountOptions } from "./amountInWords"
import type { ContractLanguage } from "./contractDocument"
import type { ContractJurisdiction } from "./contractGeneration"

export type Reflex = "ekavian" | "ijekavian"
export type Variety = "serbian" | "bosnian" | "croatian"
export type EuroName = "euro" | "evro"

export type ContractDialect = {
  language: ContractLanguage
  /** null: no jat reflex to enforce (Slovenian, English) */
  reflex: Reflex | null
  /** null: no morphology check (Montenegrin, Slovenian, English) */
  variety: Variety | null
  /** Serbo-Croatian languages only; null for Slovenian and English. */
  euroName: EuroName | null
  amountLocale: AmountLocale
  amountOptions: AmountOptions
  /** How the prompt names the output language. */
  promptLanguage: string
  /** Prompt rules pinning reflex and morphology. */
  promptRules: string[]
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

const SERBIAN_MORPHOLOGY = (ijekavian: boolean) =>
  `FUTURE TENSE: Serbian writes it merged — ${ijekavian ? "rješavaće se" : "rešavaće se"}, platiće, obavljaće, biće, radiću. ` +
  `Never the split infinitive form (${ijekavian ? "rješavat će se" : "rešavat će se"}, platit će, bit će). ` +
  `Write korišćenje (not korištenje), opšti / opština (not opći / općina), ${ijekavian ? "izvještaj" : "izveštaj"} (not izvješće).`

const BOSNIAN_MORPHOLOGY =
  `FUTURE TENSE: Bosnian writes it split — rješavat će se, platit će, bit će. Write korištenje (not korišćenje).`

const CROATIAN_MORPHOLOGY =
  `FUTURE TENSE: Croatian writes it split — rješavat će se, platit će, bit će. Write korištenje (not korišćenje), opći / općina (not opšti / opština).`

/** The euro's legal name where the contract applies; the language's own default elsewhere. */
function euroNameFor(language: ContractLanguage, jurisdiction: ContractJurisdiction): EuroName | null {
  if (language === "sl" || language === "en") return null
  if (jurisdiction === "croatia" || jurisdiction === "montenegro") return "euro"
  if (jurisdiction === "slovenia") return "evro"
  return language === "sr" ? "evro" : "euro"
}

const RUBRIKA_IJEKAVIAN = `"Rješavanje sporova", not "Rješavanje Sporova"; "Viša sila", not "Viša Sila"`

export function resolveContractDialect(
  language: ContractLanguage,
  jurisdiction: ContractJurisdiction,
): ContractDialect {
  const euroName = euroNameFor(language, jurisdiction)
  const amountOptions: AmountOptions = euroName ? { euroName } : {}
  switch (language) {
    case "sr": {
      const ijekavian = IJEKAVIAN_SERBIAN.has(jurisdiction)
      return {
        language,
        reflex: ijekavian ? "ijekavian" : "ekavian",
        variety: "serbian",
        euroName,
        amountLocale: ijekavian ? "sr-ijekavian" : "sr",
        amountOptions,
        promptLanguage: `Serbian, ${ijekavian ? "ijekavian" : "ekavian"} pronunciation, Latin script`,
        promptRules: [ijekavian ? IJEKAVIAN_RULE : EKAVIAN_RULE, SERBIAN_MORPHOLOGY(ijekavian)],
        rubrikaExample: ijekavian
          ? RUBRIKA_IJEKAVIAN
          : `"Rešavanje sporova", not "Rešavanje Sporova"; "Viša sila", not "Viša Sila"`,
      }
    }
    case "bs":
      return {
        language,
        reflex: "ijekavian",
        variety: "bosnian",
        euroName,
        amountLocale: "bs",
        amountOptions,
        promptLanguage: "Bosnian, ijekavian pronunciation, Latin script",
        promptRules: [IJEKAVIAN_RULE, BOSNIAN_MORPHOLOGY],
        rubrikaExample: RUBRIKA_IJEKAVIAN,
      }
    case "me":
      return {
        language,
        reflex: "ijekavian",
        variety: null,
        euroName,
        amountLocale: "me",
        amountOptions,
        promptLanguage: "Montenegrin, ijekavian pronunciation, Latin script",
        promptRules: [IJEKAVIAN_RULE],
        rubrikaExample: RUBRIKA_IJEKAVIAN,
      }
    case "hr":
      return {
        language,
        reflex: "ijekavian",
        variety: "croatian",
        euroName,
        amountLocale: "hr",
        amountOptions,
        promptLanguage: "Croatian, Latin script",
        promptRules: [CROATIAN_MORPHOLOGY],
        rubrikaExample: RUBRIKA_IJEKAVIAN,
      }
    case "sl":
      return {
        language,
        reflex: null,
        variety: null,
        euroName: null,
        amountLocale: "sl",
        amountOptions: {},
        promptLanguage: "Slovenian",
        promptRules: [],
        rubrikaExample: `"Reševanje sporov", not "Reševanje Sporov"; "Višja sila", not "Višja Sila"`,
      }
    default:
      return {
        language,
        reflex: null,
        variety: null,
        euroName: null,
        amountLocale: "en",
        amountOptions: {},
        promptLanguage: "English",
        promptRules: [],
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

/* ------------------------------------------------------------------ */
/* Variety check: future tense, št/šć, euro name                       */
/* ------------------------------------------------------------------ */

/**
 * Split future: an infinitive cut to -t, then the auxiliary. "rješavat će se",
 * "platit će", "bit ćemo". Captures the word, the auxiliary, an optional "se"
 * and the next word (to tell a noun subject from a cut infinitive, below).
 */
const SPLIT_FUTURE = /(?<!\p{L})(\p{L}+t)\s+(će|ću|ćeš|ćemo|ćete)(?!\p{L})(\s+se(?!\p{L}))?(?:\s+(\p{L}+))?/gu

/** Nouns and numerals ending in -t that are subjects, not cut infinitives: "depozit će biti …". */
const T_FINAL_NON_VERBS = new Set([
  "depozit", "predmet", "kredit", "dokument", "objekat", "objekt", "projekat", "projekt",
  "kvalitet", "rezultat", "subjekt", "aspekt", "efekat", "akt", "kontakt", "transport",
  "kapital", "savjet", "savet", "komitet", "budžet", "paket", "list", "put", "svijet", "svet",
  "posjet", "poset", "most", "advokat", "kandidat", "pet", "šest", "deset",
])
/** Modals cut to -t take an infinitive after the auxiliary and are still split futures. */
const T_FINAL_MODALS = new Set(["morat", "trebat", "htjet", "htet", "smjet", "smet", "željet", "želet"])

/** [Serbian pattern, Bosnian/Croatian pattern, Serbian hint, B/C hint, flag in bs, flag in hr] */
const ST_SC_PAIRS: Array<[string, string, string, string, boolean, boolean]> = [
  // korišćenje / korištenje: Bosnian and Croatian both reject the Serbian šć.
  ["(?:is|pri)?korišć\\p{L}*", "(?:is|pri)?korišt\\p{L}*", "korišćenje", "korištenje", true, true],
  // opšti / opći: Croatian rejects opšti; Bosnian accepts both, so it is not flagged there.
  ["u?opšt\\p{L}*", "u?opć\\p{L}*", "opšti / opština", "opći / općina", false, true],
  // izvještaj / izvješće: Serbian rejects izvješće. Bosnian and Croatian also use
  // izvještaj, so it is never flagged for them.
  ["izvj?eštaj\\p{L}*", "izvješć\\p{L}*", "izvještaj", "izvješće", false, false],
]

const SERBIAN_FORMS = ST_SC_PAIRS.map(([sr, , , bcHint, inBs, inHr]) => ({
  re: new RegExp(`^(?:${sr})$`, "u"),
  use: bcHint,
  inBs,
  inHr,
}))
const BC_FORMS = ST_SC_PAIRS.map(([, bc, srHint]) => ({
  re: new RegExp(`^(?:${bc})$`, "u"),
  use: srHint,
}))

const EVRO_FORMS = /^evr(?:o|a|u|om|ima|i)$/u
const EURO_FORMS = /^eur(?:o|a|u|om|ima|i)$/u

export type VarietyMismatch = { found: string; use: string; kind: "future" | "st-sc" | "euro" }

export function findVarietyMismatches(
  text: string,
  variety: Variety | null,
  euroName: EuroName | null,
  allow: ReadonlySet<string> = new Set(),
): VarietyMismatch[] {
  const out: VarietyMismatch[] = []
  const seen = new Set<string>()

  if (variety === "serbian") {
    for (const m of text.matchAll(SPLIT_FUTURE)) {
      const word = m[1]
      const lower = word.toLocaleLowerCase()
      if (allow.has(lower) || T_FINAL_NON_VERBS.has(lower) || /(?:naest|deset)$/u.test(lower)) continue
      const next = (m[4] ?? "").toLocaleLowerCase()
      // "Depozit će se vratiti": a subject, the auxiliary, then an infinitive.
      if (!T_FINAL_MODALS.has(lower) && /(?:ti|ći)$/u.test(next)) continue
      const phrase = `${word} ${m[2]}${m[3] ? " se" : ""}`
      if (seen.has(phrase)) continue
      seen.add(phrase)
      out.push({ found: phrase, use: `${word.slice(0, -1)}${m[2]}${m[3] ? " se" : ""}`, kind: "future" })
    }
  }

  for (const m of text.matchAll(/\p{L}+/gu)) {
    const word = m[0]
    const lower = word.toLocaleLowerCase()
    if (seen.has(lower) || allow.has(lower)) continue
    if (variety === "serbian") {
      const hit = BC_FORMS.find((f) => f.re.test(lower))
      if (hit) {
        seen.add(lower)
        out.push({ found: word, use: hit.use, kind: "st-sc" })
        continue
      }
    } else if (variety === "bosnian" || variety === "croatian") {
      const hit = SERBIAN_FORMS.find((f) => f.re.test(lower) && (variety === "bosnian" ? f.inBs : f.inHr))
      if (hit) {
        seen.add(lower)
        out.push({ found: word, use: hit.use, kind: "st-sc" })
        continue
      }
    }
    if (euroName === "euro" && EVRO_FORMS.test(lower)) {
      seen.add(lower)
      out.push({ found: word, use: `eur${lower.slice(3)}`, kind: "euro" })
    } else if (euroName === "evro" && EURO_FORMS.test(lower)) {
      seen.add(lower)
      out.push({ found: word, use: `evr${lower.slice(3)}`, kind: "euro" })
    }
  }
  return out
}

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
 *   future tense   Serbian and Montenegrin merge (rješavaće se, platiće);
 *                  Bosnian and Croatian split (rješavat će se, platit će).
 *                  The merged form is enforced; the split one is never "fixed".
 *   št / šć        korišćenje / korištenje, opšti / opći, izvještaj / izvješće.
 *   Montenegrin takes the Serbian korišćenje; its opšti and izvještaj pairs
 *   are not checked.
 *
 * Which currency a contract uses follows the jurisdiction (contractGeneration's
 * DEFAULT_CURRENCY_BY_JURISDICTION). What the euro is CALLED follows the
 * language — sr evro, hr/bs/me euro, sl evro — taken from amountInWords.
 */

import { euroNameForLocale, type AmountLocale } from "./amountInWords"
import type { ContractLanguage } from "./contractDocument"
import type { ContractJurisdiction } from "./contractGeneration"

export type Reflex = "ekavian" | "ijekavian"
export type Variety = "serbian" | "bosnian" | "croatian" | "montenegrin"
export type EuroName = "euro" | "evro"

export type ContractDialect = {
  language: ContractLanguage
  /** null: no jat reflex to enforce (Slovenian, English) */
  reflex: Reflex | null
  /** null: no morphology check (Slovenian, English) */
  variety: Variety | null
  /** What this language calls the euro; null for English. */
  euroName: EuroName | null
  amountLocale: AmountLocale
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

/** Varieties that merge the cut infinitive with the auxiliary. Drives the prompt and the validator. */
const MERGED_FUTURE_VARIETIES: ReadonlySet<Variety> = new Set<Variety>(["serbian", "montenegrin"])

const MERGED_FUTURE_RULE = (languageName: string, ijekavian: boolean) =>
  `FUTURE TENSE: ${languageName} writes it merged — ${ijekavian ? "rješavaće se" : "rešavaće se"}, platiće, obavljaće, biće, radiću. ` +
  `Never the split infinitive form (${ijekavian ? "rješavat će se" : "rešavat će se"}, platit će, bit će).`

const SERBIAN_MORPHOLOGY = (ijekavian: boolean) =>
  `${MERGED_FUTURE_RULE("Serbian", ijekavian)} ` +
  `Write korišćenje (not korištenje), opšti / opština (not opći / općina), ${ijekavian ? "izvještaj" : "izveštaj"} (not izvješće).`

const BOSNIAN_MORPHOLOGY =
  `FUTURE TENSE: Bosnian writes it split — rješavat će se, platit će, bit će. Write korištenje (not korišćenje).`

const CROATIAN_MORPHOLOGY =
  `FUTURE TENSE: Croatian writes it split — rješavat će se, platit će, bit će. Write korištenje (not korišćenje), opći / općina (not opšti / opština).`

const MONTENEGRIN_MORPHOLOGY = `${MERGED_FUTURE_RULE("Montenegrin", true)} Write korišćenje (not korištenje).`

const RUBRIKA_IJEKAVIAN = `"Rješavanje sporova", not "Rješavanje Sporova"; "Viša sila", not "Viša Sila"`

export function resolveContractDialect(
  language: ContractLanguage,
  jurisdiction: ContractJurisdiction,
): ContractDialect {
  switch (language) {
    case "sr": {
      const ijekavian = IJEKAVIAN_SERBIAN.has(jurisdiction)
      return {
        language,
        reflex: ijekavian ? "ijekavian" : "ekavian",
        variety: "serbian",
        amountLocale: ijekavian ? "sr-ijekavian" : "sr",
        euroName: euroNameForLocale(ijekavian ? "sr-ijekavian" : "sr"),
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
        amountLocale: "bs",
        euroName: euroNameForLocale("bs"),
        promptLanguage: "Bosnian, ijekavian pronunciation, Latin script",
        promptRules: [IJEKAVIAN_RULE, BOSNIAN_MORPHOLOGY],
        rubrikaExample: RUBRIKA_IJEKAVIAN,
      }
    case "me":
      return {
        language,
        reflex: "ijekavian",
        variety: "montenegrin",
        amountLocale: "me",
        euroName: euroNameForLocale("me"),
        promptLanguage: "Montenegrin, ijekavian pronunciation, Latin script",
        promptRules: [IJEKAVIAN_RULE, MONTENEGRIN_MORPHOLOGY],
        rubrikaExample: RUBRIKA_IJEKAVIAN,
      }
    case "hr":
      return {
        language,
        reflex: "ijekavian",
        variety: "croatian",
        amountLocale: "hr",
        euroName: euroNameForLocale("hr"),
        promptLanguage: "Croatian, Latin script",
        promptRules: [CROATIAN_MORPHOLOGY],
        rubrikaExample: RUBRIKA_IJEKAVIAN,
      }
    case "sl":
      return {
        language,
        reflex: null,
        variety: null,
        amountLocale: "sl",
        euroName: euroNameForLocale("sl"),
        promptLanguage: "Slovenian",
        promptRules: [],
        rubrikaExample: `"Reševanje sporov", not "Reševanje Sporov"; "Višja sila", not "Višja Sila"`,
      }
    default:
      return {
        language,
        reflex: null,
        variety: null,
        amountLocale: "en",
        euroName: euroNameForLocale("en"),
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

/**
 * A closed list of št/šć pairs. Each says which side each variety requires:
 * "sr" = the Serbian form (first), "bc" = the Bosnian/Croatian form (second),
 * null = both accepted there, so never flagged.
 */
const ST_SC_PAIRS: Array<{
  sr: string
  bc: string
  srHint: string
  bcHint: string
  require: Record<Variety, "sr" | "bc" | null>
}> = [
  // korišćenje / korištenje: Serbian and Montenegrin šć, Bosnian and Croatian št.
  {
    sr: "(?:is|pri)?korišć\\p{L}*",
    bc: "(?:is|pri)?korišt\\p{L}*",
    srHint: "korišćenje",
    bcHint: "korištenje",
    require: { serbian: "sr", montenegrin: "sr", bosnian: "bc", croatian: "bc" },
  },
  // opšti / opći: Bosnian accepts both; Montenegrin left unchecked.
  {
    sr: "u?opšt\\p{L}*",
    bc: "u?opć\\p{L}*",
    srHint: "opšti / opština",
    bcHint: "opći / općina",
    require: { serbian: "sr", montenegrin: null, bosnian: null, croatian: "bc" },
  },
  // izvještaj / izvješće: Serbian rejects izvješće; Bosnian and Croatian also use izvještaj.
  {
    sr: "izvj?eštaj\\p{L}*",
    bc: "izvješć\\p{L}*",
    srHint: "izvještaj",
    bcHint: "izvješće",
    require: { serbian: "sr", montenegrin: null, bosnian: null, croatian: null },
  },
]

const PAIR_RES = ST_SC_PAIRS.map((p) => ({
  srRe: new RegExp(`^(?:${p.sr})$`, "u"),
  bcRe: new RegExp(`^(?:${p.bc})$`, "u"),
  srHint: p.srHint,
  bcHint: p.bcHint,
  require: p.require,
}))

// Serbo-Croatian and Slovenian case endings of evro / euro.
const EVRO_FORMS = /^evr(?:o|a|u|om|ima|i|ov|ih|oma)$/u
const EURO_FORMS = /^eur(?:o|a|u|om|ima|i|ov|ih|oma)$/u

export type VarietyMismatch = { found: string; use: string; kind: "future" | "st-sc" | "euro" }

export function findVarietyMismatches(
  text: string,
  variety: Variety | null,
  euroName: EuroName | null,
  allow: ReadonlySet<string> = new Set(),
): VarietyMismatch[] {
  const out: VarietyMismatch[] = []
  const seen = new Set<string>()

  if (variety && MERGED_FUTURE_VARIETIES.has(variety)) {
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
    if (variety) {
      const hit = PAIR_RES.find(
        (p) =>
          (p.require[variety] === "sr" && p.bcRe.test(lower)) ||
          (p.require[variety] === "bc" && p.srRe.test(lower)),
      )
      if (hit) {
        seen.add(lower)
        out.push({ found: word, use: hit.require[variety] === "sr" ? hit.srHint : hit.bcHint, kind: "st-sc" })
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
